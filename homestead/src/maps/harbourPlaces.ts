import type { Position } from "@spawnite/engine";
import type { GatherableSpot } from "../farm/gathering";
import type { HillHouse } from "../farm/hill";
import {
    forgeSmithStand,
    GatherableKind,
    marketStallFields,
} from "../kits/diorama-village";
import harbour from "./harbour.json";

//  The harbour's layout lives in two places only: harbour.json, which
//  draws the ground and every prop, the closed districts' gate, fence and
//  bridge among them, and this table, which holds the places of the
//  pieces the scene's code stands, which the map file has no object for.
//  A layout change moves both here and nowhere else, as villagePlaces.ts
//  does for the village.

/** The height of the harbour's ground: two steps of half a metre. */
export const harbourGroundHeight = 1;

/** Metres from the harbour's ground down to the bay's water. */
export const harbourWaterOffset = -0.5;

/** A point of the harbour's ground, metres east and south of its middle. */
const onGround = (x: number, z: number): Position => [
    x,
    harbourGroundHeight,
    z,
];

/** One prop as harbour.json places it. */
export interface HarbourProp {
    kind: string;
    position: readonly number[];
    yaw?: number;
    scale?: number | readonly number[];
    fields?: Record<string, unknown>;
}

/** The trade stall's name in harbour.json. */
export const tradeStallName = "stall-bread";

/** Where the bread stall on the square's north row stands, from either of
 *  a map's position forms, and its counter's width: the counter buys the
 *  player's goods, as the farm's stall does. The counter, the keeper and
 *  the board stand beside a stall on the square's ground, facing south at
 *  its own size, so this throws, naming the file to change, where `props`
 *  holds no such stall, or holds it turned, raised or scaled. */
export function requireTradeStall(
    props: Readonly<Record<string, HarbourProp>>,
) {
    const stall = props[tradeStallName];
    if (stall?.kind !== "market-stall")
        throw new Error(
            `src/maps/harbour.json has no market stall named "${tradeStallName}", which the harbour's counter stands by: put it back, or rename it in src/maps/harbourPlaces.ts.`,
        );
    const [x = 0, y = harbourGroundHeight, z = 0] =
        stall.position.length === 3
            ? stall.position
            : [stall.position[0], harbourGroundHeight, stall.position[1]];
    //  A whole turn faces the same way as none.
    const turn = (((stall.yaw ?? 0) % 360) + 360) % 360;
    const scales =
        typeof stall.scale === "object" ? stall.scale : [stall.scale ?? 1];
    const isOwnSize = scales.every((scale) => scale === 1);
    if (turn !== 0 || y !== harbourGroundHeight || !isOwnSize)
        throw new Error(
            `src/maps/harbour.json places the market stall "${tradeStallName}" turned ${stall.yaw ?? 0} degrees, at height ${y} and at scale ${JSON.stringify(stall.scale ?? 1)}, and the harbour's counter, keeper and board stand by one facing south on the square's ground (height ${harbourGroundHeight}) at its own size: put it back, or place them for it in src/maps/harbourPlaces.ts.`,
        );
    const { width } = marketStallFields.parse(stall.fields ?? {});
    return { x, z, width };
}

const stall = requireTradeStall(harbour.props);

/** The bridge onto the hill, from its south end to its north. */
const hillBridge = harbour.props["hill-bridge"];

/** The square's produce stall, north-west of the bread stall, which the
 *  hill's stallkeeper keeps. */
const produceStall = harbour.props["stall-produce"];

/** Half the produce stall's counter, from its width in harbour.json. */
const produceStallHalfWidth =
    marketStallFields.parse(produceStall.fields ?? {}).width / 2;

/** The harbour's inn on the square's north side, by its middle and
 *  depth. */
const inn = harbour.props.inn;

/** The places of the harbour's coded pieces. */
export const harbourPlaces = {
    /** The road from the village: where the character walks onto it at
     *  the west edge, and where the character arrives from it, on the
     *  cobbled road into the square. */
    road: onGround(-39.2, 0.5),
    roadArrival: [-36.4, harbourGroundHeight + 0.5, 0.5] as Position,
    /** The harbourmaster's post as the harbour's greeter: on the road's
     *  south kerb a few steps from where the farmer arrives, opposite the
     *  signpost, so a phone held upright frames him whole from the
     *  arrival. */
    harbourmaster: onGround(-33.4, 1.6),
    /** The road to the mine: the craft street's lane carried north
     *  through the trees, where the character walks onto it at the north
     *  edge, and where the character arrives from it, facing south down
     *  the lane on its west side, off the way in Isla walks from the
     *  road's exit. */
    mineRoad: onGround(14, -31.2),
    mineRoadArrival: [12.2, harbourGroundHeight + 0.5, -28.4] as Position,
    /** The bread stall's counter front, as the farm's stands 0.85 m
     *  before its stall's middle, and before it, within reach. */
    counter: onGround(stall.x, stall.z + 0.85),
    counterSide: [
        stall.x,
        harbourGroundHeight + 0.5,
        stall.z + 2.1,
    ] as Position,
    /** The stall's keeper, at its west end, nearest the road in, as the
     *  farm's keeper stands at her stall's path end. */
    keeper: onGround(stall.x - stall.width / 2 - 0.4, stall.z + 0.6),
    /** The special requests' board's foot, on the north row east of the
     *  bread stall, its face to the camera, and on the lane at its west
     *  end, within reach, as the farm's: beside it, so the farmer hides
     *  none of its cards, and west, clear of the middle stall's awning
     *  between its east end and the camera. */
    board: onGround(stall.x + 3.8, stall.z + 0.2),
    boardSide: [
        stall.x + 2,
        harbourGroundHeight + 0.5,
        stall.z + 0.7,
    ] as Position,
    /** The quay's gate across its lane from the promenade, 5 m of fence
     *  from the seawall's corner to the lane's east kerb, shut until the
     *  quay's site is finished, and before it on the lane, within reach,
     *  on the promenade's side the player comes from. */
    quayGate: onGround(27.5, 14.2),
    quayGateSide: [27.5, harbourGroundHeight + 0.5, 12.9] as Position,
    /** The quay's two warehouses east of its lane, their fronts and
     *  hoists to the camera, south, each rising a stage as the site is
     *  paid for. A yard of 3.5 m between them lets the camera see the
     *  north one's loading door over the south one's ridge. */
    warehouses: [onGround(33.5, 17.5), onGround(33.5, 27)] as const,
    /** The harbour's store at the north warehouse, on the lane's kerb
     *  against its west end. */
    store: onGround(29.6, 16.9),
    /** Where the character stands to press the store: south of it, on
     *  the lane. */
    storeSide: [29.6, harbourGroundHeight + 0.5, 15.9] as Position,
    /** The quay's board at its head, on the grass east of the lane's
     *  mouth, before the fence, its face to the camera and clear of the
     *  lane: the next ship's hour. */
    quayBoard: onGround(31.6, 12.6),
    /** The pier's head, at its west end, where a ship moors along it and
     *  a press loads the ship, and on the planks before it, within reach. */
    berth: onGround(10.2, 23),
    berthSide: [11, harbourGroundHeight + 0.5, 23] as Position,
    /** Where the ship lies moored along the pier's west edge, at x 9, its
     *  bow to the north and its side a hand's width off the planks; its
     *  mast and furled sail stand over the bay, not the pier. */
    mooring: onGround(7.5, 23),
    /** The pier's two mooring posts on its west edge's boards, which no
     *  one walks, the ship's bow and stern ropes made fast to them, and
     *  where its gangplank lands on the walked boards. */
    mooringPosts: [onGround(9.45, 20.5), onGround(9.45, 25.5)] as const,
    gangplankFoot: onGround(10.3, 23.4),
    /** The hill's site: the fence across its bridge's south end, shut
     *  until the site is finished, and before it on the lane up from the
     *  road, within reach. */
    hillGate: onGround(hillBridge.position[0], hillBridge.position[1] + 0.3),
    hillGateSide: [
        hillBridge.position[0],
        harbourGroundHeight + 0.5,
        hillBridge.position[1] + 1.6,
    ] as Position,
    /** Each hill house's middle, on the lot whose frame the layout drew
     *  there, its door south toward the camera: west and east on the
     *  cross lane, and north at the head of the lane from the bridge. */
    /** Where the hill's stallkeeper stands to sell: at the produce
     *  stall's east end, as the bread stall's keeper stands at its end,
     *  since its awning hides the space behind its counter from the
     *  camera. */
    produceTill: onGround(
        produceStall.position[0] + produceStallHalfWidth + 0.4,
        produceStall.position[1] + 0.6,
    ),
    /** The step before the harbour inn's door, on the square. */
    innDoor: onGround(
        inn.position[0],
        inn.position[1] + inn.fields.depth / 2 + 0.9,
    ),
    hillHouses: {
        stallkeeper: onGround(-33, -21),
        "quay-hand": onGround(-20, -21),
        carter: onGround(-26.5, -26.5),
    } satisfies Record<`${HillHouse}`, Position>,
    /** The craft street's gate across its lane's mouth from the square,
     *  5 m of the builders' fence between the lane's kerbs, shut until
     *  the street's site is finished, and before it on the square's side,
     *  within reach. */
    craftGate: onGround(14, -8.6),
    craftGateSide: [14, harbourGroundHeight + 0.5, -7.3] as Position,
    /** The forge, open-sided on the grass east of the lane between the
     *  builders' fence and the cooper's, its front and anvil to the lane,
     *  west: the one free lot no two-storey roof hides from the play
     *  camera, since the market hall's hides the grass west of the lane. */
    forge: onGround(18.1, -12.6),
    /** The forge's anvil, where a press forges a tool: on the lane
     *  before its open front, west, in line with the anvil and the smith
     *  behind it. */
    forgeAnvil: onGround(15.6, -12.2),
};

/** Metres from the forge's anvil a farmer's body reaches it, the radius
 *  of the sphere the farmer's capsule must touch, for the card and the
 *  forging alike: short of the kit's 1.6, so the farmer forges from
 *  across the anvil and never from beside the smith, round its stump. */
export const forgeAnvilReach = 0.7;

/** Metres the forge's building site spans across its front and from its
 *  front to its back, the finished forge's own 4.4 by 3.6. */
export const forgeSiteSize = { width: 4.4, depth: 3.6 };

/** The radians the forge turns from a front to the south: its open
 *  front to the lane, west. */
export const forgeTurnRadians = -Math.PI / 2;

/** Where the smith stands at the forge's anvil, facing it and the lane,
 *  out from under the roof: the kit's stand turned with the forge. */
export const forgeAnvilStand: Position = [
    harbourPlaces.forge[0] +
        forgeSmithStand[0] * Math.cos(forgeTurnRadians) +
        forgeSmithStand[2] * Math.sin(forgeTurnRadians),
    0,
    harbourPlaces.forge[2] -
        forgeSmithStand[0] * Math.sin(forgeTurnRadians) +
        forgeSmithStand[2] * Math.cos(forgeTurnRadians),
];

/** Where a craft street shop stands: its middle, on the lot the harbour's
 *  map drew, and the way its front faces, to the lane. */
export interface CraftLot {
    middle: Position;
    /** Radians the shop turns from a front to the south: the east row's
     *  -pi/2 faces west, the west row's pi/2 faces east. */
    turnRadians: number;
}

/** Each shop's lot along the craft street, as harbour.json's sites drew
 *  them: two east of the lane, one west at its north end. */
export const craftLots = {
    cooper: { middle: onGround(20.5, -18.5), turnRadians: -Math.PI / 2 },
    cartwright: { middle: onGround(20.5, -25), turnRadians: -Math.PI / 2 },
    tinker: { middle: onGround(8.5, -26), turnRadians: Math.PI / 2 },
} as const satisfies Record<string, CraftLot>;

/** Metres a shop on the street stands from its front to its back, and
 *  along its front: the sites' 6 by 5. */
export const craftShopSize = { width: 5, depth: 6 };

/** The point `metres` out from `lot`'s front and `along` metres to its
 *  right as seen from the lane, on the ground. */
export function readLotPoint(lot: CraftLot, metres: number, along = 0) {
    const out = craftShopSize.depth / 2 + metres;
    const [x, y, z] = lot.middle;
    //  The front's way out: south turned by the lot's turn.
    const outX = Math.sin(lot.turnRadians);
    const outZ = Math.cos(lot.turnRadians);
    return [
        x + outX * out - outZ * along,
        y,
        z + outZ * out + outX * along,
    ] as Position;
}

//  The meadow east of the craft street's fence, under the east rim's
//  pines, is where a player walks expecting wood, and the harbour's sites
//  take the most of it. Three oaks, the farm stand's count, stand in a
//  loose group in its open middle, so their crowns show as the player
//  walks in. The two south of the group
//  stand to either side of the meadow's middle line, so neither crown
//  hides the farmer walking up it, the west one clear of the guide's
//  arrow west to the square and the east one clear of the rim's crowns
//  between the camera and its swing. Each is over 4 m from the next, so
//  one prompt shows at a time.
/** The meadow's oaks, swung at as the farm's stand is. */
export const harbourMeadowTrees: readonly GatherableSpot[] = [
    { kind: GatherableKind.Tree, position: onGround(26.4, -11.4), seed: 141 },
    { kind: GatherableKind.Tree, position: onGround(32.4, -13), seed: 149 },
    { kind: GatherableKind.Tree, position: onGround(29.6, -16.4), seed: 157 },
];
