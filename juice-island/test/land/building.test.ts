// @vitest-environment node
import {
    createQuery,
    createSaveSession,
    definePlugin,
    defineSystem,
    destroy,
    findEntity,
    Phase,
    readPlayerId,
    readTrait,
    Refusal,
    SaveHost,
    requireAuthority,
    setTrait,
    TransformTrait,
    WorldStanding,
    type AuthoritativeStep,
    type MountedScene,
} from "@spawnite/engine/core";
import {
    BuildAreaAccess,
    BuildAreaTrait,
    BuildRefusal,
    findMoveRefusal,
    findRemoveRefusal,
    findPieceAt,
    findPlaceRefusal,
    PieceSlot,
    PieceTrait,
    movePiece,
    placePiece,
    spawnBuildArea,
    storePiece,
    type Cell,
    type PieceResult,
    type PlacePieceOptions,
} from "@spawnite/engine/building";
import type { PlayerEntity } from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    settleHeadlessScene,
    setHeldWorld,
    setWorldStanding,
    type Step,
    type WritableWorld,
} from "@spawnite/engine/testing";
import { expect } from "vitest";
import {
    palm,
    palmPrice,
    seaLine,
    workingPlaceLine,
} from "../../src/land/building";
import { IslandAction, readIslandLog } from "../../src/records/islandRecord";
import { findJuicery, TreasuryTrait } from "../../src/juice/stations";
import { JuiceryTrait } from "../../src/juice/upgrades";
import { findTreasury } from "../../src/juice/treasury";
import { findOpeningLevel, IslandFeature } from "../../src/land/levels";
import { findBottleBook } from "../../src/juice/bottleBook";
import { game } from "../../src/tapGame";
import {
    bookShelfZone,
    counterZone,
    expansionLand,
    isInZone,
    northEastLimes,
    paths,
    pavilion,
    plots,
    plotSize,
    plotsForSale,
    readLandSpot,
    trailFootprint,
    workZones,
} from "../../src/land/layout";
import { IslandScene } from "../../src/scenes/TapIsland";

//  The decoration on the island's own ground: a palm stands on a free cell
//  of sand or grass, never in a working place, on a path or in the sea,
//  and a placed palm and the closed areas outlive a restart. An island
//  saved before a zone joined the layout gains its area as it opens, and
//  a palm that stood there before is still lifted out.

type Verb = (step: AuthoritativeStep) => void;

/** Runs `write`, a worker write after the mount such as a join or a
 *  record's load, through a settle of `base`, and answers what it
 *  returned. */
async function settleWrite<Result>(base: MountedScene, write: () => Result) {
    //  The settle runs `write` before it resolves.
    let result!: Result;
    await settleHeadlessScene(base, () => {
        result = write();
    });
    return result;
}

/** The verbs a case queues, run on the world's next step. */
const queued: Verb[] = [];

/** Runs each queued verb as a rule of the room. */
const verbs = definePlugin(() => ({
    name: "test-verbs",
    systems: [
        defineSystem({
            name: "run",
            phase: Phase.Rules,
            run: (step) => {
                for (const verb of queued.splice(0)) verb(step);
            },
        }),
    ],
}))();

const plugins = [...game.plugins, verbs];
const areaQuery = createQuery(BuildAreaTrait, TransformTrait);
const { worldSaves } = game;

/** The working places an island at the shore's level closes, as each
 *  case opens it: every one but the plots for sale, open ground until
 *  bought. */
const freshZones = workZones.filter(
    (zone) => !plotsForSale.some((plot) => plot === zone),
);
/** A plot that stands on a fresh island. */
const standingPlot = plots.find((plot) => !plotsForSale.includes(plot))!;

/** A free cell: sand between the west bare plot and the main path. */
const free: Cell = [-5, 0, 12];

/** Raises a fresh island to the level that opens decoration, so a palm
 *  may stand. */
function openShore(world: WritableWorld) {
    setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
        level: findOpeningLevel(IslandFeature.Island),
    });
}

/** Runs `verb` as a rule on the world's next step, and answers it. */
function runVerb(step: Step, verb: (step: AuthoritativeStep) => PieceResult) {
    let result: PieceResult | undefined;
    queued.push((authoritative) => {
        result = verb(authoritative);
    });
    step();
    if (!result) throw new Error("The verb did not run.");
    return result;
}

/** Sets the treasury to `coins`. */
function fund(rule: AuthoritativeStep, coins: number) {
    setTrait(rule, findTreasury(rule.world)!, TreasuryTrait, { coins });
}

/** Places a palm with the treasury holding its price, as the shop's
 *  Place does once the island affords it. */
function placeBought(rule: AuthoritativeStep, options: PlacePieceOptions) {
    fund(rule, palmPrice);
    return placePiece(rule, palm, options);
}

/** Why a palm may not stand at `cell` for `player`, or null. */
function judge(world: WritableWorld, player: PlayerEntity, cell: Cell) {
    return findPlaceRefusal(world, {
        player,
        piece: palm,
        cell,
        quarterTurns: 0,
    });
}

it("stands a palm on a free cell, turned, and never in a working place or the sea", async ({
    scene,
    createTestWorld,
}) => {
    const { world, step } = createTestWorld({ plugins, worldSaves });
    const base = await scene(IslandScene, world);
    openShore(world);
    const ada = await settleWrite(base, () =>
        addPlayer(world, { name: "Ada" }),
    );
    //  The first step closes the working places.
    step();

    expect(judge(world, ada, free)).toBeNull();
    const [plotX, plotZ] = standingPlot.centre;
    const closed = {
        refusal: BuildRefusal.NotAllowed,
        detail: workingPlaceLine,
    };
    expect(judge(world, ada, [plotX, 0, plotZ])).toEqual(closed);
    //  The main path, the cross path and the beach at the main path's foot.
    expect(judge(world, ada, [0, 0, 0])).toEqual(closed);
    expect(judge(world, ada, [20, 0, -6])).toEqual(closed);
    expect(judge(world, ada, [0, 0, 24])).toEqual(closed);
    //  The expansion land, so a palm never stands in its grove.
    const [landX, landZ] = expansionLand[0].centre;
    expect(judge(world, ada, [landX, 0, landZ])).toEqual(closed);
    expect(judge(world, ada, [0, 0, 80])).toEqual({
        refusal: BuildRefusal.Invalid,
        detail: seaLine,
    });

    const placed = runVerb(step, (rule) =>
        placeBought(rule, { cell: free, quarterTurns: 1 }),
    );
    expect(placed.entity?.get(PieceTrait)).toMatchObject({
        piece: "palm",
        quarterTurns: 1,
    });
});

it("buys a placed palm from the treasury, refuses one it cannot pay for, and moves it for nothing", async ({
    scene,
    createTestWorld,
}) => {
    const { world, step } = createTestWorld({ plugins, worldSaves });
    await scene(IslandScene, world);
    openShore(world);
    step();
    const coins = () => readTrait(findTreasury(world)!, TreasuryTrait)?.coins;

    const short = runVerb(step, (rule) => {
        fund(rule, palmPrice - 1);
        return placePiece(rule, palm, { cell: free });
    });
    expect(short.refusal).toBe(Refusal.NoResource);
    expect(coins()).toBe(palmPrice - 1);

    const bought = runVerb(step, (rule) => {
        fund(rule, palmPrice + 5);
        return placePiece(rule, palm, { cell: free });
    });
    expect(bought.entity).toBeDefined();
    expect(coins()).toBe(5);

    const moved = runVerb(step, (rule) =>
        movePiece(rule, bought.entity!, { cell: [free[0] + 2, 0, free[2]] }),
    );
    expect(moved.entity).toBeDefined();
    expect(coins()).toBe(5);
});

it("stores a palm and takes it out again for nothing, with an empty treasury", async ({
    scene,
    createTestWorld,
}) => {
    const { world, step } = createTestWorld({ plugins, worldSaves });
    const base = await scene(IslandScene, world);
    openShore(world);
    const ada = await settleWrite(base, () =>
        addPlayer(world, { name: "Ada" }),
    );
    step();
    const coins = () => readTrait(findTreasury(world)!, TreasuryTrait)?.coins;
    const bought = runVerb(step, (rule) =>
        placeBought(rule, { cell: free, placedBy: readPlayerId(ada) }),
    ).entity!;
    expect(coins()).toBe(0);
    expect(findRemoveRefusal(world, ada, bought, true)).toBeNull();
    runVerb(step, (rule) => storePiece(rule, bought));
    expect(bought.get(PieceTrait)!.isStored).toBe(true);

    const out: Cell = [free[0] + 2, 0, free[2]];
    expect(
        findPlaceRefusal(world, {
            player: ada,
            piece: palm,
            entity: bought,
            cell: out,
            quarterTurns: 0,
        }),
    ).toBeNull();
    expect(
        runVerb(step, (rule) => movePiece(rule, bought, { cell: out })).entity,
    ).toBe(bought);
    expect(coins()).toBe(0);
});

it("lets a visitor place a palm on a public island alone, and move, store, take out or remove none", async ({
    scene,
    createTestWorld,
}) => {
    const { world, step } = createTestWorld({ plugins, worldSaves });
    const base = await scene(IslandScene, world);
    openShore(world);
    const ben = await settleWrite(base, () =>
        addPlayer(world, { name: "Ben" }),
    );
    setWorldStanding(world, ben, WorldStanding.Visitor);
    step();
    const standing = runVerb(step, (rule) =>
        placeBought(rule, { cell: free }),
    ).entity!;
    const stored = runVerb(step, (rule) => {
        const bought = placeBought(rule, { cell: [free[0], 0, free[2] + 4] });
        return storePiece(rule, bought.entity!);
    }).entity!;
    const notAllowed = { refusal: BuildRefusal.NotAllowed };
    const refusals = () => [
        judge(world, ben, [free[0] + 2, 0, free[2]]),
        findMoveRefusal(world, ben, standing),
        findRemoveRefusal(world, ben, standing, false),
        findRemoveRefusal(world, ben, standing, true),
        findPlaceRefusal(world, {
            player: ben,
            piece: palm,
            entity: stored,
            cell: [free[0] + 2, 0, free[2]],
            quarterTurns: 0,
        }),
    ];

    setHeldWorld(world, {});
    expect(refusals()).toEqual(Array(5).fill(notAllowed));

    setHeldWorld(world, { isCreatorOwned: true });
    expect(refusals()).toEqual([null, ...Array(4).fill(notAllowed)]);

    //  A public island whose settings keep visitors from building.
    setHeldWorld(world, {
        isCreatorOwned: true,
        settings: { visitorsBuild: false },
    });
    expect(refusals()).toEqual(Array(5).fill(notAllowed));
});

it("keeps a placed palm after a restart", async ({
    scene,
    createTestWorld,
}) => {
    const { world, step } = createTestWorld({ plugins, worldSaves });
    const base = await scene(IslandScene, world);
    openShore(world);
    const session = createSaveSession(world, {
        account: () => ({ id: "ada" }),
        host: SaveHost.Page,
    });
    await settleWrite(base, () => session.load(null));
    const standing = runVerb(step, (rule) =>
        placeBought(rule, { cell: free }),
    ).entity!;
    const level = standing.get(PieceTrait)!.y;
    const read = session.read();
    if (!read?.ok) throw new Error("No record was handed out.");

    const { world: next, step: stepNext } = createTestWorld({
        plugins,
        worldSaves,
    });
    const nextBase = await scene(IslandScene, next);
    const loaded = await settleWrite(nextBase, () =>
        createSaveSession(next, {
            account: () => ({ id: "ada" }),
            host: SaveHost.Page,
        }).load(JSON.parse(JSON.stringify(read.record))),
    );
    expect(loaded.ok).toBe(true);
    //  The areas came back from the record, and a step closes no more.
    const closedCount =
        freshZones.length +
        expansionLand.length +
        paths.length +
        trailFootprint.length;
    expect(next.query(BuildAreaTrait)).toHaveLength(closedCount);
    stepNext();
    expect(next.query(BuildAreaTrait)).toHaveLength(closedCount);

    expect(
        findPieceAt(next, [free[0], level, free[2]], PieceSlot.Inside)?.get(
            PieceTrait,
        ),
    ).toMatchObject({ piece: "palm", isStored: false });
});

/** Each owner-less closed area's spot and size, as text, sorted. */
function readClosedAreas(world: WritableWorld) {
    return world
        .query(BuildAreaTrait, TransformTrait)
        .filter((entity) => {
            const area = entity.get(BuildAreaTrait)!;
            return (
                area.access === BuildAreaAccess.Closed && area.owner === null
            );
        })
        .map((entity) => {
            const { x, z } = entity.get(TransformTrait)!.position;
            return `${x},${z} ${String(entity.get(BuildAreaTrait)!.shape.size)}`;
        })
        .sort();
}

/** The layout's closed places, as `readClosedAreas` writes them. */
const layoutAreas = [
    ...freshZones,
    ...expansionLand,
    ...paths,
    ...trailFootprint,
]
    .map(({ centre, size }) => `${centre[0]},${centre[1]} ${size.join(",")}`)
    .sort();

it("matches an island's closed areas to the layout, whenever its record loads", async ({
    scene,
    createTestWorld,
}) => {
    const { world, step } = createTestWorld({ plugins, worldSaves });
    const base = await scene(IslandScene, world);
    openShore(world);
    const ada = await settleWrite(base, () =>
        addPlayer(world, { name: "Ada" }),
    );
    const session = createSaveSession(world, {
        account: () => ({ id: "ada" }),
        host: SaveHost.Page,
    });
    await settleWrite(base, () => session.load(null));
    step();
    expect(readClosedAreas(world)).toEqual(layoutAreas);
    const [plotX, plotZ] = standingPlot.centre;
    const [pathX, pathZ] = paths[0].centre;
    queued.push((rule) => {
        //  An area an older layout closed where the new one closes nothing,
        //  a second copy of a plot's, a claim of Ada's own, and the main
        //  path's area gone, as a layout that closed no path left it.
        const mainPath = findEntity(rule.world, areaQuery, (entity) => {
            const { x, z } = entity.get(TransformTrait)!.position;
            return x === pathX && z === pathZ;
        });
        if (mainPath) destroy(rule, mainPath);
        spawnBuildArea(rule, {
            position: [-5, 0, 13],
            shape: { size: [2, 2] },
            access: BuildAreaAccess.Closed,
            owner: null,
            guests: [],
        });
        spawnBuildArea(rule, {
            position: [plotX, 0, plotZ],
            shape: { size: plotSize },
            access: BuildAreaAccess.Closed,
            owner: null,
            guests: [],
        });
        spawnBuildArea(rule, {
            position: [-5, 0, -12],
            shape: { radius: 1 },
            access: BuildAreaAccess.Private,
            owner: readPlayerId(ada),
            guests: [],
        });
    });
    step();
    const read = session.read();
    if (!read?.ok) throw new Error("No record was handed out.");
    expect(readClosedAreas(world)).toHaveLength(layoutAreas.length + 1);

    //  One room loads the record before its first step, and one steps
    //  first, so it has closed the layout when the record's areas land.
    for (const isLate of [false, true]) {
        const { world: next, step: stepNext } = createTestWorld({
            plugins,
            worldSaves,
        });
        const nextBase = await scene(IslandScene, next);
        if (isLate) stepNext();
        await settleWrite(nextBase, () =>
            createSaveSession(next, {
                account: () => ({ id: "ada" }),
                host: SaveHost.Page,
            }).load(JSON.parse(JSON.stringify(read.record))),
        );
        stepNext();
        expect(readClosedAreas(next)).toEqual(layoutAreas);
        expect(
            next
                .query(BuildAreaTrait)
                .filter(
                    (entity) =>
                        entity.get(BuildAreaTrait)!.access ===
                        BuildAreaAccess.Private,
                ),
        ).toHaveLength(1);
    }
});

it("closes the expansion land on an island saved before it", async ({
    scene,
    createTestWorld,
}) => {
    const { world, step } = createTestWorld({ plugins, worldSaves });
    const base = await scene(IslandScene, world);
    openShore(world);
    const session = createSaveSession(world, {
        account: () => ({ id: "ada" }),
        host: SaveHost.Page,
    });
    await settleWrite(base, () => session.load(null));
    step();
    //  The island as an earlier layout saved it: no expansion land closed.
    queued.push((rule) => {
        for (const area of world.query(BuildAreaTrait, TransformTrait)) {
            const { x, z } = area.get(TransformTrait)!.position;
            if (
                expansionLand.some(
                    ({ centre }) => centre[0] === x && centre[1] === z,
                )
            )
                destroy(rule, area);
        }
    });
    step();
    const closedCount =
        freshZones.length +
        expansionLand.length +
        paths.length +
        trailFootprint.length;
    expect(world.query(BuildAreaTrait)).toHaveLength(
        closedCount - expansionLand.length,
    );
    //  A spot on the land clear of its boulders, whose colliders a palm
    //  may not stand in.
    const [landX, landZ] = readLandSpot(expansionLand[0], [-1.2, 3]).map(
        Math.round,
    );
    //  Ada's own palm on the land's ground, as that layout allowed.
    const firstAda = await settleWrite(base, () =>
        addPlayer(world, { name: "Ada" }),
    );
    const stranded = runVerb(step, (rule) =>
        placeBought(rule, {
            cell: [landX, 0, landZ],
            placedBy: readPlayerId(firstAda),
        }),
    ).entity!;
    const level = stranded.get(PieceTrait)!.y;
    const read = session.read();
    if (!read?.ok) throw new Error("No record was handed out.");

    const { world: next, step: stepNext } = createTestWorld({
        plugins,
        worldSaves,
    });
    const nextBase = await scene(IslandScene, next);
    await settleWrite(nextBase, () =>
        createSaveSession(next, {
            account: () => ({ id: "ada" }),
            host: SaveHost.Page,
        }).load(JSON.parse(JSON.stringify(read.record))),
    );
    const ada = await settleWrite(nextBase, () =>
        addPlayer(next, { name: "Ada" }),
    );
    stepNext();

    expect(next.query(BuildAreaTrait)).toHaveLength(closedCount);
    expect(judge(next, ada, [landX, 0, landZ])).toEqual({
        refusal: BuildRefusal.NotAllowed,
        detail: workingPlaceLine,
    });
    const palmInField = findPieceAt(
        next,
        [landX, level, landZ],
        PieceSlot.Inside,
    )!;
    expect(findMoveRefusal(next, ada, palmInField)).toBeNull();
});

it.for([
    //  At the site's east edge, beside the beach path, whose sand a
    //  palm may not take either.
    { name: "the pavilion's", site: pavilion, cell: [-5, 0, 22] as Cell },
    {
        name: "the bottle book shelf's",
        site: bookShelfZone,
        cell: [5, 0, 25] as Cell,
    },
    { name: "the counter's", site: counterZone, cell: [22, 0, 20] as Cell },
])(
    "moves a palm that stood on $name sand before it did to the sand beside it",
    async ({ site: closed, cell }, { scene, createTestWorld }) => {
        const { world, step } = createTestWorld({ plugins, worldSaves });
        const base = await scene(IslandScene, world);
        openShore(world);
        const session = createSaveSession(world, {
            account: () => ({ id: "ada" }),
            host: SaveHost.Page,
        });
        await settleWrite(base, () => session.load(null));
        step();
        const [siteX, siteZ] = closed.centre;
        //  The island as the layout before the site saved it: its area
        //  and the shelf, which stands last, gone and a palm on its sand, in
        //  one step, before the island closes the site again.
        const ada = await settleWrite(base, () =>
            addPlayer(world, { name: "Ada" }),
        );
        const stranded = runVerb(step, (rule) => {
            const site = findEntity(rule.world, areaQuery, (entity) => {
                const { x, z } = entity.get(TransformTrait)!.position;
                return x === siteX && z === siteZ;
            });
            if (site) destroy(rule, site);
            const shelf = findBottleBook(rule.world);
            if (shelf) destroy(rule, shelf);
            return placeBought(rule, { cell, placedBy: readPlayerId(ada) });
        }).entity!;
        expect(stranded.get(PieceTrait)).toMatchObject({ isStored: false });
        const read = session.read();
        if (!read?.ok) throw new Error("No record was handed out.");

        const { world: next, step: stepNext } = createTestWorld({
            plugins,
            worldSaves,
        });
        const nextBase = await scene(IslandScene, next);
        await settleWrite(nextBase, () =>
            createSaveSession(next, {
                account: () => ({ id: "ada" }),
                host: SaveHost.Page,
            }).load(JSON.parse(JSON.stringify(read.record))),
        );
        stepNext();

        const palms = next
            .query(PieceTrait)
            .map((entity) => entity.get(PieceTrait)!);
        expect(palms).toHaveLength(1);
        expect(palms[0].isStored).toBe(false);
        for (const zone of [...workZones, ...expansionLand, ...paths])
            expect(isInZone(zone, palms[0].x, palms[0].z, 0.4)).toBe(false);
        expect(
            Math.abs(palms[0].x - cell[0]) + Math.abs(palms[0].z - cell[2]),
        ).toBeLessThan(8);
    },
);

it("stores a palm that a plot the island buys holds, where no cell near it is free, and logs nobody's store", async ({
    scene,
    createTestWorld,
}) => {
    const { world, step } = createTestWorld({ plugins, worldSaves });
    const base = await scene(IslandScene, world);
    openShore(world);
    await settleWrite(base, () =>
        createSaveSession(world, {
            account: () => ({ id: "ada" }),
            host: SaveHost.Page,
        }).load(null),
    );
    await settleWrite(base, () => addPlayer(world, { name: "Ada" }));
    step();
    const plot = northEastLimes;
    const [centreX, centreZ] = plot.centre;
    const stranded = runVerb(step, (rule) =>
        placeBought(rule, { cell: [centreX, 0, centreZ] }),
    ).entity!;
    //  Every cell within the move's reach of the plot holds a palm, so
    //  none is free when the plot closes.
    queued.push((rule) => {
        const reach = plot.size[0] / 2 + 9;
        for (let x = Math.ceil(centreX - reach); x <= centreX + reach; x++)
            for (let z = Math.ceil(centreZ - reach); z <= centreZ + reach; z++)
                if (!isInZone(plot, x, z, 0.5))
                    placeBought(rule, { cell: [x, 0, z] });
    });
    step();

    queued.push((rule) =>
        setTrait(rule, findJuicery(rule.world)!, JuiceryTrait, {
            northEastLimes: true,
        }),
    );
    step();
    step();
    expect(stranded.get(PieceTrait)!.isStored).toBe(true);
    expect(
        readIslandLog(world).some(
            (entry) => entry.action === IslandAction.Stored,
        ),
    ).toBe(false);
});

it("leaves a plot for sale open to a palm, and moves it out as the island buys the plot", async ({
    scene,
    createTestWorld,
}) => {
    const { world, step } = createTestWorld({ plugins, worldSaves });
    const base = await scene(IslandScene, world);
    openShore(world);
    await settleWrite(base, () =>
        createSaveSession(world, {
            account: () => ({ id: "ada" }),
            host: SaveHost.Page,
        }).load(null),
    );
    const ada = await settleWrite(base, () =>
        addPlayer(world, { name: "Ada" }),
    );
    step();
    const plot = northEastLimes;
    const cell: Cell = [plot.centre[0], 0, plot.centre[1]];
    expect(judge(world, ada, cell)).toBeNull();
    runVerb(step, (rule) =>
        placeBought(rule, { cell, placedBy: readPlayerId(ada) }),
    );

    queued.push((rule) =>
        setTrait(rule, findJuicery(rule.world)!, JuiceryTrait, {
            northEastLimes: true,
        }),
    );
    step();
    step();
    expect(readClosedAreas(world)).toContain(
        `${plot.centre[0]},${plot.centre[1]} ${plot.size.join(",")}`,
    );
    const [moved] = world
        .query(PieceTrait)
        .map((entity) => entity.get(PieceTrait)!);
    expect(moved.isStored).toBe(false);
    expect(isInZone(plot, moved.x, moved.z, 0.4)).toBe(false);
    expect(judge(world, ada, cell)).toEqual({
        refusal: BuildRefusal.NotAllowed,
        detail: workingPlaceLine,
    });
});
