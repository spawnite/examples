// @vitest-environment node
import { BoostStep } from "../../src/night/boost";
import { describe, expect, it, onTestFinished } from "vitest";
import { engineActions } from "@spawnite/engine";
import {
    addOrSetTrait,
    addTrait,
    readPlayerId,
    readTrait,
    readUnixSeconds,
    requireAuthority,
    setOwner,
    destroy,
    setTrait,
    spawn,
    teleport,
    TransformTrait,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import { runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import { PieceTrait } from "@spawnite/engine/building";
import {
    addInventory,
    addItem,
    HotbarTrait,
    inventory,
    readItem,
    removeItem,
} from "@spawnite/engine/inventory";
import { addToPurse, readPurse } from "../../src/gathering/purse";
import { benchCosts, Material, Tool } from "../../src/gathering/resources";
import { CraftQueueTrait } from "../../src/lantern/craftQueue";
import { readRiseCost } from "../../src/lantern/ladder";
import { roundRecipe, ToolItem } from "../../src/gathering/kinds";
import { BenchItem } from "../../src/lantern/bench";
import { CampChestOffersTrait } from "../../src/landmarks/chest";
import { RoundKind } from "../../src/weapons/arms";
import { arms } from "../../src/weapons/arms.plugin";
import { readRoundGainLine } from "../../src/weapons/slotRounds";
import { GroupViewTrait } from "../../src/group/view";
import { ToolCarryAction, ToolCarryTrait } from "../../src/woodsman/toolCarry";
import { findStash, StashTrait } from "../../src/gathering/stash";
import {
    findPlayerGroup,
    GroupTrait,
    setGroupRecord,
} from "../../src/group/group";
import { readItemIcon } from "../../src/items/icons";
import { listSections } from "../../src/hud/trackerGroup";
import { palette } from "../../src/home/palette";
import { Facing, HomePiece, readPieceLevel } from "../../src/home/pieces";
import { takePiece } from "../../src/home/toolStore";
import {
    KilnIronTrait,
    KilnRecordTrait,
    KilnTrait,
} from "../../src/home/traits";
import { findGroupHome, LanternTrait } from "../../src/lantern/lantern";
import { Spark } from "../../src/lantern/sparks";

import { SiegeStage, SiegeTrait } from "../../src/night/siege";
import { LanternDepositTrait } from "../../src/night/setup";
import { night as nightPlugin } from "../../src/night/night.plugin";
import { NightDifficulty } from "../../src/night/difficulty";
import { cycleSeconds } from "../../src/night/clock";
import { readNextNightLine } from "../../src/night/nextNight";
import {
    bandOneFort,
    deepBurntCamps,
    isGuardianSite,
    LandmarkSitesTrait,
    landmarkSites,
    laterForts,
} from "../../src/landmarks/sites";
import { Band } from "../../src/gathering/bands";
import { buildObjectiveParts } from "../../src/hud/objectiveParts";
import {
    findCurrentStep,
    readLeadRecipe,
    readStarterObjectives,
} from "../../src/hud/starterChain";
import { StepPlace } from "../../src/hud/stepPlace";
import { hotbarSlotActions } from "../../src/gathering/hotbarKeys";
import { WeaponId } from "../../src/weapons/arms";
import { groups } from "../../src/group/groups.plugin";
import { lanterns } from "../../src/lantern/lanterns.plugin";
import { packHome, PackTrigger } from "../../src/lantern/pack";
import { spawnTestGroup, spawnTestLantern } from "../group/fixtures";
import { LanternPieceTrait } from "../../src/lantern/save";
import { spawnCoveredTable } from "../lantern/coveredTable";
import { joinKeeper } from "../join";
import { openNight } from "../night/scene";
import { Vector3 } from "three";
import { homes } from "../../src/home/home.plugin";

//  The first hour's cards, read from what the world holds: the home, the
//  bag, the pieces, the group's level and sparks, and the stash.

const timeout = 30_000;

/** The plain wood's and the bandages' steps, by the items' own names. */
const woodLabel = `Gather ${readItem(Material.Wood).displayName}`;
const bandagesLabel = `Make 2 ${readItem(BenchItem.Bandage).displayName}s`;

async function joinNewcomer() {
    const night = await openNight({ second: 300, lanterns: [[80, 80]] });
    const { player, character } = joinKeeper(night.world, { name: "ada" });
    const authority = requireAuthority(night.world);
    night.step(1 / 60);
    return {
        night,
        player,
        character,
        playerId: readPlayerId(player),
        authority,
    };
}

type Scene = Awaited<ReturnType<typeof joinNewcomer>>;

/** Steps `scene` past the room's next write of each member's bill. */
function stepBills(scene: Scene) {
    for (let each = 0; each < 20; each++) scene.night.step(1 / 60);
}

/** Each step's key and whether it is done, objective by objective. */
function readDone(objectives: ReturnType<typeof readStarterObjectives>) {
    return objectives?.map(({ key, steps }) => [
        key,
        steps.map((step) => [step.key, step.isComplete]),
    ]);
}

/** The objective of `key`, or a throw. */
function readCard(scene: Scene, key: string) {
    const card = readStarterObjectives(scene.night.world)?.find(
        (each) => each.key === key,
    );
    if (!card) throw new Error(`No card ${key}.`);
    return card;
}

/** The keys of the card `key`'s steps, in order. */
function readKeys(scene: Scene, key: string) {
    return readCard(scene, key).steps.map((each) => each.key);
}

/** The step `step` of the card `key`, or a throw. */
function readStep(scene: Scene, key: string, step: string) {
    const found = readCard(scene, key).steps.find((each) => each.key === step);
    if (!found) throw new Error(`No step ${step} on ${key}.`);
    return found;
}

/** The level 3 card's material steps and its night, in order. */
const levelThreeStake = [Material.Wood, "ember", "bell"];

/** The steps of the card `key` whose keys `keys` name, in their order. */
function readSteps(scene: Scene, key: string, keys: readonly string[]) {
    return keys.map((each) => readStep(scene, key, each));
}

/** The key of the first card not done and of its first step not done, as
 *  the tracker leads with them. */
function readLeading(scene: Scene) {
    for (const card of readStarterObjectives(scene.night.world) ?? []) {
        const step = card.steps.find((each) => !each.isComplete);
        if (step) return [card.key, step.key];
    }
    return null;
}

/** Lays a piece of `kind` placed by `placedBy`. */
function layPiece(
    authority: ReturnType<typeof requireAuthority>,
    kind: HomePiece,
    placedBy: string,
) {
    spawn(authority, {
        traits: [
            PieceTrait({
                piece: kind,
                x: 0,
                y: 0,
                z: 0,
                quarterTurns: 0,
                variant: "",
                placedBy,
                isStored: false,
                storedBy: "",
            }),
        ],
    });
}

/** Lays a crafting table of the player's home under a floor of it, as a
 *  player builds one: the first shelter done. */
function layCoveredTable(scene: Scene) {
    const group = findPlayerGroup(scene.night.world, scene.playerId);
    const home = group && findGroupHome(scene.night.world, group);
    if (!home) throw new Error("The player has no home.");
    spawnCoveredTable(scene.night.world, home, { placedBy: scene.playerId });
}

/** The group of `home`, or a throw. */
function readGroup(home: Entity) {
    const group = home.get(LanternTrait)?.group;
    if (!group) throw new Error("The home has no group.");
    return group;
}

/** The order of every card and its steps for a newcomer at level 1. */
const newcomerOrder = [
    [
        "first-night",
        [
            ["plant", false],
            [Material.Wood, false],
            ["bandage", false],
            ["bell", false],
            ["dawn", false],
        ],
    ],
    [
        "level-3",
        [
            ["build-wood", false],
            [HomePiece.Chest, false],
            [HomePiece.Kiln, false],
            [Material.Charcoal, false],
            ["shelter", false],
            ["table", false],
            ["rounds", false],
            ["camp", false],
            ["camp-chest", false],
            [Material.Wood, false],
            ["ember", false],
            ["bell", false],
        ],
    ],
    [
        "rifle",
        [
            ["ember", false],
            ["make", false],
        ],
    ],
    [
        "level-4",
        [
            ["spark", false],
            ["ember", false],
            ["sulfur", false],
            ["bell", false],
        ],
    ],
    [
        "level-5",
        [
            ["ember", false],
            ["blackwood", false],
            ["bell", false],
        ],
    ],
    [
        "level-6",
        [
            ["ember", false],
            ["blackwood", false],
            ["iron", false],
            ["bell", false],
        ],
    ],
    ["pine-stash", [["open", false]]],
];

describe("the first hour's cards", () => {
    it(
        `stand in the final design's order on the ward night, the lens not yet among them`,
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            const objectives = readStarterObjectives(scene.night.world);
            expect(readDone(objectives)).toEqual(newcomerOrder);
            expect(readLeading(scene)).toEqual(["first-night", "plant"]);
        },
    );

    it(
        "lead with a tree once the home stands, then two bandages at the lantern, and the bell only after them",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                hasRung: false,
            });
            scene.night.step(1 / 60);
            expect(readLeading(scene)).toEqual(["first-night", Material.Wood]);
            expect(readStep(scene, "first-night", Material.Wood)).toMatchObject(
                {
                    label: woodLabel,
                    line: {
                        before: "Press ",
                        after: " for your axe, then chop a tree.",
                    },
                    place: StepPlace.Wood,
                    progress: { count: 0, target: 24 },
                    //  The kit's axe, on the hotbar's fourth slot.
                    input: inventory.actions.slot3,
                },
            );
            //  The axe in hand, no key: its slot's would put it away. The
            //  step names the click, which nothing on the tree does.
            if (!scene.character.has(ToolCarryTrait))
                addTrait(scene.authority, scene.character, ToolCarryTrait);
            setTrait(scene.authority, scene.character, ToolCarryTrait, {
                tool: Tool.Axe,
                action: ToolCarryAction.Carry,
                play: 0,
            });
            const swinging = readStep(scene, "first-night", Material.Wood);
            expect(swinging.input).toBeUndefined();
            expect(swinging.line).toEqual({
                before: "Press ",
                mouse: "LMB",
                then: " to chop a tree.",
                touch: {
                    before: "Tap ",
                    input: arms.actions.fire,
                    after: " to chop a tree.",
                },
            });
            setTrait(scene.authority, scene.character, ToolCarryTrait, {
                tool: Tool.Axe,
                action: ToolCarryAction.Unequip,
                play: 0,
            });
            expect(readStep(scene, "first-night", Material.Wood).input).toBe(
                inventory.actions.slot3,
            );

            addItem(scene.authority, scene.character, {
                item: Material.Wood,
                count: 24,
            });
            scene.night.step(1 / 60);
            expect(readLeading(scene)).toEqual(["first-night", "bandage"]);
            expect(readStep(scene, "first-night", "bandage")).toMatchObject({
                label: bandagesLabel,
                line: {
                    before: "Press ",
                    after: " and craft them. They heal you in the night.",
                },
                input: inventory.actions.toggleInventory,
                benchHint: bandagesLabel,
                benchItem: BenchItem.Bandage,
                progress: { count: 0, target: 2 },
            });
            //  A bandage is made anywhere, so the compass points nowhere.
            expect(readStep(scene, "first-night", "bandage").place).toBe(
                undefined,
            );
            expect(findCurrentStep(scene.night.world)?.benchHint).toBe(
                bandagesLabel,
            );
            //  The crafting list opens on the bandage, the step's recipe.
            expect(readLeadRecipe(scene.night.world)).toBe(BenchItem.Bandage);

            //  A bandage made of 12 of the wood: the tree stays done.
            removeItem(scene.authority, scene.character, {
                item: Material.Wood,
                count: 12,
            });
            addItem(scene.authority, scene.character, {
                item: BenchItem.Bandage,
                count: 1,
            });
            scene.night.step(1 / 60);
            expect(
                readStep(scene, "first-night", Material.Wood).isComplete,
            ).toBe(true);
            expect(readStep(scene, "first-night", "bandage").progress).toEqual({
                count: 1,
                target: 2,
            });

            addItem(scene.authority, scene.character, {
                item: BenchItem.Bandage,
                count: 1,
            });
            removeItem(scene.authority, scene.character, {
                item: Material.Wood,
                count: 12,
            });
            scene.night.step(1 / 60);
            expect(readLeading(scene)).toEqual(["first-night", "bell"]);
            expect(readStep(scene, "first-night", "bell")).toMatchObject({
                label: "Call the Long Night",
                line: {
                    before: "Open your lantern ",
                    after: " and hold Start.",
                },
                input: engineActions.interact,
                place: StepPlace.Home,
            });
            //  The card's sections: the plant, the night's makings, the
            //  start, and the night its own display carries.
            expect(
                readCard(scene, "first-night").sections?.map(
                    ({ title, steps, isNight }) => [title, steps, !!isNight],
                ),
            ).toEqual([
                ["Plant your home lantern", ["plant"], false],
                [
                    "Get ready for the night",
                    [Material.Wood, BenchItem.Bandage],
                    false,
                ],
                ["Call the Long Night", ["bell"], false],
                ["Hold the Long Night", ["dawn"], true],
            ]);
        },
    );

    it(
        "draw each card's steps in its sections once each, in order",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            const expectCovered = (label: string) => {
                for (const card of readStarterObjectives(scene.night.world) ??
                    [])
                    expect(
                        listSections(card).flatMap(({ steps }) => steps),
                        `${label}: ${card.key}`,
                    ).toEqual(card.steps.map(({ key }) => key));
            };
            expectCovered("new");
            //  The cards the tracker builds, the pick's step among them:
            //  levels 4 and 6 with the start kit's pick and with none.
            const home = spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 3,
            });
            for (const level of [3, 5] as const) {
                setGroupRecord(scene.authority, readGroup(home), { level });
                scene.night.step(1 / 60);
                expectCovered(`level ${level}, a pick`);
                removeItem(scene.authority, scene.character, {
                    item: Tool.Pick,
                    count: 1,
                });
                scene.night.step(1 / 60);
                expectCovered(`level ${level}, no pick`);
                addItem(scene.authority, scene.character, {
                    item: Tool.Pick,
                    count: 1,
                });
            }
        },
    );

    it(
        "read a first bell's own dusk as rung, though it marks no night of the world's",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            const home = spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
            });
            spawn(scene.authority, {
                traits: [
                    SiegeTrait({
                        lantern: home,
                        level: 2,
                        stage: SiegeStage.Wave,
                    }),
                ],
            });
            scene.night.step(1 / 60);
            expect(readGroup(home).get(GroupTrait)?.bellNight).toBe(-1);
            expect(readLeading(scene)).toEqual(["first-night", "dawn"]);
        },
    );

    it(
        "lead with the bell again on a lost first night, and on a group that rang once with an empty bag",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            const home = spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                hasRung: false,
            });
            const lost = spawn(scene.authority, {
                traits: [
                    SiegeTrait({
                        lantern: home,
                        level: 2,
                        stage: SiegeStage.Lost,
                    }),
                ],
            });
            setGroupRecord(scene.authority, readGroup(home), {
                hasRung: true,
            });
            scene.night.step(1 / 60);
            expect(readLeading(scene)).toEqual(["first-night", "bell"]);
            expect(readStep(scene, "first-night", "bell")).toMatchObject({
                label: "Call the Long Night again",
                line: {
                    before: "Open your lantern ",
                    after: " and hold Start again.",
                },
                input: engineActions.interact,
            });
            expect(
                readCard(scene, "first-night").sections?.find(
                    ({ key }) => key === "start",
                )?.title,
            ).toBe("Call the Long Night again");
            expect(readStep(scene, "first-night", "dawn").label).toBe(
                "Hold the Long Night",
            );

            //  The lost night gone and the bandages spent, the bell still
            //  leads: no step locks it after the first ring.
            destroy(scene.authority, lost);
            scene.night.step(1 / 60);
            expect(readLeading(scene)).toEqual(["first-night", "bell"]);
        },
    );

    it(
        "mark the steps before the bell done while its night stands, as the play check reads it",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            const home = spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
            });
            spawn(scene.authority, {
                traits: [
                    SiegeTrait({
                        lantern: home,
                        level: 2,
                        stage: SiegeStage.Ready,
                    }),
                ],
            });
            scene.night.step(1 / 60);
            expect(readDone([readCard(scene, "first-night")])).toEqual([
                [
                    "first-night",
                    [
                        ["plant", true],
                        [Material.Wood, true],
                        ["bandage", true],
                        ["bell", true],
                        ["dawn", false],
                    ],
                ],
            ]);
            //  The night the bell called is this one: the step keeps its
            //  first words while it stands, though the group has rung.
            expect(readStep(scene, "first-night", "bell").label).toBe(
                "Call the Long Night",
            );
        },
    );

    it(
        "open the level 3 card with its two parts, a chest and the kiln for their 64 wood, each showing the next press, the spent cost kept",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 2,
            });
            addItem(scene.authority, scene.character, {
                item: Material.Wood,
                count: 24,
            });
            scene.night.step(1 / 60);
            let card = readCard(scene, "level-3");
            expect(
                card.parts?.map(({ title, line }) => ({ title, line })),
            ).toEqual([
                { title: "A roof of your own", line: undefined },
                { title: "The burnt camp", line: undefined },
            ]);
            //  The card's sections in the order a player meets them.
            expect(
                listSections(card).map(({ key, title, steps }) => [
                    key,
                    title,
                    steps,
                ]),
            ).toEqual([
                [
                    HomePiece.Chest,
                    "Build a chest",
                    ["build-wood", HomePiece.Chest],
                ],
                [HomePiece.Kiln, "Build a small kiln", [HomePiece.Kiln]],
                [Material.Charcoal, "Make charcoal", [Material.Charcoal]],
                ["shelter", "Build a shelter", ["shelter"]],
                ["table", "Place a crafting table under your roof", ["table"]],
                ["rounds", "Make charcoal rounds", ["rounds"]],
                ["camp", "Clear the burnt camp in the Deep", ["camp"]],
                ["camp-chest", "Open its chest", ["camp-chest"]],
                ["ready", "Get ready for level 3", [Material.Wood, "ember"]],
                ["bell", "Call the Long Night", ["bell"]],
            ]);
            const build = () => readCard(scene, "level-3").steps.slice(0, 3);
            //  No pick step and no ore: nothing the card builds takes either.
            expect(build().map((step) => step.progress)).toEqual([
                { count: 24, target: 64 },
                undefined,
                undefined,
            ]);
            expect(build()[0]).toMatchObject({
                isLead: true,
                place: StepPlace.Wood,
                input: inventory.actions.slot3,
                line: {
                    before: "Press ",
                    after: " for your axe, then chop trees. A chest and a small kiln take 64 wood.",
                },
            });
            expect(build()[1].input).toBe(inventory.actions.slot5);
            //  The chest and kiln name only the next press.
            expect(
                build()
                    .slice(1)
                    .map(({ line, tip, guidedPiece }) => ({
                        line,
                        tip: tip?.line.before,
                        guidedPiece,
                    })),
            ).toEqual([
                {
                    line: {
                        before: "Press ",
                        after: " to take your hammer.",
                        touch: {
                            before: "Tap ",
                            input: homes.actions.hammer,
                            after: " to take your hammer.",
                        },
                    },
                    tip: undefined,
                    guidedPiece: HomePiece.Chest,
                },
                {
                    line: {
                        before: "Press ",
                        after: " to take your hammer.",
                        touch: {
                            before: "Tap ",
                            input: homes.actions.hammer,
                            after: " to take your hammer.",
                        },
                    },
                    tip: undefined,
                    guidedPiece: HomePiece.Kiln,
                },
            ]);
            //  The hammer in hand: its key would put it away, so the step
            //  names none, and names it again once the hand is empty.
            const selectSlot = (hotbarSlot: number) => {
                writeCommand(scene.authority, scene.player, {
                    command: inventory.commands.select,
                    payload: { hotbarSlot },
                    entity: scene.character,
                });
                scene.night.step(1 / 60);
                return build()[1];
            };
            const drawn = selectSlot(4);
            expect(readTrait(scene.character, HotbarTrait)).toEqual({
                selectedHotbarSlot: 4,
            });
            expect(drawn.input).toBeUndefined();
            expect(drawn.line).toEqual({
                before: "Hold ",
                mouse: "RMB",
                then: " and pick the chest on Stations.",
                touch: {
                    before: "Tap ",
                    input: homes.actions.pieces,
                    after: " and pick the chest on Stations.",
                },
            });
            //  Picked on the wheel, the line says where to place it.
            onTestFinished(() => takePiece(palette[0]));
            takePiece(HomePiece.Chest);
            scene.night.step(1 / 60);
            expect(build()[1].line).toEqual({
                before: "Aim at the ground in your lantern's light and click ",
                mouse: "LMB",
                then: ".",
                touch: {
                    before: "Aim at the ground in your lantern's light and tap ",
                    input: homes.actions.place,
                    after: ".",
                },
            });
            //  Away from home, where no chest can stand, nothing is lit.
            const homeAt = scene.character
                .get(TransformTrait)!
                .position.clone();
            teleport(scene.authority, scene.character, {
                position: new Vector3(homeAt.x + 400, homeAt.y, homeAt.z),
                keepVelocity: false,
            });
            scene.night.step(1 / 60);
            expect(build()[1].guidedPiece).toBeUndefined();
            teleport(scene.authority, scene.character, {
                position: homeAt,
                keepVelocity: false,
            });
            scene.night.step(1 / 60);
            expect(build()[1].guidedPiece).toBe(HomePiece.Chest);
            expect(selectSlot(2).input).toBe(inventory.actions.slot5);
            expect(selectSlot(-1).input).toBe(inventory.actions.slot5);
            expect(readLeading(scene)).toEqual(["level-3", "build-wood"]);

            //  The chest took the 24, and another player's kiln is not this
            //  group's.
            removeItem(scene.authority, scene.character, {
                item: Material.Wood,
                count: 24,
            });
            layPiece(scene.authority, HomePiece.Chest, scene.playerId);
            layPiece(scene.authority, HomePiece.Kiln, "someone-else");
            scene.night.step(1 / 60);
            card = readCard(scene, "level-3");
            //  Once the chest stands, the canonical step order follows the
            //  parts' sections: chest (done), then build-wood leading the kiln.
            expect(build().map((step) => step.key)).toEqual([
                HomePiece.Chest,
                "build-wood",
                HomePiece.Kiln,
            ]);
            expect(
                readStep(scene, "level-3", "build-wood").progress?.count,
            ).toBe(24);
            expect(build().map((step) => step.isComplete)).toEqual([
                true,
                false,
                false,
            ]);
            //  The wood now leads the kiln's section, the piece not built.
            expect(
                listSections(card)
                    .slice(0, 2)
                    .map(({ steps }) => steps),
            ).toEqual([[HomePiece.Chest], ["build-wood", HomePiece.Kiln]]);
        },
    );

    it(
        "ask for 4 charcoal and 24 charcoal rounds after the kiln, counting the bag's and what the rounds took, and hold both while the rounds are fired",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 2,
                position: [0, 0, 0],
            });
            layPiece(scene.authority, HomePiece.Chest, scene.playerId);
            layPiece(scene.authority, HomePiece.Kiln, scene.playerId);
            layCoveredTable(scene);
            scene.night.step(1 / 60);
            expect(readLeading(scene)).toEqual(["level-3", Material.Charcoal]);
            expect(readStep(scene, "level-3", Material.Charcoal)).toMatchObject(
                {
                    label: "Make charcoal",
                    line: {
                        before: "Open your kiln ",
                        after: ", put in 16 wood and take the charcoal.",
                    },
                    input: engineActions.interact,
                    place: StepPlace.Home,
                    progress: { count: 0, target: 4 },
                },
            );
            //  The first win's sulfur: the rounds name the bench's key.
            addItem(scene.authority, scene.character, {
                item: Material.Charcoal,
                count: 4,
            });
            addItem(scene.authority, scene.character, {
                item: Material.Sulfur,
                count: 32,
            });
            scene.night.step(1 / 60);
            expect(readLeading(scene)).toEqual(["level-3", "rounds"]);
            expect(readStep(scene, "level-3", "rounds")).toMatchObject({
                label: "Make charcoal rounds",
                line: {
                    before: "At your crafting table, press ",
                    after: " to craft. Deals 50% more damage to the Ashen than plain rounds.",
                },
                input: engineActions.interact,
                benchItem: BenchItem.RevolverCharcoalRounds,
                progress: { count: 0, target: 24 },
            });
            expect(readLeadRecipe(scene.night.world)).toBe(
                BenchItem.RevolverCharcoalRounds,
            );
            //  Two batches made: the charcoal they took still counts.
            removeItem(scene.authority, scene.character, {
                item: Material.Charcoal,
                count: 2,
            });
            addItem(scene.authority, scene.character, {
                item: BenchItem.RevolverCharcoalRounds,
                count: 12,
            });
            scene.night.step(1 / 60);
            expect(
                readStep(scene, "level-3", Material.Charcoal).isComplete,
            ).toBe(true);
            expect(readStep(scene, "level-3", "rounds").progress).toEqual({
                count: 12,
                target: 24,
            });
            addItem(scene.authority, scene.character, {
                item: BenchItem.RevolverCharcoalRounds,
                count: 12,
            });
            scene.night.step(1 / 60);
            expect(readLeading(scene)).toEqual(["level-3", "camp"]);
            //  Fired at the camp, the rounds stay made.
            removeItem(scene.authority, scene.character, {
                item: BenchItem.RevolverCharcoalRounds,
                count: 24,
            });
            scene.night.step(1 / 60);
            expect(readLeading(scene)).toEqual(["level-3", "camp"]);
        },
    );

    it(
        "count the charcoal in the bag and not a kiln's, which a page cannot read shut, and guide the rounds home or to the vein",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 2,
                position: [0, 0, 0],
            });
            layPiece(scene.authority, HomePiece.Chest, scene.playerId);
            const kiln = spawn(scene.authority, {
                traits: [
                    PieceTrait({
                        piece: HomePiece.Kiln,
                        x: 0,
                        y: 0,
                        z: 0,
                        quarterTurns: 0,
                        variant: "",
                        placedBy: scene.playerId,
                        isStored: false,
                        storedBy: "",
                    }),
                    KilnTrait,
                    KilnRecordTrait({
                        stacks: [{ item: Material.Charcoal, count: 3 }],
                        queue: [],
                        startedAtSeconds: 0,
                        laneOffsetsSeconds: [],
                        heldAtSeconds: 0,
                    }),
                ],
            });
            scene.night.step(1 / 60);
            //  The room's record of the kiln reaches no page: the step asks
            //  the player to take the charcoal, and counts the bag.
            expect(readStep(scene, "level-3", Material.Charcoal)).toMatchObject(
                {
                    line: {
                        before: "Open your kiln ",
                        after: ", put in 16 wood and take the charcoal.",
                    },
                    progress: { count: 0, target: 4 },
                },
            );
            destroy(scene.authority, kiln);
            layPiece(scene.authority, HomePiece.Kiln, scene.playerId);
            layCoveredTable(scene);
            addItem(scene.authority, scene.character, {
                item: Material.Charcoal,
                count: 4,
            });
            scene.night.step(1 / 60);
            const rounds = readStep(scene, "level-3", "rounds");
            //  The nearest burnt camp's vein, with its guide (`StepTracker`
            //  appends the live distance from `at`).
            expect(rounds.line?.before).toBe(
                `Mine sulfur at the burnt camp's vein first. Deals ${readRoundGainLine(RoundKind.Charcoal)}.`,
            );
            expect(rounds.line?.after).toBeUndefined();
            expect(rounds.input).toBeUndefined();
            expect(rounds.place).toBe(StepPlace.Camp);
            //  One short of a batch's sulfur still sends the player to the
            //  vein; a batch's worth sends them to craft.
            addItem(scene.authority, scene.character, {
                item: Material.Sulfur,
                count: roundRecipe.cost[Material.Sulfur] - 1,
            });
            scene.night.step(1 / 60);
            expect(readStep(scene, "level-3", "rounds").place).toBe(
                StepPlace.Camp,
            );
            addItem(scene.authority, scene.character, {
                item: Material.Sulfur,
                count: 1,
            });
            scene.night.step(1 / 60);
            expect(readStep(scene, "level-3", "rounds")).toMatchObject({
                line: {
                    before: "At your crafting table, press ",
                    after: " to craft. Deals 50% more damage to the Ashen than plain rounds.",
                },
                place: StepPlace.Home,
            });
        },
    );

    it(
        "show no step done at 0 of 0 on any card, at any level, with an empty bag",
        { timeout },
        async () => {
            for (const level of [1, 2, 3, 4, 5, 6, 7] as const) {
                const scene = await joinNewcomer();
                spawnTestLantern(scene.night.world, {
                    leader: scene.playerId,
                    level,
                });
                scene.night.step(1 / 60);
                const steps = (
                    readStarterObjectives(scene.night.world) ?? []
                ).flatMap((card) =>
                    card.steps.map((step) => ({ card: card.key, ...step })),
                );
                expect(
                    steps.filter((step) => step.progress?.target === 0),
                ).toEqual([]);
            }
        },
    );

    it(
        "lead a lost first night at level 1 with the bell again, never a piece the level refuses",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 1,
                hasRung: true,
            });
            //  Wood for every piece of the first build in the bag.
            addItem(scene.authority, scene.character, {
                item: Material.Wood,
                count: 40,
            });
            scene.night.step(1 / 60);
            expect(readLeading(scene)).toEqual(["first-night", "bell"]);
            expect(readStep(scene, "first-night", "bell").label).toBe(
                "Call the Long Night again",
            );
            //  The first build's kiln opens at level 2, the card's own.
            expect(readPieceLevel(HomePiece.Kiln, Facing.Wood)).toBe(2);
        },
    );

    it(
        "keep the first build done once its pieces leave the page's interest, reopen it where they go in range, and remember it per world",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 2,
                position: [0, 0, 0],
            });
            const pieces = [HomePiece.Chest, HomePiece.Kiln].map((kind) =>
                spawn(scene.authority, {
                    traits: [
                        PieceTrait({
                            piece: kind,
                            x: 0,
                            y: 0,
                            z: 0,
                            quarterTurns: 0,
                            variant: "",
                            placedBy: scene.playerId,
                            isStored: false,
                            storedBy: "",
                        }),
                    ],
                }),
            );
            const standAt = (x: number) => {
                teleport(scene.authority, scene.character, {
                    position: new Vector3(x, 0, 0),
                    keepVelocity: false,
                });
                scene.night.step(1 / 60);
            };
            const isDone = () =>
                readCard(scene, "level-3")
                    .steps.slice(0, 3)
                    .every((step) => step.isComplete);
            standAt(2);
            expect(isDone()).toBe(true);

            //  Out at the camp, the pieces leave the page.
            standAt(400);
            for (const piece of pieces) destroy(scene.authority, piece);
            scene.night.step(1 / 60);
            expect(isDone()).toBe(true);
            expect(readLeading(scene)).toEqual(["level-3", Material.Charcoal]);

            //  Back in range, gone for real: the card reopens.
            standAt(2);
            expect(isDone()).toBe(false);

            //  Another world's page remembers nothing of this one.
            const other = await joinNewcomer();
            spawnTestLantern(other.night.world, {
                leader: other.playerId,
                level: 2,
                position: [0, 0, 0],
            });
            teleport(other.authority, other.character, {
                position: new Vector3(400, 0, 0),
                keepVelocity: false,
            });
            other.night.step(1 / 60);
            expect(
                readCard(other, "level-3")
                    .steps.slice(0, 3)
                    .some((step) => step.isComplete),
            ).toBe(false);
        },
    );

    it(
        "keep a partial first build's pieces and their spent cost away from home",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 2,
                position: [0, 0, 0],
            });
            addItem(scene.authority, scene.character, {
                item: Material.Wood,
                count: 40,
            });
            const pieces = [HomePiece.Chest].map((kind) =>
                spawn(scene.authority, {
                    traits: [
                        PieceTrait({
                            piece: kind,
                            x: 0,
                            y: 0,
                            z: 0,
                            quarterTurns: 0,
                            variant: "",
                            placedBy: scene.playerId,
                            isStored: false,
                            storedBy: "",
                        }),
                    ],
                }),
            );
            const standAt = (x: number) => {
                teleport(scene.authority, scene.character, {
                    position: new Vector3(x, 0, 0),
                    keepVelocity: false,
                });
                scene.night.step(1 / 60);
            };
            //  The page reads the tracker near home, as it does each frame.
            standAt(2);
            expect(readStep(scene, "level-3", "build-wood").progress).toEqual({
                count: 64,
                target: 64,
            });
            standAt(400);
            for (const piece of pieces) destroy(scene.authority, piece);
            scene.night.step(1 / 60);
            //  The chest's 24 still count toward the 64.
            expect(readStep(scene, "level-3", "build-wood").progress).toEqual({
                count: 64,
                target: 64,
            });
            expect(readLeading(scene)).toEqual(["level-3", HomePiece.Kiln]);
        },
    );

    it(
        "send the player to band 1's camp nearest the home with its distance, cleared once its chest's embers are carried, and the first win's pay no camp",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            //  On the test's 100 m meadow, nearer this camp than any other.
            const camp = deepBurntCamps.find(({ id }) => id === "camp-1-8");
            if (!camp) throw new Error("No camp.");
            const home = { x: camp.middle.x * 0.07, z: camp.middle.z * 0.07 };
            spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 2,
                position: [home.x, 0, home.z],
            });
            teleport(scene.authority, scene.character, {
                position: new Vector3(home.x, 0, home.z),
                keepVelocity: false,
            });
            scene.night.step(1 / 60);
            //  It names no camp, since every camp shares one name: its step
            //  points at the nearest, and `StepTracker` renders the live
            //  distance from `at` once without duplicating it in `line.after`.
            expect(readStep(scene, "level-3", "camp")).toMatchObject({
                label: "Clear the burnt camp in the Deep",
                line: {
                    before: "Beat its guards.",
                },
                place: StepPlace.Camp,
                at: camp.middle,
                isComplete: false,
            });
            expect(
                readStep(scene, "level-3", "camp").line?.after,
            ).toBeUndefined();
            //  With no sulfur for the rounds, their step guides to the
            //  camp's vein too.
            expect(readStep(scene, "level-3", "rounds")).toMatchObject({
                line: {
                    before: `Mine sulfur at the burnt camp's vein first. Deals ${readRoundGainLine(RoundKind.Charcoal)}.`,
                },
                place: StepPlace.Camp,
                at: camp.middle,
            });
            expect(
                readStep(scene, "level-3", "rounds").line?.after,
            ).toBeUndefined();

            //  The first night's pot goes to the bank and is no camp.
            addToPurse(scene.authority, scene.player, 36);
            scene.night.step(1);
            const isDone = () => readStep(scene, "level-3", "camp").isComplete;
            expect(isDone()).toBe(false);
            //  A coal from elsewhere counts for the one ember it is, carried
            //  home, where nothing banks by itself.
            const carry = (count: number) =>
                addItem(scene.authority, scene.character, {
                    item: Material.Ember,
                    count,
                });
            carry(1);
            teleport(scene.authority, scene.character, {
                position: { x: home.x, y: 0, z: home.z + 2 },
            });
            scene.night.step(1);
            expect(readPurse(scene.player)).toBe(36);
            expect(isDone()).toBe(false);
            //  The chest's 8, carried: cleared, and the materials' embers
            //  read the camp's pay toward the level.
            carry(7);
            scene.night.step(1);
            expect(isDone()).toBe(true);
            expect(readStep(scene, "level-3", "ember").progress).toEqual({
                count: 40,
                target: 40,
            });
            //  Clearing the camp marks the charcoal and the rounds done.
            expect(
                readSteps(scene, "level-3", [Material.Charcoal, "rounds"]).map(
                    (step) => step.isComplete,
                ),
            ).toEqual([true, true]);
            //  The camp's embers spent before they bank leave it cleared.
            removeItem(scene.authority, scene.character, {
                item: Material.Ember,
                count: 8,
            });
            scene.night.step(1);
            expect(isDone()).toBe(true);
        },
    );

    it(
        "say why the level takes its materials, and ask for the night to level 3 whatever the day's holds",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            const home = spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 2,
            });
            scene.night.step(1 / 60);
            expect(
                readSteps(scene, "level-3", [Material.Wood, "ember"]).map(
                    (step) => step.line,
                ),
            ).toEqual([
                {
                    before: "Press ",
                    after: " for your axe, then chop. Level 3 takes 80 wood.",
                },
                {
                    before: "Clear another camp, or hunt Ashen in the burnt woods. Level 3 takes 40 embers.",
                },
            ]);
            //  The first night held 10 minutes ago: the night to level 3
            //  waits for no hold.
            setGroupRecord(scene.authority, readGroup(home), {
                riseHeldAtSeconds: readUnixSeconds(scene.night.world) - 600,
            });
            scene.night.step(1 / 60);
            const bell = readStep(scene, "level-3", "bell");
            expect(bell.label).toBe("Call the Long Night");
            expect(bell.input).toBe(engineActions.interact);
        },
    );

    it(
        "ask for the rifle's craft at the crafting table, and read it made from any long gun in the bag",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 3,
            });
            scene.night.step(1 / 60);
            let card = readCard(scene, "rifle");
            expect(card.steps.at(-1)).toMatchObject({
                label: "Make the rifle",
                line: {
                    before: "At your crafting table, press ",
                    after: " to craft.",
                },
            });
            expect(card.steps.map((step) => step.progress)).toEqual([
                { count: 0, target: 27 },
                undefined,
            ]);
            addItem(scene.authority, scene.character, {
                item: WeaponId.RifledSingleShot,
                count: 1,
            });
            scene.night.step(1 / 60);
            card = readCard(scene, "rifle");
            expect(card.steps.every((step) => step.isComplete)).toBe(true);
        },
    );

    it.for([
        { item: BenchItem.SingleShotRifle, count: 27, isComplete: true },
        { item: BenchItem.Bandage, count: 0, isComplete: false },
    ])(
        "keeps a cost step done while its own craft runs in the queue, and counts no other recipe's order: $item",
        { timeout },
        async ({ item, count, isComplete }) => {
            const scene = await joinNewcomer();
            spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 3,
            });
            //  The order took the rifle's inputs from the bag and the purse
            //  as it joined the queue, so neither holds them now. Spent on
            //  another recipe, they no longer pay the rifle.
            addOrSetTrait(scene.authority, scene.character, CraftQueueTrait, {
                orders: [
                    {
                        id: 1,
                        item,
                        count: 1,
                        made: 1,
                        cost: { ...benchCosts[BenchItem.SingleShotRifle] },
                        carried: 0,
                        traded: null,
                        slot: -1,
                        startedAtSeconds: readUnixSeconds(scene.night.world),
                    },
                ],
                nextId: 2,
                isWaiting: false,
            });
            scene.night.step(1 / 60);
            const card = readCard(scene, "rifle");
            expect(card.steps.map((step) => step.isComplete)).toEqual([
                isComplete,
                false,
            ]);
            expect(card.steps[0]?.progress).toEqual({ count, target: 27 });
        },
    );

    it(
        "counts no queued order toward a rise's cost, since Start cannot spend it",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 3,
            });
            //  Level 4's whole stake sits reserved in a queued rifle.
            const stake = readRiseCost(4);
            addOrSetTrait(scene.authority, scene.character, CraftQueueTrait, {
                orders: [
                    {
                        id: 1,
                        item: BenchItem.SingleShotRifle,
                        count: 1,
                        made: 1,
                        cost: { ...stake },
                        carried: 0,
                        traded: null,
                        slot: -1,
                        startedAtSeconds: readUnixSeconds(scene.night.world),
                    },
                ],
                nextId: 2,
                isWaiting: false,
            });
            scene.night.step(1 / 60);
            const materials = readCard(scene, "level-4").steps.filter(
                (step) => step.key in stake,
            );
            expect(materials.length).toBeGreaterThan(0);
            expect(
                materials.map((step) => [step.key, step.isComplete]),
            ).toEqual(materials.map((step) => [step.key, false]));
        },
    );

    it(
        "points the spark at the nearest band-1 fort and gives a general direction without one",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            const home = spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 3,
            });
            const nearEast = laterForts.find(({ id }) => id === "fort-1-1");
            if (!nearEast) throw new Error("The near east fort is missing.");
            scene.night.step(1 / 60);
            let spark = readCard(scene, "level-4").steps[0];
            expect(spark).toMatchObject({
                label: "Take a guardian's spark",
                line: {
                    before: "Beat the guardian at the near east fort.",
                },
                place: StepPlace.Fort,
                at: nearEast.middle,
                isComplete: false,
            });
            expect(readCard(scene, "level-6").steps[0].key).toBe("ember");

            // The lookout is closer from a home toward the south-east road.
            teleport(scene.authority, home, {
                position: { x: 0, y: 0, z: 48 },
            });
            scene.night.step(1 / 60);
            expect(readCard(scene, "level-4").steps[0]).toMatchObject({
                line: {
                    before: "Beat the guardian at the lookout.",
                },
                place: StepPlace.Fort,
                at: bandOneFort.middle,
            });

            //  A table with no band-1 fort names a guardian alone.
            const world = scene.night.world;
            const sites = landmarkSites.filter(
                (site) => !(isGuardianSite(site) && site.band === Band.First),
            );
            if (world.has(LandmarkSitesTrait))
                setTrait(scene.authority, world, LandmarkSitesTrait, {
                    sites,
                });
            else
                addTrait(scene.authority, world, LandmarkSitesTrait, {
                    sites,
                });
            scene.night.step(1 / 60);
            spark = readCard(scene, "level-4").steps[0];
            expect(spark).toMatchObject({
                line: {
                    before: "Beat the guardian at a fort in the burnt woods.",
                },
            });
            expect(spark.place).toBeUndefined();
        },
    );

    it(
        "ask for a pick at the lantern before the rise to 4's sulfur only while the bag holds none, as the start kit holds one",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 3,
            });
            scene.night.step(1 / 60);
            //  The start kit's pick: the sulfur leads, its key on 4.
            expect(readKeys(scene, "level-4")).not.toContain(Tool.Pick);
            expect(readStep(scene, "level-4", "sulfur")).toMatchObject({
                input: hotbarSlotActions[3],
                line: {
                    before: "In the burnt woods. Press ",
                    after: " for your pick, then mine.",
                },
            });

            //  A bag with no pick, saved before the kit held one or with
            //  its pick in the stash, is asked to make one.
            removeItem(scene.authority, scene.character, {
                item: Tool.Pick,
                count: 1,
            });
            scene.night.step(1 / 60);
            expect(readStep(scene, "level-4", "pick")).toMatchObject({
                label: "Make a pick",
                input: inventory.actions.toggleInventory,
                benchHint: "Make a pick",
                benchItem: BenchItem.Pick,
                place: StepPlace.Home,
                isComplete: false,
            });
            //  A refit is a pick too.
            addItem(scene.authority, scene.character, {
                item: ToolItem.BlackwoodPick,
                count: 1,
            });
            scene.night.step(1 / 60);
            expect(readKeys(scene, "level-4")).not.toContain(Tool.Pick);

            //  A stake already in the bag asks for no pick, so the bell
            //  leads.
            removeItem(scene.authority, scene.character, {
                item: ToolItem.BlackwoodPick,
                count: 1,
            });
            addItem(scene.authority, scene.character, {
                item: Material.Sulfur,
                count: 96,
            });
            scene.night.step(1 / 60);
            expect(
                readCard(scene, "level-4").steps.map((step) => step.key),
            ).not.toContain(Tool.Pick);
        },
    );

    it(
        "teach the pick and ore at the first card that spends iron, on the iron's own step, then the kiln that smelts it",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 5,
            });
            scene.night.step(1 / 60);
            //  No card before it asks for ore or iron.
            for (const card of readStarterObjectives(scene.night.world) ?? [])
                if (card.key !== "level-6")
                    expect(
                        card.steps.filter(({ key }) =>
                            (
                                [Material.Ore, Material.Iron] as string[]
                            ).includes(key),
                        ),
                    ).toEqual([]);
            //  The start kit's pick: no step to make one, and the ore its
            //  8 iron takes folds into the iron's step, which points at it.
            expect(readKeys(scene, "level-6")).not.toContain(Tool.Pick);
            expect(readKeys(scene, "level-6")).not.toContain(Material.Ore);
            expect(readStep(scene, "level-6", "iron")).toMatchObject({
                label: `Make ${readItem(Material.Iron).displayName}`,
                line: { before: "Press ", after: " for your pick, then mine." },
                place: StepPlace.Ore,
                progress: { count: 0, target: 8 },
                isComplete: false,
            });
            //  The ore in the bag, the iron's step points at the kiln.
            addItem(scene.authority, scene.character, {
                item: Material.Ore,
                count: 128,
            });
            scene.night.step(1 / 60);
            expect(readStep(scene, "level-6", "iron")).toMatchObject({
                line: {
                    before: `In your kiln, 16 ${readItem(Material.Ore).displayName} and 4 ${readItem(Material.Wood).displayName} each.`,
                },
                place: StepPlace.Home,
            });
        },
    );

    it(
        "count the ore in a kiln and the iron made of it, there and in the bag, toward the iron's ore, and nothing that went elsewhere",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 5,
            });
            const bag = (item: string, count: number) =>
                count > 0
                    ? addItem(scene.authority, scene.character, { item, count })
                    : removeItem(scene.authority, scene.character, {
                          item,
                          count: -count,
                      });
            scene.night.step(1 / 60);
            //  No step between, since the room writes the kilns' part over.
            //  The iron's step points at the ore while the 128 it takes,
            //  counted through the kiln, are short.
            const isOreShort = () =>
                readStep(scene, "level-6", "iron").place === StepPlace.Ore;
            bag(Material.Ore, 80);
            expect(isOreShort()).toBe(true);

            //  The kiln takes 3 batches, burns them, and the bag takes their
            //  iron, as the room tells the player's page.
            const setKilnIron = (count: number) =>
                addOrSetTrait(scene.authority, scene.player, KilnIronTrait, {
                    count,
                });
            bag(Material.Ore, -48);
            setKilnIron(3);
            expect(isOreShort()).toBe(true);
            setKilnIron(0);
            bag(Material.Iron, 3);
            expect(isOreShort()).toBe(true);
            bag(Material.Ore, 48);
            expect(isOreShort()).toBe(false);
            expect(readStep(scene, "level-6", "iron").progress).toEqual({
                count: 3,
                target: 8,
            });
            //  Ore put away and iron spent no longer pay the stake.
            bag(Material.Ore, -64);
            bag(Material.Iron, -1);
            expect(isOreShort()).toBe(true);
        },
    );

    it(
        "read the spark done once the group holds one the rise can use",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            const home = spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 3,
            });
            setGroupRecord(scene.authority, readGroup(home), {
                sparks: [Spark.BandOne],
            });
            scene.night.step(1 / 60);
            expect(readCard(scene, "level-4").steps[0].isComplete).toBe(true);
            expect(
                readCard(scene, "level-6").steps.some(
                    (step) => step.key === "spark",
                ),
            ).toBe(false);
        },
    );

    it(
        "advance the rise to 4 on a teammate's spark, retire its list at level 4 and lead with the next rise's own",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            const home = spawnTestLantern(scene.night.world, {
                leader: "bea",
                members: ["bea", scene.playerId],
                level: 3,
            });
            //  The rifle in the bag, so the rise to 4 leads the tracker.
            addItem(scene.authority, scene.character, {
                item: WeaponId.RifledSingleShot,
                count: 1,
            });
            stepBills(scene);
            expect(readLeading(scene)).toEqual(["level-4", "spark"]);
            //  The guardian falls to bea, and the room credits the group.
            setGroupRecord(scene.authority, readGroup(home), {
                sparks: [Spark.BandOne],
            });
            stepBills(scene);
            expect(readStep(scene, "level-4", "spark").isComplete).toBe(true);
            expect(readLeading(scene)?.[0]).toBe("level-4");
            expect(readLeading(scene)?.[1]).not.toBe("spark");
            setGroupRecord(scene.authority, readGroup(home), { level: 4 });
            stepBills(scene);
            expect(
                readCard(scene, "level-4").steps.every(
                    (step) => step.isComplete,
                ),
            ).toBe(true);
            expect(readLeading(scene)?.[0]).toBe("level-5");
        },
    );

    it(
        "keep a rise's materials done while a bell rung for it holds them",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            const home = spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 2,
            });
            addItem(scene.authority, scene.character, {
                item: Material.Wood,
                count: 8,
            });
            scene.night.step(1 / 60);
            expect(
                readSteps(scene, "level-3", levelThreeStake).map(
                    (step) => step.progress,
                ),
            ).toEqual([
                { count: 8, target: 80 },
                { count: 0, target: 40 },
                undefined,
            ]);
            spawn(scene.authority, {
                traits: [
                    SiegeTrait({
                        lantern: home,
                        level: 3,
                        stage: SiegeStage.Wave,
                    }),
                ],
            });
            scene.night.step(1 / 60);
            expect(
                readSteps(scene, "level-3", levelThreeStake).map(
                    (step) => step.isComplete,
                ),
            ).toEqual([true, true, false]);
        },
    );

    it(
        "count what Start would count toward the next rise, the reader's own from anywhere and a teammate's while in the ring, and leave the rifle to the bag",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            const ben = joinKeeper(scene.night.world, { name: "ben" });
            const home = spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                members: [scene.playerId, readPlayerId(ben.player)],
                level: 2,
            });
            addItem(scene.authority, scene.character, {
                item: Material.Wood,
                count: 40,
            });
            //  The reader gathers far off, the teammate stands at the home.
            const stand = (character: Entity, x: number) =>
                teleport(scene.authority, character, {
                    position: new Vector3(x, 0, x),
                    keepVelocity: false,
                });
            stand(scene.character, 300);
            stand(ben.character, 2);
            addOrSetTrait(
                scene.authority,
                readGroup(home),
                LanternDepositTrait,
                {
                    puts: [
                        {
                            account: scene.playerId,
                            material: Material.Wood,
                            count: 40,
                        },
                        {
                            account: readPlayerId(ben.player),
                            material: Material.Ember,
                            count: 40,
                        },
                    ],
                },
            );
            //  The room writes each member's bill four times a second.
            stepBills(scene);
            expect(
                readSteps(scene, "level-3", levelThreeStake).map((step) => [
                    step.key,
                    step.progress,
                    step.isComplete,
                ]),
            ).toEqual([
                [Material.Wood, { count: 80, target: 80 }, true],
                ["ember", { count: 40, target: 40 }, true],
                ["bell", undefined, false],
            ]);
            expect(readStep(scene, "level-3", "bell").line).toEqual({
                before: "Open your lantern ",
                after: " and hold Start.",
            });
            //  The teammate's put stays in the lantern, uncounted, while
            //  they are out of the ring.
            const readEmber = () => readStep(scene, "level-3", "ember");
            stand(ben.character, 300);
            stepBills(scene);
            expect(readEmber()).toMatchObject({
                progress: { count: 0, target: 40 },
                isComplete: false,
            });
            stand(ben.character, 2);
            stepBills(scene);
            expect(readEmber().isComplete).toBe(true);
            //  A home on Repeat is told to pick the rise first.
            writeCommand(scene.authority, ben.player, {
                command: nightPlugin.commands.pickNight,
                payload: {
                    lantern: home,
                    isRise: false,
                    difficulty: NightDifficulty.Standard,
                    boost: BoostStep.None,
                },
            });
            stepBills(scene);
            expect(readStep(scene, "level-3", "bell").line).toEqual({
                before: "Open your lantern ",
                after: " and pick Rise to level 3.",
            });
            //  The lantern's stock pays the rise alone.
            expect(readStep(scene, "rifle", "ember").progress?.count).toBe(0);
            expect(readStep(scene, "level-5", "ember").progress?.count).toBe(0);
        },
    );

    it(
        "say why the next rise waits, and for how long, while the day's night is held, from the night to level 4",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            const home = spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 2,
            });
            const now = readUnixSeconds(scene.night.world);
            setGroupRecord(scene.authority, readGroup(home), {
                riseHeldAtSeconds: now - 60,
            });
            scene.night.step(1 / 60);
            //  The rise to level 3 waits for no hold.
            expect(readStep(scene, "level-3", "bell")).toMatchObject({
                line: {
                    before: "Open your lantern ",
                    after: " and hold Start.",
                },
                input: engineActions.interact,
            });
            //  At level 4 the rise to 5 waits for the nightfall after it.
            setGroupRecord(scene.authority, readGroup(home), { level: 4 });
            scene.night.step(1 / 60);
            const bell = readStep(scene, "level-5", "bell");
            expect(bell.line?.before).toBe(readNextNightLine());
            expect(bell.input).toBeUndefined();
            //  Once nightfall passes, the step asks for Start again, and
            //  says when the bell answers after it.
            setGroupRecord(scene.authority, readGroup(home), {
                riseHeldAtSeconds: now - cycleSeconds,
            });
            scene.night.step(1 / 60);
            expect(readStep(scene, "level-5", "bell")).toMatchObject({
                input: engineActions.interact,
                tip: {
                    line: {
                        before: "After this night, the bell answers again at nightfall.",
                    },
                },
            });
        },
    );

    it(
        "count iron put into the lantern toward the ore it was made of",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            const home = spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 5,
            });
            addOrSetTrait(
                scene.authority,
                readGroup(home),
                LanternDepositTrait,
                {
                    puts: [
                        {
                            account: scene.playerId,
                            material: Material.Iron,
                            count: 3,
                        },
                    ],
                },
            );
            //  The room writes each member's bill four times a second.
            stepBills(scene);
            //  3 iron in the lantern count 6 of the 16 ore: still short.
            expect(readStep(scene, "level-6", "iron")).toMatchObject({
                place: StepPlace.Ore,
                progress: { count: 3, target: 8 },
            });
        },
    );

    it(
        "read every card through level 6 done for a group past it, and the Pine's stash from the stash alone",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 7,
            });
            scene.night.step(1 / 60);
            //  The join's own stash where the scene makes one, else one here.
            let stash = findStash(scene.night.world, scene.player);
            if (!stash) {
                stash = spawn(scene.authority, { traits: [StashTrait] });
                addInventory(scene.authority, stash, 24);
                setOwner(scene.authority, stash, scene.player);
                scene.night.step(1 / 60);
            }
            const objectives = readStarterObjectives(scene.night.world) ?? [];
            expect(
                objectives
                    .filter(({ key }) => key !== "pine-stash")
                    .every(({ steps }) =>
                        steps.every((step) => step.isComplete),
                    ),
            ).toBe(true);
            expect(readLeading(scene)).toEqual(["pine-stash", "open"]);
            expect(readCard(scene, "pine-stash").steps[0].isComplete).toBe(
                false,
            );

            setTrait(scene.authority, stash, StashTrait, {
                hasOpenedAtPine: true,
            });
            scene.night.step(1 / 60);
            expect(readCard(scene, "pine-stash").steps[0]).toMatchObject({
                label: "Open the Pine's stash",
                place: StepPlace.Pine,
                isComplete: true,
            });
        },
    );

    it(
        "name the party on the plant step for a player in a party alone, never for one alone among strangers or one with an invitation waiting",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            joinKeeper(scene.night.world, { name: "ben" });
            scene.night.step(1 / 60);
            expect(readLeading(scene)).toEqual(["first-night", "plant"]);
            expect(readStep(scene, "first-night", "plant").label).toBe(
                "Plant your home lantern",
            );

            //  An invitation is answered on its own card: no step here.
            if (!scene.player.has(GroupViewTrait))
                addTrait(scene.authority, scene.player, GroupViewTrait);
            const view = scene.player.get(GroupViewTrait);
            if (!view) throw new Error("The player holds no group view.");
            setTrait(scene.authority, scene.player, GroupViewTrait, {
                ...view,
                members: [],
                requests: [],
                heldJoins: [],
                invitations: [],
                log: [],
                offers: [
                    {
                        group: "ben@1",
                        leaderName: "ben",
                        from: "ben",
                        untilSeconds: readUnixSeconds(scene.night.world) + 60,
                    },
                ],
            });
            expect(readStep(scene, "first-night", "plant").label).toBe(
                "Plant your home lantern",
            );

            //  In a party, before anyone plants: one lantern for it, and
            //  the plant still leads.
            spawnTestGroup(scene.night.world, {
                leader: "ben",
                members: ["ben", scene.playerId],
            });
            expect(readLeading(scene)).toEqual(["first-night", "plant"]);
            expect(readStep(scene, "first-night", "plant")).toMatchObject({
                label: "Plant your party's lantern",
                input: lanterns.actions.plant,
            });
            expect(readKeys(scene, "first-night")).not.toContain("party");
        },
    );

    it(
        "name the bag's key on each line made at the bench, and keep the lantern's bench plain while a build leads",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 2,
            });
            addItem(scene.authority, scene.character, {
                item: Material.Wood,
                count: 80,
            });
            scene.night.step(1 / 60);
            expect(readLeading(scene)).toEqual(["level-3", HomePiece.Chest]);
            expect(readCard(scene, "rifle").steps.at(-1)).toMatchObject({
                key: "make",
                input: engineActions.interact,
                benchItem: BenchItem.SingleShotRifle,
            });
            expect(
                findCurrentStep(scene.night.world)?.benchHint,
            ).toBeUndefined();
            expect(readLeadRecipe(scene.night.world)).toBeNull();
        },
    );

    it(
        "name the plant's key on the first card, and that a dry home packs to plant elsewhere",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            const [plant] = readCard(scene, "first-night").steps;
            expect(plant.input).toBe(lanterns.actions.plant);
            expect(plant.line).toEqual({
                before: "Press ",
                after: " for your lantern, then ",
                mouse: "LMB",
                then: " on open ground.",
                touch: {
                    before: "Tap ",
                    input: lanterns.actions.plant,
                    after: ", then Place on open ground.",
                },
            });
            //  The valley is big: a light line says the map shows where
            //  to plant, and it is no step.
            expect(plant.tip).toEqual({
                line: { before: "", after: " shows the map: pick your spot." },
                input: lanterns.actions.map,
            });
        },
    );

    it(
        "carry the invite note under the first card's steps until the lantern stands, counted as no step",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            expect(readCard(scene, "first-night").note).toEqual({
                line: {
                    before: "Press ",
                    after: " to invite friends before anyone plants",
                },
                input: groups.actions.open,
            });
            //  A note, not a step: the plant still leads, and the card's
            //  steps are the five it had.
            expect(readKeys(scene, "first-night")).toEqual([
                "plant",
                Material.Wood,
                "bandage",
                "bell",
                "dawn",
            ]);
            expect(readLeading(scene)).toEqual(["first-night", "plant"]);
            const home = spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
            });
            scene.night.step(1 / 60);
            expect(readCard(scene, "first-night").note).toBeUndefined();
            //  The home gone before the room's next view of the group says
            //  it is packed: the page saw it planted.
            destroy(scene.authority, home);
            expect(readLeading(scene)).toEqual(["first-night", "plant"]);
            expect(readCard(scene, "first-night").note).toBeUndefined();
        },
    );

    it(
        "leave the invite note off once the group planted, though its home is packed, and lead with the plant again",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            if (!scene.player.has(GroupViewTrait))
                addTrait(scene.authority, scene.player, GroupViewTrait);
            const whole = scene.player.get(GroupViewTrait);
            if (!whole) throw new Error("The player holds no group view.");
            //  The group's home packed, then the old home of one that a plant
            //  goes back to, were planted once. An old home that waits while
            //  the player is in a party says nothing of the party's.
            for (const { packed, waiting, hasNote } of [
                {
                    packed: { outAtSeconds: 1, planter: "", entries: 0 },
                    waiting: null,
                    hasNote: false,
                },
                {
                    packed: null,
                    waiting: { level: 1, outAtSeconds: 1, isInGroup: false },
                    hasNote: false,
                },
                {
                    packed: null,
                    waiting: { level: 1, outAtSeconds: 1, isInGroup: true },
                    hasNote: true,
                },
            ]) {
                setTrait(scene.authority, scene.player, GroupViewTrait, {
                    ...whole,
                    members: [],
                    requests: [],
                    heldJoins: [],
                    invitations: [],
                    offers: [],
                    log: [],
                    packed,
                    waiting,
                });
                expect(readCard(scene, "first-night").note !== undefined).toBe(
                    hasNote,
                );
                expect(readLeading(scene)).toEqual(["first-night", "plant"]);
            }
        },
    );

    it(
        "lead with the plant again at every level while the player's home is packed, then with the former step once it stands",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            const home = spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                emptyAtSeconds: 0,
            });
            const group = readGroup(home);
            const levels = [2, 3, 4, 5, 6] as const;
            const former = levels.map((level) => {
                setGroupRecord(scene.authority, group, { level });
                return readLeading(scene);
            });
            expect(former[0]).toEqual(["level-3", "build-wood"]);
            runAuthoritativeSystemForTest(
                {
                    world: scene.night.world,
                    step: () => scene.night.step(1 / 60),
                },
                (step) => {
                    expect(
                        packHome(step, home, PackTrigger.ByHand, "ada"),
                    ).toHaveProperty("packed");
                },
            );
            stepBills(scene);
            for (const level of levels) {
                setGroupRecord(scene.authority, group, { level });
                expect(readLeading(scene), `${level}`).toEqual([
                    "first-night",
                    "plant",
                ]);
            }
            expect(readStep(scene, "first-night", "plant")).toMatchObject({
                label: "Plant your home lantern",
                input: lanterns.actions.plant,
                place: StepPlace.Plot,
            });
            expect(readCard(scene, "first-night").note).toBeUndefined();
            spawnTestLantern(scene.night.world, { group });
            expect(
                levels.map((level) => {
                    setGroupRecord(scene.authority, group, { level });
                    return readLeading(scene);
                }),
            ).toEqual(former);
        },
    );

    it(
        "split level 3 into two data parts, with open its chest as its own step after clearing the camp guards",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            const camp = deepBurntCamps.find(({ id }) => id === "camp-1-8");
            if (!camp) throw new Error("No camp.");
            const home = { x: camp.middle.x * 0.07, z: camp.middle.z * 0.07 };
            spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 2,
                position: [home.x, 0, home.z],
            });
            layPiece(scene.authority, HomePiece.Chest, scene.playerId);
            layPiece(scene.authority, HomePiece.Kiln, scene.playerId);
            layCoveredTable(scene);
            addItem(scene.authority, scene.character, {
                item: BenchItem.RevolverCharcoalRounds,
                count: 24,
            });
            scene.night.step(1 / 60);
            const card = readCard(scene, "level-3");
            expect(card.parts?.map((part) => part.key)).toEqual([
                "first-shelter",
                "burnt-camp",
            ]);
            expect(
                card.parts?.[0].sections.map((section) => section.key),
            ).toEqual([
                HomePiece.Chest,
                HomePiece.Kiln,
                Material.Charcoal,
                "shelter",
                "table",
                "rounds",
            ]);
            expect(
                card.parts?.[1].sections.map((section) => section.key),
            ).toEqual(["camp", "camp-chest", "ready", "bell"]);

            //  Before guards fall: Clear the burnt camp leads.
            expect(readLeading(scene)).toEqual(["level-3", "camp"]);
            //  Once guards fall and the camp chest is offered: Clear the burnt
            //  camp is done and Open its chest leads.
            addOrSetTrait(scene.authority, scene.player, CampChestOffersTrait, {
                sites: [camp.id],
            });
            scene.night.step(1 / 60);
            expect(readStep(scene, "level-3", "camp").isComplete).toBe(true);
            expect(readLeading(scene)).toEqual(["level-3", "camp-chest"]);
            expect(readStep(scene, "level-3", "camp-chest")).toMatchObject({
                label: "Open its chest",
                input: engineActions.interact,
                place: StepPlace.Camp,
                at: camp.middle,
                isComplete: false,
            });
        },
    );

    it(
        "never say 'the marked tree' and state the charcoal rounds damage bonus from weapons data",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 1,
            });
            scene.night.step(1 / 60);
            const firstWood = readStep(scene, "first-night", Material.Wood);
            expect(firstWood.line?.after).toContain("chop a tree");
            expect(
                `${firstWood.line?.before ?? ""}${firstWood.line?.after ?? ""}`,
            ).not.toMatch(/marked tree/i);

            const levelTwo = await joinNewcomer();
            spawnTestLantern(levelTwo.night.world, {
                leader: levelTwo.playerId,
                level: 2,
            });
            addItem(levelTwo.authority, levelTwo.character, {
                item: Material.Sulfur,
                count: 32,
            });
            levelTwo.night.step(1 / 60);
            const buildWood = readStep(levelTwo, "level-3", "build-wood");
            expect(
                `${buildWood.line?.before ?? ""}${buildWood.line?.after ?? ""}`,
            ).toContain("chop trees");
            expect(
                `${buildWood.line?.before ?? ""}${buildWood.line?.after ?? ""}`,
            ).not.toMatch(/marked tree/i);
            const rounds = readStep(levelTwo, "level-3", "rounds");
            expect(
                `${rounds.line?.before ?? ""}${rounds.line?.after ?? ""}`,
            ).toContain(`Deals ${readRoundGainLine(RoundKind.Charcoal)}.`);
        },
    );

    it(
        "count running craft orders so charcoal rounds never fall back to mining sulfur while crafting",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 2,
                position: [0, 0, 0],
            });
            layPiece(scene.authority, HomePiece.Chest, scene.playerId);
            layPiece(scene.authority, HomePiece.Kiln, scene.playerId);
            layCoveredTable(scene);
            //  One paid batch has the fourth charcoal and its sulfur.
            addItem(scene.authority, scene.character, {
                item: Material.Charcoal,
                count: 3,
            });
            addOrSetTrait(scene.authority, scene.character, CraftQueueTrait, {
                orders: [
                    {
                        id: 1,
                        item: BenchItem.RevolverCharcoalRounds,
                        count: 1,
                        made: 6,
                        cost: {
                            [Material.Charcoal]: 1,
                            [Material.Sulfur]: 8,
                        },
                        carried: 0,
                        traded: null,
                        slot: -1,
                        startedAtSeconds: readUnixSeconds(scene.night.world),
                    },
                ],
                nextId: 2,
                isWaiting: false,
            });
            scene.night.step(1 / 60);
            //  Charcoal stays complete via the running order, and rounds stays
            //  at home without falling back to "mine the burnt camp's vein".
            expect(
                readStep(scene, "level-3", Material.Charcoal).isComplete,
            ).toBe(true);
            expect(readLeading(scene)).toEqual(["level-3", "rounds"]);
            const rounds = readStep(scene, "level-3", "rounds");
            expect(rounds.line).toEqual({ before: "Crafting now." });
            expect(rounds.place).toBe(StepPlace.Home);

            addItem(scene.authority, scene.character, {
                item: Material.Sulfur,
                count: 7,
            });
            scene.night.step(1 / 60);
            const short = readStep(scene, "level-3", "rounds");
            expect(short.line?.before).toContain("Crafting now.");
            expect(short.input).toBeUndefined();

            addItem(scene.authority, scene.character, {
                item: Material.Sulfur,
                count: 1,
            });
            scene.night.step(1 / 60);
            const ready = readStep(scene, "level-3", "rounds");
            expect(ready.line?.before).toContain(
                "At your crafting table, press",
            );
            expect(ready.input).toBe(engineActions.interact);
        },
    );

    it(
        "resolves every step item key on the first-night and level-3 cards to a painted Tab picture",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 2,
            });
            scene.night.step(1 / 60);
            for (const cardKey of ["first-night", "level-3"]) {
                const stepsWithItem = readCard(scene, cardKey).steps.filter(
                    (step) => step.item !== undefined,
                );
                expect(stepsWithItem.length).toBeGreaterThan(0);
                for (const step of stepsWithItem) {
                    expect(
                        readItemIcon(step.item ?? "", "flat"),
                        `${cardKey}:${step.key}`,
                    ).not.toBe("flat");
                }
            }
            expect(readStep(scene, "level-4", Material.Sulfur).item).toBe(
                Material.Sulfur,
            );
            expect(readStep(scene, "rifle", "make").item).toBe(
                BenchItem.SingleShotRifle,
            );
        },
    );

    it(
        "advances straight to Open its chest when any burnt camp's guards fall before charcoal rounds are made, and latches the bypass after the offer expires",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 2,
            });
            layPiece(scene.authority, HomePiece.Chest, scene.playerId);
            layPiece(scene.authority, HomePiece.Kiln, scene.playerId);
            layCoveredTable(scene);
            const otherCamp = deepBurntCamps[1] ?? deepBurntCamps[0];
            addOrSetTrait(scene.authority, scene.player, CampChestOffersTrait, {
                sites: [otherCamp.id],
            });
            scene.night.step(1 / 60);
            expect(
                readStep(scene, "level-3", Material.Charcoal).isComplete,
            ).toBe(true);
            expect(readStep(scene, "level-3", "rounds").isComplete).toBe(true);
            expect(readStep(scene, "level-3", "camp").isComplete).toBe(true);
            expect(readLeading(scene)).toEqual(["level-3", "camp-chest"]);
            expect(readStep(scene, "level-3", "camp-chest").at).toEqual({
                x: otherCamp.middle.x,
                z: otherCamp.middle.z,
            });
            //  Guards return and remove the untaken chest offer: charcoal and
            //  rounds stay latched complete so Part 2 keeps leading with camp.
            addOrSetTrait(scene.authority, scene.player, CampChestOffersTrait, {
                sites: [],
            });
            scene.night.step(1 / 60);
            expect(
                readStep(scene, "level-3", Material.Charcoal).isComplete,
            ).toBe(true);
            expect(readStep(scene, "level-3", "rounds").isComplete).toBe(true);
            expect(readStep(scene, "level-3", "camp").isComplete).toBe(false);
            expect(readLeading(scene)).toEqual(["level-3", "camp"]);
        },
    );

    it(
        "swaps Part 1 of the level-3 assembly for a shelter and crafting table by data config alone",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 2,
            });
            scene.night.step(1 / 60);
            const swapped = readStarterObjectives(scene.night.world, {
                firstBuild: [
                    {
                        piece: HomePiece.Roof,
                        picture: "chest",
                        label: "Build a shelter",
                        named: "a shelter",
                    },
                    {
                        piece: HomePiece.CraftingTable,
                        picture: "kiln",
                        label: "Build the crafting table",
                        named: "the crafting table",
                    },
                ],
                parts: [
                    {
                        key: "first-shelter",
                        title: "The first shelter",
                        sectionKeys: [HomePiece.Roof, HomePiece.CraftingTable],
                    },
                    {
                        key: "burnt-camp",
                        title: "The burnt camp",
                        sectionKeys: ["camp", "camp-chest", "ready", "bell"],
                    },
                ],
            });
            const card = swapped?.find((entry) => entry.key === "level-3");
            expect(card?.parts?.map((part) => part.title)).toEqual([
                "The first shelter",
                "The burnt camp",
            ]);
            expect(card?.steps.map((step) => step.key)).not.toContain(
                Material.Charcoal,
            );
            expect(card?.steps.map((step) => step.key)).not.toContain("rounds");
            expect(
                card?.steps.find((step) => step.key === "build-wood")?.line
                    ?.after,
            ).toMatch(/A shelter and the crafting table take \d+ wood\.$/);
        },
    );

    it(
        "keeps the first-night wood step complete while a bandage craft order holds the wood",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 1,
                hasRung: false,
            });
            addOrSetTrait(scene.authority, scene.character, CraftQueueTrait, {
                orders: [
                    {
                        id: 1,
                        item: BenchItem.Bandage,
                        count: 2,
                        made: 1,
                        cost: { [Material.Wood]: 12 },
                        carried: 0,
                        traded: null,
                        slot: -1,
                        startedAtSeconds: readUnixSeconds(scene.night.world),
                    },
                ],
                nextId: 2,
                isWaiting: false,
            });
            scene.night.step(1 / 60);
            expect(
                readStep(scene, "first-night", Material.Wood).isComplete,
            ).toBe(true);
            expect(readLeading(scene)).toEqual([
                "first-night",
                BenchItem.Bandage,
            ]);
        },
    );

    it(
        "qualifies charcoal damage to the Ashen and includes the damage line on the no-sulfur branch",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 2,
            });
            scene.night.step(1 / 60);
            //  What charcoal is for waits for the rounds' step.
            const make = readStep(scene, "level-3", Material.Charcoal);
            expect(make.line?.before).not.toContain("to the Ashen");
            const noSulfur = readStep(scene, "level-3", "rounds");
            expect(noSulfur.line?.before).toMatch(
                /^Mine sulfur at the burnt camp's vein first\. Deals .* to the Ashen/,
            );
            addItem(scene.authority, scene.character, {
                item: Material.Sulfur,
                count: 16,
            });
            scene.night.step(1 / 60);
            const withSulfur = readStep(scene, "level-3", "rounds");
            expect(withSulfur.line?.after).toContain(
                `Deals ${readRoundGainLine(RoundKind.Charcoal)}.`,
            );
            expect(withSulfur.line?.before).toMatch(
                /At your crafting table, press/i,
            );
        },
    );

    /** Lays `kind` on the land of `home`, placed by `placedBy`. */
    const layHomePiece = (
        scene: Scene,
        home: Entity,
        kind: HomePiece,
        placedBy: string,
    ) =>
        spawn(scene.authority, {
            traits: [
                PieceTrait({
                    piece: kind,
                    x: 1,
                    y: 0,
                    z: 1,
                    quarterTurns: 0,
                    variant: "",
                    placedBy,
                    isStored: false,
                    storedBy: "",
                }),
                LanternPieceTrait({ lantern: home }),
            ],
        });

    it(
        "count a chest and a small kiln a friend placed on the home, and no stranger's piece off it",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            const home = spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 2,
            });
            //  A stranger's chest and kiln on no land of the home.
            layPiece(scene.authority, HomePiece.Chest, "someone-else");
            layPiece(scene.authority, HomePiece.Kiln, "someone-else");
            scene.night.step(1 / 60);
            const isBuilt = (piece: HomePiece) =>
                readStep(scene, "level-3", piece).isComplete;
            expect([isBuilt(HomePiece.Chest), isBuilt(HomePiece.Kiln)]).toEqual(
                [false, false],
            );
            //  A friend outside the group builds both on the home's land.
            layHomePiece(scene, home, HomePiece.Chest, "a-friend");
            layHomePiece(scene, home, HomePiece.Kiln, "a-friend");
            scene.night.step(1 / 60);
            expect([isBuilt(HomePiece.Chest), isBuilt(HomePiece.Kiln)]).toEqual(
                [true, true],
            );
        },
    );

    it(
        "walk the shelter a piece kind at a time, tick it on a roof, and tick the table once it stands covered",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            const home = spawnTestLantern(scene.night.world, {
                leader: scene.playerId,
                level: 2,
            });
            scene.night.step(1 / 60);
            const shelter = () => readStep(scene, "level-3", "shelter");
            const table = () => readStep(scene, "level-3", "table");
            expect(shelter().tip?.line.before).toBe(
                "Use the Build tab for floors, walls and roofs.",
            );
            expect(shelter()).toMatchObject({
                label: "Build a shelter",
                isComplete: false,
            });
            expect(shelter().line?.then).toBe(" and pick Floor.");
            layHomePiece(scene, home, HomePiece.Floor, scene.playerId);
            scene.night.step(1 / 60);
            expect(shelter().line?.then).toBe(
                " and pick Wall. Set it on a floor edge.",
            );
            //  A friend's wall counts.
            layHomePiece(scene, home, HomePiece.Wall, "a-friend");
            scene.night.step(1 / 60);
            expect(shelter().line?.then).toBe(
                " and pick Gable roof. Place it on the walls.",
            );
            expect(table().line?.then).toBe(
                " and pick Crafting table on Stations.",
            );
            //  A table in the open before the roof: the shelter goes over it.
            layHomePiece(scene, home, HomePiece.CraftingTable, scene.playerId);
            scene.night.step(1 / 60);
            expect(table().line).toEqual({
                before: "Build a roof over your table.",
            });
            layHomePiece(scene, home, HomePiece.GableRoof, scene.playerId);
            scene.night.step(1 / 60);
            expect([shelter().isComplete, table().isComplete]).toEqual([
                true,
                false,
            ]);
            expect(table().line?.before).toMatch(
                /^Roof your table, or move it inside\. /,
            );
            layCoveredTable(scene);
            scene.night.step(1 / 60);
            expect([shelter().isComplete, table().isComplete]).toEqual([
                true,
                true,
            ]);
        },
    );

    it("derives canonical step order from the parts table and rejects unknown or unplaced keys", () => {
        const sections = [
            { key: "a", title: "A", steps: ["sa"] },
            { key: "b", title: "B", steps: ["sb"] },
            { key: "c", title: "C", steps: ["sc"] },
        ];
        const steps = [
            { key: "sa", label: "A", isComplete: false },
            { key: "sb", label: "B", isComplete: false },
            { key: "sc", label: "C", isComplete: false },
        ];
        const built = buildObjectiveParts(
            [
                { key: "first", title: "First", sectionKeys: ["c"] },
                { key: "second", title: "Second", sectionKeys: ["a", "b"] },
            ],
            sections,
            steps,
        );
        expect(built.steps.map((step) => step.key)).toEqual(["sc", "sa", "sb"]);
        expect(() =>
            buildObjectiveParts(
                [
                    { key: "first", title: "First", sectionKeys: ["c"] },
                    { key: "second", title: "Second", sectionKeys: ["a"] },
                ],
                sections,
                steps,
            ),
        ).toThrow(/Section "b" is not placed/i);
        expect(() =>
            buildObjectiveParts(
                [{ key: "bad", title: "Bad", sectionKeys: ["missing"] }],
                sections,
                steps,
            ),
        ).toThrow(/unknown section "missing"/i);
        expect(() =>
            buildObjectiveParts(
                [{ key: "bad", title: "Bad", sectionKeys: ["a"] }],
                [{ key: "a", title: "A", steps: ["missing-step"] }],
                steps,
            ),
        ).toThrow(/unknown step "missing-step"/i);
        expect(() =>
            buildObjectiveParts(
                [
                    { key: "first", title: "First", sectionKeys: ["a", "b"] },
                    { key: "second", title: "Second", sectionKeys: ["c"] },
                ],
                sections,
                [...steps, { key: "extra", label: "Extra", isComplete: false }],
            ),
        ).toThrow(/Step "extra" is not placed/i);
    });
});
