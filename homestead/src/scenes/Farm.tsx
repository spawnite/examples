import type { ComponentType } from "react";
import type { Position } from "@spawnite/engine";
import {
    Debris,
    DebrisKind,
    Exit,
    FieldAct,
    Work,
    type PlayerAppearance,
} from "../kits/diorama-village";
import { JobCrate } from "../farm/JobCrate";
import { VillagerJob } from "../farm/jobs";
import { OvergrownPatch } from "../farm/OvergrownPatch";
import { patchPrices } from "../farm/plot";
import { SellingStall, StallKeeper } from "../farm/SellingStall";
import { FarmPlot } from "../farm/FarmPlot";
import { gatherableSpots } from "../farm/gathering";
import { GatherableStand } from "../farm/GatherableStand";
import {
    farmPressPromptClass,
    readFarmPromptHeight,
    debrisPressReach,
} from "../farm/prompt";
import { readDebrisImage } from "../farm/countLooks";
import { Bakery, Mill } from "../farm/MillAndBakery";
import { VillageBoard } from "../farm/VillageBoard";
import { giverLooks } from "../farm/givers";
import { RequestGiver } from "../farm/requests";
import { Cottage } from "../farm/Cottage";
import { SleepDoor } from "../farm/SleepDoor";
import { SeedBin } from "../farm/SeedBin";
import { FarmVillager } from "../views/Characters";
import { FarmWorkPlace } from "../farm/workPlaces";
import { FarmMap, mapFiles } from "../farm/maps";
import { farmExits, marigoldDay } from "../farm/days";
import { FarmCart } from "../farm/Carter";
import { FarmScene } from "../farm/FarmScene";
import { HoeByPlot, hoePosition } from "../farm/HoeByPlot";
import {
    bakeryPosition,
    cottagePosition,
    cratePosition,
    counterPosition,
    farmhouseDoorPosition,
    keeperPosition,
    meadowPosition,
    millPosition,
    plotPosition,
} from "../maps/farmPlaces";
import { FarmRoadGate } from "../farm/RoadGate";
import { ComboCounter } from "../combat/views/Combo";
import { combatSwitches } from "../farm/combat";
import { LongRail } from "../combat/components/LongRail";
import { Scarecrow, type ScarecrowProps } from "../combat/components/Scarecrow";
import { ScarecrowBoss } from "../combat/components/ScarecrowBoss";
import { HayknotVariant } from "../combat/hayknots";
import { SnapPea } from "../combat/components/SnapPea";
import { swordEffects, SwordViews } from "../farm/SwordViews";
import { WorldDamage } from "../combat/components/WorldDamage";
import { type AreaEnemyKind, FarmArea, farmAreas } from "../farm/areas";

//  A room and `spawnite simulate` load this file alone, so it exports the
//  game's plugins.
export { game } from "../game";

//  Stardew Valley wakes its farmer in the farmhouse, and Hay Day opens on
//  a field ready to sow. The farmer wakes on the south path between the
//  meadow's flowers, facing north up it, so the first minute is a short
//  walk the guide's dog leads to the home plot.
/** Where the character stands as the scene opens: on the south path
 *  through the meadow, just north of its crossing. */
export const spawnPosition: Position = [0, 1.5, 12];

/** Where the character stands and faces as the scene opens with no road
 *  behind it: on the south path, facing north up it toward the plot. */
const farmStart = { position: spawnPosition, facing: 0 };

/** The props the sword breaks on the farm: the crates and barrels, which
 *  the kit draws as splinters. Every other prop stands whole, its oaks and
 *  boulders gathered by the axe and the pickaxe. */
const farmBreakables = ["crate", "barrel"];

/** On the path beside the plot's east edge, within reach of it. */
export const plotSidePosition: Position = [-1.2, 1.5, 1];

/** On the path before the meadow patch's sign, south of the plot. */
export const meadowSidePosition: Position = [0, 1.5, 9.7];

/** Before the counter, within reach of it. */
export const counterSidePosition: Position = [8.5, 1.5, 2.4];

/** On the mill's lane, within reach of its door. */
export const millSidePosition: Position = [17.5, 1.5, 11.5];

/** On the road, within reach of the bakery's door. */
export const bakerySidePosition: Position = [1.7, 1.5, -5.85];

/** Before the crate, within reach of its prompt. */
export const crateSidePosition: Position = [4.6, 1.5, -5.25];

/** The request board's foot, beside the path the player walks between
 *  the plot and the stall, its face to the camera. */
export const boardPosition: Position = [4.5, 1, 3.8];

/** On the path at the board's west end, within reach of it: beside the
 *  board rather than before it, so the farmer hides none of its cards. */
export const boardSidePosition: Position = [2.7, 1.5, 4.3];

/** Beside the cottage's door on its west, clear of the way its
 *  villager walks to the plots. */
export const cottageSidePosition: Position = [-20.9, 1.5, -5.1];

//  The locked plots hold no rocks or stumps, so a few lie loose on the west meadow, a quick stone or
//  wood before the stand's are in reach.
/** The looks the farm draws as its scene opens, whose sheets the page
 *  starts with the map: Marigold at the stall. */
export const farmOpeningLooks: readonly PlayerAppearance[] = [
    giverLooks[RequestGiver.Marigold],
];

/** The rocks and stumps lying on the meadow west of the plots. */
const looseDebris = [
    { kind: DebrisKind.Rock, position: [-13, 1, 4], seed: 7 },
    { kind: DebrisKind.Stump, position: [-15.5, 1, -2.5], seed: 13 },
    { kind: DebrisKind.Rock, position: [-18, 1, 6.5], seed: 19 },
    { kind: DebrisKind.Stump, position: [-12.5, 1, 11], seed: 29 },
    { kind: DebrisKind.Rock, position: [-20.5, 1, 1.5], seed: 31 },
] as const satisfies readonly {
    kind: DebrisKind;
    position: Position;
    seed: number;
}[];

/** What draws each kind of enemy that holds the farm. */
const areaEnemyLooks: Record<AreaEnemyKind, ComponentType<ScarecrowProps>> = {
    [HayknotVariant.SnapPea]: SnapPea,
    [HayknotVariant.PurpleSnapPea]: (props) => <SnapPea {...props} purple />,
    [HayknotVariant.Scarecrow]: Scarecrow,
    [HayknotVariant.LongRail]: LongRail,
    //  It always faces the camera.
    [HayknotVariant.ScarecrowBoss]: ({ position, group, id }) => (
        <ScarecrowBoss position={position} group={group} id={id} />
    ),
};

/** `area`'s enemies on their spots, facing west to the side the player
 *  comes in by. */
function HeldArea({ area }: { area: FarmArea }) {
    const { enemies } = farmAreas[area];
    return (
        <>
            {enemies.map(({ id, kind, position }) => {
                const Enemy = areaEnemyLooks[kind];
                return (
                    <Enemy
                        key={id}
                        group={area}
                        id={id}
                        position={position}
                        facing={Math.PI / 2}
                    />
                );
            })}
        </>
    );
}

/** The stall's seed bin, before its crates at the counter's east end. */
export const seedBinPosition: Position = [10.9, 1, 2.3];

/** The home farm: a farmhouse beside the head of a path, the wheat plot
 *  before it and the meadow patch south of it, the market stall across
 *  the path, the mill in the flowers south-east of the stall, the
 *  bakery's site beside the farmhouse, the villagers' request
 *  board between the plot and the stall, the cottage west of the plots
 *  where a villager moves in, the oaks and boulders in their clearing
 *  north-east of the farmhouse, and the road to the village at the path's south
 *  end, shut until the villager runs the farm, under the diorama camera
 *  at the golden hour. Enemies hold it area by area: the lane the glade's
 *  road comes in by, the yard round the farmhouse and the plots, the stall
 *  and the oaks, and the south meadow before the mill, open from the
 *  start and cleared in any order. */
export function Farm() {
    return (
        //  The 50 by 34 cells a player walks, centred on the origin, with a
        //  ring of blocked grass and the woods of farmWoods.ts round them.
        <FarmScene
            map={FarmMap.Farm}
            start={farmStart}
            startHour={16.6}
            effects={swordEffects}
        >
            <FarmPlot name="home" position={plotPosition} fallow />
            <HoeByPlot position={hoePosition} />
            <OvergrownPatch
                name="meadow"
                position={meadowPosition}
                price={patchPrices.meadow}
                gateEast
            />
            {looseDebris.map((piece) => (
                <Debris
                    key={piece.position.join()}
                    {...piece}
                    promptClassName={farmPressPromptClass}
                    promptHeight={readFarmPromptHeight(debrisPressReach)}
                    promptImage={readDebrisImage(piece.kind)}
                />
            ))}
            <GatherableStand spots={gatherableSpots} />
            <SleepDoor name="farmhouse door" position={farmhouseDoorPosition} />
            <SellingStall position={counterPosition} />
            <SeedBin position={seedBinPosition} />
            <Mill position={millPosition} />
            <Bakery position={bakeryPosition} />
            <JobCrate job={VillagerJob.Farm} position={cratePosition} />
            <VillageBoard position={boardPosition} />
            <Cottage position={cottagePosition} />
            <FarmVillager
                name={RequestGiver.Marigold}
                {...giverLooks[RequestGiver.Marigold]}
                position={keeperPosition}
                facing={Math.PI}
                schedule={marigoldDay}
                scene={FarmMap.Farm}
            >
                <StallKeeper />
                <Work place={FarmWorkPlace.Stall} act={FieldAct.HandOver} />
            </FarmVillager>
            <Exit exit={farmExits.road[FarmMap.Farm]} />
            <FarmCart />
            <FarmRoadGate />
            {Object.values(FarmArea).map((area) => (
                <HeldArea key={area} area={area} />
            ))}
            {combatSwitches.comboCount && <ComboCounter />}
            <SwordViews />
            <WorldDamage
                map={mapFiles[FarmMap.Farm]}
                breakableKinds={farmBreakables}
            />
        </FarmScene>
    );
}
