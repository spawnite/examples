// @vitest-environment node
import { readFileSync, readdirSync } from "node:fs";
import { join as joinPath } from "node:path";
import { expect, it } from "vitest";
import {
    CommandStatus,
    createGameWorld,
    editList,
    findCommandResult,
    readTrait,
    readUnixSeconds,
    requireAuthority,
    setTrait,
    writeCommand,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { addCargo, countCargo, readCargo } from "@spawnite/engine/carrying";
import {
    addPlayer,
    joinPage,
    setWorldRole,
    WorldRole,
} from "@spawnite/engine/testing";
import { mountHeadlessScene } from "@spawnite/engine";
import {
    chain,
    readLevelProgress,
    HireRefusal,
    isPlotOpen,
    IslandUpgradeRefusal,
    LevelRefusal,
} from "../../src/juice/chain";
import {
    countPlantedTrees,
    CounterTrait,
    findCounter,
    findJuicery,
    findPressPart,
    findSocket,
    SocketTrait,
    readHelpers,
    readJuicery,
    pastOpening,
    TreasuryTrait,
} from "../../src/juice/stations";
import { citrusTwist, lime, limeJuice, orange } from "../../src/juice/cargo";
import {
    blends,
    bottleSeconds,
    fruits,
    IslandUpgrade,
    Recipe,
} from "../../src/juice/recipes";
import {
    isPressOpen,
    isRecipeBoardOpen,
    islandUpgrades,
    JuiceryTrait,
    readIslandLevel,
    type Juicery,
} from "../../src/juice/upgrades";
import { findHopper } from "../../src/juice/hoppers";
import { findTreasury } from "../../src/juice/treasury";
import {
    BoatState,
    BoatTrait,
    boatRows,
    findBoat,
    firstBoatSeconds,
    sailSeconds,
} from "../../src/dock/boat";
import {
    findOpeningLevel,
    IslandFeature,
    islandLevels,
    LevelGoal,
    topLevel,
} from "../../src/land/levels";
import {
    counterSpot,
    fruitStandSpot,
    PlotCrop,
    boatLoadSpot,
    counterStand,
    plateau,
    spoutSpot,
    toolRackZone,
    westBare,
    westHopperSpot,
} from "../../src/land/layout";
import { workers } from "../../src/workers/workers";
import { readSpoutStand } from "../../src/workers/workplaces";
import {
    HopperSide,
    OrderKind,
    readWorkerPrice,
} from "../../src/workers/helpers";
import {
    findPavilion,
    isPavilionOpen,
    PavilionTrait,
} from "../../src/juice/pavilion";
import {
    calculateFairWindow,
    FestivalTrait,
    findFairTheme,
    findFestival,
    readFestival,
} from "../../src/dock/festival";
import { readTrail } from "../../src/trail/trail";
import { findGroundTarget, TapKind } from "../../src/controls/tap";
import { isStandOpen } from "../../src/juice/stand";
import { readBottleBook } from "../../src/juice/bottleBook";
import { brand, BrandRefusal } from "../../src/brand/brand";
import { isBoatOrderShown } from "../../src/hud/BoatOrderCard";
import { IslandChain } from "../../src/scenes/IslandChain";
import { game } from "../../src/tapGame";
import { HelpersTrait } from "../../src/workers/helpers";
import {
    calmGame,
    checkpoint,
    join,
    openBareIsland,
    openBareIslandAt,
    play,
    sendOrder,
    spawnWorker,
    standAt,
    step,
    stepRendered,
    wait,
    type World,
} from "../island";

//  The island's levels: a fresh island opens at level 1 with one lime
//  plot and a fruit stand that buys raw fruit, and each "Upgrade island",
//  bought once its level's goal is met, opens the next part of the island
//  on the room and every page.

function send(
    world: World,
    player: PlayerEntity,
    sent: Pick<Parameters<typeof writeCommand>[2], "command" | "payload">,
) {
    const id = writeCommand(requireAuthority(world), player, sent);
    step(world);
    const result = findCommandResult(world, player, id);
    return result?.status === CommandStatus.Refused
        ? { accepted: false, reason: result.reason }
        : { accepted: result?.status === CommandStatus.Accepted };
}

function upgradeIsland(world: World, player: PlayerEntity, level: number) {
    return send(world, player, {
        command: chain.commands.upgradeIsland,
        payload: { level },
    });
}

const coins = (world: World) =>
    readTrait(findTreasury(world)!, TreasuryTrait)!.coins;

function fill(world: World, amount: number) {
    setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
        coins: amount,
    });
}

/** Sets the Juicery's fields as a test needs them. */
function setJuicery(
    world: World,
    fields: Partial<ReturnType<typeof readJuicery> & object>,
) {
    setTrait(
        requireAuthority(world),
        findJuicery(world)!,
        JuiceryTrait,
        fields,
    );
}

/** Walks `count` limes in the character's basket into the station at
 *  `spot`, and away again. */
function walkIn(
    world: World,
    character: ReturnType<typeof join>["character"],
    spot: readonly [number, number, number],
    cargo: typeof lime,
    count: number,
) {
    addCargo(requireAuthority(world), character, Array(count).fill({ cargo }));
    standAt(character, [spot[0], spot[1], spot[2]]);
    play(world, 3);
    standAt(character, [0, plateau, 30]);
    step(world);
}

it("opens a fresh island at level 1: the stand buys limes, and no press, counter or boat acts", async () => {
    const { world } = await openBareIsland();
    const { player, character } = join(world);
    await stepRendered(world);
    expect(readIslandLevel(readJuicery(world))).toBe(1);
    expect(isPressOpen(readJuicery(world), 0)).toBe(false);

    //  The stand buys raw limes into the treasury and counts them.
    const before = coins(world);
    walkIn(world, character, fruitStandSpot, lime, 4);
    expect(countCargo(character)).toBe(0);
    expect(coins(world)).toBe(before + 4 * fruits[PlotCrop.Lime].standPrice);
    expect(readJuicery(world)?.goalCount).toBe(4);

    //  No hopper takes fruit and no counter takes a bottle.
    walkIn(world, character, westHopperSpot(0), lime, 2);
    expect(countCargo(character)).toBe(2);
    walkIn(world, character, counterSpot, limeJuice, 1);
    expect(
        readCargo(character).filter((item) => item.cargo === limeJuice.name),
    ).toHaveLength(1);

    //  The boat never comes while the dock is closed, a tree or not.
    setTrait(requireAuthority(world), findSocket(world, 0)!, SocketTrait, {
        planted: true,
    });
    step(world, 5);
    expect(readTrait(findBoat(world)!, BoatTrait)).toMatchObject({
        state: BoatState.Away,
        arrivesAtSeconds: 0,
    });

    //  A press upgrade and a worker wait for their levels.
    fill(world, 5000);
    expect(
        send(world, player, {
            command: chain.commands.buyIslandUpgrade,
            payload: { upgrade: IslandUpgrade.FasterHandle },
        }),
    ).toEqual({ accepted: false, reason: IslandUpgradeRefusal.Level });
    expect(
        send(world, player, {
            command: workers.commands.hireWorker,
            payload: { price: readWorkerPrice(0) },
        }),
    ).toEqual({ accepted: false, reason: HireRefusal.Level });
    //  The brand and the boat's order wait for their levels too.
    expect(
        send(world, player, {
            command: brand.commands.setBrandName,
            payload: { name: "Lime Cay" },
        }),
    ).toEqual({ accepted: false, reason: BrandRefusal.Level });
    setJuicery(world, { isFirstFruitPicked: true });
    expect(isBoatOrderShown(world)).toBe(false);
});

it("funds a worker from one plain harvest at the stand and one through the press", async () => {
    const { world } = await openBareIsland();
    const { player, character } = join(world);
    await stepRendered(world);
    expect(
        send(world, player, {
            command: chain.commands.plantTree,
            payload: { socket: 0, price: 30 },
        }),
    ).toEqual({ accepted: true });

    walkIn(world, character, fruitStandSpot, lime, 2);
    expect(upgradeIsland(world, player, 2)).toEqual({ accepted: true });
    await stepRendered(world);
    walkIn(world, character, westHopperSpot(0), lime, 2);
    wait(world, 2 * bottleSeconds + 1);
    standAt(character, spoutSpot(0));
    play(world, 3);
    expect(countCargo(character)).toBe(2);
    walkIn(world, character, counterSpot, limeJuice, 0);
    expect(upgradeIsland(world, player, 3)).toEqual({ accepted: true });
    expect(
        send(world, player, {
            command: workers.commands.hireWorker,
            payload: { price: 30 },
        }),
    ).toEqual({ accepted: true });
    expect(readHelpers(world)?.workers).toBe(1);
    //  105 to start, three 15-coin rewards, 10 for limes, 12 for juice.
    expect(coins(world)).toBe(105 + 45 + 10 + 12 - 30 - 20 - 25 - 30);
});

it("sells level 2 once its goal is met, which opens the press and the counter and closes the stand", async () => {
    const { world } = await openBareIsland();
    const { player, character } = join(world);
    await stepRendered(world);
    const [, juicery] = islandLevels;
    fill(world, 5000);
    expect(upgradeIsland(world, player, 2)).toEqual({
        accepted: false,
        reason: LevelRefusal.Goal,
    });
    setJuicery(world, { goalCount: juicery.goal!.count });
    fill(world, juicery.price - 1);
    expect(upgradeIsland(world, player, 2)).toEqual({
        accepted: false,
        reason: LevelRefusal.TooPoor,
    });
    fill(world, juicery.price);
    expect(upgradeIsland(world, player, 3)).toEqual({
        accepted: false,
        reason: LevelRefusal.NotNext,
    });
    expect(upgradeIsland(world, player, 2)).toEqual({ accepted: true });
    expect(coins(world)).toBe(0);
    expect(readIslandLevel(readJuicery(world))).toBe(2);
    expect(upgradeIsland(world, player, 2)).toEqual({
        accepted: false,
        reason: LevelRefusal.Reached,
    });
    await stepRendered(world);

    expect(isPressOpen(readJuicery(world), 0)).toBe(true);
    //  The stand takes no more fruit, and the hopper and counter take
    //  what they buy.
    walkIn(world, character, fruitStandSpot, lime, 2);
    expect(countCargo(character)).toBe(2);
    walkIn(world, character, westHopperSpot(0), lime, 0);
    expect(countCargo(character)).toBe(0);
    walkIn(world, character, counterSpot, limeJuice, 1);
    expect(readCargo(character)).toEqual([]);
    //  The boat still waits for the dock.
    wait(world, firstBoatSeconds + sailSeconds);
    expect(readTrait(findBoat(world)!, BoatTrait)?.arrivesAtSeconds).toBe(0);
});

it("sells level 3 once the counter's goal is met, and the first boat sails in", async () => {
    const { world } = await openBareIsland();
    const { player } = join(world);
    await stepRendered(world);
    const [, , dock] = islandLevels;
    setJuicery(world, { level: 2 });
    await stepRendered(world);
    fill(world, dock.price);
    expect(upgradeIsland(world, player, 3)).toEqual({
        accepted: false,
        reason: LevelRefusal.Goal,
    });
    const { character } = join(world, { name: "Bea" });
    walkIn(world, character, counterSpot, limeJuice, 1);
    expect(readLevelProgress(world)).toEqual({
        done: 1,
        goal: dock.goal!.count,
    });
    setJuicery(world, { goalCount: dock.goal!.count });
    fill(world, dock.price);
    expect(upgradeIsland(world, player, 3)).toEqual({ accepted: true });
    //  The next goal starts from nothing.
    expect(readJuicery(world)?.goalCount).toBe(0);
    expect(upgradeIsland(world, player, 3)).toEqual({
        accepted: false,
        reason: LevelRefusal.Reached,
    });
    step(world);
    expect(
        readTrait(findBoat(world)!, BoatTrait)?.arrivesAtSeconds,
    ).toBeGreaterThan(0);
    wait(world, firstBoatSeconds);
    expect(readTrait(findBoat(world)!, BoatTrait)?.state).toBe(
        BoatState.Arriving,
    );
    wait(world, sailSeconds);
    expect(readTrait(findBoat(world)!, BoatTrait)?.state).toBe(
        BoatState.Moored,
    );
});

/** What each island fixture loads with: the level its holdings need,
 *  as `readOwnedLevel` reads them, but for one that restores no record
 *  of the chain and opens as a fresh island does, and the coins, the
 *  planted trees, the workers and the Juicery's purchases its records
 *  keep, and its opening's state: its place on the ramp, its paid first
 *  steps and its owner's welcome. */
interface FixtureHoldings {
    file: string;
    level: number;
    coins: number;
    trees: number;
    workers: number;
    bought: string[];
    opening: OpeningState | null;
}

type OpeningState = Pick<
    Juicery,
    | "rampHarvests"
    | "isFirstTreePaid"
    | "isFirstBottlePaid"
    | "isFirstSalePaid"
    | "isOwnerWelcomed"
>;

/** An island with a record of the chain, saved before the opening: past
 *  it and welcomed. */
const savedOpening: OpeningState = { ...pastOpening, isOwnerWelcomed: true };

/** The Juicery's opening state, or none. */
function readOpening(juicery: Juicery | undefined): OpeningState | null {
    if (!juicery) return null;
    const {
        rampHarvests,
        isFirstTreePaid,
        isFirstBottlePaid,
        isFirstSalePaid,
        isOwnerWelcomed,
    } = juicery;
    return {
        rampHarvests,
        isFirstTreePaid,
        isFirstBottlePaid,
        isFirstSalePaid,
        isOwnerWelcomed,
    };
}

/** The Juicery's purchases and milestones the island holds, by name. */
function listBought(world: World) {
    const juicery = readJuicery(world);
    return (
        Object.entries(juicery ?? {})
            //  A purchase is a bare noun; a field named `is…` is a state,
            //  such as whether the owner was welcomed.
            .filter(
                ([field, value]) => value === true && !field.startsWith("is"),
            )
            .map(([field]) => field)
    );
}

const fixtureHoldings: FixtureHoldings[] = [
    {
        file: "island-before-east-sale.json",
        level: 5,
        coins: 4677,
        trees: 5,
        workers: 2,
        bought: ["orangeOrchard", "northEastLimes", "secondPress"],
        opening: savedOpening,
    },
    //  No Juicery record: the treasury's restore and the first step give
    //  it the orange orchard and the east press every such island had,
    //  and the east plots its trees stand in.
    {
        file: "island-before-juicery.json",
        level: 5,
        coins: 24,
        trees: 32,
        workers: 2,
        bought: [
            "orangeOrchard",
            "northEastLimes",
            "eastOranges",
            "secondPress",
        ],
        opening: savedOpening,
    },
    //  Its bottle book, fair marks and trail tide hold the shore.
    {
        file: "island-before-lists.json",
        level: 6,
        coins: 30,
        trees: 16,
        workers: 2,
        bought: [
            "orangeOrchard",
            "northEastLimes",
            "eastOranges",
            "secondPress",
        ],
        opening: savedOpening,
    },
    //  A press mid-bottle, saved before the press kept when it ends.
    {
        file: "island-pressing-v1.json",
        level: 6,
        coins: 105,
        trees: 16,
        workers: 0,
        bought: [
            "orangeOrchard",
            "northEastLimes",
            "eastOranges",
            "secondPress",
        ],
        opening: { ...savedOpening, isOwnerWelcomed: false },
    },
    //  No record of the chain: it opens as a fresh island does.
    {
        file: "island-with-plots.json",
        level: 1,
        coins: 105,
        trees: 0,
        workers: 0,
        bought: [],
        opening: {
            rampHarvests: 0,
            isFirstTreePaid: false,
            isFirstBottlePaid: false,
            isFirstSalePaid: false,
            isOwnerWelcomed: false,
        },
    },
];

it("loads every island save fixture at the level its holdings need, with all it owned", async () => {
    const folder = joinPath(import.meta.dirname, "../fixtures");
    const loaded: FixtureHoldings[] = [];
    const files = readdirSync(folder)
        .filter((name) => name.startsWith("island-"))
        .sort();
    for (const file of files) {
        const saved: unknown = JSON.parse(
            readFileSync(joinPath(folder, file), "utf8"),
        );
        const { world } = await openBareIsland(saved, 1_800_000_000);
        step(world);
        const juicery = readJuicery(world);
        loaded.push({
            file,
            level: readIslandLevel(juicery),
            coins: coins(world),
            trees: countPlantedTrees(world),
            workers: readHelpers(world)?.workers ?? 0,
            bought: listBought(world),
            opening: readOpening(juicery),
        });
        expect(isPressOpen(juicery, 0)).toBe(readIslandLevel(juicery) >= 2);
    }
    expect(loaded).toEqual(
        [...fixtureHoldings].sort((a, b) => a.file.localeCompare(b.file)),
    );
});

/** An island fixture's record, by its file name. */
function readFixture(file: string): unknown {
    return JSON.parse(
        readFileSync(
            joinPath(import.meta.dirname, "../fixtures", file),
            "utf8",
        ),
    );
}

it("keeps an island saved with no Juicery record its east press, though it is saved again before its first step", async () => {
    const first = await openBareIsland(
        readFixture("island-before-juicery.json"),
        1_800_000_000,
    );
    const again = await openBareIsland(checkpoint(first), 1_800_000_100);
    step(again.world);

    const juicery = readJuicery(again.world);
    expect(juicery).toMatchObject({
        level: 5,
        orangeOrchard: true,
        secondPress: true,
    });
    expect(isPressOpen(juicery, 1)).toBe(true);
});

it("raises an island saved below the shore with bottles delivered to the pavilion to level 6, so the delivery goes on", async () => {
    const first = await openBareIslandAt(3, null, 1_000_000);
    step(first.world);
    editList(
        requireAuthority(first.world),
        findPavilion(first.world)!,
        PavilionTrait.fields.delivered,
    ).copyFrom([7]);
    const again = await openBareIsland(checkpoint(first), 1_000_100);
    step(again.world);

    expect(readIslandLevel(readJuicery(again.world))).toBe(6);
    expect(
        readTrait(findPavilion(again.world)!, PavilionTrait)?.delivered,
    ).toEqual([7]);
});

it("raises the level on the room for every page, and a page that joins later sees the same island", async () => {
    const room = await openBareIsland(
        null,
        undefined,
        calmGame,
        WorldRole.Room,
    );
    const owner = addPlayer(room.world, { name: "Ada" });
    await stepRendered(room.world);

    const openPage = async () => {
        const page = createGameWorld(calmGame);
        setWorldRole(page, WorldRole.Page);
        const scene = await mountHeadlessScene(IslandChain, page);
        const joined = joinPage(room.world, page);
        joined.receive();
        return { page, scene, joined };
    };
    const early = await openPage();
    expect(readIslandLevel(readJuicery(early.page))).toBe(1);

    setJuicery(room.world, { goalCount: islandLevels[1].goal!.count });
    fill(room.world, islandLevels[1].price);
    expect(upgradeIsland(room.world, owner, 2)).toEqual({ accepted: true });
    early.joined.receive();
    expect(readIslandLevel(readJuicery(early.page))).toBe(2);
    expect(isPressOpen(readJuicery(early.page), 0)).toBe(true);

    const late = await openPage();
    expect(readJuicery(late.page)).toMatchObject({ level: 2, goalCount: 0 });

    //  Level 3 opens the dock, and its first boat sails in and moors for
    //  every page.
    setJuicery(room.world, { goalCount: islandLevels[2].goal!.count });
    fill(room.world, islandLevels[2].price);
    expect(upgradeIsland(room.world, owner, 3)).toEqual({ accepted: true });
    step(room.world);
    wait(room.world, firstBoatSeconds);
    wait(room.world, sailSeconds);
    expect(readTrait(findBoat(room.world)!, BoatTrait)?.state).toBe(
        BoatState.Moored,
    );
    for (const { joined, page } of [early, late]) {
        joined.receive();
        expect(readIslandLevel(readJuicery(page))).toBe(3);
        expect(readTrait(findBoat(page)!, BoatTrait)?.state).toBe(
            BoatState.Moored,
        );
    }
    const last = await openPage();
    expect(readIslandLevel(readJuicery(last.page))).toBe(3);
    expect(readTrait(findBoat(last.page)!, BoatTrait)?.state).toBe(
        BoatState.Moored,
    );

    for (const { scene, page } of [early, late, last]) {
        await scene.unmount();
        page.destroy();
    }
});

/** A command a level gates, as the room answers it. */
interface Answer {
    accepted: boolean;
    reason?: string;
}

/** A part a level opens: a purchase the room answers, or a rule that
 *  holds or not. */
type LevelPart =
    | {
          name: string;
          feature: IslandFeature;
          send: (world: World, player: PlayerEntity) => Answer;
          refusal: string;
      }
    | {
          name: string;
          feature: IslandFeature;
          isOpen: (world: World, player: PlayerEntity) => boolean;
      };

const buyPart = (name: string, upgrade: IslandUpgrade): LevelPart => ({
    name,
    feature: islandUpgrades[upgrade].feature,
    send: (world, player) =>
        send(world, player, {
            command: chain.commands.buyIslandUpgrade,
            payload: { upgrade },
        }),
    refusal: IslandUpgradeRefusal.Level,
});

const levelParts: readonly LevelPart[] = [
    {
        name: "a hire",
        feature: IslandFeature.Workers,
        send: (world, player) =>
            send(world, player, {
                command: workers.commands.hireWorker,
                payload: {
                    price: readWorkerPrice(readHelpers(world)?.workers ?? 0),
                },
            }),
        refusal: HireRefusal.Level,
    },
    {
        name: "the tool rack",
        feature: IslandFeature.Workers,
        isOpen: (world) =>
            findGroundTarget(world, {
                x: toolRackZone.centre[0],
                z: toolRackZone.centre[1],
            })?.kind === TapKind.ToolRack,
    },
    buyPart("the orange orchard", IslandUpgrade.OrangeOrchard),
    {
        name: "the west bare plot",
        feature: IslandFeature.WestSide,
        isOpen: (world) => isPlotOpen(readJuicery(world), westBare),
    },
    buyPart("the east press", IslandUpgrade.SecondPress),
    buyPart("the north-east limes", IslandUpgrade.NorthEastLimes),
    {
        name: "the recipe board",
        feature: IslandFeature.Recipes,
        isOpen: (world) => isRecipeBoardOpen(readJuicery(world)),
    },
    buyPart("Citrus Twist", IslandUpgrade.CitrusTwist),
    buyPart("the mango orchard", IslandUpgrade.MangoOrchard),
    {
        name: "the pavilion",
        feature: IslandFeature.Island,
        isOpen: (world) => isPavilionOpen(world),
    },
    {
        name: "the tasting stand",
        feature: IslandFeature.Island,
        isOpen: (world) => isStandOpen(world),
    },
    {
        name: "the fair",
        feature: IslandFeature.Island,
        isOpen: (world) => !!readFestival(world)?.fair,
    },
    //  A name waits on the text filter, so the brand acts where the room
    //  refuses it for no level.
    {
        name: "the brand",
        feature: IslandFeature.Island,
        isOpen: (world, player) =>
            send(world, player, {
                command: brand.commands.setBrandName,
                payload: { name: "Lime Cay" },
            }).reason !== BrandRefusal.Level,
    },
];

/** What `part` does at `level`: a purchase refused for the level before
 *  its own, bought at its own, and refused for no level after; a rule
 *  closed before its level and open from it. */
function readPartAt(
    world: World,
    player: PlayerEntity,
    part: LevelPart,
    level: number,
) {
    if ("isOpen" in part) return part.isOpen(world, player);
    const answer = part.send(world, player);
    const opening = findOpeningLevel(part.feature);
    if (level < opening) return answer.reason === part.refusal;
    if (level === opening) return answer.accepted;
    return answer.reason !== part.refusal;
}

/** Sails the next boat in with the order the dock posts for it, and
 *  walks each bottle it asks for onto it, so it casts off loaded in
 *  full. */
async function loadBoatInFull(
    world: World,
    character: ReturnType<typeof join>["character"],
) {
    const authority = requireAuthority(world);
    const boat = findBoat(world)!;
    if (readTrait(boat, BoatTrait)?.state !== BoatState.Moored) {
        setTrait(authority, boat, BoatTrait, {
            state: BoatState.Away,
            arrivesAtSeconds: readUnixSeconds(world),
        });
        step(world);
        wait(world, sailSeconds);
        await stepRendered(world);
    }
    const bottles = readTrait(boat, BoatTrait)!.asks.flatMap((count, row) =>
        Array.from({ length: count }, () => ({ cargo: boatRows[row].juice })),
    );
    for (let first = 0; first < bottles.length; first += 12) {
        addCargo(authority, character, bottles.slice(first, first + 12));
        standAt(character, boatLoadSpot);
        step(world, 120);
    }
    standAt(character, [0, plateau, 30]);
    step(world);
}

/** A second in a fair's window, so the fair opens wherever its level
 *  and its boat allow. */
const fairSecond = calculateFairWindow(1_800_000_000).closesAtSeconds + 600_000;

it("walks a fresh island on a room from level 1 to level 6, each part acting from its own level and none before", async () => {
    const opensAt = calculateFairWindow(fairSecond).opensAtSeconds;
    const { world } = await openBareIsland(
        null,
        opensAt + 60,
        calmGame,
        WorldRole.Room,
    );
    const { player, character } = join(world);
    //  Four lime trees, so each boat asks for what they and the press
    //  make.
    for (let socket = 0; socket < 4; socket++)
        setTrait(
            requireAuthority(world),
            findSocket(world, socket)!,
            SocketTrait,
            { planted: true },
        );
    await stepRendered(world);

    /** The next goal's own counts, made the way a crew makes them, or
     *  one of them where the rest would only repeat it. */
    const countGoal: Record<LevelGoal, () => void | Promise<void>> = {
        [LevelGoal.FruitSold]: () =>
            walkIn(world, character, fruitStandSpot, lime, 1),
        [LevelGoal.BottlesSold]: () =>
            walkIn(world, character, counterSpot, limeJuice, 1),
        //  Three full boats: the second's cast-off opens the recipe
        //  board, and the pavilion and the stand wait for it too.
        [LevelGoal.BoatsLoaded]: async () => {
            for (let boat = 0; boat < 3; boat++)
                await loadBoatInFull(world, character);
            expect(readLevelProgress(world)?.done).toBe(3);
        },
        //  A worker a tap sends carries the west press's bottles from
        //  its spout to the counter.
        [LevelGoal.WorkerTrips]: () => {
            addCargo(
                requireAuthority(world),
                findPressPart(world, { part: "spout", press: 0 })!,
                [{ cargo: limeJuice }],
            );
            const worker = spawnWorker(world, 0, readSpoutStand(0));
            sendOrder(world, player, OrderKind.Carry, 0);
            step(world, 150);
            standAt(worker, counterStand);
            step(world, 150);
        },
        //  The press set to Citrus Twist at the board, a batch of two
        //  limes and an orange pressed, and its bottle carried from the
        //  spout to the counter.
        [LevelGoal.BlendsSold]: async () => {
            expect(
                send(world, player, {
                    command: chain.commands.setPressRecipe,
                    payload: { press: 0, recipe: Recipe.CitrusTwist },
                }),
            ).toEqual({ accepted: true });
            const authority = requireAuthority(world);
            addCargo(
                authority,
                findHopper(world, { press: 0, side: HopperSide.West })!,
                [{ cargo: lime }, { cargo: lime }],
            );
            addCargo(
                authority,
                findHopper(world, { press: 0, side: HopperSide.East })!,
                [{ cargo: orange }],
            );
            await stepRendered(world);
            wait(
                world,
                bottleSeconds * blends[Recipe.CitrusTwist].pressTimeScale + 1,
            );
            standAt(character, spoutSpot(0));
            play(world, 3);
            expect(readCargo(character).map(({ cargo }) => cargo)).toContain(
                citrusTwist.name,
            );
            walkIn(world, character, counterSpot, citrusTwist, 0);
        },
    };

    for (let level = 1; level <= topLevel; level++) {
        expect(readIslandLevel(readJuicery(world))).toBe(level);
        fill(world, 1_000_000);
        for (const part of levelParts)
            expect({
                part: part.name,
                level,
                is: readPartAt(world, player, part, level),
            }).toEqual({
                part: part.name,
                level,
                //  A rule holds from its level; a purchase answers as its
                //  level has it.
                is:
                    !("isOpen" in part) ||
                    level >= findOpeningLevel(part.feature),
            });
        //  The trail lays no tide and a sale fills no book before the shore.
        expect(readTrail(world)?.tides.length ?? 0).toBe(0);
        expect(readBottleBook(world)?.filled.length ?? 0).toBe(0);
        const next = islandLevels[level];
        if (!next?.goal) break;
        await countGoal[next.goal.kind]();
        const done = readLevelProgress(world)?.done ?? 0;
        expect({ level, counted: done > 0 }).toEqual({ level, counted: true });
        setJuicery(world, { goalCount: next.goal.count });
        fill(world, next.price);
        expect(upgradeIsland(world, player, level + 1)).toEqual({
            accepted: true,
        });
        expect(coins(world)).toBe(0);
        await stepRendered(world);
    }
    //  On the shore, a full boat lays the trail's tide and a sale fills
    //  the book.
    await loadBoatInFull(world, character);
    expect(readTrail(world)?.tides.length).toBe(1);
    walkIn(world, character, counterSpot, limeJuice, 1);
    expect(readBottleBook(world)?.filled.length).toBeGreaterThan(0);
}, 60_000);

it("raises an island saved below the shore during a fair it played to level 6, and not once that fair has closed", async () => {
    const window = calculateFairWindow(fairSecond);
    const first = await openBareIslandAt(3, null, window.opensAtSeconds + 60);
    step(first.world);
    setTrait(
        requireAuthority(first.world),
        findFestival(first.world)!,
        FestivalTrait,
        {
            fair: {
                number: window.number,
                theme: findFairTheme(window.number).id,
                targets: [10, 20, 30],
                bottles: 4,
                landed: [],
                crew: [],
                otherBottles: 0,
            },
        },
    );
    const saved = checkpoint(first);

    const during = await openBareIsland(saved, window.opensAtSeconds + 120);
    step(during.world);
    const after = await openBareIsland(saved, window.closesAtSeconds + 60);
    step(after.world);

    expect(readIslandLevel(readJuicery(during.world))).toBe(6);
    expect(readIslandLevel(readJuicery(after.world))).toBe(3);
});

it("counts a boat loaded in full toward level 4, and none that asked nothing of an island with no trees", async () => {
    const { world } = await openBareIslandAt(3, null, 1_000_000);
    const { character } = join(world);
    await stepRendered(world);

    await loadBoatInFull(world, character);
    expect(readLevelProgress(world)?.done).toBe(1);
    await loadBoatInFull(world, character);
    expect(readTrait(findBoat(world)!, BoatTrait)?.sailed).toBe(2);
    expect(readLevelProgress(world)?.done).toBe(1);
});

it("holds six levels, each dearer than the one before, with a goal that counts what the level before plays", () => {
    expect(topLevel).toBe(6);
    for (let level = 2; level <= topLevel; level++) {
        const row = islandLevels[level - 1];
        expect(row.goal, `level ${level}`).toBeDefined();
        expect(row.price).toBeGreaterThan(islandLevels[level - 2].price);
    }
    expect(islandLevels.map((row) => row.goal?.kind)).toEqual([
        undefined,
        LevelGoal.FruitSold,
        LevelGoal.BottlesSold,
        LevelGoal.BoatsLoaded,
        LevelGoal.WorkerTrips,
        LevelGoal.BlendsSold,
    ]);
    expect(
        Object.values(IslandFeature).map((feature) => [
            feature,
            findOpeningLevel(feature),
        ]),
    ).toEqual([
        [IslandFeature.FruitStand, 1],
        [IslandFeature.Juicery, 2],
        [IslandFeature.Dock, 3],
        [IslandFeature.Workers, 3],
        [IslandFeature.WestSide, 4],
        [IslandFeature.EastSide, 5],
        [IslandFeature.Recipes, 5],
        [IslandFeature.Island, 6],
    ]);
});

it("keeps every flag of a version 4 Juicery record as it gives it level 3", () => {
    const step = game.worldSaves.juicery.migrations?.[5];
    const saved = {
        orangeOrchard: true,
        secondPress: true,
        fasterHandle: true,
        limeLabels: true,
        recipeBoard: true,
        isFirstFruitPicked: true,
    };

    expect(step?.(saved)).toEqual({ ...saved, level: 3 });
});

it("carries a version 5 Juicery's goal progress into version 6, in either of its layouts", () => {
    const step = game.worldSaves.juicery.migrations?.[6];

    expect(step?.({ level: 1, fruitSold: 9, limeLabels: true })).toEqual({
        level: 1,
        goalCount: 9,
        limeLabels: true,
    });
    expect(step?.({ level: 2, fruitSold: 10 })).toEqual({
        level: 2,
        goalCount: 0,
    });
    //  A version 5 record that already counted in `goalCount` keeps it.
    expect(step?.({ level: 4, goalCount: 39 })).toEqual({
        level: 4,
        goalCount: 39,
    });
});

it("reopens a level 2 island saved with its bottles on the counter alone with that count toward level 3", async () => {
    const first = await openBareIslandAt(2, null, 1_000_000);
    await stepRendered(first.world);
    setTrait(
        requireAuthority(first.world),
        findCounter(first.world)!,
        CounterTrait,
        { sold: 23 },
    );
    const again = await openBareIsland(checkpoint(first), 1_000_100);
    step(again.world);

    expect(readJuicery(again.world)?.goalCount).toBe(23);
    expect(readLevelProgress(again.world)).toEqual({
        done: islandLevels[2].goal!.count,
        goal: islandLevels[2].goal!.count,
    });
});

it("reopens a saved island at its level, with its goal's count where it stood", async () => {
    const first = await openBareIsland(null, 1_000_000);
    step(first.world);
    setJuicery(first.world, { goalCount: 4 });
    const atLevelOne = await openBareIsland(checkpoint(first), 1_000_100);
    step(atLevelOne.world);
    expect(readJuicery(atLevelOne.world)).toMatchObject({
        level: 1,
        goalCount: 4,
    });

    setJuicery(atLevelOne.world, { level: 2, goalCount: 7 });
    await stepRendered(atLevelOne.world);
    const atLevelTwo = await openBareIsland(checkpoint(atLevelOne), 1_000_200);
    step(atLevelTwo.world);
    expect(readIslandLevel(readJuicery(atLevelTwo.world))).toBe(2);
    expect(readJuicery(atLevelTwo.world)?.goalCount).toBe(7);
    expect(readLevelProgress(atLevelTwo.world)).toEqual({
        done: islandLevels[2].goal!.count,
        goal: islandLevels[2].goal!.count,
    });
});

it("reopens a fresh island saved before its first step at level 1, with no worker and no chore taught", async () => {
    const first = await openBareIsland(null, 1_000_000);
    const reopened = await openBareIsland(checkpoint(first), 1_000_100);
    step(reopened.world);

    expect(readIslandLevel(readJuicery(reopened.world))).toBe(1);
    expect(readHelpers(reopened.world)).toMatchObject({
        workers: 0,
        taughtChores: 0,
        takenOverChores: 0,
    });
});

it("reopens a save whose treasury record comes first with its own workers, at the level its shore needs", async () => {
    //  This fixture's records list the treasury before the Juicery and
    //  the helpers, so the treasury's restore runs first. Its book, fair
    //  and trail hold the shore, so a level below 6 set by the test rises
    //  again on the next load's first step.
    const saved: unknown = JSON.parse(
        readFileSync(
            joinPath(
                import.meta.dirname,
                "../fixtures/island-before-lists.json",
            ),
            "utf8",
        ),
    );
    const first = await openBareIsland(saved, 1_800_000_000);
    step(first.world);
    setJuicery(first.world, { level: 5 });
    setTrait(
        requireAuthority(first.world),
        first.world.query(HelpersTrait)[0],
        HelpersTrait,
        { workers: 4 },
    );
    const again = await openBareIsland(checkpoint(first), 1_800_000_100);
    step(again.world);

    expect(readIslandLevel(readJuicery(again.world))).toBe(6);
    expect(readHelpers(again.world)?.workers).toBe(4);
});
