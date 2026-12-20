import waterfallSplash from "@spawnite/assets/particles/waterfall-splash.json";
import { readMap, requireHeightfieldMap, useParticles } from "@spawnite/engine";
import { useLayoutEffect, useRef } from "react";
import { readIslandLevel } from "../juice/upgrades";
import { isOnLevelLand, readIslandOutline } from "../land/shores";
import { useJuicery } from "./ChainViews";

//  An upgrade's land lands in one frame, so a ring of white water breaks
//  along the new shore as it does, and the land reads as risen from the
//  sea; the level's pieces then rise on it, through `Rising`.
//  ponytail: the land itself appears at once, since each change of a
//  `GroundHeights` rebuilds the whole ground; an engine ease of the drawn
//  ground would let it grow.

/** The most splashes a shore throws, spread along the new land's edge, so
 *  it reads as land arriving and not as a blast. */
const mostSplashes = 14;
/** Metres past the old shore a point of the new one must lie to splash:
 *  the edge the land grew, not the shore it kept. */
const grownMetres = 2;
/** Metres above the sea a grown point may stand and still splash: a
 *  steep shore's first dry point can stand on its cliff, where a splash
 *  at the sea's height would hide in the ground. */
const splashHeight = 1;
/** How many times its authored size each splash plays at. */
const splashScale = 1.3;

/** At most `mostSplashes` of the grown shore's points, spread evenly
 *  along it. */
export function pickSplashes<Point>(grown: readonly Point[]): Point[] {
    const count = Math.min(grown.length, mostSplashes);
    return Array.from(
        { length: count },
        (_, splash) => grown[Math.floor((splash * grown.length) / count)],
    );
}

/** Splashes along the shore an upgrade grew, on each page that watched it. */
export function ShoreBurst() {
    const juicery = useJuicery();
    //  None before the island's record arrives, so a page that opens on
    //  a level throws nothing.
    const level = juicery ? readIslandLevel(juicery) : undefined;
    const particles = useParticles();
    const seen = useRef<number | undefined>(undefined);
    useLayoutEffect(() => {
        const was = seen.current;
        seen.current = level;
        if (was === undefined || level === undefined || level <= was) return;
        const map = requireHeightfieldMap(readMap("island"), "island");
        //  Each row's west and east ends; its third point is its top.
        const grown = readIslandOutline(map, level).filter(
            ([x, z, y], index) =>
                index % 3 !== 2 &&
                y <= splashHeight &&
                !isOnLevelLand(was, x, z, -grownMetres),
        );
        for (const [x, z] of pickSplashes(grown))
            particles.spawn(waterfallSplash, {
                at: { x, y: 0, z },
                scale: splashScale,
            });
    }, [level, particles]);
    return null;
}
