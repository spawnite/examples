// @vitest-environment node
import { expect, it } from "vitest";
import { Quaternion, Vector3 } from "three";
import {
    createQuery,
    addTrait,
    DownedTrait,
    HealthTrait,
    readGameSeconds,
    readPlayerId,
    readTickRate,
    readTrait,
    readUnixSeconds,
    requireAuthority,
    setTrait,
    spawn,
    teleport,
    TransformTrait,
    type World,
} from "@spawnite/engine/core";
import { PieceTrait } from "@spawnite/engine/building";
import { sendCommand } from "@spawnite/engine";
import type { DevtoolsActionContext } from "@spawnite/engine/devtools";
import {
    createDevtoolsActionContext,
    setCreatorClaim,
} from "@spawnite/engine/testing";
import {
    addItem,
    countItem,
    InventoryTrait,
    removeItem,
} from "@spawnite/engine/inventory";
import {
    playtestActions,
    readStopAdvice,
} from "../../src/devtools/playtestActions";
import { formatPlaytestActionName } from "@spawnite/devtools";
import { addToPurse, readPurse } from "../../src/gathering/purse";
import { Material, Tool } from "../../src/gathering/resources";
import { findStash, StashTrait } from "../../src/gathering/stash";
import {
    copyRoster,
    findPlayerGroup,
    GroupRosterTrait,
    GroupTrait,
} from "../../src/group/group";
import { setGroupRecord } from "../../src/group/group";
import { groups } from "../../src/group/groups.plugin";
import { SiegeShadeTrait, SiegeStage, SiegeTrait } from "../../src/night/siege";
import { hammerItem } from "../../src/home/materials";
import { Lesson, markLessonSeen, readLessonsSeen } from "../../src/hud/lessons";
import {
    findCurrentStep,
    readStarterObjectives,
} from "../../src/hud/starterChain";
import { findGroupHome } from "../../src/lantern/lantern";
import { gameValley } from "../../src/lantern/valley";
import { CombatMarkTrait } from "../../src/pvp/combatMark";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { WeaponId } from "../../src/weapons/arms";
import {
    firstHourCards,
    listFirstFloorLevels,
    listFirstShelter,
} from "../../src/devtools/firstHour";
import { findPlaytestPlace, PlaytestPlace } from "../../src/devtools/playtest";
import { readCooldownRemainingSeconds } from "@spawnite/engine/cooldowns";
import { sendUse } from "../quickUse/use";
import {
    healCooldown,
    HealItem,
    HealUseTrait,
    readHealInUse,
} from "../../src/deep/heals";
import { firstBellBandages } from "../../src/lantern/bell";
import { listChestCells } from "../../src/devtools/home";
import {
    blockCells,
    cellMetres,
    readCellAt,
    readCellMetres,
    readLevelMetres,
    readNearestLevel,
} from "../../src/home/layout";
import { homePieces } from "../../src/home/kit";
import { isFloorBuried, listFloorGround } from "../../src/home/footing";
import { Facing, HomePiece } from "../../src/home/pieces";
import { readGroundHeight } from "../../src/night/ground";
import { openDeepNight } from "../deep/nightScene";
import { spawnTestGroup } from "../group/fixtures";
import { writeLocalStart } from "../night/startNight";
import { forestEdgeHomeGround } from "./homeGround";

//  The play check's first hour: one press stands the creator at the
//  start of the first hour, or at any card of it, read back from the
//  world that decides and from the tracker's own read.

const homeGround = forestEdgeHomeGround;

async function openAsCreator() {
    const scene = await openDeepNight({
        second: cycleSeconds - nightSeconds - 30,
        map: "forest-edge",
    });
    const joined = scene.join("ada", homeGround.x, homeGround.z);
    setCreatorClaim(scene.world, joined.player, true);
    scene.step(0.5);
    return { scene, ...joined };
}

type Opened = Awaited<ReturnType<typeof openAsCreator>>;
type Scene = Opened["scene"];

function sendInScene(scene: Scene): DevtoolsActionContext {
    return createDevtoolsActionContext(scene.world, {
        send: (handle, payload, ...options) => {
            const sent = sendCommand(scene.world, handle, payload, ...options);
            scene.step(0.6);
            return sent;
        },
    });
}

async function run(scene: Scene, name: string) {
    const action = playtestActions.find(
        (each) => formatPlaytestActionName(each) === name,
    );
    if (!action) throw new Error(`No action is named ${name}.`);
    return await action.run(sendInScene(scene));
}

/** The tracker's leading card, as the page draws it. */
function readLeadingCard(world: World) {
    return (readStarterObjectives(world) ?? []).find((card) =>
        card.steps.some((step) => !step.isComplete),
    )?.key;
}

const pieces = createQuery(PieceTrait);

/** The pieces `account` placed, by kind. */
function listPieces(world: World, account: string) {
    return world
        .query(pieces)
        .map((piece) => piece.get(PieceTrait))
        .filter((piece) => piece?.placedBy === account)
        .map((piece) => piece?.piece ?? "")
        .sort((a, b) => a.localeCompare(b));
}

/** The pieces card 3 stands, by name: the chest, the kiln and the first
 *  shelter, a floor, three walls, a doorway, a gable roof and a table. */
const cardThreePieces = [
    "homeChest",
    "homeCraftingTable",
    "homeDoorway",
    "homeFloor",
    "homeGableRoof",
    "homeKiln",
    "homeWall",
    "homeWall",
    "homeWall",
];

/** The cards in the tracker's order, the action that stands each. */
const cardOrder = [
    "first-night",
    //  The card to level 3 at its chest, its burnt camp and its night.
    "level-3",
    "level-3",
    "level-3",
    "rifle",
    "level-4",
    "level-5",
    "level-6",
    "pine-stash",
] as const;

it("names an action for the start and for each card after it", () => {
    expect(firstHourCards).toBe(cardOrder.length);
    const names = playtestActions.map(formatPlaytestActionName);
    expect(names).toContain("State: the first hour from the start");
    for (let card = 2; card <= firstHourCards; card++)
        expect(names).toContain(`State: the first hour at card ${card}`);
});

it("stands the creator at each card of the first hour, the tracker leading with it", async () => {
    const { scene, player } = await openAsCreator();
    for (let card = 2; card <= firstHourCards; card++) {
        const line = await run(scene, `State: the first hour at card ${card}`);
        expect(readLeadingCard(scene.world), `${card}: ${String(line)}`).toBe(
            cardOrder[card - 1],
        );
        //  The card to level 3's three places, by the step that leads.
        if (card <= 4)
            expect(findCurrentStep(scene.world)?.key, `${card}`).toBe(
                ["build-wood", "camp", "bell"][card - 2],
            );
        //  Past the command's rate between presses.
        scene.step(1);
    }
    const account = readPlayerId(player);
    expect(findPlayerGroup(scene.world, account)?.get(GroupTrait)?.level).toBe(
        6,
    );
}, 180_000);

/** The highest ground across the 4 m block of the floor anchored at
 *  cell `x`, `z`, read every 25 cm. */
function readHighestGround(world: World, x: number, z: number) {
    const side = blockCells * cellMetres;
    let high = -Infinity;
    for (let dx = 0; dx <= side; dx += 0.25)
        for (let dz = 0; dz <= side; dz += 0.25)
            high = Math.max(
                high,
                readGroundHeight(
                    world,
                    readCellMetres(x) + dx,
                    readCellMetres(z) + dz,
                ),
            );
    return high;
}

/** The hammer's own allowance: its grain shows through 5 cm of grass. */
const grassOverFloorMetres = 0.05;

it("lays card 3's floor where the hammer would, its top over the ground under the whole block so its boards show", async () => {
    const { scene, player } = await openAsCreator();
    const account = readPlayerId(player);
    await run(scene, "State: the first hour at card 3");
    const floor = scene.world
        .query(pieces)
        .map((piece) => piece.get(PieceTrait))
        .find(
            (piece) =>
                piece?.placedBy === account && piece.piece === HomePiece.Floor,
        );
    if (!floor) throw new Error("Card 3 stood no floor.");
    expect(readLevelMetres(floor.y)).toBeGreaterThanOrEqual(
        readHighestGround(scene.world, floor.x, floor.z) - grassOverFloorMetres,
    );
    //  A player's hammer would place it there too: the buried rule, which
    //  judges a player's floor alone, passes it.
    const asPlaced = {
        piece: HomePiece.Floor,
        cell: [floor.x, floor.y, floor.z] as const,
        quarterTurns: 0,
    };
    expect(
        isFloorBuried(
            asPlaced,
            listFloorGround(asPlaced, (x, z) =>
                readGroundHeight(scene.world, x, z),
            ),
        ),
    ).toBe(false);
    //  The first level tried clears a crest between the block's corners
    //  and its middle, on the edge's 1 m terrain cells.
    for (const at of [{ x: 160, z: 154 }, homeGround]) {
        const [first] = listFirstShelter(at);
        const [level] = listFirstFloorLevels(first, (x, z) =>
            readGroundHeight(scene.world, x, z),
        );
        expect(
            readLevelMetres(level),
            `${at.x}, ${at.z}`,
        ).toBeGreaterThanOrEqual(
            readHighestGround(scene.world, first.cell[0], first.cell[2]) -
                grassOverFloorMetres,
        );
    }
}, 60_000);

it("takes the home, its pieces, the group and the bag back to the start, and the Pine's step with them, saying what it removed", async () => {
    const { scene, player, character } = await openAsCreator();
    const account = readPlayerId(player);
    await run(scene, "State: the first hour at card 3");
    //  The chest and the kiln, and the first shelter over its table.
    expect(listPieces(scene.world, account)).toEqual(cardThreePieces);
    addItem(requireAuthority(scene.world), character, {
        item: Material.Sulfur,
        count: 5,
    });
    //  The kit's pick gone to the stash: the start gives it back.
    removeItem(requireAuthority(scene.world), character, {
        item: Tool.Pick,
        count: 1,
    });
    addToPurse(requireAuthority(scene.world), player, 12);
    const stash = findStash(scene.world, player);
    if (stash)
        setTrait(requireAuthority(scene.world), stash, StashTrait, {
            hasOpenedAtPine: true,
        });
    markLessonSeen(requireAuthority(scene.world), player, Lesson.Shoot);
    scene.step(1);

    const line = await run(scene, "State: the first hour from the start");
    expect(line).toMatch(/home/);
    expect(line).toMatch(new RegExp(`${cardThreePieces.length} pieces`));
    expect(line).toMatch(/group/);
    expect(line).toMatch(/starting kit/);
    expect(readLessonsSeen(player)).toEqual([]);
    expect(findPlayerGroup(scene.world, account)).toBeNull();
    expect(listPieces(scene.world, account)).toEqual([]);
    expect(countItem(character, Material.Sulfur)).toBe(0);
    expect(readPurse(player)).toBe(0);
    expect(countItem(character, WeaponId.Revolver)).toBe(1);
    expect(countItem(character, Tool.Axe)).toBe(1);
    expect(countItem(character, Tool.Pick)).toBe(1);
    expect(countItem(character, hammerItem)).toBe(1);
    const held = (character.get(InventoryTrait)?.stacks ?? []).filter(Boolean);
    expect(
        held.every(
            (stack) =>
                [WeaponId.Revolver, Tool.Axe, Tool.Pick, hammerItem].includes(
                    stack?.item ?? "",
                ) || stack?.item.includes("round"),
        ),
    ).toBe(true);
    expect(
        findStash(scene.world, player)?.get(StashTrait)?.hasOpenedAtPine ??
            false,
    ).toBe(false);
    expect(readLeadingCard(scene.world)).toBe("first-night");
}, 90_000);

it("stands the creator at the spawn for the start, facing as a newcomer does, from wherever they stood", async () => {
    const { scene, player, character } = await openAsCreator();
    const spawn = findPlaytestPlace(scene.world, player, PlaytestPlace.Spawn);
    if (!spawn) throw new Error("The forest edge names no spawn.");
    const measureFromSpawn = () => {
        const feet = character.get(TransformTrait)?.position;
        return feet ? Math.hypot(feet.x - spawn.x, feet.z - spawn.z) : NaN;
    };
    expect(measureFromSpawn()).toBeGreaterThan(50);
    const line = await run(scene, "State: the first hour from the start");
    expect(line).toMatch(/the spawn/);
    expect(measureFromSpawn()).toBeLessThan(0.5);
    const facing = new Quaternion().setFromAxisAngle(
        new Vector3(0, 1, 0),
        spawn.facing,
    );
    const rotation = character.get(TransformTrait)?.rotation;
    expect(rotation && facing.angleTo(rotation as Quaternion)).toBeLessThan(
        0.05,
    );
}, 90_000);

it("plants the start's first home with no creature at its light, by day as the planting leaves it", async () => {
    const { scene } = await openAsCreator();
    await run(scene, "State: the first hour from the start");
    scene.step(1);
    //  The start stands her at the spawn, where no home may stand.
    await run(scene, "Place: open ground for a home");
    await run(scene, "Home: plant here, with a chest");
    for (let second = 0; second < 20; second++) scene.step(1);
    expect(scene.world.query(SiegeShadeTrait)).toHaveLength(0);
    expect(scene.world.query(SiegeTrait)).toHaveLength(0);
}, 90_000);

it("stands a creator who left a home of one at card 2, never back in the old group at its level", async () => {
    const { scene, player } = await openAsCreator();
    const account = readPlayerId(player);
    await run(scene, "State: the first hour at card 6");
    const left = findPlayerGroup(scene.world, account);
    expect(left?.get(GroupTrait)?.level).toBe(3);
    if (!left) throw new Error("Ada keeps no group.");
    const leaving = await sendInScene(scene).send(groups.commands.leave, {});
    expect(leaving.status).toBe("accepted");
    scene.step(1);
    expect(findPlayerGroup(scene.world, account)).toBeNull();

    //  Another player's home of one waits too, and the stash is Ada's.
    const othersWaiting = spawnTestGroup(scene.world, {
        leader: "bo",
        members: [],
    });
    const roster = othersWaiting.get(GroupRosterTrait);
    if (roster)
        setTrait(
            requireAuthority(scene.world),
            othersWaiting,
            GroupRosterTrait,
            { ...copyRoster(roster), formerPlayer: "bo" },
        );
    const stash = findStash(scene.world, player);

    await run(scene, "State: the first hour at card 2");
    expect(readLeadingCard(scene.world)).toBe("level-3");
    expect(othersWaiting.isAlive()).toBe(true);
    expect(findStash(scene.world, player)).toBe(stash);
    expect(findPlayerGroup(scene.world, account)?.get(GroupTrait)?.level).toBe(
        2,
    );
    expect(left.isAlive()).toBe(false);
    //  From the start, the game's own plant founds a group at level 1.
    await run(scene, "State: the first hour from the start");
    expect(findPlayerGroup(scene.world, account)).toBeNull();
    scene.step(1);
    await run(scene, "Place: open ground for a home");
    await run(scene, "Home: plant here, with a chest");
    expect(findPlayerGroup(scene.world, account)?.get(GroupTrait)?.level).toBe(
        1,
    );
    expect(readLeadingCard(scene.world)).toBe("first-night");
}, 90_000);

it("ends the home's settled nights with it, whether held, lost or retreated", async () => {
    const { scene, player } = await openAsCreator();
    const account = readPlayerId(player);
    for (const stage of [
        SiegeStage.Held,
        SiegeStage.Lost,
        SiegeStage.Retreat,
    ]) {
        await run(scene, "State: the first hour at card 2");
        const group = findPlayerGroup(scene.world, account);
        const home = group && findGroupHome(scene.world, group);
        if (!home) throw new Error("Ada's card planted no home.");
        const siege = spawn(requireAuthority(scene.world), {
            traits: [SiegeTrait({ lantern: home, stage, isSettled: true })],
        });
        scene.step(1);
        await run(scene, "State: the first hour from the start");
        expect(siege.isAlive(), stage).toBe(false);
        scene.step(1);
    }
}, 180_000);

it("sends the creator to take pieces down when the reset stops on a full valley, and to open ground otherwise", () => {
    expect(readStopAdvice("world-full")).toMatch(/take some down/);
    expect(readStopAdvice("blocked")).toMatch(/from open ground/);
});

it("says a card it could not finish after the reset, never reporting it, and a second press from open ground finishes it", async () => {
    const { scene, player, character } = await openAsCreator();
    const account = readPlayerId(player);
    await run(scene, "State: the first hour at card 3");
    const group = findPlayerGroup(scene.world, account);
    const home = group && findGroupHome(scene.world, group);
    const at = home?.get(TransformTrait)?.position;
    const feet = character.get(TransformTrait)?.position;
    if (!at || !feet) throw new Error("Ada's card planted no home.");
    //  Other players stand on every cell the first build tries, so no
    //  piece of it can stand after the reset.
    const ahead = new Vector3(at.x - feet.x, 0, at.z - feet.z).normalize();
    listChestCells(scene.world, at, ahead).forEach((cell, index) =>
        scene.join(
            `stander-${index}`,
            (cell.x + 0.5) * cellMetres,
            (cell.z + 0.5) * cellMetres,
        ),
    );
    scene.step(1);
    await expect(
        Promise.resolve(run(scene, "State: the first hour at card 3")),
    ).rejects.toThrow(
        /^The reset .*you stand at card 2, .*Card 3 stopped at placing the first build: .*Press again from open ground/,
    );
    expect(readLeadingCard(scene.world)).toBe("level-3");

    //  From open ground away from the standers, a second press finishes.
    scene.moveTo(character, homeGround.x - 30, homeGround.z);
    scene.step(1);
    await run(scene, "State: the first hour at card 3");
    expect(readLeadingCard(scene.world)).toBe("level-3");
}, 90_000);

it("says a home it could not plant once the reset took the floor from under the character, and a press from the ground finishes it", async () => {
    const { scene, player, character } = await openAsCreator();
    const account = readPlayerId(player);
    await run(scene, "State: the first hour at card 2");
    //  Ada's own floor 12 m over open ground, Ada on it: the reset
    //  demolishes it, so the plant's ground falls 12 m away.
    const x = homeGround.x - 30;
    const z = homeGround.z;
    const high = readGroundHeight(scene.world, x, z) + 12;
    //  A floor over every cell within 6 m, so the ground 3 m ahead is
    //  floor too.
    for (let dx = -3; dx <= 3; dx++)
        for (let dz = -3; dz <= 3; dz++) {
            const cellX = readCellAt(x) + dx;
            const cellZ = readCellAt(z) + dz;
            spawn(requireAuthority(scene.world), homePieces[HomePiece.Floor], {
                position: [
                    (cellX + 0.5) * cellMetres,
                    high,
                    (cellZ + 0.5) * cellMetres,
                ],
                traits: [
                    PieceTrait({
                        piece: HomePiece.Floor,
                        x: cellX,
                        y: readNearestLevel(high),
                        z: cellZ,
                        quarterTurns: 0,
                        variant: Facing.Wood,
                        placedBy: account,
                        isStored: false,
                        storedBy: "",
                    }),
                ],
            });
        }
    scene.step(1);
    teleport(requireAuthority(scene.world), character, {
        position: { x, y: high + 0.5, z },
        keepVelocity: false,
    });
    scene.step(0.2);
    await expect(
        Promise.resolve(run(scene, "State: the first hour at card 2")),
    ).rejects.toThrow(
        /^The reset .*you stand at the start of the first hour\. Card 2 stopped at planting the home: .*Press again from open ground/,
    );
    expect(readLeadingCard(scene.world)).toBe("first-night");

    scene.moveTo(character, x, z);
    scene.step(1);
    await run(scene, "State: the first hour at card 2");
    expect(readLeadingCard(scene.world)).toBe("level-3");
}, 90_000);

it("refuses while another member of the group is in the room, so one press never takes another player's home", async () => {
    const { scene, player } = await openAsCreator();
    await run(scene, "State: the first hour at card 2");
    const account = readPlayerId(player);
    const group = findPlayerGroup(scene.world, account);
    if (!group) throw new Error("Ada keeps no group.");
    scene.join("bo", homeGround.x + 4, homeGround.z);
    setGroupRecord(requireAuthority(scene.world), group, {
        members: [account, "bo"],
    });
    scene.step(1);
    await expect(
        Promise.resolve(run(scene, "State: the first hour from the start")),
    ).rejects.toThrow(/^Another member of your group is in the room/);
    expect(findGroupHome(scene.world, group)).not.toBeNull();
}, 90_000);

it("stands the creator at a card from the plaza, at the nearest open ground", async () => {
    const { scene, player, character } = await openAsCreator();
    const account = readPlayerId(player);
    await run(scene, "State: the first hour at card 3");
    const before = findPlayerGroup(scene.world, account);
    scene.step(1);
    //  From the plaza, 3 m ahead is the Pine's: the stand chooses the
    //  nearest open ground and plants there.
    scene.moveTo(character, gameValley.pine.x + 10, gameValley.pine.z + 10);
    scene.step(1);
    const line = await run(scene, "State: the first hour at card 2");
    expect(line).toMatch(/card 2/);
    const group = findPlayerGroup(scene.world, account);
    expect(group).not.toBeNull();
    expect(group).not.toBe(before);
    expect(group && findGroupHome(scene.world, group)).not.toBeNull();
    expect(readLeadingCard(scene.world)).toBe("level-3");
}, 90_000);

it("refuses a card while the plant rule would refuse its home, and takes nothing", async () => {
    const { scene, player, character } = await openAsCreator();
    const account = readPlayerId(player);
    await run(scene, "State: the first hour at card 3");
    const group = findPlayerGroup(scene.world, account);
    scene.step(1);
    //  The combat mark refuses a planting: the reset must not run.
    const authority = requireAuthority(scene.world);
    if (player.has(CombatMarkTrait))
        setTrait(authority, player, CombatMarkTrait, {
            untilSeconds: readUnixSeconds(scene.world) + 120,
        });
    else
        addTrait(authority, player, CombatMarkTrait, {
            untilSeconds: readUnixSeconds(scene.world) + 120,
        });
    await expect(
        Promise.resolve(run(scene, "State: the first hour at card 2")),
    ).rejects.toThrow(/combat mark/);
    expect(findPlayerGroup(scene.world, account)).toBe(group);
    expect(listPieces(scene.world, account)).toHaveLength(
        cardThreePieces.length,
    );

    //  From the plaza, stood at open ground first, the mark still
    //  refuses, and the reset is put back.
    scene.moveTo(character, gameValley.pine.x + 10, gameValley.pine.z + 10);
    scene.step(1);
    const before = character.get(TransformTrait)?.position.clone();
    await expect(
        Promise.resolve(run(scene, "State: the first hour at card 2")),
    ).rejects.toThrow(/combat mark/);
    //  Refused before anything moves: the character stands where it was.
    const after = character.get(TransformTrait)?.position;
    expect(
        before && after && Math.hypot(after.x - before.x, after.z - before.z),
    ).toBeLessThan(0.5);
    expect(findPlayerGroup(scene.world, account)).toBe(group);
    expect(group && findGroupHome(scene.world, group)).not.toBeNull();
    expect(listPieces(scene.world, account)).toHaveLength(
        cardThreePieces.length,
    );
}, 90_000);

it("refuses a card while the sender is knocked out, and moves nothing", async () => {
    const { scene, player, character } = await openAsCreator();
    const account = readPlayerId(player);
    await run(scene, "State: the first hour at card 3");
    const group = findPlayerGroup(scene.world, account);
    scene.moveTo(character, gameValley.pine.x + 10, gameValley.pine.z + 10);
    scene.step(1);
    addTrait(requireAuthority(scene.world), character, DownedTrait);
    const before = character.get(TransformTrait)?.position.clone();
    await expect(
        Promise.resolve(run(scene, "State: the first hour at card 2")),
    ).rejects.toThrow();
    const after = character.get(TransformTrait)?.position;
    expect(
        before && after && Math.hypot(after.x - before.x, after.z - before.z),
    ).toBeLessThan(0.5);
    expect(findPlayerGroup(scene.world, account)).toBe(group);
    expect(listPieces(scene.world, account)).toHaveLength(
        cardThreePieces.length,
    );
}, 90_000);

it("stands a creator ready for each home night: a home a level below with the pieces its level opens and none it refuses, the level's gun, the stake and full health, and the bell rings it", async () => {
    for (const [night, gun] of [
        [2, WeaponId.Revolver],
        [4, WeaponId.SingleShotRifle],
    ] as const) {
        const { scene, player, character } = await openAsCreator();
        const account = readPlayerId(player);
        const health = character.get(HealthTrait);
        if (health)
            setTrait(requireAuthority(scene.world), character, HealthTrait, {
                ...health,
                current: 30,
            });
        const line = await run(scene, `State: ready for night ${night}`);
        expect(String(line)).toContain(`level ${night}`);
        const record = findPlayerGroup(scene.world, account)?.get(GroupTrait);
        expect(record?.level).toBe(night - 1);
        //  A home past level 1 has rung its first bell, so a helper may ask
        //  to join its night, as a saved home at level 2 or more reads.
        expect(record?.hasRung).toBe(night > 2);
        //  The chest and the small kiln open at level 2: neither at the
        //  first night's home.
        for (const piece of ["homeChest", "homeKiln"])
            if (night <= 2)
                expect(listPieces(scene.world, account)).not.toContain(piece);
            else expect(listPieces(scene.world, account)).toContain(piece);
        expect(countItem(character, gun)).toBe(1);
        expect(countItem(character, WeaponId.Revolver)).toBe(1);
        expect(character.get(HealthTrait)?.current).toBe(100);
        scene.step(1);
        writeLocalStart(scene.world);
        scene.step(1);
        const siege = scene.world.queryFirst(createQuery(SiegeTrait));
        expect(siege?.get(SiegeTrait)?.level).toBe(night);
    }
}, 180_000);

it("says a ready night to level 3 whose first build could not stand after the reset, and a press from open ground finishes it", async () => {
    const { scene, player, character } = await openAsCreator();
    const account = readPlayerId(player);
    await run(scene, "State: ready for night 3");
    const group = findPlayerGroup(scene.world, account);
    const home = group && findGroupHome(scene.world, group);
    const at = home?.get(TransformTrait)?.position;
    const feet = character.get(TransformTrait)?.position;
    if (!at || !feet) throw new Error("Ada's ready night planted no home.");
    //  Other players stand on every cell the first build tries, so neither
    //  the chest nor the kiln can stand after the reset.
    const ahead = new Vector3(at.x - feet.x, 0, at.z - feet.z).normalize();
    listChestCells(scene.world, at, ahead).forEach((cell, index) =>
        scene.join(
            `stander-${index}`,
            (cell.x + 0.5) * cellMetres,
            (cell.z + 0.5) * cellMetres,
        ),
    );
    scene.step(1);
    await expect(
        Promise.resolve(run(scene, "State: ready for night 3")),
    ).rejects.toThrow(
        /^The reset .*, but the home could not stand: .*Press again from open ground/,
    );

    scene.moveTo(character, homeGround.x - 30, homeGround.z);
    scene.step(1);
    await run(scene, "State: ready for night 3");
    expect(listPieces(scene.world, account)).toContain("homeChest");
}, 90_000);

it("rings the ready night from the Play tools as B at the lantern does: the night to level 2 counts down to its first wave", async () => {
    const { scene } = await openAsCreator();
    await run(scene, "State: ready for night 2");
    scene.step(1);
    await run(scene, "Night: ring the bell now");
    scene.step(1);
    const record = scene.world
        .queryFirst(createQuery(SiegeTrait))
        ?.get(SiegeTrait);
    expect(record?.level).toBe(2);
    expect(record?.stage).toBe(SiegeStage.Ready);
    expect(
        (record?.stageEndAtSeconds ?? 0) - readGameSeconds(scene.world),
    ).toBeLessThanOrEqual(30);
}, 90_000);

/** Hurts `character` to 20 and sends `item`'s heal for it. */
function startHeal(
    scene: Scene,
    character: Opened["character"],
    item: HealItem,
) {
    setTrait(requireAuthority(scene.world), character, HealthTrait, {
        current: 20,
        maximum: 100,
    });
    void sendUse(scene.world, character, item);
}

it("ends a heal under way and its cooldown at a first-hour stand, so the ready night's bell keeps both its bandages", async () => {
    const { scene, character } = await openAsCreator();
    //  A bandage on its last tick when the stand lands: it ends unspent,
    //  so the bell finds the two the stand grants.
    addItem(requireAuthority(scene.world), character, {
        item: HealItem.Bandage,
        count: 1,
    });
    startHeal(scene, character, HealItem.Bandage);
    const tick = 1 / readTickRate(scene.world);
    scene.step(tick);
    while ((readTrait(character, HealUseTrait)?.secondsLeft ?? 0) > tick * 1.5)
        scene.step(tick);
    expect(readHealInUse(character)).toBe(HealItem.Bandage);
    await run(scene, "State: ready for night 2");
    expect(readHealInUse(character)).toBeNull();
    expect(countItem(character, HealItem.Bandage)).toBe(firstBellBandages);
    writeLocalStart(scene.world);
    scene.step(1);
    expect(
        scene.world.queryFirst(createQuery(SiegeTrait))?.get(SiegeTrait)?.level,
    ).toBe(2);

    //  A tonic midway, and a cooldown running, each end at the first
    //  hour's start too.
    const fresh = await openAsCreator();
    addItem(requireAuthority(fresh.scene.world), fresh.character, {
        item: HealItem.Tonic,
        count: 2,
    });
    startHeal(fresh.scene, fresh.character, HealItem.Tonic);
    fresh.scene.step(1);
    expect(readHealInUse(fresh.character)).toBe(HealItem.Tonic);
    await run(fresh.scene, "State: the first hour from the start");
    expect(readHealInUse(fresh.character)).toBeNull();
    addItem(requireAuthority(fresh.scene.world), fresh.character, {
        item: HealItem.Tonic,
        count: 1,
    });
    startHeal(fresh.scene, fresh.character, HealItem.Tonic);
    fresh.scene.step(3);
    expect(
        readCooldownRemainingSeconds(fresh.character, healCooldown),
    ).toBeGreaterThan(0);
    await run(fresh.scene, "State: the first hour from the start");
    expect(readCooldownRemainingSeconds(fresh.character, healCooldown)).toBe(0);
}, 180_000);

it("leaves a heal under way alone when a first-hour stand is refused", async () => {
    const { scene, character } = await openAsCreator();
    await run(scene, "State: ready for night 2");
    scene.step(1);
    writeLocalStart(scene.world);
    scene.step(1);
    startHeal(scene, character, HealItem.Bandage);
    scene.step(0.5);
    expect(readHealInUse(character)).toBe(HealItem.Bandage);
    await expect(
        Promise.resolve(run(scene, "State: ready for night 2")),
    ).rejects.toThrow();
    expect(readHealInUse(character)).toBe(HealItem.Bandage);
}, 90_000);
