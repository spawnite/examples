import {
    GroundPaint,
    GroundHeights,
    GroundHeightsBlend,
    readMap,
    requireHeightfieldMap,
} from "@spawnite/engine";
import { useEffect } from "react";
import { readIslandLevel } from "../juice/upgrades";
import { preloadLevel, readLevelBeach, readLevelHeights } from "../land/shores";
import { useJuicery } from "../views/ChainViews";

//  The island's shore at its level: the map's land outside the level's
//  shore sunk to a beach, its shallows and the seabed, on the room and on
//  every page from the level the room streams, so a page that joins later
//  stands on the same island, and an upgrade grows it for everyone. The
//  full island mounts none and stands on the map as it is. Each level
//  builds the next one's shore in slices between frames, so its upgrade
//  reads the shore whole.

export function IslandShore() {
    const level = readIslandLevel(useJuicery());
    const map = requireHeightfieldMap(readMap("island"), "island");
    useEffect(() => preloadLevel(map, level + 1), [map, level]);
    const height = readLevelHeights(map, level);
    if (!height) return null;
    const beach = readLevelBeach(map, level);
    return (
        <>
            <GroundHeights
                //  One GroundHeights a level, each with its own height function.
                key={level}
                height={height}
                blend={GroundHeightsBlend.Min}
                //  The sunk cells take the map's seabed rules rather than
                //  the lawn the map paints there.
                ignoreMapPaint
            />
            {/*  The beach's sand as paint rather than a shore rule in the
                 map, which would also sand today's cliff foot, so the
                 full island stays the map's own. */}
            <GroundPaint material="sand" positions={beach.sand} />
            <GroundPaint material="wet-sand" positions={beach.wetSand} />
        </>
    );
}
