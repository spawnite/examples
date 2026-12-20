import { cosine, sine, type Position } from "@spawnite/engine";
import { MathUtils } from "three";
import { sureOakRules, type GatherableSpot } from "../farm/gathering";
import type { VillageHouse } from "../farm/houses";
import type { VillagerJob } from "../farm/jobs";
import { GatherableKind, houseFields } from "../kits/diorama-village";
import village from "./village.json";

//  The village's layout lives in two places only: village.json, which
//  draws the ground and every prop, and this table, which holds the
//  places of the pieces the scene's code stands, which the map file has
//  no object for. A layout change moves both here and nowhere else.
//  ponytail: the engine has no marker object a map file could place for
//  code to read, as Godot's Marker3D or a Unity empty; one would move
//  this table into village.json.

/** The height of the village's ground: two steps of half a metre. */
export const villageGroundHeight = 1;
const groundHeight = villageGroundHeight;

/** A point of the village's ground, metres east and south of its middle. */
const onGround = (x: number, z: number): Position => [x, groundHeight, z];

/** One prop as village.json places it. */
interface VillageProp {
    kind: string;
    position: readonly number[];
    yaw?: number;
    fields?: Record<string, unknown>;
}

const props: Record<string, VillageProp> = village.props;

/** The prop `name` of village.json, of `kind`. Throws where the map
 *  holds none, naming the file to put it back in. */
export function requireVillageProp(name: string, kind: string) {
    const prop = props[name];
    if (prop?.kind !== kind)
        throw new Error(
            `src/maps/village.json has no ${kind} named "${name}", which the village's code stands its pieces by: put it back, or rename it in src/maps/villagePlaces.ts.`,
        );
    return prop;
}

/** The point the prop `name` of `kind` stands on, from either of a map's
 *  position forms: [x, z] on the ground, or [x, y, z] at its own height. */
export function readVillagePropPosition(name: string, kind: string) {
    const { position } = requireVillageProp(name, kind);
    if (position.length === 3) {
        const [x = 0, y = groundHeight, z = 0] = position;
        const at: Position = [x, y, z];
        return at;
    }
    const [x = 0, z = 0] = position;
    return onGround(x, z);
}

const innAt = readVillagePropPosition("house-inn", "house");
const innProp = requireVillageProp("house-inn", "house");
const inn = houseFields.parse(innProp.fields);
/** The way the inn's front faces, 0 for south, as the map turns it. */
const innFacingRadians = MathUtils.degToRad(innProp.yaw ?? 0);
//  The door's foot in the house's own metres, the middle of its front
//  and its offset along it, turned as the map turns the house: three
//  turns its own (x, z) to (x cos + z sin, z cos - x sin).
const innDoor: Position = [
    innAt[0] +
        inn.doorOffset * cosine(innFacingRadians) +
        (inn.depth / 2) * sine(innFacingRadians),
    innAt[1],
    innAt[2] +
        (inn.depth / 2) * cosine(innFacingRadians) -
        inn.doorOffset * sine(innFacingRadians),
];

/** One of the village's plots: its name, which its entity and its sign
 *  carry, and its middle. */
export interface VillagePlotPlace {
    name: string;
    position: Position;
}

/** The places of the village's coded pieces. */
export const villagePlaces = {
    /** The three open plots, north to south. */
    plots: [
        { name: "village", position: onGround(-13, -21) },
        { name: "village-middle", position: onGround(-23, -21) },
        { name: "village-south", position: onGround(-23, -13) },
    ] satisfies readonly VillagePlotPlace[],
    /** The locked plots' middles: the stony ground and the woods' edge. */
    stony: onGround(-23, -5),
    woods: onGround(-23, 5),
    /** The woodlot's middle, its gate east onto the lane. */
    woodlot: onGround(-24, 16),
    /** Where the player presses the village bakery, before its door at
     *  the end of its path: the building stands on the grass south-east
     *  of the inn's lane, where its roof hides no lane, door or yard from
     *  the camera. */
    bakery: onGround(22.3, 10),
    /** The bakery's larder, before its front east of the door. */
    larder: onGround(24.4, 10),
    /** Tobin's post at the larder, where his cart unloads: east of the
     *  bakery's crate, clear of the larder's front, where the player
     *  fills it. He faces the larder, so the cart trails east of him. */
    cartPost: onGround(27.6, 11.2),
    /** The cart's post on the village, the sign that says what the cart
     *  carries, its next trip and a missed trip's reason: behind the cart
     *  from the camera, far enough east of the larder that their cards
     *  stand apart. */
    cartSign: onGround(28.6, 9.4),
    /** Each job's crate, by its work. */
    crates: {
        fields: onGround(-16.2, -16.6),
        woodlot: onGround(-19.8, 12.1),
        bakery: onGround(26.2, 10),
    } satisfies Partial<Record<`${VillagerJob}`, Position>>,
    /** The road from the farm: where the character walks onto it at the
     *  north edge, and where the character arrives from it, on the grass
     *  west of the road past its fence, off the way in a villager walks
     *  from the road's exit. */
    road: onGround(0, -26.6),
    roadArrival: [-2, groundHeight + 0.5, -23.6] as Position,
    /** The road to the harbour, where the road from the square runs east
     *  past the inn, bends south and runs through the trees to the map's
     *  south edge, so its gate runs across it face on to the play camera,
     *  and where the character arrives from it. */
    harbourRoad: onGround(33, 27.4),
    harbourRoadArrival: [33, groundHeight + 0.5, 24.8] as Position,
    /** Merrow, the harbour merchant, while his order waits: on the road,
     *  5 m up it from the gate, facing the camera, so the player who
     *  hands him the order sees the gate open. The order's press point
     *  stands on the road before him. The road past him leads only to
     *  the shut gate, and he leaves as it opens. */
    harbourMerchant: onGround(33.1, 21),
    harbourMerchantFacingRadians: Math.PI,
    harbourOrder: onGround(33.1, 22.1),
    /** The inn door's foot, in the inn's front, and the way it faces. */
    innDoor,
    innFacingRadians,
    /** The player's house's middle, its door south toward the camera,
     *  and its sign's foot and turn, as the map file placed them before
     *  the house's look came to change with its repair. */
    home: onGround(16.6, 7.2),
    homeSign: onGround(19.9, 10.2),
    homeSignYawRadians: MathUtils.degToRad(160),
    /** Each house's middle, its door south toward the camera. */
    houses: {
        farmhand: onGround(-8, 2),
        woodcutter: onGround(-4, 16.2),
        baker: onGround(4.5, -6.3),
        "cart-driver": onGround(-4, -22.4),
    } satisfies Record<`${VillageHouse}`, Position>,
};

//  Animal Crossing's islanders fell the trees beside their houses for
//  the wood they build with. The village's first repairs lacked only the
//  wood and stone the farm alone gave, up the road, so the farming bank
//  keeps a stand of its own in the farm's shape: three oaks of a sure 2
//  wood pay the farmhand house's 6, and two boulders its 3 stone. It
//  comes back as slowly as the farm's, so a later repair's wood and stone
//  still come from both.
/** The village's stand on the meadow west of the first plots, past the
 *  fields' hedges: three oaks in a back row and two boulders before them,
 *  so no crown hides a boulder, a plot or the lane from the camera. */
export const villageStand: readonly GatherableSpot[] = [
    {
        kind: GatherableKind.Tree,
        position: onGround(-34, -23),
        seed: 161,
        rules: sureOakRules,
    },
    {
        kind: GatherableKind.Boulder,
        position: onGround(-33, -21.2),
        seed: 167,
    },
    {
        kind: GatherableKind.Tree,
        position: onGround(-32, -23),
        seed: 163,
        rules: sureOakRules,
    },
    {
        kind: GatherableKind.Boulder,
        position: onGround(-31, -21.2),
        seed: 173,
    },
    {
        kind: GatherableKind.Tree,
        position: onGround(-30, -23),
        seed: 165,
        rules: sureOakRules,
    },
];
