// @vitest-environment node
//  What falls round a home that goes by a room path, among four homes
//  inside one 45 m read, as three or four homes of one group stand: a pack
//  of a whole home, a cascade from its ground-floor walls, and its top piece.
//  Each case runs twice, once on the settle and once on the settle as it
//  read the pieces before it read them once a settle, kept below as the
//  oracle, and every removal must come on the same tick in the same order.
import { describe, expect, it, vi } from "vitest";
import {
    box,
    definePrefab,
    readEvents,
    readTickIndex,
    spawn,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import { runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import {
    demolishPiece,
    PieceRemovedEvent,
    PieceTrait,
} from "@spawnite/engine/building";
import {
    listBenchHomePieces,
    standBenchPiece,
} from "../../src/home/benchBuilt";
import {
    listCornerMetres,
    PieceKind,
    pieceShapes,
    readPlacedRecord,
    type PlacedPiece,
} from "../../src/home/layout";
import { HomePiece } from "../../src/home/pieces";
import { createGroundProbe, listHomePieces } from "../../src/home/rules";
import { homeMetres } from "../../src/home/settle";
import {
    listProbePoints,
    readSupport,
    Support,
    type GroundProbe,
} from "../../src/home/structure";
import { countHeldByPiece, demolishVetted } from "../../src/home/takedown";

import { openNight } from "../night/scene";

const mode = vi.hoisted(() => ({
    isOracle: false,
    log: [] as string[],
    listed: null as Set<unknown> | null,
}));

//  Notes every piece a near query answers while `mode.listed` is set.
vi.mock("@spawnite/engine/building", async (importOriginal) => {
    const building =
        await importOriginal<typeof import("@spawnite/engine/building")>();
    return {
        ...building,
        listPiecesNear: (
            ...args: Parameters<typeof building.listPiecesNear>
        ) => {
            const found = building.listPiecesNear(...args);
            for (const entity of found) mode.listed?.add(entity);
            return found;
        },
    };
});

vi.mock("../../src/home/settle", async (importOriginal) => {
    const settle =
        await importOriginal<typeof import("../../src/home/settle")>();
    return {
        ...settle,
        settleHomes: (step: AuthoritativeStep) =>
            mode.isOracle ? settleBefore(step) : settle.settleHomes(step),
    };
});

/** The settle as it was: each fall's neighbours listed on their own, and
 *  each piece judged against an array of every other. */
function settleBefore(step: AuthoritativeStep) {
    const world = step.world;
    const fallen: [number, number][] = [];
    for (const { record } of readEvents(step, PieceRemovedEvent)) {
        if (record.player !== null) continue;
        const placed = readPlacedRecord({ ...record, piece: record.name });
        if (placed) fallen.push(listCornerMetres(placed)[0]);
    }
    if (fallen.length === 0) return;
    const isGroundAt = createGroundProbe(world);
    for (let round = 0; round < 64 && fallen.length > 0; round++) {
        const seen = new Set<Entity>();
        const near = fallen.flatMap(([x, z]) =>
            listHomePieces(world, x, z, homeMetres).filter(({ entity }) => {
                if (seen.has(entity)) return false;
                seen.add(entity);
                return true;
            }),
        );
        fallen.length = 0;
        const supports = readSupportsBefore(
            near.map(({ placed }) => placed),
            isGroundAt,
        );
        near.forEach(({ entity, placed }, index) => {
            if (supports[index] !== Support.None || !entity.isAlive()) return;
            if (!("refusal" in demolishPiece(step, entity)))
                fallen.push(listCornerMetres(placed)[0]);
        });
    }
}

/** `readSupports` as it was, each piece judged against the others held. */
function readSupportsBefore(
    pieces: readonly PlacedPiece[],
    isGroundAt: GroundProbe,
): Support[] {
    const rows = pieces.map((placed) => ({
        placed,
        support: Support.None,
        isGrounded: readSupport(placed, [], isGroundAt) === Support.Held,
    }));
    let isChanged = true;
    while (isChanged) {
        isChanged = false;
        for (const row of rows) {
            if (row.support === Support.Held) continue;
            const others = rows.filter(
                (other) => other !== row && other.support !== Support.None,
            );
            const support = readSupport(
                row.placed,
                others,
                () => row.isGrounded,
            );
            if (support > row.support) {
                row.support = support;
                isChanged = true;
            }
        }
    }
    return rows.map(({ support }) => support);
}

/** Four homes of `count` pieces, 30 m apart, each inside the others'
 *  45 m read. */
async function openCluster(count: number) {
    const night = await openNight({ second: 600 });
    const places: [number, number][] = [
        [-35, -35],
        [-5, -35],
        [-35, -5],
        [-5, -5],
    ];
    const shape = listBenchHomePieces(count, 6);
    const homes: Entity[][] = [];
    const run = (system: (step: AuthoritativeStep) => void) =>
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            system,
        );
    run((step) => {
        for (const [x, z] of places)
            homes.push(
                shape.map((piece) => standBenchPiece(step, piece, x, z)),
            );
    });
    for (let tick = 0; tick < 30; tick++) night.step(1 / 60);
    return { night, homes, run };
}

const placedOf = (piece: Entity) => {
    const record = piece.get(PieceTrait);
    const placed = record && readPlacedRecord(record);
    if (!placed) throw new Error("No placed piece.");
    return placed;
};

const acts: Record<
    string,
    (step: AuthoritativeStep, home: Entity[], homes: Entity[][]) => void
> = {
    //  As a pack takes a home: every piece in one step, the last first.
    pack: (step, home) => {
        for (const piece of [...home].reverse())
            if (piece.isAlive()) demolishPiece(step, piece);
    },
    //  The home's ground-floor walls, so what they hold falls after.
    walls: (step, home) => {
        const low = Math.min(...home.map((one) => placedOf(one).cell[1]));
        for (const piece of home) {
            const placed = placedOf(piece);
            if (
                pieceShapes[placed.piece].kind === PieceKind.Wall &&
                placed.cell[1] === low
            )
                demolishPiece(step, piece);
        }
    },
    top: (step, home) => {
        demolishPiece(step, home[home.length - 1]);
    },
    //  Two homes packed in one step, as a pack sweep takes every due
    //  home on one tick: their falls lie in several squares of the
    //  settle's read.
    two: (step, home, homes) => {
        for (const one of [homes[0], home])
            for (const piece of [...one].reverse())
                if (piece.isAlive()) demolishPiece(step, piece);
    },
};

/** Notes each removal `step` reads into `log`: the tick its event was
 *  emitted on, counted from the first removal noted, then `name`'s line. */
function noteRemovals(
    step: AuthoritativeStep,
    log: string[],
    name: (record: {
        name: string;
        x: number;
        y: number;
        z: number;
        quarterTurns: number;
    }) => string,
    from: { tick: number | null },
) {
    for (const { record, tick } of readEvents(step, PieceRemovedEvent)) {
        from.tick ??= readTickIndex(tick);
        log.push(`${readTickIndex(tick) - from.tick} ${name(record)}`);
    }
}

/** Every removal from the act's step on, by the tick its event was
 *  emitted on, its piece and its cell, in order. */
async function runCase(count: number, act: string, isOracle: boolean) {
    mode.isOracle = isOracle;
    const { homes, run } = await openCluster(count);
    const log: string[] = [];
    const from = { tick: null };
    run((step) => acts[act](step, homes[3], homes));
    for (let at = 0; at < 6; at++)
        run((step) =>
            noteRemovals(
                step,
                log,
                (record) =>
                    `${record.name} ${record.x},${record.y},${record.z}/${record.quarterTurns}`,
                from,
            ),
        );
    mode.isOracle = false;
    return {
        log,
        standing: homes.map(
            (home) => home.filter((one) => one.isAlive()).length,
        ),
    };
}

describe("a settle among four homes", () => {
    for (const count of [50, 150])
        for (const act of Object.keys(acts))
            it(`takes down what the settle before took, in its order, on its tick: ${act}, homes of ${count}`, async () => {
                const before = await runCase(count, act, true);
                const after = await runCase(count, act, false);
                expect(after.log).toEqual(before.log);
                expect(after.standing).toEqual(before.standing);
                //  The case is one where the settle has work: a removal on
                //  a tick after the act's, for the cascades.
                expect(before.log.length).toBeGreaterThan(0);
                if (act === "walls")
                    expect(
                        before.log.some((line) => !line.startsWith("0 ")),
                    ).toBe(true);
            }, 240_000);
});

/** A ground wall, and 43 m from it a floor on a wall past the settle's
 *  45 m read with a torch on the floor past it too: by each piece's first
 *  corner, as the read measures. */
const reach: PlacedPiece[] = [
    { piece: HomePiece.Wall, cell: [0, 0, 0], quarterTurns: 0 },
    { piece: HomePiece.Floor, cell: [21, 6, 4], quarterTurns: 0 },
    { piece: HomePiece.Wall, cell: [23, 0, 4], quarterTurns: 0 },
    { piece: HomePiece.Torch, cell: [22, 6, 5], quarterTurns: 0 },
];

/** Every removal after the ground wall of `reach` comes down. */
async function runReach(isOracle: boolean) {
    mode.isOracle = isOracle;
    const night = await openNight({ second: 600 });
    const run = (system: (step: AuthoritativeStep) => void) =>
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            system,
        );
    let pieces: Entity[] = [];
    run((step) => {
        pieces = reach.map((piece) => standBenchPiece(step, piece, -40, 0));
    });
    run((step) => demolishPiece(step, pieces[0]));
    const log: string[] = [];
    const from = { tick: null };
    for (let at = 0; at < 4; at++)
        run((step) => noteRemovals(step, log, ({ name }) => name, from));
    mode.isOracle = false;
    return { log, standing: pieces.map((piece) => piece.isAlive()) };
}

describe("a settle whose falls reach past its first read", () => {
    it("drops the floor read in the first round, then in the next round the torch it held, as the settle before did", async () => {
        const [, floor, wall, torch] = reach;
        const far = (placed: PlacedPiece) =>
            Math.hypot(...listCornerMetres(placed)[0]);
        expect(far(floor)).toBeLessThanOrEqual(homeMetres);
        expect(far(wall)).toBeGreaterThan(homeMetres);
        expect(far(torch)).toBeGreaterThan(homeMetres);
        const before = await runReach(true);
        const after = await runReach(false);
        expect(after).toEqual(before);
        //  The floor falls with its wall outside the first round's read,
        //  and the torch only once the next round reads round the floor.
        expect(after.log).toEqual([
            `0 ${HomePiece.Wall}`,
            `1 ${HomePiece.Floor}`,
            `1 ${HomePiece.Torch}`,
        ]);
        expect(after.standing).toEqual([false, false, true, false]);
    }, 240_000);
});

/** A layout stood at `x`, `z` on the night's ground, with a rock under
 *  the probe point `rockUnder` of piece `rockOn` where asked. */
type Layout = {
    pieces: PlacedPiece[];
    x: number;
    z: number;
    rockOn?: number;
};

/** A rock of its own: scenery the ground probe meets that is no ground. */
const rockPrefab = definePrefab("settleClusterRock", {
    collider: { shape: box({ size: [4, 1, 4] }) },
});

/** Every removal after piece `act` of `layout` comes down, and which
 *  pieces stand after. */
async function runLayout(layout: Layout, act: number, isOracle: boolean) {
    mode.isOracle = isOracle;
    const night = await openNight({ second: 600 });
    const run = (system: (step: AuthoritativeStep) => void) =>
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            system,
        );
    let pieces: Entity[] = [];
    run((step) => {
        pieces = layout.pieces.map((piece) =>
            standBenchPiece(step, piece, layout.x, layout.z),
        );
        if (layout.rockOn === undefined) return;
        //  Its top 0.4 m under the piece's middle: in the probe's reach.
        const [x, y, z] = listProbePoints(placedOf(pieces[layout.rockOn]))[0];
        spawn(step, rockPrefab, { position: [x, y - 0.9, z] });
    });
    run((step) => demolishPiece(step, pieces[act]));
    const log: string[] = [];
    const from = { tick: null };
    for (let at = 0; at < 4; at++)
        run((step) => noteRemovals(step, log, ({ name }) => name, from));
    mode.isOracle = false;
    return { log, standing: pieces.map((piece) => piece.isAlive()) };
}

/** Runs `layout` on the oracle and the head, and answers the head's. */
async function runBoth(layout: Layout, act: number) {
    const before = await runLayout(layout, act, true);
    const after = await runLayout(layout, act, false);
    expect(after).toEqual(before);
    return after;
}

//  A wall, a gable roof on its top, the next gable roof along the
//  ridge, which only the first holds, and a torch on the ground.
const ridge: Layout = {
    pieces: [
        { piece: HomePiece.Wall, cell: [0, 0, 0], quarterTurns: 0 },
        { piece: HomePiece.GableRoof, cell: [0, 6, 0], quarterTurns: 0 },
        { piece: HomePiece.GableRoof, cell: [2, 6, 0], quarterTurns: 0 },
        { piece: HomePiece.Torch, cell: [6, 0, 0], quarterTurns: 0 },
    ],
    x: -40,
    z: 0,
};

describe("a settle by the rules of gable ridges, footings and rocks", () => {
    it("keeps a gable roof that rests along its ridge through a settle, and drops it when the wall under the first comes down", async () => {
        expect((await runBoth(ridge, 3)).standing).toEqual([
            true,
            true,
            true,
            false,
        ]);
        expect((await runBoth(ridge, 0)).standing).toEqual([
            false,
            false,
            false,
            true,
        ]);
    }, 240_000);

    //  A floor on a slope the ground meets under two corners alone, and a
    //  floor beside it the ground meets nowhere, which reaches from it.
    const slope = (withTorch: boolean): Layout => ({
        pieces: [
            { piece: HomePiece.Floor, cell: [0, 0, 0], quarterTurns: 0 },
            { piece: HomePiece.Floor, cell: [2, 0, 0], quarterTurns: 0 },
            { piece: HomePiece.Torch, cell: [3, 0, 1], quarterTurns: 0 },
            ...(withTorch
                ? [
                      {
                          piece: HomePiece.Torch,
                          cell: [0, 0, 0],
                          quarterTurns: 0,
                      } as PlacedPiece,
                  ]
                : []),
        ],
        x: -50,
        z: 0,
    });

    it("keeps a floor the ground holds on a slope, and the floor that reaches from it, through a settle", async () => {
        const after = await runBoth(slope(true), 3);
        expect(after.standing).toEqual([true, true, true, false]);
    }, 240_000);

    it("drops the floor that reached from a slope's floor when that floor comes down", async () => {
        const after = await runBoth(slope(false), 0);
        expect(after.standing).toEqual([false, false, false]);
    }, 240_000);

    //  A floor 1 m over flat ground, past the probe's reach, a torch on
    //  it, and a torch on the ground whose take-down settles round it.
    const raised = (hasRock: boolean): Layout => ({
        pieces: [
            { piece: HomePiece.Floor, cell: [0, 2, 0], quarterTurns: 0 },
            { piece: HomePiece.Torch, cell: [1, 2, 1], quarterTurns: 0 },
            { piece: HomePiece.Torch, cell: [4, 0, 0], quarterTurns: 0 },
        ],
        x: -40,
        z: 0,
        rockOn: hasRock ? 0 : undefined,
    });

    it("keeps a floor a rock of its own holds through a settle, and drops it with no rock", async () => {
        expect((await runBoth(raised(true), 2)).standing).toEqual([
            true,
            true,
            false,
        ]);
        expect((await runBoth(raised(false), 2)).standing).toEqual([
            false,
            false,
            false,
        ]);
    }, 240_000);
});

describe("a settle of falls far apart", () => {
    it("reads no piece standing between two falls 130 m apart, each more than 45 m from both", async () => {
        const night = await openNight({ second: 600 });
        const run = (system: (step: AuthoritativeStep) => void) =>
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                system,
            );
        const floor: PlacedPiece = {
            piece: HomePiece.Floor,
            cell: [0, 0, 0],
            quarterTurns: 0,
        };
        let pieces: Entity[] = [];
        run((step) => {
            pieces = [-60, 5, 70].map((x) =>
                standBenchPiece(step, floor, x, 0),
            );
        });
        const [, between] = pieces;
        mode.listed = new Set();
        run((step) => {
            demolishPiece(step, pieces[0]);
            demolishPiece(step, pieces[2]);
        });
        for (let at = 0; at < 2; at++) run(() => undefined);
        const listed = mode.listed;
        mode.listed = null;
        expect(listed.has(between)).toBe(false);
        expect(between.isAlive()).toBe(true);
    }, 240_000);
});

describe("the bench's churn taking a piece down", () => {
    it("takes a top piece down past the veto with no settle after it, so what stood on nothing nearby stays", async () => {
        const { homes, run } = await openCluster(150);
        //  The cluster's third home stands pieces on nothing where its
        //  ground slopes, which a settle round its neighbours takes down.
        const standing = () =>
            homes.map((home) => home.filter((one) => one.isAlive()).length);
        const before = standing();
        let answer: ReturnType<typeof demolishVetted> | undefined;
        run((step) => {
            answer = demolishVetted(step, homes[3][homes[3].length - 1]);
        });
        for (let at = 0; at < 3; at++) run(() => undefined);
        expect(answer).toBeNull();
        expect(standing()).toEqual([
            before[0],
            before[1],
            before[2],
            before[3] - 1,
        ]);
    }, 240_000);

    it("passes over two vetted take-downs of a piece at one place in one step, so no settle follows either", async () => {
        const night = await openNight({ second: 600 });
        const run = (system: (step: AuthoritativeStep) => void) =>
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                system,
            );
        //  A floor 5 m up nearby, which nothing holds: a settle there would
        //  take it down.
        let floating: Entity | undefined;
        run((step) => {
            floating = standBenchPiece(
                step,
                { piece: HomePiece.Floor, cell: [4, 10, 0], quarterTurns: 0 },
                -40,
                0,
            );
        });
        //  As the churn's last site takes its home of one piece down and
        //  builds it again within a step: a floor on the ground, taken
        //  down, stood again at its place and taken down again.
        const floor: PlacedPiece = {
            piece: HomePiece.Floor,
            cell: [0, 0, 0],
            quarterTurns: 0,
        };
        const answers: ReturnType<typeof demolishVetted>[] = [];
        run((step) => {
            for (let time = 0; time < 2; time++)
                answers.push(
                    demolishVetted(step, standBenchPiece(step, floor, -40, 0)),
                );
        });
        const log: string[] = [];
        const from = { tick: null };
        for (let at = 0; at < 3; at++)
            run((step) => noteRemovals(step, log, ({ name }) => name, from));
        expect(answers).toEqual([null, null]);
        expect(log).toEqual([`0 ${HomePiece.Floor}`, `0 ${HomePiece.Floor}`]);
        expect(floating?.isAlive()).toBe(true);
    }, 240_000);

    it("refuses the wall under a ridge of gable roofs, counting both roofs it holds", async () => {
        const night = await openNight({ second: 600 });
        const run = (system: (step: AuthoritativeStep) => void) =>
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                system,
            );
        let pieces: Entity[] = [];
        run((step) => {
            pieces = ridge.pieces.map((piece) =>
                standBenchPiece(step, piece, ridge.x, ridge.z),
            );
        });
        const [wall] = pieces;
        let answer: ReturnType<typeof demolishVetted> | undefined;
        run((step) => {
            answer = demolishVetted(step, wall);
        });
        expect(answer).toEqual({ heldCount: 2 });
        expect(pieces.map((piece) => piece.isAlive())).toEqual([
            true,
            true,
            true,
            true,
        ]);
    }, 240_000);

    it("refuses a piece that holds another up, by the count the veto reads, and it stands", async () => {
        const { night, homes, run } = await openCluster(50);
        const holding = homes[0]
            .map((piece) => ({
                piece,
                held: countHeldByPiece(night.world, piece, placedOf(piece)),
            }))
            .find(({ held }) => held > 0);
        if (!holding) throw new Error("No piece holds another up.");
        let answer: ReturnType<typeof demolishVetted> | undefined;
        run((step) => {
            answer = demolishVetted(step, holding.piece);
        });
        expect(answer).toEqual({ heldCount: holding.held });
        expect(holding.piece.isAlive()).toBe(true);
    }, 240_000);
});
