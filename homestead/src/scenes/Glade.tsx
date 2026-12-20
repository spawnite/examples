import { CoverClearing, Views } from "@spawnite/engine";
import { AxeInStump } from "../farm/AxeInStump";
import { BenchWeapons } from "../farm/WorkbenchWeapons";
import { combatSwitches } from "../farm/combat";
import { BreakingDummy } from "../farm/BreakingDummy";
import { FarmScene } from "../farm/FarmScene";
import { GatherableStand } from "../farm/GatherableStand";
import { GladeCritters } from "../farm/GladeCritters";
import { GladeDecor } from "../farm/GladeDecor";
import { FarmMap, mapFiles } from "../farm/maps";
import { LessonReward } from "../farm/PostGoal";
import { GladeRoadGate } from "../farm/RoadGate";
import { gladeOaks, gladePlaces } from "../maps/gladePlaces";
import { HayknotDummy } from "../combat/components/Hayknot";
import { ComboCounter } from "../combat/views/Combo";
import { swordEffects, SwordViews } from "../farm/SwordViews";
import { WorldDamage } from "../combat/components/WorldDamage";

//  A room and `spawnite simulate` load this file alone, so it exports the
//  game's plugins.
export { game } from "../game";

/** The grass parted round the breaking dummy, so its foot reads on bare
 *  ground, as the stump's and the staff rack's do. */
const postClearing = { radius: 1.5, falloff: 0.4 } as const;

/** The props the sword breaks in the glade: the bench's crates, as the
 *  farm's. Its trees, rocks, bench and sign stand whole. */
const gladeBreakables = ["crate"];

/** The glade at the Thornwood's edge, 30 by 24 cells a player walks with
 *  the woods of gladeWoods.ts past them, where a new farm's
 *  player wakes. Its one path runs north from the south woods past a
 *  stump with an axe sunk in it, a stand of oaks and a clearing with a
 *  workbench, a straw dummy that breaks apart and a hayknot kept as a
 *  training dummy, to the road to the farm, as glade.json draws them. The
 *  oaks and both dummies stand as gladePlaces.ts places them. */
export function Glade() {
    return (
        <FarmScene
            map={FarmMap.Glade}
            start={gladePlaces.start}
            effects={swordEffects}
        >
            <AxeInStump position={gladePlaces.axeStump} seed={810} />
            <BenchWeapons
                sword={gladePlaces.benchSword}
                staff={gladePlaces.staffStand}
            />
            <GatherableStand spots={gladeOaks} needsAxe />
            <GladeDecor />
            <GladeCritters />
            <GladeRoadGate />
            {combatSwitches.trainingPost && (
                <>
                    <BreakingDummy position={gladePlaces.trainingPost} />
                    <CoverClearing
                        center={[
                            gladePlaces.trainingPost[0],
                            gladePlaces.trainingPost[2],
                        ]}
                        {...postClearing}
                    />
                    <Views>
                        <LessonReward />
                    </Views>
                    <HayknotDummy {...gladePlaces.trainingDummy} />
                </>
            )}
            {combatSwitches.comboCount && <ComboCounter />}
            <SwordViews />
            <WorldDamage
                map={mapFiles[FarmMap.Glade]}
                breakableKinds={gladeBreakables}
            />
        </FarmScene>
    );
}
