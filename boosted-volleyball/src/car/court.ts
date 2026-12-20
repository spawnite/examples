import type { World } from "@spawnite/engine/core";
import type { AppliedArena } from "../arena/arena";
import { readArenaNumbers } from "../arena/dimensions";
import {
    buildArenaSurface,
    buildOpenSurface,
    type ArenaSurface,
    type OpenGround,
} from "../arena/surface";
import { findSideAt, Side } from "../rules/sides";
import type { Tuning } from "../tuning/defaults";
import type { CarCourt } from "./sprung";

//  The court the sprung cars step against on each world, built once a
//  version of that world's arena, for the drive and for the views that
//  read the record, so a view imports no part of the drive. While a flight
//  circuit runs outdoors, the ground outside takes the court's place.

/** A world's court and what it was built from: the arena's version, or
 *  the tuning before the arena is built. */
interface BuiltCourt {
    from: number | Readonly<Tuning>;
    surface: ArenaSurface;
}

/** Each world's courts, one for the arena and one for each ground
 *  outdoors, since the room steps a car on each court of its own, and
 *  the surface the world's cars last stepped on. */
interface WorldCourts {
    byGround: Map<OpenGround | null, BuiltCourt>;
    last: ArenaSurface | null;
}

const courts = new WeakMap<World, WorldCourts>();
const viewCourt: { surface: ArenaSurface | null; side: Side } = {
    surface: null,
    side: Side.Orange,
};

function readWorldCourts(world: World): WorldCourts {
    let held = courts.get(world);
    if (!held) courts.set(world, (held = { byGround: new Map(), last: null }));
    return held;
}

/** The surface of `world`'s arena as it stands, or of the tuning's
 *  numbers before one is built, or the ground outdoors where `ground` is
 *  given, the arena standing on it. */
export function readCourtSurface(
    world: World,
    arena: Readonly<AppliedArena> | null,
    tuning: Readonly<Tuning>,
    ground: OpenGround | null = null,
): ArenaSurface {
    const from = arena ? arena.version : tuning;
    const held = readWorldCourts(world);
    const built = held.byGround.get(ground);
    if (built?.from === from) return (held.last = built.surface);
    const numbers = arena ?? readArenaNumbers(tuning);
    const surface = ground
        ? buildOpenSurface(numbers, ground)
        : buildArenaSurface(numbers);
    held.byGround.set(ground, { from, surface });
    return (held.last = surface);
}

/** The court a sprung car at `x` meets on `world`, written in place, or
 *  null before any car there has stepped: on `ground` where it is given,
 *  as a court's referee names its own, else the surface the world's cars
 *  last stepped on, which is a page's one court. */
export function readCarCourt(
    world: World,
    x: number,
    ground?: OpenGround | null,
): CarCourt | null {
    const held = courts.get(world);
    const surface =
        ground === undefined ? held?.last : held?.byGround.get(ground)?.surface;
    if (!surface) return null;
    viewCourt.surface = surface;
    viewCourt.side = findSideAt(x);
    return viewCourt as CarCourt;
}
