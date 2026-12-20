import { Npc, type Position } from "@spawnite/engine";
import {
    Appearance,
    Exit,
    Hen,
    routinesFor,
    type PlayerAppearance,
} from "../kits/diorama-village";
import { farmExits, marigoldDay, villageDoors } from "../farm/days";
import { giverLooks } from "../farm/givers";
import { RequestGiver } from "../farm/requests";
import { FarmVillager } from "../views/Characters";
import { barnSidePosition, BarnTrough, barnYard } from "../farm/BarnTrough";
import { FarmPlot } from "../farm/FarmPlot";
import { FarmScene } from "../farm/FarmScene";
import { Greeter } from "../farm/Greeter";
import { readGreeterLook } from "../farm/greeters";
import { FarmMap, requireRoad } from "../farm/maps";
import { orchardSpots } from "../farm/orchard";
import { OrchardTree } from "../farm/OrchardTree";
import {
    OvergrownPatch,
    type OvergrownPatchProps,
} from "../farm/OvergrownPatch";
import { villagePatches, woodlotName } from "../farm/villagePatches";
import { Woodlot } from "../farm/WoodlotPatch";
import { VillageHouse as VillageHouseName } from "../farm/houses";
import { VillageHouse } from "../farm/VillageHouse";
import { JobCrate } from "../farm/JobCrate";
import { LarderStack } from "../farm/LarderStack";
import { CartPost } from "../farm/Carter";
import { VillageBakery } from "../farm/MillAndBakery";
import { VillagerJob } from "../farm/jobs";
import {
    villageGroundHeight,
    villagePlaces,
    villageStand,
} from "../maps/villagePlaces";
import { GatherableStand } from "../farm/GatherableStand";
import village from "../maps/village.json";
import { BridgeMouths, readGroundPoint } from "../farm/BridgeMouths";
import { PlayerHouse } from "../farm/PlayerHouse";
import { SleepDoor } from "../farm/SleepDoor";
import { innNightPrice } from "../farm/sleep";
import { HarbourMerchant } from "../farm/HarbourMerchant";
import { HarbourRoadGate } from "../farm/RoadGate";
import { SwordForGrass } from "../farm/SwordForGrass";
import { swordEffects } from "../farm/SwordViews";

//  A room and `spawnite simulate` load this file alone, so it exports the
//  game's plugins.
export { game } from "../game";

/** The village's three open plots, north to south. */
export const villagePlots = villagePlaces.plots;

/** Where each village job's crate stands, by its work. */
export const villageCrates = villagePlaces.crates;

/** The village's first plot's centre, nearest the road from the farm. */
export const villagePlotPosition: Position = villagePlots[0].position;

/** Beside the first plot's east edge, within reach of it. */
export const villagePlotSidePosition: Position = [
    villagePlotPosition[0] + 4.3,
    1.5,
    villagePlotPosition[2],
];

/** The village's locked plots but the woodlot, which mounts its spots
 *  inside it, each gated east onto the lane. */
const patches: readonly OvergrownPatchProps[] = villagePatches
    .filter(({ name }) => name !== woodlotName)
    .map((patch) => ({ ...patch, gateEast: true }));

/** Before the stony plot's sign, on the lane east of its gate. */
export const stonySidePosition: Position = [
    villagePlaces.stony[0] + 5.5,
    1.5,
    villagePlaces.stony[2] + 1.4,
];

/** Before the woodlot's sign, east of its gate. */
export const woodlotSidePosition: Position = [
    villagePlaces.woodlot[0] + 5.2,
    1.5,
    villagePlaces.woodlot[2] + 1.7,
];

/** In the barn's yard before its trough, within reach of it. */
export { barnSidePosition };

/** The hens' and the cow's routines in the barn's yard. */
const yardRoutines = routinesFor({
    isPerson: false,
    isHen: true,
    yard: barnYard,
});

/** Where the yard's animals stand as the scene opens, from its middle:
 *  the hens either side of the door, the cow before it, clear of the
 *  trough at the yard's west end. */
const henStarts: readonly [number, number][] = [
    [2.0, 0.2],
    [-0.9, 0.3],
];
const cowStart: [number, number] = [0.7, -0.3];

/** The yard's two hens' looks, by their starts, and the cow's. */
const henLooks = [
    { kind: "chicken", seed: 1 },
    { kind: "chicken", seed: 2 },
] as const satisfies readonly PlayerAppearance[];
const cloverLook = { kind: "cow", seed: 1 } as const satisfies PlayerAppearance;

/** The looks the village draws as its scene opens, whose sheets the page
 *  starts with the map: the greeter, Marigold at the inn, the hens and the
 *  cow. */
export const villageOpeningLooks: readonly PlayerAppearance[] = [
    readGreeterLook(FarmMap.Village),
    giverLooks[RequestGiver.Marigold],
    ...henLooks,
    cloverLook,
];

/** A point of the barn's yard, from its middle, on the ground. */
const placeInYard = ([x, z]: readonly [number, number]): Position => [
    barnYard.center[0] + x,
    1,
    barnYard.center[1] + z,
];

/** Where the character stands on the village with no road behind it, as
 *  a page opened on the scene by its address: the end of the road from
 *  the farm. */
const villageStart = requireRoad(FarmMap.Village, FarmMap.Farm).end;

//  The road to the harbour leaves by the south edge, and a tree 7 m tall
//  hides the ground 11 m behind it from the play camera. So the forest
//  starts 10 m past that edge, as Gatewick's does, and no crown covers
//  the road's gate. Made once: a new object each render would build the
//  forest again.
const villageForest = { frontGap: 10 };

/** The brook's two 1.6 m bridges, whose rails end flush with its banks,
 *  each as the map draws it. The wider cart bridge needs no wedges. */
const narrowBridges = (["middle-bridge", "lower-bridge"] as const).map(
    (name) => ({ name, ...village.props[name] }),
);

/** The village of Brook Crossing, 80 by 56 cells, a road's walk south of
 *  the farm: a brook splits it into a farming bank and a living bank,
 *  joined by three bridges. The road from the farm comes in at its north
 *  edge and crosses the brook by the cart's bridge. The west bank holds
 *  the three plots, the stony and woods plots locked along their lane and
 *  the woodlot, the east bank the barn with its hens and cow, the square
 *  with its well, its inn east of the barn, whose door sells a night's
 *  sleep, the bakery the player builds on its site with its larder, the
 *  houses the player repairs for a villager to move into each, the
 *  player's own house for sale, whose door sleeps the night free once it
 *  is bought and repaired, and the fenced orchard. */
export function Village() {
    return (
        <FarmScene
            map={FarmMap.Village}
            start={villageStart}
            forest={villageForest}
            effects={swordEffects}
        >
            {villagePlots.map((plot) => (
                <FarmPlot key={plot.name} {...plot} />
            ))}
            {patches.map((patch) => (
                <OvergrownPatch key={patch.name} {...patch} />
            ))}
            <Greeter map={FarmMap.Village} />
            <Woodlot />
            <GatherableStand spots={villageStand} />
            {(Object.entries(villageCrates) as [VillagerJob, Position][]).map(
                ([job, position]) => (
                    <JobCrate key={job} job={job} position={position} />
                ),
            )}
            {Object.values(VillageHouseName).map((house) => (
                <VillageHouse key={house} house={house} />
            ))}
            <VillageBakery />
            <LarderStack position={villagePlaces.larder} />
            <CartPost position={villagePlaces.cartSign} />
            <PlayerHouse />
            <SleepDoor
                name="inn door"
                position={villagePlaces.innDoor}
                facingRadians={villagePlaces.innFacingRadians}
                price={innNightPrice}
            />
            <HarbourRoadGate />
            <HarbourMerchant />
            <BarnTrough />
            {narrowBridges.map(({ name, position, end, fields }) => (
                <BridgeMouths
                    key={name}
                    name={`${name} mouth`}
                    line={[readGroundPoint(position), readGroundPoint(end)]}
                    width={fields.width}
                    floor={villageGroundHeight}
                />
            ))}
            {/*  Marigold lodges at the inn and walks the road to the farm's
                 stall each morning, as the farm's scene places her by day. */}
            <Exit exit={farmExits.road[FarmMap.Village]} />
            <FarmVillager
                name={RequestGiver.Marigold}
                {...giverLooks[RequestGiver.Marigold]}
                position={villageDoors.inn.step}
                facing={villageDoors.inn.facingRadians}
                schedule={marigoldDay}
                scene={FarmMap.Village}
            />
            {orchardSpots.map((spot) => (
                <OrchardTree key={spot.position.join()} {...spot} />
            ))}
            {(["Hen", "Speckle"] as const).map((name, index) => (
                <Npc
                    key={name}
                    name={name}
                    nameplate={false}
                    position={placeInYard(henStarts[index])}
                    facing={Math.PI}
                    movement={{ speed: 0.8 }}
                    routines={yardRoutines}
                >
                    <Appearance {...henLooks[index]} />
                    <Hen yard={barnYard} />
                </Npc>
            ))}
            {/*  Stardew Valley's cow ambles at about half its farmer's
                 walk; the hens' routine wanders the yard and steps aside
                 from a passer, so the cow walks it slower. */}
            <Npc
                name="Clover"
                nameplate={false}
                position={placeInYard(cowStart)}
                facing={Math.PI / 2}
                movement={{ speed: 0.5 }}
                routines={yardRoutines}
            >
                <Appearance {...cloverLook} />
                <Hen yard={barnYard} />
            </Npc>
            <SwordForGrass map={FarmMap.Village} />
        </FarmScene>
    );
}
