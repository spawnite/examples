import {
    MapImageBakeState,
    type BakeMapImageOptions,
    startMapImageBake,
    type MapImage,
    type MapImageBake,
    type World,
} from "@spawnite/engine";
import { readDepthPastLine } from "../gathering/bands";
import {
    mapHillshade,
    mapPathReach,
    paintGround,
    readValleyHillshade,
} from "./mapGround";
import type { MapPoint } from "./mapMarks";
import {
    createCrownMask,
    drawCrown,
    isCrownOn,
    readCrownWood,
    readCrowns,
    type Crown,
    type CrownMask,
} from "./mapCrowns";

//  The ground round the reader's home, four times as sharp as the whole
//  valley's picture: where a player reads the map closest. Before a home
//  stands it follows the reader instead, so the map round them is sharp
//  while they choose where to plant. It is baked in
//  the background while the map is shut, about a millisecond a frame, so no
//  frame of the planting waits for it, and a map opened before it is whole
//  shows the rows baked so far over the valley's picture. Its woods are
//  `mapCrowns.ts`'s crowns, as the whole valley's are.

/** Metres the sharper ground spans round the home, and its pixels: half a
 *  metre each. */
export const homeGroundMetres = 600;
export const homeGroundPixels = 1200;
const pixelsPerMetre = homeGroundPixels / homeGroundMetres;
/** Rows each of the engine's paced bakes takes. Each bake measures its
 *  rows' path distances in one pass, which no budget can split: at 8 rows
 *  a Node bench's 1 ms turns on a build server kept to about 1.2 ms at the
 *  99th percentile, where 24 rows reached 2 to 3.7 ms (2026-11-30). */
export const bandRows = 8;

/** Metres the reader may stray from the spot the ground was baked round,
 *  with no home, before it follows them: a quarter of its span, so the
 *  view round them stays sharp to its edge. Metres its middle is rounded
 *  to, so a step moves nothing. */
export const spotKeepMetres = homeGroundMetres / 4;
const spotStepMetres = 25;

/** The spot the sharper ground is baked round: the home once one stands,
 *  else where the reader stands, kept from `current` while they stay
 *  within `spotKeepMetres` of it; null with neither. */
export function followGroundSpot(
    current: MapPoint | null,
    { home, reader }: { home: MapPoint | null; reader: MapPoint | null },
): MapPoint | null {
    if (home) return { x: home.x, z: home.z };
    if (!reader) return null;
    if (
        current &&
        Math.hypot(reader.x - current.x, reader.z - current.z) <= spotKeepMetres
    )
        return current;
    const round = (metres: number) =>
        Math.round(metres / spotStepMetres) * spotStepMetres;
    return { x: round(reader.x), z: round(reader.z) };
}

/** A bake of the ground round a home, on its way. */
export interface HomeGroundBake {
    world: World;
    home: MapPoint;
    /** The picture, its rows past `nextRow` still clear, and the paced
     *  bake of the band from `nextRow`, once started. */
    image: MapImage;
    nextRow: number;
    band: MapImageBake | null;
    /** The crowns over it, and the next to draw into the mask. */
    crowns: readonly Crown[];
    nextCrown: number;
    /** Each pixel's cover by its closest crown. */
    mask: CrownMask;
    /** Whether the forest had been planted as the bake started. */
    hasCanopy: boolean;
}

/** Starts the bake of the ground round `home`, which `advanceHomeGround`
 *  runs on a step at a time. */
export function startHomeGround(world: World, home: MapPoint): HomeGroundBake {
    const half = homeGroundMetres / 2;
    const bounds = {
        minX: home.x - half,
        minZ: home.z - half,
        maxX: home.x + half,
        maxZ: home.z + half,
    };
    const pixels = homeGroundPixels * homeGroundPixels;
    const canopy = readCrowns();
    const mask = createCrownMask({
        width: homeGroundPixels,
        height: homeGroundPixels,
        bounds,
    });
    return {
        world,
        home: { x: home.x, z: home.z },
        image: {
            width: homeGroundPixels,
            height: homeGroundPixels,
            data: new Uint8ClampedArray(pixels * 4),
            bounds,
        },
        nextRow: 0,
        band: null,
        crowns: canopy.filter((crown) => isCrownOn(mask, crown)),
        nextCrown: 0,
        mask,
        hasCanopy: canopy.length > 0,
    };
}

/** Which rows of the home's picture one bake covers. */
export interface HomeGroundRows {
    firstRow: number;
    rows: number;
}

/** What the engine's bake takes for `rows` rows of `bake`'s picture
 *  from `firstRow`: each band's, and the whole picture's in one call. */
export function readHomeGroundOptions(
    bake: HomeGroundBake,
    { firstRow, rows }: HomeGroundRows,
): BakeMapImageOptions {
    const { image, mask } = bake;
    const { minX, minZ, maxX } = image.bounds;
    return {
        width: homeGroundPixels,
        bounds: {
            minX,
            maxX,
            minZ: minZ + firstRow / pixelsPerMetre,
            maxZ: minZ + (firstRow + rows) / pixelsPerMetre,
        },
        hillshade: mapHillshade,
        hillshadeAt: readValleyHillshade,
        pathReach: mapPathReach,
        colorPixel: (sample, pixel) =>
            paintGround(sample, pixel, {
                depth: readDepthPastLine(sample.x, sample.z),
                ...readCrownWood(mask, sample.x, sample.z),
            }),
    };
}

/** Runs `bake` on for about `budgetMs` milliseconds, past it by one unit
 *  of work at most, and says whether it is whole: the crowns into the mask
 *  first, then the bands of rows, each landed band copied into the
 *  picture. `Infinity` bakes the rest. */
export function advanceHomeGround(
    bake: HomeGroundBake,
    budgetMs: number,
): boolean {
    const { image, crowns } = bake;
    //  Timed by the crown, since a crown's first draws run before the
    //  engine's compiler has warmed them, many times slower than the rest.
    const stopAt = performance.now() + budgetMs;
    while (bake.nextCrown < crowns.length) {
        drawCrown(bake.mask, crowns[bake.nextCrown++]);
        if (performance.now() >= stopAt) return false;
    }
    //  ponytail: one paced bake a band of `bandRows`, since the engine's
    //  `startMapImageBake` hands over no rows before it is whole and its own
    //  path band is a unit longer than a turn. A shared map-mark handle would replace both.
    while (bake.nextRow < homeGroundPixels) {
        if (performance.now() >= stopAt) return false;
        const rows = Math.min(bandRows, homeGroundPixels - bake.nextRow);
        //  A band's start reads the ground and checks its options, so the
        //  time left is read after it.
        bake.band ??= startMapImageBake(
            bake.world,
            readHomeGroundOptions(bake, { firstRow: bake.nextRow, rows }),
        );
        const left = stopAt - performance.now();
        if (left <= 0) return false;
        //  The engine stops a step where the time left cannot hold the
        //  longest its next unit took lately, which one unit the machine
        //  delayed keeps high for dozens of spans. Each call runs a unit at
        //  least, so the step asks again until its budget is spent.
        const state = bake.band.advance(left / 1000);
        if (state === MapImageBakeState.Baking) continue;
        if (state !== MapImageBakeState.Baked) return false;
        const band = bake.band.image;
        //  A deployed world with no heightfield gives a small clear picture,
        //  which leaves the band clear.
        if (band?.width === homeGroundPixels && band.height === rows)
            image.data.set(band.data, bake.nextRow * homeGroundPixels * 4);
        bake.nextRow += rows;
        bake.band = null;
    }
    return true;
}

/** Lets go of `bake`'s band, for a bake dropped before it is whole. */
function dropHomeGround(bake: HomeGroundBake | null) {
    bake?.band?.cancel();
}

/** The last ground baked round a home, by its world, and whether the
 *  forest stood as it was baked. */
const grounds = new WeakMap<
    World,
    { home: MapPoint; image: MapImage; hasCanopy: boolean }
>();
/** The bake under way, by its world. */
const bakes = new WeakMap<World, HomeGroundBake>();

const isSamePlace = (a: MapPoint, b: MapPoint) => a.x === b.x && a.z === b.z;

const isInBounds = (bounds: MapImage["bounds"], { x, z }: MapPoint) =>
    x >= bounds.minX &&
    x <= bounds.maxX &&
    z >= bounds.minZ &&
    z <= bounds.maxZ;

/** The ground baked round `home`: the whole picture once baked, else the
 *  last whole one while it still holds `reader`, as the reader walks off
 *  before a home, else the rows a bake under way has baked so far, as a
 *  picture of their own; undefined with none. A map that opens mid-bake
 *  lays the picture over the valley's. */
export function findHomeGround(
    world: World,
    home: MapPoint | null,
    reader?: MapPoint | null,
): MapImage | undefined {
    if (!home) return undefined;
    const ground = grounds.get(world);
    if (ground && isSamePlace(ground.home, home)) return ground.image;
    if (ground && reader && isInBounds(ground.image.bounds, reader))
        return ground.image;
    const bake = bakes.get(world);
    if (!bake || bake.nextRow === 0 || !isSamePlace(bake.home, home))
        return undefined;
    const { image, nextRow } = bake;
    return {
        width: image.width,
        height: nextRow,
        data: image.data.subarray(0, nextRow * image.width * 4),
        bounds: {
            ...image.bounds,
            maxZ: image.bounds.minZ + nextRow / pixelsPerMetre,
        },
    };
}

/** Whether the ground round `home` is baked, with the forest's crowns
 *  once they stand. ponytail: a crown felled, or ground painted, after the
 *  bake stays on it until the home moves, as on the whole valley's map;
 *  a bake again on each change would spend about a second of idle work. */
function isHomeGroundCurrent(world: World, home: MapPoint) {
    const ground = grounds.get(world);
    return (
        !!ground &&
        isSamePlace(ground.home, home) &&
        (ground.hasCanopy || readCrowns().length === 0)
    );
}

/** Seconds between looks at where the home stands, and how many looks a
 *  bake waits for the forest's crowns before it goes without. */
const lookSeconds = 1;
const crownLooks = 60;
/** Milliseconds a turn bakes for: one turn a frame, so a frame pays about
 *  this much. The whole picture is about 1 s of work in a Node bench on
 *  a build server, so about 17 s at 60 fps (an estimate, 2026-11-30). */
const turnBudget = 1;
/** Keeps the ground round the home `readHome` gives baked while
 *  `canBake` allows it, one turn of `turnBudget` a frame, from now until
 *  the answer is called. A frame's turn runs in its idle time; a frame
 *  that ends with none hands its turn to the start of the next, so a page
 *  with no idle time still bakes a turn a frame. */
export function keepHomeGround(
    world: World,
    readHome: () => MapPoint | null,
    canBake: () => boolean = () => true,
): () => void {
    //  The home a bake is wanted for, and the bake once set up.
    let wanted: MapPoint | null = null;
    let bake: HomeGroundBake | null = null;
    let looks = 0;
    //  The frame loop's request, the idle turn asked in a frame, the frames
    //  counted, and the frame whose turn has run.
    let frame: number | null = null;
    let idle: number | null = null;
    let frames = 0;
    let turnFrame = -1;
    const stopLoop = () => {
        if (frame !== null) window.cancelAnimationFrame(frame);
        if (idle !== null) window.cancelIdleCallback(idle);
        frame = null;
        idle = null;
    };
    const drop = () => {
        dropHomeGround(bake);
        if (bake && bakes.get(world) === bake)
            // eslint-disable-next-line replay/module-state -- the page's bake of the map's picture, which no room or replay reads
            bakes.delete(world);
        wanted = null;
        bake = null;
    };
    /** Runs one turn and says whether the bake wants another. */
    const runTurn = (): boolean => {
        turnFrame = frames;
        const home = readHome();
        if (!wanted || !home || !isSamePlace(wanted, home)) {
            drop();
            return false;
        }
        //  The next look that may bake goes on from here.
        if (!canBake()) return false;
        //  The set-up, its crowns read and its 8.6 MB allocated, is a
        //  turn's whole work.
        if (!bake) {
            bake = startHomeGround(world, wanted);
            // eslint-disable-next-line replay/module-state -- the page's bake of the map's picture, which no room or replay reads
            bakes.set(world, bake);
            return true;
        }
        if (!advanceHomeGround(bake, turnBudget)) return true;
        // eslint-disable-next-line replay/module-state -- the page's bake of the map's picture, which no room or replay reads
        grounds.set(world, {
            home: bake.home,
            image: bake.image,
            hasCanopy: bake.hasCanopy,
        });
        drop();
        return false;
    };
    const onIdle = () => {
        idle = null;
        //  The frame's turn ran at its start, handed on by the last.
        if (turnFrame === frames) return;
        if (!runTurn()) stopLoop();
    };
    const onFrame = () => {
        frame = null;
        frames++;
        let wantsMore = true;
        //  The last frame ended with no idle time: its turn runs now.
        if (idle !== null) {
            window.cancelIdleCallback(idle);
            idle = null;
            wantsMore = runTurn();
        } else if (typeof window.requestIdleCallback !== "function")
            //  No idle callback, as Safari: the turn runs in the frame.
            wantsMore = runTurn();
        if (!wantsMore) return stopLoop();
        if (typeof window.requestIdleCallback === "function")
            idle = window.requestIdleCallback(onIdle);
        frame = window.requestAnimationFrame(onFrame);
    };
    const look = () => {
        if (frame !== null || idle !== null || !canBake()) return;
        if (!wanted) {
            const home = readHome();
            if (!home || isHomeGroundCurrent(world, home)) return;
            //  The crowns stand once the forest is planted.
            if (readCrowns().length === 0 && looks++ < crownLooks) return;
            wanted = { x: home.x, z: home.z };
        }
        frame = window.requestAnimationFrame(onFrame);
    };
    const timer = window.setInterval(look, lookSeconds * 1000);
    return () => {
        window.clearInterval(timer);
        stopLoop();
        drop();
    };
}
