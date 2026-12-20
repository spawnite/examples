import { useWorld } from "@spawnite/engine";
import { useState } from "react";
import { caveLook } from "../kits/diorama-village";
import { FarmScene } from "../farm/FarmScene";
import { GatherableStand } from "../farm/GatherableStand";
import { readKeptMap } from "../farm/keptLand";
import { FarmMap } from "../farm/maps";
import { mineInsideStand } from "../farm/mineInside";
import { DriftPieces } from "../farm/MineDrift";
import { MineGeodes } from "../farm/MineGeodes";
import { MineLandmarks } from "../farm/MineLandmarks";
import { MinerWorkings } from "../farm/Miner";
import { MineRoom } from "../farm/mineRooms";
import { VeinGlint } from "../farm/VeinGlint";
import { mineInsidePlaces } from "../maps/mineInsidePlaces";

//  A room and `spawnite simulate` load this file alone, so it exports the
//  game's plugins.
export { game } from "../game";

/** The mine's inside, 66 by 19 cells of rock holding its three rooms
 *  apart, west to east, each entered and left at its own door: the
 *  flooded drift behind the west mouth, a dark cave split by a stream,
 *  its torches to light and its glowing grotto; the copper workings
 *  behind the main one, a loop round a block of rock with its rail to
 *  the winch and the rubble sealing its alcove's cache; and the crystal
 *  gallery behind the ledge's, a ring on two heights round a chasm with
 *  the vein under its shaft of daylight, its light at the west stair's
 *  foot while it stands whole, and a cracked wall before its niche. Each room holds the day's geode. Its light is the kit's cave
 *  look, with no sun. */
export function MineInside() {
    const world = useWorld();
    //  A load inside, or a page opened on the scene, starts at the landing
    //  of the room the land last kept the player in, the workings at
    //  first: where the engine's kept place is no longer ground, the
    //  character stands there too.
    const [start] = useState(() => {
        const room = readKeptMap(world, FarmMap.MineInside)?.inside?.room;
        return mineInsidePlaces.rooms[room ?? MineRoom.Workings].landing;
    });
    return (
        <FarmScene
            map={FarmMap.MineInside}
            start={start}
            look={caveLook}
            sun={false}
        >
            <GatherableStand spots={mineInsideStand} />
            <MineLandmarks />
            <DriftPieces />
            <MineGeodes />
            <MinerWorkings />
            <VeinGlint />
        </FarmScene>
    );
}
