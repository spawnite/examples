// @vitest-environment node
import { describe, expect, it } from "vitest";
import { engineActions } from "@spawnite/engine";
import {
    addTrait,
    destroy,
    readPlayerId,
    requireAuthority,
    spawn,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import { PieceTrait } from "@spawnite/engine/building";
import {
    addItem,
    findStackMoveRefusal,
    inventory,
    InventoryTrait,
    moveStack,
    readHotbarLayout,
    removeItem,
} from "@spawnite/engine/inventory";
import { Material } from "../../src/gathering/resources";
import { BenchItem } from "../../src/lantern/bench";
import { HomePiece } from "../../src/home/pieces";
import { TableShelterTrait } from "../../src/home/tables";
import { HomeGoneTrait } from "../../src/home/traits";
import { GroupTrait, setGroupRecord } from "../../src/group/group";
import { LanternTrait } from "../../src/lantern/lantern";
import { LanternPieceTrait } from "../../src/lantern/save";
import { SiegeStage, SiegeTrait } from "../../src/night/siege";
import { listSections } from "../../src/hud/trackerGroup";
import { readStarterObjectives } from "../../src/hud/starterChain";
import { StepPlace } from "../../src/hud/stepPlace";
import { homes } from "../../src/home/home.plugin";
import { HammerMode, useHammer } from "../../src/home/toolStore";
import { hammerItem } from "../../src/home/materials";
import { spawnTestLantern } from "../group/fixtures";
import { spawnCoveredTable } from "../lantern/coveredTable";
import { joinKeeper } from "../join";
import { openNight } from "../night/scene";

//  The level 3 card's first shelter: after the chest, the kiln and the
//  charcoal, a shelter round the lantern, walked a piece kind at a time and
//  done once a roof of the home stands, then a crafting table inside, done
//  the moment a covered table of the group stands, whatever the home's size
//  and shape, and then the charcoal rounds made at that table.

const timeout = 30_000;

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

/** Lays a piece of `kind` placed by `placedBy`, under no roof, on the land
 *  of `home` where one is named. */
function layPiece(
    scene: Scene,
    kind: HomePiece,
    home: Entity | null = null,
    placedBy: string = scene.playerId,
): Entity {
    return spawn(scene.authority, {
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
            ...(kind === HomePiece.CraftingTable ? [TableShelterTrait()] : []),
            ...(home ? [LanternPieceTrait({ lantern: home })] : []),
        ],
    });
}

/** A crafting table of `home` under a floor of it, placed by `placedBy`,
 *  with a step so the room reads its shelter. */
function layCoveredTable(scene: Scene, home: Entity, placedBy = "") {
    const { table } = spawnCoveredTable(scene.night.world, home, { placedBy });
    scene.night.step(1 / 60);
    return table;
}

/** A home at level 2 with its chest and kiln built and the first
 *  charcoal burnt, so the shelter leads. */
function standAtShelter(scene: Scene) {
    const home = spawnTestLantern(scene.night.world, {
        leader: scene.playerId,
        level: 2,
        position: [0, 0, 0],
    });
    layPiece(scene, HomePiece.Chest);
    layPiece(scene, HomePiece.Kiln);
    addItem(scene.authority, scene.character, {
        item: Material.Charcoal,
        count: 4,
    });
    scene.night.step(1 / 60);
    return home;
}

function readCard(scene: Scene) {
    const card = readStarterObjectives(scene.night.world)?.find(
        (each) => each.key === "level-3",
    );
    if (!card) throw new Error("No level 3 card.");
    return card;
}

function readStep(scene: Scene, key: string) {
    const step = readCard(scene).steps.find((each) => each.key === key);
    if (!step) throw new Error(`No step ${key}.`);
    return step;
}

function readLeading(scene: Scene) {
    return readCard(scene).steps.find((each) => !each.isComplete)?.key;
}

/** The help the step of `key` gives now, the shelter's by default. */
function readHelp(scene: Scene, key = "shelter") {
    const { line, input, tip } = readStep(scene, key);
    return { line, input, tip: tip?.line.before };
}

describe("the level 3 card's first shelter", () => {
    it(
        "puts the shelter between the charcoal and the rounds in part one, and keeps part two",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            standAtShelter(scene);
            const card = readCard(scene);
            expect(card.parts?.map(({ key, title }) => [key, title])).toEqual([
                ["first-shelter", "A roof of your own"],
                ["burnt-camp", "The burnt camp"],
            ]);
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
            expect(readLeading(scene)).toBe("shelter");
        },
    );

    it(
        "walks the shelter a piece kind at a time, counts the home's pieces whoever laid them, and is done on a roof",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            const home = standAtShelter(scene);
            const step = readStep(scene, "shelter");
            expect(step).toMatchObject({
                label: "Build a shelter",
                place: StepPlace.Home,
                isComplete: false,
            });
            expect(step.progress).toBeUndefined();
            const wheel = (then: string) => ({
                line: {
                    before: "Press ",
                    after: ", hold ",
                    mouse: "RMB",
                    then,
                    touch: {
                        before: "Take the hammer, tap ",
                        input: homes.actions.pieces,
                        after: then,
                    },
                },
                input: inventory.actions.slot5,
            });
            expect(readHelp(scene)).toEqual({
                ...wheel(" and pick Floor."),
                tip: "Use the Build tab for floors, walls and roofs.",
            });
            layPiece(scene, HomePiece.Floor, home);
            scene.night.step(1 / 60);
            expect(readHelp(scene)).toEqual({
                ...wheel(" and pick Wall. Set it on a floor edge."),
                tip: "Use the Build tab for floors, walls and roofs.",
            });
            layPiece(scene, HomePiece.Wall, home);
            scene.night.step(1 / 60);
            expect(readHelp(scene)).toEqual({
                ...wheel(" and pick Gable roof. Place it on the walls."),
                tip: "Use the Build tab for floors, walls and roofs.",
            });
            //  A table before any roof: the shelter goes over it.
            const table = layPiece(scene, HomePiece.CraftingTable, home);
            scene.night.step(1 / 60);
            expect(readHelp(scene, "table")).toEqual({
                line: {
                    before: "Build a roof over your table.",
                },
                input: undefined,
                tip: undefined,
            });
            //  A roof and no table: the shelter is done, and the table leads,
            //  by its tab.
            destroy(scene.authority, table);
            //  Bea, who left the group, laid it: the home keeps it.
            layPiece(scene, HomePiece.GableRoof, home, "bea");
            scene.night.step(1 / 60);
            expect(readStep(scene, "shelter").isComplete).toBe(true);
            expect(readHelp(scene, "table")).toEqual({
                ...wheel(" and pick Crafting table on Stations."),
                tip: undefined,
            });
            expect(readLeading(scene)).toBe("table");
        },
    );

    it(
        "says how to move a table that stands outside the roof, and stays open until a roof covers it",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            const home = standAtShelter(scene);
            layPiece(scene, HomePiece.GableRoof, home);
            const table = layPiece(scene, HomePiece.CraftingTable, home);
            scene.night.step(1 / 60);
            expect(readStep(scene, "shelter").isComplete).toBe(true);
            expect(readStep(scene, "table").isComplete).toBe(false);
            //  A table no roof covers: the step offers a roof over it, as a
            //  home of several blocks needs where its first roof went on
            //  another block, or the move under the roof, with the keys the
            //  hammer's state needs. Away, the hammer's own key first.
            const roof = "Roof your table, or move it inside. ";
            const move =
                " your table to take it down. Place it under your roof.";
            const touch = {
                before: `${roof}Tap `,
                input: homes.actions.takeDown,
                after: `, then tap Place on${move}`,
            };
            expect(readStep(scene, "table")).toMatchObject({
                line: {
                    before: `${roof}Press `,
                    after: " for the hammer, take your table down and place it under your roof.",
                    touch: {
                        before: `${roof}Tap `,
                        input: homes.actions.hammer,
                        after: ", take your table down and place it under your roof.",
                    },
                },
                input: inventory.actions.slot5,
            });
            //  In hand, building: the take-down's key, then the click.
            const selectSlot = (hotbarSlot: number) => {
                writeCommand(scene.authority, scene.player, {
                    command: inventory.commands.select,
                    payload: { hotbarSlot },
                    entity: scene.character,
                });
                scene.night.step(1 / 60);
                return readStep(scene, "table");
            };
            expect(selectSlot(4)).toMatchObject({
                line: {
                    before: `${roof}Press `,
                    after: ", then ",
                    mouse: "LMB",
                    then: move,
                    touch,
                },
                input: homes.actions.takeDown,
            });
            //  In hand, taking down: the click alone, since the key would
            //  turn the take-down off.
            useHammer.setState({ mode: HammerMode.Remove });
            try {
                scene.night.step(1 / 60);
                const taking = readStep(scene, "table");
                expect(taking.line).toEqual({
                    before: roof,
                    mouse: "LMB",
                    then: move,
                    touch: {
                        before: `${roof}Tap `,
                        input: homes.actions.place,
                        after: ` on${move}`,
                    },
                });
                expect(taking.input).toBeUndefined();
                //  In the bag off the hotbar, in either mode: no key reaches
                //  it, so the step names the drag onto the hotbar.
                selectSlot(2);
                const stacks =
                    scene.character.get(InventoryTrait)?.stacks ?? [];
                const hotbar = new Set(
                    readHotbarLayout(scene.night.world)?.slots ?? [],
                );
                const from = stacks.findIndex(
                    (stack) => stack?.item === hammerItem,
                );
                //  The first empty slot of the bag that takes it: the heal
                //  belt, also off the hotbar, takes heals alone.
                const to = stacks.findIndex(
                    (stack, slot) =>
                        stack === null &&
                        !hotbar.has(slot) &&
                        findStackMoveRefusal(scene.character, {
                            from,
                            to: slot,
                        }) === null,
                );
                expect(
                    moveStack(scene.authority, scene.character, { from, to }),
                ).toBe(true);
                const readOff = () =>
                    [HammerMode.Remove, HammerMode.Build].map((mode) => {
                        useHammer.setState({ mode });
                        scene.night.step(1 / 60);
                        const off = readStep(scene, "table");
                        return { line: off.line, input: off.input };
                    });
                const inBag = {
                    line: {
                        before: `${roof}Drag the hammer from your bag onto the hotbar, then take your table down and place it under your roof.`,
                    },
                    input: undefined,
                };
                expect(readOff()).toEqual([inBag, inBag]);
                //  No hammer at all: the step names the hammer alone.
                removeItem(scene.authority, scene.character, {
                    item: hammerItem,
                    count: 1,
                });
                const none = {
                    line: {
                        before: `${roof}With the hammer in hand, take your table down and place it under your roof.`,
                    },
                    input: undefined,
                };
                expect(readOff()).toEqual([none, none]);
            } finally {
                useHammer.setState({ mode: HammerMode.Build });
            }
            destroy(scene.authority, table);
            layCoveredTable(scene, home, scene.playerId);
            scene.night.step(1 / 60);
            expect(readLeading(scene)).toBe("rounds");
        },
    );

    it(
        "is done the moment a covered table stands, whatever the shell, and then sends the rounds to the table",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            const home = standAtShelter(scene);
            layCoveredTable(scene, home);
            addItem(scene.authority, scene.character, {
                item: Material.Sulfur,
                count: 32,
            });
            scene.night.step(1 / 60);
            expect(readStep(scene, "shelter").isComplete).toBe(true);
            expect(readLeading(scene)).toBe("rounds");
            expect(readStep(scene, "rounds")).toMatchObject({
                input: engineActions.interact,
                benchItem: BenchItem.RevolverCharcoalRounds,
                line: {
                    before: "At your crafting table, press ",
                    after: " to craft. Deals 50% more damage to the Ashen than plain rounds.",
                },
            });
        },
    );

    it(
        "counts a covered table of the group's home whoever built it, and none of another home",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            const home = standAtShelter(scene);
            //  A stranger's home and its covered table, 40 m away.
            const stranger = spawnTestLantern(scene.night.world, {
                leader: "stranger",
                level: 2,
                position: [40, 0, 0],
            });
            //  Ada built it there before she planted her own.
            spawnCoveredTable(scene.night.world, stranger, {
                x: 21,
                placedBy: scene.playerId,
            });
            scene.night.step(1 / 60);
            expect(readLeading(scene)).toBe("shelter");
            //  Bea joins the group and her table stands under its roof.
            const group = home.get(LanternTrait)?.group;
            const record = group?.get(GroupTrait);
            if (!group || !record) throw new Error("The home has no group.");
            setGroupRecord(scene.authority, group, {
                members: [...record.members, "bea"],
            });
            layCoveredTable(scene, home, "bea");
            expect(readLeading(scene)).toBe("rounds");
        },
    );

    it(
        "passes the shelter while the rise to level 3 is fought, and gives it back when the rise is lost",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            const home = standAtShelter(scene);
            const rise = spawn(scene.authority, {
                traits: [
                    SiegeTrait({
                        lantern: home,
                        level: 3,
                        stage: SiegeStage.Wave,
                    }),
                ],
            });
            scene.night.step(1 / 60);
            expect(readStep(scene, "shelter").isComplete).toBe(true);
            destroy(scene.authority, rise);
            scene.night.step(1 / 60);
            expect(readLeading(scene)).toBe("shelter");
        },
    );

    it(
        "stays done while the night takes the table and its roof away",
        { timeout },
        async () => {
            const scene = await joinNewcomer();
            const home = standAtShelter(scene);
            const table = layCoveredTable(scene, home);
            expect(readLeading(scene)).toBe("rounds");
            addTrait(scene.authority, table, HomeGoneTrait);
            scene.night.step(1 / 60);
            expect(table.get(TableShelterTrait)?.shelter).not.toBe("");
            expect(readLeading(scene)).toBe("rounds");
        },
    );
});
