import {
    box,
    Entity,
    NavMeshModifier,
    Text,
    useWorldRead,
    Views,
    type Position,
    type World,
} from "@spawnite/engine";
import { characters } from "@spawnite/engine/characters";
import { countItem } from "@spawnite/engine/inventory";
import { useMemo } from "react";
import {
    fenceFields,
    shapeFence,
    type GoalStep,
} from "../kits/diorama-village";
import { PlayerGateTrait } from "../kits/diorama-village/goalRoute";
import { KitMesh } from "../kits/diorama-village/kitMesh";
import { noPicture, readCount } from "./countLooks";
import { goalPictures } from "./goalPictures";
import {
    isFirstCartRunComplete,
    harbourOrder,
    isBakeryStaffed,
} from "./harbourRoad";
import { houseRules, VillageHouse } from "./houses";
import { findPlayersCharacter, GuideStep } from "./guide";
import { readGoalWords, type PlateStep } from "./goalPlate";
import { readMineRoadSteps } from "./mineRoad";
import {
    isSwordCrafted,
    swordCraftWords,
    swordWoodCost,
    swordWoodWords,
} from "./benchWeapons";
import { combatSwitches } from "./combat";
import { isDummyTrained } from "./dummyTraining";
import { isPostTrained, postStringWords } from "./postTraining";
import { FarmItem } from "./items";
import { isFarmHandHired } from "./farmJob";
import {
    FarmMap,
    FarmMapTrait,
    isMapOpen,
    isRoadOpen,
    readRoadInward,
    requireRoad,
    RoadGateTrait,
} from "./maps";
import { isPlayerNear } from "./nearPlayer";
import { farmPromptClass } from "./prompt";
import { ThingTag } from "./ThingTag";
import { bakery, isWorkshopBuilt, mill } from "./workshops";

//  Stardew Valley's bus stop and Hay Day's locked areas stand shut where
//  the player sees them. A road to a map not yet open is a gate shut
//  across it a step in from its end. What opens it stands on the book's
//  Route tab, as Stardew Valley's journal and Animal Crossing's Nook Miles
//  list a goal's parts: the farm's road the mill, the bakery and Hazel's
//  job, the village's Elsie's job, the cart's run and the merchant's
//  order. Once the guide is done, the goal plate names the first not yet
//  met, and the gate names it too to a player who walks into it, as
//  Stardew Valley's shut bus stop says why on a press.

/** Metres across the gate, the path's width and a post's either side. */
export const gateLength = 3.2;

/** Metres the gate stands north of the road's end, so a character
 *  stopped at the gate stands clear of the road. */
const gateSetBack = 1.4;

/** What `placeGate` takes beside the road. */
export interface PlaceGateOptions {
    /** Metres in from the road's end, negative past it.
     *  @defaultValue 1.4 */
    setBack?: number;
}

/** Where the gate across the road from `from` to `to` stands: its
 *  middle `setBack` metres in from the road's end toward its arrival, and
 *  its turn about up, 0 for a gate running east across a road north and
 *  south. */
export function placeGate(
    from: FarmMap,
    to: FarmMap,
    { setBack = gateSetBack }: PlaceGateOptions = {},
) {
    const road = requireRoad(from, to);
    const [x, y, z] = road.position;
    const [inX, inZ] = readRoadInward(road);
    const middle: Position = [x + inX * setBack, y, z + inZ * setBack];
    //  The gate runs across the road, its own east turned to point
    //  (-inZ, inX), which a turn about up takes east to.
    const yawRadians = Math.atan2(inX, -inZ);
    return { middle, yawRadians };
}

/** The gate's rails: a fence of two rails, a post a metre. */
export const gateFields = fenceFields.parse({ height: 1.1, spacing: 0.8 });
const gateSeed = 19;
const flatGround = () => 0;

/** The gate's posts and rails. */
function GateLook() {
    const parts = useMemo(
        () =>
            shapeFence({
                fields: gateFields,
                seed: gateSeed,
                placement: { length: gateLength, rise: 0 },
                readGroundHeight: flatGround,
            }),
        [],
    );
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

/** The words the goal plate says `step` in. */
const readStepTitle = (step: PlateStep) =>
    //  No step a gate names words the first loop's crop.
    readGoalWords(step, FarmItem.Wheat).title;

/** The farm's gate's steps: the mill and the bakery built, and Hazel at
 *  the standing job. */
function readFarmGateSteps(world: World): GoalStep[] {
    return [
        {
            image: goalPictures.mill,
            label: "Mill",
            title: readStepTitle(GuideStep.BuildMill),
            isDone: isWorkshopBuilt(world, mill.name),
        },
        {
            image: goalPictures.bakery,
            label: "Bakery",
            title: readStepTitle(GuideStep.BuildBakery),
            isDone: isWorkshopBuilt(world, bakery.name),
        },
        {
            image: goalPictures.cottage,
            label: "Hazel's job",
            title: readStepTitle(GuideStep.Hire),
            isDone: isFarmHandHired(world),
        },
    ];
}

/** The village's gate's steps: Elsie at the bakery's job, Tobin's cart
 *  run once, and the merchant's order, which opens the road as it is
 *  filled, so the list never ticks it and Merrow's prompt counts it. */
function readHarbourGateSteps(world: World): GoalStep[] {
    return [
        {
            image: goalPictures.bakery,
            label: `${houseRules[VillageHouse.Baker].villager}'s job`,
            title: readStepTitle(GuideStep.HireBaker),
            isDone: isBakeryStaffed(world),
        },
        {
            image: goalPictures.cart,
            label: "Cart",
            title: readStepTitle(GuideStep.CartRun),
            isDone: isFirstCartRunComplete(world),
        },
        {
            image: readCount(harbourOrder.item).image ?? noPicture,
            label: "Order",
            title: readStepTitle(GuideStep.FillOrder),
            isDone: false,
        },
    ];
}

/** Each of the mine road's steps' picture and label, in their order. */
const mineStepLooks = [
    { image: goalPictures.cottage, label: "Hill houses" },
    { image: goalPictures.pickaxe, label: "Forge" },
    { image: goalPictures.ship, label: "Ship" },
];

/** The harbour's gate's steps, as the harbour's chapter's last three
 *  pips name them: the hill's villagers at work, Isla moved in, the
 *  craft street built with the smith asking for ore, and Corin's own
 *  load of a ship. The road opens as the last is met, so the list never
 *  shows all three ticked. */
const readMineGateSteps = (world: World): GoalStep[] =>
    readMineRoadSteps(world).map(({ name, isDone }, index) => ({
        ...mineStepLooks[index],
        title: name,
        isDone,
    }));

/** Each map a gate stands on: the map its road leads to, and the steps
 *  that open it. */
const gatedRoads: Partial<
    Record<FarmMap, { to: FarmMap; readSteps: (world: World) => GoalStep[] }>
> = {
    [FarmMap.Farm]: { to: FarmMap.Village, readSteps: readFarmGateSteps },
    [FarmMap.Village]: { to: FarmMap.Harbour, readSteps: readHarbourGateSteps },
    [FarmMap.Harbour]: { to: FarmMap.Mine, readSteps: readMineGateSteps },
};

/** The steps that open the shut road out of the map the player stands
 *  on, each ticked once met, for the goal plate; null where the map's
 *  road is open or it has none. */
export function readGateSteps(world: World): GoalStep[] | null {
    const road = gatedRoads[world.get(FarmMapTrait)?.map ?? FarmMap.Farm];
    if (!road || isMapOpen(world, road.to)) return null;
    return road.readSteps(world);
}

/** Whether the player's bag holds less wood than the sword takes. */
function isShortOfSwordWood(world: World) {
    const character = findPlayersCharacter(world);
    return !!character && countItem(character, FarmItem.Wood) < swordWoodCost;
}

/** The glade's gate's steps, its lesson: the sword made, or the oaks
 *  chopped for its wood while the bag is short, and the post's string
 *  landed, in the bench's and the post's own words, then the dummy
 *  dodged where the post stands. The goal plate leads through them on
 *  its own, so they are the gate's alone. */
const readGladeGateSteps = (world: World) => [
    {
        title: isShortOfSwordWood(world) ? swordWoodWords : swordCraftWords,
        isDone: isSwordCrafted(world),
    },
    ...(combatSwitches.trainingPost
        ? [
              {
                  title: postStringWords,
                  isDone: isPostTrained(world),
              },
              {
                  title: readStepTitle(GuideStep.DodgeDummy),
                  isDone: isDummyTrained(world),
              },
          ]
        : []),
];

/** Each map a shut gate stands on: the map its road leads to, and the
 *  steps that open it, the glade's lesson among them. */
const shutGateRoads: Partial<
    Record<
        FarmMap,
        {
            to: FarmMap;
            readSteps: (world: World) => Pick<GoalStep, "title" | "isDone">[];
        }
    >
> = {
    ...gatedRoads,
    [FarmMap.Glade]: { to: FarmMap.Farm, readSteps: readGladeGateSteps },
};

/** Metres from a shut gate's middle within which a player who walks
 *  into it reads what opens it: its posts and a step past each. */
const gateWordsReach = 3;

/** The one line a shut gate on `from` says to a player who walks into
 *  it, the first step not yet met that opens its road, or null where the
 *  road is open, it names no steps or the player stands off it. */
function readShutGateWords(world: World, from: FarmMap) {
    const road = shutGateRoads[from];
    if (!road || isRoadOpen(world, from, road.to)) return null;
    const place = placeGate(from, road.to).middle;
    if (!isPlayerNear(world, { place, reach: gateWordsReach })) return null;
    const step = road.readSteps(world).find(({ isDone }) => !isDone);
    return step ? `${step.title} to open the road` : null;
}

/** Metres over the gate's middle its line stands: over the head of a
 *  farmer stopped at the gate, as the camera looks down on them. */
const gateWordsHeight = 3;

/** The shut gate's line over it while the player stands at it. */
function ShutGateWords({ from }: Pick<RoadGateProps, "from">) {
    const words = useWorldRead((world) => readShutGateWords(world, from));
    if (!words) return null;
    return (
        <ThingTag
            position={[0, gateWordsHeight, 0]}
            className={farmPromptClass}
        >
            <Text size="sm" className="font-semibold">
                {words}
            </Text>
        </ThingTag>
    );
}

/** What a shut road gate draws: its posts and rails, and the line that
 *  says what opens it to a player who walks into it. */
export function RoadGateLook({ from }: Pick<RoadGateProps, "from">) {
    return (
        <>
            <group position={[-gateLength / 2, 0, 0]}>
                <GateLook />
            </group>
            <ShutGateWords from={from} />
        </>
    );
}

/** What a road's gate gives: the road's two maps, and how far its shut
 *  way reaches. */
export interface RoadGateProps {
    from: FarmMap;
    to: FarmMap;
    /** Metres along the gate's line, either side of its middle, that it
     *  stops the player, past its posts through ground a walk could take
     *  round them, such as woods open between their trunks.
     *  @defaultValue half the gate's length, its posts alone */
    reach?: number;
}

//  Marigold lodges in the village and keeps the farm's stall from the
//  first day, so a gate that stopped her would hold her on the farm every
//  night until the village opens. Stardew Valley's villagers likewise walk
//  doors and paths the player finds shut (from memory).
/** What a shut gate stops: every body but a villager's, which walks round
 *  the posts, or through the gate where the ground leaves no way round. */
export const gateCollisionMask = { except: [characters.collisionLayers.npcs] };

//  Dear enough that the dog, which reads the villagers' navmesh, never
//  rounds a tree behind the gate, and cheap enough that Marigold crosses
//  beside the posts on her way home. At the modifier's own 100 she walked
//  a loop round the whole meadow once the coach parked on the short way.
/** What a metre through the gate's whole line costs a route. */
const lineCost = 10;
/** What a metre through the rails costs a route, past the line's own
 *  cost, so a villager crosses the line beside the posts. */
const railsCost = 1000;

/** The gate across the road from `from` to `to`, shut to the player until
 *  the road opens, and gone from then. */
export function RoadGate({ from, to, reach = gateLength / 2 }: RoadGateProps) {
    const isOpen = useWorldRead((world) => isRoadOpen(world, from, to));
    const { middle, yawRadians } = useMemo(
        () => placeGate(from, to),
        [from, to],
    );
    if (isOpen) return null;
    return (
        <Entity
            name={`road gate to the ${to}`}
            position={middle}
            rotation={[0, yawRadians, 0]}
            traits={[RoadGateTrait({ from, to }), PlayerGateTrait({ reach })]}
            collider={{
                shape: box({ size: [reach * 2, 1.4, 0.3] }),
                offset: [0, 0.7, 0],
                collisionMask: gateCollisionMask,
            }}
        >
            <NavMeshModifier size={[reach * 2, 1.4, 0.3]} cost={lineCost} />
            <Entity name="road gate's rails">
                <NavMeshModifier
                    size={[gateLength, 1.4, 0.3]}
                    cost={railsCost}
                />
            </Entity>
            <Views>
                <RoadGateLook from={from} />
            </Views>
        </Entity>
    );
}

/** Metres the glade's gate stops a character either side of the path:
 *  its walked ground is 30 m across with its path at its middle, and its
 *  woods stand open between their trunks, so the gate reaches a metre
 *  into the blocked ring at each side, as the farm's lane fence reaches
 *  past its map's edges, and no walk goes round it. */
const gladeGateReach = 16;

/** The glade's gate on the road north, shut until the sword is made and
 *  the post's lesson done. */
export const GladeRoadGate = () => (
    <RoadGate from={FarmMap.Glade} to={FarmMap.Farm} reach={gladeGateReach} />
);

/** Metres the farm's gate stops a character either side of its road:
 *  its walked ground is 50 m across with its road at its middle, and the
 *  meadow south of the gate is open from edge to edge, so the gate
 *  reaches a metre into the blocked ring at each side, as the glade's
 *  does. */
const farmGateReach = 26;

/** The farm's gate to the village. */
export const FarmRoadGate = () => (
    <RoadGate from={FarmMap.Farm} to={FarmMap.Village} reach={farmGateReach} />
);

/** Metres the village's gate stops a character either side of its road:
 *  the village is 80 m across and its road south runs 33 m east of its
 *  middle, with the orchard and the meadow open west of it, so the gate
 *  reaches a metre past the west edge, as the glade's does. */
const harbourGateReach = 74;

/** The village's gate to the harbour. */
export const HarbourRoadGate = () => (
    <RoadGate
        from={FarmMap.Village}
        to={FarmMap.Harbour}
        reach={harbourGateReach}
    />
);

/** Metres the harbour's gate stops a character either side of its road:
 *  north of it the grove at the map's edge stands solid, but a strip of
 *  grass and woods open between their trunks runs along its line, from
 *  the rim trees west of the road to the grove east of it. */
const mineGateReach = 10;

/** The harbour's gate to the mine. */
export const MineRoadGate = () => (
    <RoadGate from={FarmMap.Harbour} to={FarmMap.Mine} reach={mineGateReach} />
);
