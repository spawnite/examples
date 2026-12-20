// @vitest-environment node
import { expect, it } from "vitest";
import { Quaternion, Vector3 } from "three";
import {
    createQuery,
    sendCommand,
    TransformTrait,
    type World,
} from "@spawnite/engine";
import {
    BuildRefusal,
    PieceTrait,
    type BuildRefusalResult,
} from "@spawnite/engine/building";
import {
    CommandStatus,
    Refusal,
    requireAuthority,
    teleport,
} from "@spawnite/engine/core";
import {
    createDevtoolsActionContext,
    runAuthoritativeSystemForTest,
    setCreatorClaim,
} from "@spawnite/engine/testing";
import { findPlayerGroup } from "../../src/group/group";
import { cellMetres } from "../../src/home/layout";
import { HomePiece, Material } from "../../src/home/pieces";
import { readHomeRefusal } from "../../src/home/kit";
import { findGroupHome } from "../../src/lantern/lantern";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { formatPlaytestActionName } from "@spawnite/devtools";
import { playtestActions } from "../../src/devtools/playtestActions";
import { HomeRefusal, homeRefusalLines } from "../../src/home/rules";
import {
    chestOutcomes,
    listChestCells,
    readChestOutcome,
    readChestOutcomeLine,
} from "../../src/devtools/home";
import { placeOnFirstCell } from "../../src/devtools/firstHour";
import { findHomeGroundSpot } from "../../src/devtools/playtest";
import { playtest } from "../../src/devtools/playtest.plugin";
import { openDeepNight } from "../deep/nightScene";

//  The play check's "plant here, with a chest": the room plants the home
//  and stands a chest the way a home saved with one holds it, since a new
//  home's level 1 opens no chest. It answers whether the chest stands,
//  and the build rule's refusal where it does not.

const pieces = createQuery(PieceTrait);

/** The pieces `account` placed, by kind. */
function listPieces(world: World, account: string) {
    return world
        .query(pieces)
        .map((piece) => piece.get(PieceTrait))
        .filter((piece) => piece?.placedBy === account)
        .map((piece) => piece?.piece ?? "");
}

/** A creator, Ada, 3 m before the open ground nearest the spawn, facing
 *  it as the play check's "open ground for a home" stands her, on a scene
 *  at dusk, with any of `standers` standing at their points first. */
async function openPlanting(standers: readonly { x: number; z: number }[]) {
    const scene = await openDeepNight({
        second: cycleSeconds - nightSeconds - 30,
        map: "forest-edge",
    });
    const { player, character } = scene.join("ada", 0, 0);
    const spot = findHomeGroundSpot(scene.world, player, { x: 0, z: 0 });
    if (!spot) throw new Error("No open ground for a home.");
    teleport(requireAuthority(scene.world), character, {
        position: { x: spot.x, y: spot.y, z: spot.z },
        rotation: new Quaternion().setFromAxisAngle(
            new Vector3(0, 1, 0),
            spot.facing,
        ),
        keepVelocity: false,
    });
    standers.forEach(({ x, z }, index) => scene.join(`stander-${index}`, x, z));
    setCreatorClaim(scene.world, player, true);
    scene.step(0.5);
    const plant = async () => {
        const sent = sendCommand(scene.world, playtest.commands.plantHome, {});
        scene.step(0.1);
        return await sent;
    };
    //  The registered action, its sends reaching the scene as a page's do.
    const context = createDevtoolsActionContext(scene.world, {
        send: (handle, payload, ...options) => {
            const sent = sendCommand(scene.world, handle, payload, ...options);
            scene.step(0.1);
            return sent;
        },
    });
    const action = playtestActions.find(
        (found) =>
            formatPlaytestActionName(found) ===
            "Home: plant here, with a chest",
    );
    if (!action) throw new Error("No action plants a home with a chest.");
    const runAction = () => action.run(context);
    return { scene, character, plant, runAction };
}

it("plants the creator's home with a chest beside it, at the home's level 1", async () => {
    const { scene, plant } = await openPlanting([]);
    expect(await plant()).toMatchObject({
        status: CommandStatus.Accepted,
        value: { chest: "placed" },
    });
    expect(listPieces(scene.world, "ada")).toEqual([HomePiece.Chest]);
});

it("says through the action that the home stands with its chest", async () => {
    const { runAction } = await openPlanting([]);
    expect(await runAction()).toBe(
        "Your home stands 3 m ahead, its tank full, with a chest in its light.",
    );
});

/** The chest cells of Ada's planting, read from a first scene of the same
 *  seed, which a second planting repeats. */
async function readChestPoints() {
    const first = await openPlanting([]);
    await first.plant();
    const group = findPlayerGroup(first.scene.world, "ada");
    const home = group && findGroupHome(first.scene.world, group);
    const at = home?.get(TransformTrait)?.position;
    const feet = first.character.get(TransformTrait)?.position;
    if (!at || !feet) throw new Error("Ada's planting stood no home.");
    const ahead = new Vector3(at.x - feet.x, 0, at.z - feet.z).normalize();
    return listChestCells(first.scene.world, at, ahead).map((cell) => ({
        x: (cell.x + 0.5) * cellMetres,
        z: (cell.z + 0.5) * cellMetres,
    }));
}

it("plants the home and answers the build rule's refusal where every chest cell is taken", async () => {
    const { scene, plant } = await openPlanting(await readChestPoints());
    expect(await plant()).toMatchObject({
        status: CommandStatus.Accepted,
        value: { chest: BuildRefusal.Blocked },
    });
    expect(listPieces(scene.world, "ada")).toEqual([]);
    expect(findPlayerGroup(scene.world, "ada")).not.toBeNull();
});

it("says through the action which rule refused the chest", async () => {
    const { runAction } = await openPlanting(await readChestPoints());
    expect(await runAction()).toBe(
        "Your home stands 3 m ahead, its tank full, but no chest: Something is in the way.",
    );
});

it("keeps the home rule's words from the placement that refused the chest", async () => {
    const { scene, plant } = await openPlanting([]);
    await plant();
    let refused: BuildRefusalResult | null | undefined;
    //  A cell 200 m off, where no ground stands under the chest.
    runAuthoritativeSystemForTest(
        { world: scene.world, step: () => scene.step(1 / 60) },
        (step) => {
            refused = placeOnFirstCell(step, "ada", HomePiece.Chest, [
                { x: 200, y: 0, z: 200 },
            ]);
        },
    );
    expect(refused?.detail).toBe(homeRefusalLines[HomeRefusal.Unsupported]);
    expect(readChestOutcome(refused ?? null)).toBe(HomeRefusal.Unsupported);
});

it.each([
    { refused: null, outcome: "placed" },
    { refused: { refusal: BuildRefusal.Blocked }, outcome: "blocked" },
    { refused: { refusal: BuildRefusal.PlayerFull }, outcome: "player-full" },
    {
        refused: {
            refusal: BuildRefusal.Invalid,
            detail: "Nothing holds it up",
        },
        outcome: HomeRefusal.Unsupported,
    },
    {
        refused: {
            refusal: BuildRefusal.NotAllowed,
            detail: "Build inside your lantern's light",
        },
        outcome: BuildRefusal.NotAllowed,
    },
    {
        refused: { refusal: BuildRefusal.Invalid, detail: "Some other line" },
        outcome: "invalid",
    },
])("reads the chest's outcome $outcome", ({ refused, outcome }) => {
    expect(readChestOutcome(refused)).toBe(outcome);
});

it("names no home refusal but the support among the chest outcomes", () => {
    const homeCodes: readonly string[] = Object.values(HomeRefusal);
    expect(
        chestOutcomes.filter((outcome) => homeCodes.includes(outcome)),
    ).toEqual([HomeRefusal.Unsupported]);
});

//  Each home refusal as the home kit hands it to the build rule: the
//  support's comes back by name, and the rest, which the room's placement
//  never meets, as the build rule's own code.
it.each([
    { refusal: HomeRefusal.Unsupported, outcome: HomeRefusal.Unsupported },
    { refusal: HomeRefusal.OutsideLight, outcome: BuildRefusal.NotAllowed },
    { refusal: HomeRefusal.LevelTooLow, outcome: BuildRefusal.Invalid },
    { refusal: HomeRefusal.TooFewMaterials, outcome: Refusal.NoResource },
    { refusal: HomeRefusal.LargeKilnBuilt, outcome: BuildRefusal.Invalid },
])("answers the home kit's $refusal as $outcome", ({ refusal, outcome }) => {
    const refused = readHomeRefusal({
        refusal,
        level: 2,
        short: { material: Material.Wood, need: 16, have: 0, missing: 16 },
    });
    expect(readChestOutcome(refused)).toBe(outcome);
});

it.each([
    { outcome: "placed", line: "with a chest in its light" },
    {
        outcome: HomeRefusal.Unsupported,
        line: "but no chest: Nothing holds it up",
    },
    {
        outcome: BuildRefusal.PlayerFull,
        line: "but no chest: You have placed all the pieces you can here",
    },
] as const)("says the outcome $outcome", ({ outcome, line }) => {
    expect(readChestOutcomeLine(outcome)).toBe(line);
});
