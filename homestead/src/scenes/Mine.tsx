import { FarmScene } from "../farm/FarmScene";
import { GatherableStand } from "../farm/GatherableStand";
import { MineMouths } from "../farm/MineMouths";
import { MineShelf } from "../farm/MineShelf";
import { FarmMap, requireRoad } from "../farm/maps";
import { mineQuarry, mineSeams } from "../maps/minePlaces";
import { SwordForGrass } from "../farm/SwordForGrass";
import { swordEffects } from "../farm/SwordViews";

//  A room and `spawnite simulate` load this file alone, so it exports the
//  game's plugins.
export { game } from "../game";

/** Where the character stands on the mine with no road behind it, as a
 *  page opened on the scene by its address: the end of the road from the
 *  harbour. */
const mineStart = requireRoad(FarmMap.Mine, FarmMap.Harbour).end;

/** The mountain mine, 42 by 50 cells, a road's walk north of the
 *  harbour's craft street. The road from the harbour comes in at its
 *  south edge over a meadow, climbs a terrace by its stairs and bends up
 *  into the yard before the mountain's face, where two mouths open at
 *  the yard's back and a third on a ledge east of them, up its own
 *  stair. A quarry is cut in steps into the west flank, and the miners'
 *  hut stands at the yard's south-east corner, as mine.json draws them,
 *  its fossil shelf on its front wall.
 *  An ore seam stands beside each mouth and two boulders at the quarry's
 *  foot, as minePlaces.ts places them. */
export function Mine() {
    return (
        <FarmScene map={FarmMap.Mine} start={mineStart} effects={swordEffects}>
            <GatherableStand spots={mineSeams} />
            <GatherableStand spots={mineQuarry} />
            <MineMouths />
            <MineShelf />
            <SwordForGrass map={FarmMap.Mine} />
        </FarmScene>
    );
}
