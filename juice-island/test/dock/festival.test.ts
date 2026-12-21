// @vitest-environment node
import { expect, it } from "vitest";
import {
    CommandStatus,
    findCommandResult,
    findController,
    requireAuthority,
    setTrait,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import { addCargo, readCargo } from "@spawnite/engine/carrying";
import {
    BoatState,
    BoatTrait,
    countStandardBottles,
    findBoat,
    readSupply,
} from "../../src/dock/boat";
import { findJuicery, SocketTrait } from "../../src/juice/stations";
import { limeJuice, orangeJuice } from "../../src/juice/cargo";
import { JuiceryTrait } from "../../src/juice/upgrades";
import {
    calculateFairWindow,
    countFairsTaken,
    crewLimit,
    fairAnchorSeconds,
    FairMark,
    fairSeconds,
    fairThemes,
    fairWeekSeconds,
    festival,
    FestivalTrait,
    PlaqueRefusal,
    findFairTheme,
    findFestival,
    readFestival,
} from "../../src/dock/festival";
import { Palette } from "../../src/brand/palettes";
import { IslandAction, readIslandLog } from "../../src/records/islandRecord";
import { namePlaqueCrew } from "../../src/hud/FestivalSheet";
import { boatLoadSpot } from "../../src/land/layout";
import { setHeldWorld, setWorldStanding } from "@spawnite/engine/testing";
import { WorldStanding } from "@spawnite/engine/core";
import {
    checkpoint,
    join,
    openIsland,
    standAt,
    step,
    stepRendered,
    wait,
    type Saved,
    type World,
} from "../island";

//  The fruit festival with no room: a weekly fair on the wall clock that
//  counts each bottle a player loads onto a boat, lands its three marks at
//  two, five and ten standard orders, and finishes its plaque at the
//  close, through restarts and absences.

/** An hour into the fair numbered 40. */
const duringFair = fairAnchorSeconds + 40 * fairWeekSeconds + 3600;
/** A test island's standard order: two minutes of its one press. */
const standard = 8;

/** The island once its second boat has sailed, a boat moored that takes
 *  any number of lime and orange bottles. A fresh one opens one press, so
 *  a mark takes half the boat's paced loads a second press would ask. */
async function openFairIsland(saved: Saved = null, unixSeconds = duringFair) {
    const island = await openIsland(saved, unixSeconds);
    if (saved === null)
        setTrait(
            requireAuthority(island.world),
            findJuicery(island.world)!,
            JuiceryTrait,
            { secondPress: false },
        );
    moorBoat(island.world);
    await stepRendered(island.world);
    return island;
}

function moorBoat(world: World) {
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        sailed: 2,
        arrivesAtSeconds: 1,
        waitLeftSeconds: 300,
        asks: [10_000, 10_000, 0, 0],
        loaded: [0, 0, 0, 0],
    });
}

/** `count` bottles of `juice` walked onto the boat by `character`. */
function load(
    world: World,
    character: Entity,
    count: number,
    juice = limeJuice,
) {
    while (count > 0) {
        const batch = Math.min(count, 12);
        addCargo(
            requireAuthority(world),
            character,
            Array.from({ length: batch }, () => ({ cargo: juice })),
        );
        standAt(character, boatLoadSpot);
        for (let tick = 0; tick < 60 && readCargo(character).length > 0; tick++)
            step(world);
        expect(readCargo(character)).toHaveLength(0);
        count -= batch;
    }
}

const readFair = (world: World) => readFestival(world)!;

/** Sends `payload` as `character`'s player and returns the room's answer. */
function clearPlaqueName(
    world: World,
    character: Entity,
    payload: { fair: number; name: number; count: number },
) {
    const sender = findController(world, character)!;
    const sent = writeCommand(requireAuthority(world), sender, {
        command: festival.commands.clearPlaqueName,
        payload,
    });
    step(world);
    const result = findCommandResult(world, sender, sent);
    return result?.status === CommandStatus.Refused
        ? { accepted: false, reason: result.reason }
        : { accepted: result?.status === CommandStatus.Accepted };
}

it("opens a fair at Friday 12:00 UTC for 72 hours a week, its close excluded", () => {
    const anchor = new Date(fairAnchorSeconds * 1000);
    expect(anchor.toISOString()).toBe("2026-01-02T12:00:00.000Z");
    expect(fairSeconds).toBe(72 * 3600);
    expect(calculateFairWindow(fairAnchorSeconds)).toEqual({
        number: 0,
        isOpen: true,
        opensAtSeconds: fairAnchorSeconds,
        closesAtSeconds: fairAnchorSeconds + fairSeconds,
    });
    const closed = calculateFairWindow(fairAnchorSeconds + fairSeconds);
    expect(closed).toEqual({
        number: 1,
        isOpen: false,
        opensAtSeconds: fairAnchorSeconds + fairWeekSeconds,
        closesAtSeconds: fairAnchorSeconds + fairWeekSeconds + fairSeconds,
    });
    expect(calculateFairWindow(duringFair).number).toBe(40);
});

it("takes each theme in turn by the fair's number", () => {
    expect(fairThemes.map(({ palette }) => palette)).toEqual([
        Palette.Lagoon,
        Palette.Coral,
        Palette.Hibiscus,
    ]);
    expect(findFairTheme(0).id).toBe(fairThemes[0].id);
    expect(findFairTheme(4).id).toBe(fairThemes[1].id);
});

it("counts each bottle a player loads onto a boat while the fair is on, in the load's write", async () => {
    const { world } = await openFairIsland();
    const { character } = join(world);
    load(world, character, 5);
    load(world, character, 2, orangeJuice);

    const fair = readFair(world).fair!;
    expect(fair.number).toBe(40);
    expect(fair.theme).toBe(findFairTheme(40).id);
    expect(fair.bottles).toBe(7);
    expect(fair.targets).toEqual([2 * standard, 5 * standard, 10 * standard]);
    expect(fair.crew).toEqual([
        {
            playerId: expect.any(String),
            name: "Ada",
            isVisitor: false,
            bottles: 7,
        },
    ]);
});

/** An island with both presses whose boat at the dock follows `sailed`
 *  boats. */
async function openAfterBoats(sailed: number) {
    const island = await openIsland(null, duringFair);
    moorBoat(island.world);
    setTrait(
        requireAuthority(island.world),
        findBoat(island.world)!,
        BoatTrait,
        { sailed },
    );
    await stepRendered(island.world);
    return island;
}

it("counts nothing between fairs or on the first boat", async () => {
    const between = await openFairIsland(null, duringFair + fairSeconds);
    const first = join(between.world);
    load(between.world, first.character, 3);
    expect(readFair(between.world).fair).toBeNull();

    const early = await openAfterBoats(0);
    const second = join(early.world);
    load(early.world, second.character, 3);
    expect(readFair(early.world).fair).toBeNull();
});

it("counts the second boat's own load", async () => {
    const { world } = await openAfterBoats(1);
    const { character } = join(world);
    load(world, character, 3);
    expect(readFair(world).fair!.bottles).toBe(3);
    expect(readFair(world).fair!.targets).toEqual([32, 80, 160]);
});

it("lands every mark one load crosses, and the label and the pennant for good", async () => {
    const { world } = await openFairIsland();
    const { character } = join(world);
    load(world, character, 5 * standard);

    const record = readFair(world);
    expect(record.fair!.landed).toEqual([FairMark.Label, FairMark.Pennant]);
    const palette = findFairTheme(40).palette;
    expect(record.labels).toEqual([palette]);
    expect(record.pennants).toEqual([palette]);
    const logged = readIslandLog(world).map(({ action, thing }) => [
        action,
        thing,
    ]);
    expect(logged).toContainEqual([IslandAction.FairMark, FairMark.Label]);
    expect(logged).toContainEqual([IslandAction.FairMark, FairMark.Pennant]);
});

it("makes the plaque at its mark and adds the loaders who join until the close", async () => {
    const { world } = await openFairIsland();
    const ada = join(world, { name: "Ada" });
    load(world, ada.character, 10 * standard);
    const ben = join(world, { name: "Ben" });
    load(world, ben.character, 1);

    const [plaque] = readFair(world).plaques;
    expect(plaque).toMatchObject({
        fair: 40,
        theme: findFairTheme(40).id,
        names: ["Ada", "Ben"],
        hasOthers: false,
    });
    expect(new Date(plaque.atSeconds * 1000).getUTCDay()).toBe(5);
});

it("fixes a fair's targets as it opens, whatever the island grows after", async () => {
    const { world } = await openFairIsland();
    const targets = readFair(world).fair!.targets;
    for (const tree of world.query(SocketTrait))
        setTrait(requireAuthority(world), tree, SocketTrait, {
            planted: false,
        });
    expect(countStandardBottles(readSupply(world))).not.toBe(standard);
    const { character } = join(world);
    load(world, character, 1);
    expect(readFair(world).fair!.targets).toEqual(targets);
});

it("keeps a fair's count through a restart", async () => {
    const first = await openFairIsland();
    const { character } = join(first.world);
    load(first.world, character, 9);
    const saved = checkpoint(first);

    const second = await openIsland(saved, duringFair + 60);
    step(second.world);
    expect(readFair(second.world).fair!.bottles).toBe(9);
});

it("starts the next week's count at the close and lands a mark it already holds as nothing new", async () => {
    const first = await openFairIsland();
    const { character } = join(first.world);
    load(first.world, character, 2 * standard);
    const saved = checkpoint(first);

    //  The same theme three weeks on, the room closed in between.
    const later = duringFair + 3 * fairWeekSeconds;
    const second = await openFairIsland(saved, later);
    const record = readFair(second.world);
    expect(record.fair!.number).toBe(43);
    expect(record.fair!.bottles).toBe(0);
    expect(record.plaques).toEqual([]);
    const again = join(second.world);
    load(second.world, again.character, 2 * standard);
    expect(readFair(second.world).labels).toEqual([findFairTheme(43).palette]);
});

it("finishes the fair at the close with the room open, and opens no plaque for a fair nobody played", async () => {
    const { world } = await openFairIsland();
    const { character } = join(world);
    load(world, character, 10 * standard);
    wait(world, fairSeconds);
    expect(readFair(world).fair).toBeNull();
    expect(readFair(world).plaques).toHaveLength(1);
    //  Three weeks on, an hour into that week's fair.
    wait(world, 3 * fairWeekSeconds - fairSeconds);
    expect(readFair(world).fair!.number).toBe(43);
    expect(readFair(world).fair!.bottles).toBe(0);
    expect(readFair(world).plaques).toHaveLength(1);
});

it(`keeps ${crewLimit} of a fair's crew and counts the rest`, async () => {
    const { world } = await openFairIsland();
    const { character } = join(world, { name: "First" });
    load(world, character, 1);
    const fair = readFair(world).fair!;
    const crew = Array.from({ length: crewLimit }, (_, index) => ({
        playerId: `crew-${index}`,
        name: `Crew ${index}`,
        isVisitor: false,
        bottles: 1,
    }));
    setTrait(requireAuthority(world), findFestival(world)!, FestivalTrait, {
        fair: { ...fair, targets: [...fair.targets], landed: [], crew },
    });
    const late = join(world, { name: "Late" });
    load(world, late.character, 2);

    const counted = readFair(world).fair!;
    expect(counted.crew).toHaveLength(crewLimit);
    expect(counted.crew.map(({ name }) => name)).not.toContain("Late");
    expect(counted.otherBottles).toBe(2);
    expect(counted.bottles).toBe(3);
});

it("names a plaque's first eight and says others loaded past the record", () => {
    const names = Array.from({ length: crewLimit }, (_, index) => `C${index}`);
    const plaque = { fair: 1, theme: "lime-fair", name: "", atSeconds: 0 };
    expect(namePlaqueCrew({ ...plaque, names, hasOthers: true })).toBe(
        "C0, C1, C2, C3, C4, C5, C6, C7 and others",
    );
    expect(namePlaqueCrew({ ...plaque, names, hasOthers: false })).toBe(
        "C0, C1, C2, C3, C4, C5, C6, C7 and 16 more",
    );
});

it("names hidden names on a plaque as the crew", () => {
    const plaque = { fair: 1, theme: "lime-fair", name: "", atSeconds: 0 };
    const names = ["", "Ben", ""];
    expect(namePlaqueCrew({ ...plaque, names, hasOthers: false })).toBe(
        "Ben and the crew",
    );
    expect(namePlaqueCrew({ ...plaque, names, hasOthers: true })).toBe(
        "Ben, the crew and others",
    );
    expect(
        namePlaqueCrew({ ...plaque, names: ["", ""], hasOthers: false }),
    ).toBe("The crew");
});

it("writes one log line as a fair opens on the island", async () => {
    const { world } = await openFairIsland();
    step(world, 10);
    const opened = readIslandLog(world).filter(
        ({ action }) => action === IslandAction.FairOpened,
    );
    expect(opened.map(({ thing }) => thing)).toEqual([findFairTheme(40).id]);
});

it("hides a name on a plaque for good, as the crew loads on", async () => {
    const { world } = await openFairIsland();
    const ada = join(world, { name: "Ada" });
    load(world, ada.character, 10 * standard);
    const ben = join(world, { name: "Ben" });
    load(world, ben.character, 1);

    expect(
        clearPlaqueName(world, ben.character, { fair: 40, name: 0, count: 2 }),
    ).toEqual({ accepted: true });
    load(world, ada.character, 1);
    const [plaque] = readFair(world).plaques;
    expect(plaque.names).toEqual(["", "Ben"]);
    expect(namePlaqueCrew(plaque)).toBe("Ben and the crew");
    expect(readIslandLog(world).at(-1)).toMatchObject({
        action: IslandAction.HidPlaqueName,
        thing: "40",
        name: "Ben",
    });
    expect(
        clearPlaqueName(world, ben.character, { fair: 39, name: 0, count: 2 }),
    ).toEqual({ accepted: false, reason: PlaqueRefusal.NoName });
});

it("counts the fairs of a palette's theme the crew took, one a plaque", () => {
    const plaque = { name: "", atSeconds: 0, names: [], hasOthers: false };
    const lime = fairThemes[0];
    const plaques = [
        { ...plaque, fair: 1, theme: lime.id },
        { ...plaque, fair: 2, theme: fairThemes[1].id },
        { ...plaque, fair: 4, theme: lime.id },
    ];
    expect(countFairsTaken(plaques, lime.palette)).toBe(2);
    expect(countFairsTaken(plaques, Palette.Classic)).toBe(0);
});

it("names visitors after the crew, refuses a visitor's hide, and a hide of a plaque that changed", async () => {
    const { world } = await openFairIsland();
    setHeldWorld(world, { isCreatorOwned: true });
    const visitor = join(world, { name: "Vic" });
    setWorldStanding(world, visitor.player, WorldStanding.Visitor);
    load(world, visitor.character, 10 * standard);
    const ada = join(world, { name: "Ada" });
    expect(readFair(world).plaques[0].names).toEqual(["Vic"]);

    //  Ada asks to hide Vic, first of one, but her own load lands first and
    //  stands her ahead of the visitor.
    load(world, ada.character, 1);
    expect(readFair(world).plaques[0].names).toEqual(["Ada", "Vic"]);
    expect(
        clearPlaqueName(world, ada.character, { fair: 40, name: 0, count: 1 }),
    ).toEqual({ accepted: false, reason: PlaqueRefusal.Changed });
    expect(
        clearPlaqueName(world, visitor.character, {
            fair: 40,
            name: 0,
            count: 2,
        }),
    ).toEqual({ accepted: false, reason: PlaqueRefusal.Visitor });
    expect(readFair(world).plaques[0].names).toEqual(["Ada", "Vic"]);
});
