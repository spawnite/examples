import { Quaternion, Vector3 } from "three";
import {
    addTrait,
    createQuery,
    readEach,
    readEvents,
    readTickIndex,
    spawn,
    WorldOpenedEvent,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { PieceTrait, placePiece } from "@spawnite/engine/building";
import { LanternPieceTrait } from "../lantern/save";
import { homeSpacing, placeBenchHomes } from "../night/benchPlaces";
import { readGroundHeight } from "../night/ground";
import { readSceneSetting } from "../scenes/sceneTime";
import { homePieces } from "./kit";
import { TakeDownRefusalLine } from "./refusals";
import { demolishVetted } from "./takedown";
import {
    blockCells,
    readCellAt,
    readNearestLevel,
    readPieceCentre,
    readWallSpan,
    storeyLevels,
    type PlacedPiece,
} from "./layout";
import { Facing, HomePiece } from "./pieces";

//  A measuring setting: the bench stands that many built homes before its
//  window, so a row reads what a built-up world costs the room. Each home
//  is the kit's own entities with the building kit's record, as a player's
//  placement spawns them, placed by no player and checked by no rule.

/** The homes the bench stands and the pieces in each. */
export interface BuiltBench {
    /** Each home's pieces, nearest the Pine first. */
    homes: number[];
    /** Whether every piece stands in the step that reads the world's
     *  opening, `BENCH_BUILT_AT=opening`, as a game builds a new world
     *  there, so the room's first step carries their physics and
     *  navigation as it would a restored world's. */
    atOpening: boolean;
}

/** The room's `BENCH_BUILT`, such as `40x400`, or groups such as
 *  `5x480,10x240,40x60`: that many homes of that many pieces each, the
 *  groups in order, at the bench's home places nearest the Pine first. */
export function readBuiltBench(): BuiltBench | undefined {
    const setting = readSceneSetting("benchBuilt", "BENCH_BUILT");
    if (!setting) return undefined;
    const homes = readBuiltHomes(setting.value);
    if (!homes)
        throw new Error(
            `${setting.name} stands homes as <homes>x<pieces>, or groups of them joined by commas, such as 40x400 or 5x480,40x60, ${mostBenchPieces} pieces at most, not ${setting.value}.`,
        );
    const at = readSceneSetting("benchBuiltAt", "BENCH_BUILT_AT");
    if (at && at.value !== "opening")
        throw new Error(
            `${at.name} stands the homes at the world's opening, opening, or 400 a step from the first step where unset, not ${at.value}.`,
        );
    return { homes, atOpening: at !== undefined };
}

/** The most pieces a bench setting stands or builds, a guard against a
 *  slip in the setting. It sits past the building kit's 8,000 default
 *  world cap, which the bench's stand route does not pass through, so a
 *  row can stand past that cap on purpose. */
export const mostBenchPieces = 20_000;

/** Each home's pieces from `value`, such as `5x480,40x60`; undefined
 *  where a group is not <homes>x<pieces> of at least one each, or the
 *  homes hold more than `mostBenchPieces` in all. */
export function readBuiltHomes(value: string): number[] | undefined {
    const homes: number[] = [];
    let total = 0;
    for (const group of value.split(",")) {
        const match = /^(\d+)x(\d+)$/.exec(group.trim());
        const count = match ? Number(match[1]) : 0;
        const pieces = match ? Number(match[2]) : 0;
        if (count < 1 || pieces < 1) return undefined;
        total += count * pieces;
        if (total > mostBenchPieces) return undefined;
        for (let home = 0; home < count; home++) homes.push(pieces);
    }
    return homes;
}

/** Blocks across a bench home at most: 24 m, so a home, the churn's home
 *  half a home's spacing east of it and the next home stand apart, and a
 *  larger home rises by more storeys instead. */
export const benchHomeWidestBlocks = 6;

const placedPieces = createQuery(PieceTrait);

/** The pieces placed in `world`, walked with no array. */
export function countPlacedPieces(world: World): number {
    let count = 0;
    readEach(world, placedPieces, () => {
        count++;
    });
    return count;
}

/** Storeys a bench home rises to before its roof. */
const storeys = 4;

/** The pieces of a home of `count` pieces about cell 0, 0 and level 0:
 *  a square of floor blocks with walls round its edge, and past four
 *  blocks across a line of walls inside every second block, storey by
 *  storey, then its roof. The square is the smallest that holds `count`
 *  in four storeys and a roof, taken in that order until `count`. Past
 *  `widest` blocks across, the home rises by more storeys instead. Every
 *  piece stands as the home's structure holds it, so a fall nearby takes
 *  none down. */
export function listBenchHomePieces(
    count: number,
    widest = Infinity,
): PlacedPiece[] {
    const perStorey = (across: number) =>
        across * across + (4 + listInnerLines(across).length) * across;
    let blocks = 1;
    while (
        blocks < widest &&
        storeys * perStorey(blocks) + blocks * blocks < count
    )
        blocks++;
    let levels = storeys;
    while (levels * perStorey(blocks) + blocks * blocks < count) levels++;
    const half = (blocks * blockCells) / 2;
    const innerBlocks = listInnerLines(blocks);
    const inner = innerBlocks.map((block) => block * blockCells - half);
    //  Whether a wall stands under the block's edge: it holds the deck,
    //  and a deck beside it reaches from it.
    const isOnWall = (row: number, column: number) =>
        row === 0 ||
        column === 0 ||
        row === blocks - 1 ||
        column === blocks - 1 ||
        innerBlocks.some((line) => line === column || line === column + 1);
    const pieces: PlacedPiece[] = [];
    //  The decks a wall holds first, then those that reach from them, so
    //  each stands as it is placed, and as each is taken down in reverse.
    const decks = (piece: HomePiece, level: number) => {
        for (const isHeld of [true, false])
            for (let row = 0; row < blocks; row++)
                for (let column = 0; column < blocks; column++)
                    if (isOnWall(row, column) === isHeld)
                        pieces.push(
                            findDeck(
                                piece,
                                column * blockCells - half,
                                row * blockCells - half,
                                level,
                            ),
                        );
    };
    for (let storey = 0; storey < levels; storey++) {
        const level = storey * storeyLevels;
        decks(HomePiece.Floor, level);
        for (let along = -half; along < half; along += blockCells) {
            for (const [isAlongX, line] of [
                [true, -half],
                [true, half],
                [false, -half],
                [false, half],
            ] as const)
                pieces.push(findWall(isAlongX, line, along, level));
            for (const line of inner)
                pieces.push(findWall(false, line, along, level));
        }
    }
    decks(HomePiece.Roof, levels * storeyLevels);
    return pieces.slice(0, count);
}

/** The lines of walls along z inside a home `across` blocks wide, in
 *  blocks from its low x edge: every second block past four blocks, so
 *  every floor meets a wall under its edge or lies one block from one
 *  that does, as the home's structure holds a floor. */
function listInnerLines(across: number): number[] {
    const lines: number[] = [];
    if (across > 4)
        for (let block = 2; block < across; block += 2) lines.push(block);
    return lines;
}

/** The floor or roof whose block's low corner is cell `x`, `z`: the
 *  cell and turn whose centre the kit puts at the block's middle. */
function findDeck(
    piece: HomePiece,
    x: number,
    z: number,
    level: number,
): PlacedPiece {
    const centre = (x + blockCells / 2) * 2;
    const centreZ = (z + blockCells / 2) * 2;
    for (let dx = -1; dx <= 2; dx++)
        for (let dz = -1; dz <= 2; dz++) {
            const placed: PlacedPiece = {
                piece,
                cell: [x + dx, level, z + dz],
                quarterTurns: 0,
            };
            const [atX, , atZ] = readPieceCentre(placed);
            if (atX === centre && atZ === centreZ) return placed;
        }
    throw new Error(`No cell stands a ${piece} on the block at ${x}, ${z}.`);
}

/** The wall on the edge `line` along x where `isAlongX`, else along z,
 *  over the block from cell `along`: the cell and turn the kit's span
 *  reads there for a wall a block wide. */
function findWall(
    isAlongX: boolean,
    line: number,
    along: number,
    level: number,
): PlacedPiece {
    for (let turns = 0; turns < 4; turns++)
        for (let dx = -2; dx <= 2; dx++)
            for (let dz = -2; dz <= 2; dz++) {
                const cell: [number, number, number] = isAlongX
                    ? [along + dx, level, line + dz]
                    : [line + dx, level, along + dz];
                const span = readWallSpan(
                    blockCells,
                    storeyLevels,
                    cell,
                    turns,
                );
                if (
                    span.isAlongX === isAlongX &&
                    span.line === line &&
                    span.from === along &&
                    span.to === along + blockCells
                )
                    return { piece: HomePiece.Wall, cell, quarterTurns: turns };
            }
    throw new Error(`No cell stands a wall on line ${line} at ${along}.`);
}

/** Stands `shaped`, a piece of a bench home about cell 0, 0, in the home
 *  whose middle is at `x`, `z` on the ground there, linked to `lantern`
 *  where one is given, by no player and checked by no rule. */
export function standBenchPiece(
    step: AuthoritativeStep,
    shaped: PlacedPiece,
    x: number,
    z: number,
    lantern?: Entity,
): Entity {
    const base = readNearestLevel(readGroundHeight(step.world, x, z));
    const placed: PlacedPiece = {
        ...shaped,
        cell: [
            shaped.cell[0] + readCellAt(x),
            shaped.cell[1] + base,
            shaped.cell[2] + readCellAt(z),
        ],
    };
    const [cellX, cellY, cellZ] = placed.cell;
    return spawn(step, homePieces[placed.piece], {
        position: readPieceCentre(placed),
        rotation: turns[placed.quarterTurns & 3],
        traits: [
            PieceTrait({
                piece: placed.piece,
                x: cellX,
                y: cellY,
                z: cellZ,
                quarterTurns: placed.quarterTurns,
                variant: Facing.Wood,
                placedBy: "",
                isStored: false,
                storedBy: "",
            }),
            ...(lantern ? [LanternPieceTrait({ lantern })] : []),
        ],
    });
}

/** Pieces the bench stands a step, so no one step holds them all. */
const piecesPerStep = 400;

const up = new Vector3(0, 1, 0);
const turns = [0, 1, 2, 3].map((quarter) =>
    new Quaternion().setFromAxisAngle(up, quarter * (Math.PI / 2)),
);

//  Each world's progress, with the homes' places read once: a step after
//  the last home stands returns before any other work.
const standing = new WeakMap<
    World,
    {
        home: number;
        piece: number;
        shapes: Map<number, PlacedPiece[]>;
        places: [number, number][];
        isWaitTold: boolean;
        stood: number;
        /** Each home's pieces stood so far, by its place's index. */
        pieces: Entity[][];
        /** Each home's piece count, by its place's index. */
        homes: readonly number[];
    }
>();

//  Each world's lanterns planted on a built home's place, by the place,
//  whose night takes that home's pieces out and back.
const builtLinks = new WeakMap<World, Map<string, Entity>>();

const placeKey = ([x, z]: readonly [number, number]) => `${x},${z}`;

/** Links the built home on `place` to `lantern`, so its pieces go out with
 *  that lantern's night and come back, as a player's home does: those
 *  stood now, and the rest as they stand. */
export function linkBuiltHome(
    step: AuthoritativeStep,
    place: readonly [number, number],
    lantern: Entity,
) {
    const world = step.world;
    let links = builtLinks.get(world);
    if (!links) builtLinks.set(world, (links = new Map()));
    links.set(placeKey(place), lantern);
    const progress = standing.get(world);
    const home = progress?.places.findIndex(
        ([x, z]) => x === place[0] && z === place[1],
    );
    if (home === undefined || home < 0) return;
    for (const piece of progress?.pieces[home] ?? [])
        if (piece.isAlive())
            addTrait(step, piece, LanternPieceTrait, { lantern });
}

/** The built homes linked to a living lantern in `world`, and their
 *  pieces that stand linked to it now. */
export function readBuiltLinks(world: World) {
    const progress = standing.get(world);
    const links = builtLinks.get(world);
    let homes = 0;
    let pieces = 0;
    if (progress && links)
        for (const [index, place] of progress.places.entries()) {
            const lantern = links.get(placeKey(place));
            if (!lantern?.isAlive()) continue;
            homes++;
            for (const piece of progress.pieces[index] ?? [])
                if (
                    piece.isAlive() &&
                    piece.get(LanternPieceTrait)?.lantern === lantern
                )
                    pieces++;
        }
    return { homes, pieces };
}

/** Metres from `place` to the farthest centre of `pieces` stood there. */
export function readHomeReach(
    pieces: readonly PlacedPiece[],
    place: readonly [number, number],
): number {
    const [x, z] = place;
    let reach = 0;
    for (const shaped of pieces) {
        const [centreX, , centreZ] = readPieceCentre({
            ...shaped,
            cell: [
                shaped.cell[0] + readCellAt(x),
                shaped.cell[1],
                shaped.cell[2] + readCellAt(z),
            ],
        });
        reach = Math.max(reach, Math.hypot(centreX - x, centreZ - z));
    }
    return reach;
}

/** The built home on `place` in `world`, with the metres to its farthest
 *  piece, or undefined where none stands there. */
export function readBuiltHome(
    world: World,
    place: readonly [number, number],
): { place: readonly [number, number]; reach: number } | undefined {
    const progress = standing.get(world);
    const index = progress?.places.findIndex(
        ([x, z]) => x === place[0] && z === place[1],
    );
    if (!progress || index === undefined || index < 0) return undefined;
    const shape = readHomeShape(progress.shapes, progress.homes[index]);
    return {
        place: progress.places[index],
        reach: readHomeReach(shape, place),
    };
}

/** The built home linked to `lantern` in `world`, or undefined. */
export function readLinkedHome(world: World, lantern: Entity) {
    for (const [key, linked] of builtLinks.get(world) ?? [])
        if (linked === lantern) {
            const [x, z] = key.split(",").map(Number);
            return readBuiltHome(world, [x, z]);
        }
    return undefined;
}

/** The pieces a bench home of `count` stands, each size listed once. */
function readHomeShape(shapes: Map<number, PlacedPiece[]>, count: number) {
    let shape = shapes.get(count);
    if (!shape)
        shapes.set(
            count,
            (shape = listBenchHomePieces(count, benchHomeWidestBlocks)),
        );
    return shape;
}

/** Whether `world`'s built homes all stand, and how many pieces they
 *  hold; undefined where it stands none. */
export function readBuiltProgress(
    world: World,
): { isDone: boolean; stood: number } | undefined {
    const progress = standing.get(world);
    if (!progress) return undefined;
    return {
        isDone: progress.home >= progress.places.length,
        stood: progress.stood,
    };
}

/** Stands the next of `built`'s pieces, up to `piecesPerStep` a step:
 *  each home at its place on the ground there. */
export function standBenchHomes(step: AuthoritativeStep, built: BuiltBench) {
    const world = step.world;
    let progress = standing.get(world);
    if (!progress)
        standing.set(
            world,
            (progress = {
                home: 0,
                piece: 0,
                shapes: new Map(),
                places: placeBenchHomes(built.homes.length),
                isWaitTold: false,
                stood: 0,
                pieces: [],
                homes: built.homes,
            }),
        );
    const { places } = progress;
    if (progress.home >= places.length) return;
    let most = piecesPerStep;
    if (built.atOpening) {
        if (readEvents(step, WorldOpenedEvent).length === 0) {
            if (!progress.isWaitTold)
                console.log(
                    "BENCH_BUILT_AT=opening waits for the world's opening: run the bench with --world.",
                );
            progress.isWaitTold = true;
            return;
        }
        most = Infinity;
    }
    for (let made = 0; made < most && progress.home < places.length; made++) {
        const [x, z] = places[progress.home];
        const shape = readHomeShape(
            progress.shapes,
            built.homes[progress.home],
        );
        const piece = standBenchPiece(
            step,
            shape[progress.piece],
            x,
            z,
            builtLinks.get(world)?.get(placeKey(places[progress.home])),
        );
        (progress.pieces[progress.home] ??= []).push(piece);
        progress.stood++;
        if (++progress.piece === shape.length) {
            progress.piece = 0;
            progress.home++;
        }
    }
    if (progress.home >= places.length)
        console.log(
            `BENCH_BUILT stood ${places.length} homes of ${progress.stood} pieces${places.length < built.homes.length ? `, of the ${built.homes.length} it names: the valley holds no more places` : ""}${built.atOpening ? ` in the step the world opened, step ${readTickIndex(step.tick)}, ${countPlacedPieces(step.world)} pieces in the world` : ""}.`,
        );
}

/** The most pieces a second the placing bench places: ten for each of 100
 *  players. */
const mostPlacingPerSecond = 1_000;

/** The room's `BENCH_PLACING`, pieces a second the bench places through
 *  the building kit's own `placePiece`, as a system does: the kit's checks,
 *  the home's support and its walk of the pieces near, the spawn, the save
 *  and the event, with no player's light, level or materials. */
export function readPlacingBench(): number | undefined {
    const setting = readSceneSetting("benchPlacing", "BENCH_PLACING");
    if (!setting) return undefined;
    const perSecond = Number(setting.value);
    if (!(perSecond > 0 && perSecond <= mostPlacingPerSecond))
        throw new Error(
            `${setting.name} places that many pieces a second, above 0 and at most ${mostPlacingPerSecond}, such as 1 or 80, not ${setting.value}.`,
        );
    return perSecond;
}

/** The wall clock, which a measuring setting reads to time its own
 *  placements and its reports, never a rule of the game. */
function readWallMilliseconds() {
    // eslint-disable-next-line engine/wall-clock -- the bench's timer, outside the game's rules
    return performance.now();
}

/** The placing homes' size: 100 pieces, 12 m across, so each stands
 *  clear of the bench home west of it and the next place east. */
const placingHomePieces = 100;

const placing = new WeakMap<
    World,
    {
        owed: number;
        home: number;
        piece: number;
        shape: PlacedPiece[];
        places: [number, number][];
        placed: number;
        refused: Record<string, number>;
        milliseconds: number;
        longest: number;
        reportedAt: number;
    }
>();

/** Places `perSecond` pieces a second, owed across steps, each into a home
 *  half a home's spacing east of a bench home's place, nearest the Pine
 *  first, floor before walls so each stands on the last; prints its counts
 *  and its milliseconds each minute of the wall clock. */
export function placeBenchPieces(step: AuthoritativeStep, perSecond: number) {
    const world = step.world;
    let state = placing.get(world);
    if (!state)
        placing.set(
            world,
            (state = {
                owed: 0,
                home: 0,
                piece: 0,
                shape: listBenchHomePieces(placingHomePieces),
                places: placeBenchHomes(Infinity),
                placed: 0,
                refused: {},
                milliseconds: 0,
                longest: 0,
                reportedAt: readWallMilliseconds(),
            }),
        );
    state.owed += perSecond * step.deltaSeconds;
    const { places } = state;
    while (state.owed >= 1 && state.home < places.length) {
        state.owed -= 1;
        const [x, z] = places[state.home];
        const placeX = x + homeSpacing / 2;
        const shaped = state.shape[state.piece];
        const cell: [number, number, number] = [
            shaped.cell[0] + readCellAt(placeX),
            shaped.cell[1] +
                readNearestLevel(readGroundHeight(world, placeX, z)),
            shaped.cell[2] + readCellAt(z),
        ];
        const started = readWallMilliseconds();
        const result = placePiece(step, homePieces[shaped.piece], {
            cell,
            quarterTurns: shaped.quarterTurns,
            variant: Facing.Wood,
        });
        const spent = readWallMilliseconds() - started;
        state.milliseconds += spent;
        state.longest = Math.max(state.longest, spent);
        if (result.refusal !== undefined)
            state.refused[result.refusal] =
                (state.refused[result.refusal] ?? 0) + 1;
        else state.placed++;
        if (++state.piece === state.shape.length) {
            state.piece = 0;
            state.home++;
        }
    }
    const now = readWallMilliseconds();
    if (now - state.reportedAt < 60_000) return;
    const tried =
        state.placed +
        Object.values(state.refused).reduce((sum, count) => sum + count, 0);
    console.log(
        `BENCH_PLACING placed ${state.placed}, refused ${JSON.stringify(state.refused)}, ${(state.milliseconds / Math.max(tried, 1)).toFixed(3)} ms a placement, longest ${state.longest.toFixed(2)} ms, over ${((now - state.reportedAt) / 1000).toFixed(0)} s of the wall.`,
    );
    state.placed = 0;
    state.refused = {};
    state.milliseconds = 0;
    state.longest = 0;
    state.reportedAt = now;
}

/** The churn the room's `BENCH_CHURN` names: pieces a minute that players
 *  place and take down, built into a home of `BENCH_CHURN_HOME` pieces,
 *  100 by default, then taken down from its last piece, then the next
 *  home, each on a bench home's place that no built home holds, nearest
 *  the Pine first. Half its pieces are placements and half removals. */
export interface ChurnBench {
    perMinute: number;
    homePieces: number;
}

/** The room's `BENCH_CHURN` and `BENCH_CHURN_HOME`. */
export function readChurnBench(): ChurnBench | undefined {
    const setting = readSceneSetting("benchChurn", "BENCH_CHURN");
    if (!setting) return undefined;
    const perMinute = Number(setting.value);
    if (!(perMinute > 0 && perMinute <= mostChurnPerMinute))
        throw new Error(
            `${setting.name} places and takes down that many pieces a minute, above 0 and at most ${mostChurnPerMinute}, such as 120, not ${setting.value}.`,
        );
    const home = readSceneSetting("benchChurnHome", "BENCH_CHURN_HOME");
    const homePieces = home ? Number(home.value) : 100;
    if (
        !Number.isInteger(homePieces) ||
        homePieces < 1 ||
        homePieces > mostBenchPieces
    )
        throw new Error(
            `${home?.name} builds each churn home of that many pieces, from 1 to ${mostBenchPieces}, such as 100, not ${home?.value}.`,
        );
    return { perMinute, homePieces };
}

/** The most pieces a minute the churn places and takes down: each of 100
 *  players acting once a second. */
const mostChurnPerMinute = 6_000;

/** What a world's churn has done: placements, removals and refusals by
 *  their reason, since the room started. */
export interface ChurnCounts {
    placed: number;
    removed: number;
    refused: Record<string, number>;
}

const churning = new WeakMap<
    World,
    {
        owed: number;
        home: number;
        piece: number;
        shape: PlacedPiece[];
        places: [number, number][];
        standing: Entity[];
        isTakingDown: boolean;
        counts: ChurnCounts;
    }
>();

/** The churn's counts in `world`; undefined where it runs none. */
export function readChurnCounts(world: World): ChurnCounts | undefined {
    return churning.get(world)?.counts;
}

/** The places the churn builds on: the bench's home places past the
 *  first `built`, which the built homes hold. */
export function placeChurnHomes(built: number): [number, number][] {
    return placeBenchHomes(Infinity).slice(built);
}

/** Places or takes down `churn.perMinute` pieces a minute, owed across
 *  steps: placements through the building kit's own `placePiece` as a
 *  system calls it, with the kit's checks, the home's support, the spawn,
 *  the save and the event, and take-downs as a player's pass the support
 *  veto, with no settle after them. Its homes stand on the
 *  places past the first `built`. */
export function churnBenchPieces(
    step: AuthoritativeStep,
    churn: ChurnBench,
    built: number,
) {
    const world = step.world;
    let state = churning.get(world);
    if (!state)
        churning.set(
            world,
            (state = {
                owed: 0,
                home: 0,
                piece: 0,
                shape: listBenchHomePieces(
                    churn.homePieces,
                    benchHomeWidestBlocks,
                ),
                places: placeChurnHomes(built),
                standing: [],
                isTakingDown: false,
                counts: { placed: 0, removed: 0, refused: {} },
            }),
        );
    state.owed += (churn.perMinute / 60) * step.deltaSeconds;
    const { places, counts } = state;
    while (state.owed >= 1 && places.length > 0) {
        state.owed -= 1;
        if (state.isTakingDown) {
            //  As a player takes a home down: the last piece that holds no
            //  other up, past the support veto, so no settle follows it.
            takeDownChurnPiece(step, state.standing, counts);
            if (state.standing.length === 0) {
                state.isTakingDown = false;
                state.piece = 0;
                state.home = (state.home + 1) % places.length;
            }
            continue;
        }
        const [x, z] = places[state.home];
        const shaped = state.shape[state.piece];
        const result = placePiece(step, homePieces[shaped.piece], {
            cell: [
                shaped.cell[0] + readCellAt(x),
                shaped.cell[1] +
                    readNearestLevel(readGroundHeight(world, x, z)),
                shaped.cell[2] + readCellAt(z),
            ],
            quarterTurns: shaped.quarterTurns,
            variant: Facing.Wood,
        });
        if (result.refusal !== undefined) refuse(counts, result.refusal);
        else {
            counts.placed++;
            state.standing.push(result.entity);
        }
        if (++state.piece === state.shape.length)
            state.isTakingDown = state.standing.length > 0;
        if (state.piece === state.shape.length && !state.isTakingDown) {
            state.piece = 0;
            state.home = (state.home + 1) % places.length;
        }
    }
}

/** Takes down the last of `standing` that holds no other piece up, as a
 *  player's take-down must, and drops it from the list, with each the veto
 *  refused counted. Any gone already leave the list. */
function takeDownChurnPiece(
    step: AuthoritativeStep,
    standing: Entity[],
    counts: ChurnCounts,
) {
    for (let index = standing.length - 1; index >= 0; index--) {
        const entity = standing[index];
        if (!entity.isAlive()) {
            standing.splice(index, 1);
            continue;
        }
        const result = demolishVetted(step, entity);
        if (result === null) {
            standing.splice(index, 1);
            counts.removed++;
            return;
        }
        refuse(
            counts,
            "refusal" in result
                ? result.refusal
                : TakeDownRefusalLine.HoldsPieces,
        );
        if ("refusal" in result) {
            standing.splice(index, 1);
            return;
        }
    }
}

function refuse(counts: ChurnCounts, refusal: string) {
    counts.refused[refusal] = (counts.refused[refusal] ?? 0) + 1;
}
