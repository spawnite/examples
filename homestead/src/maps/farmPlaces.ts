import type { Position } from "@spawnite/engine";
import type { MapObjectProp } from "@spawnite/schema";
import { houseFields } from "../kits/diorama-village";
import homestead from "./homestead.json";

//  The farm's pieces the scene's code stands, which homestead.json draws
//  no object for, so code off the farm reads them with no import of the
//  scene: the villagers' places, and the request boards' check of what
//  each map's land keeps built.

/** The height of the farm's ground. */
const farmGroundHeight = 1;

//  The map file's JSON types only the keys it holds, so the placement's
//  optional turn and scale are read through the schema's own type.
const farmhouse: typeof homestead.props.farmhouse &
    Partial<Pick<MapObjectProp, "yaw" | "scale">> = homestead.props.farmhouse;
const { yaw = 0, scale = 1 } = farmhouse;
//  ponytail: the door and the wake stand before it face south, so a turn
//  or a scale of the house in the map file is refused here; reading its
//  yaw and scale, as villagePlaces turns the inn's door, would lift it.
if (yaw !== 0 || scale !== 1)
    throw new Error(
        "src/maps/homestead.json turns or scales the farmhouse, whose door the farm stands its sleep and its wake before facing south: keep its yaw at 0 and its scale at 1, or read them in src/maps/farmPlaces.ts.",
    );
//  A map position is [x, z] on the ground or [x, y, z] at its own height.
const [farmhouseX = 0, ...farmhouseRest] = farmhouse.position;
const farmhouseZ = farmhouseRest.at(-1) ?? 0;
const farmhouseY =
    farmhouseRest.length === 2 ? (farmhouseRest[0] ?? 0) : farmGroundHeight;
const { depth, doorOffset } = houseFields.parse(farmhouse.fields);

/** The farmhouse door's foot, in the middle of its front, which faces
 *  south toward the camera, read from the house homestead.json places,
 *  so a move of the house there moves its door. */
export const farmhouseDoorPosition: Position = [
    farmhouseX + doorOffset,
    farmhouseY,
    farmhouseZ + depth / 2,
];

/** Before the mill's door, at the end of its lane, the mill standing
 *  east of the stall's line to the camera. */
export const millPosition: Position = [17.5, 1, 10.8];

/** Before the bakery's door, on the road's north edge: the bakery stands
 *  east of the farmhouse with its front in line with the farmhouse's, a
 *  gap between them a player walks through, and clear of the road. */
export const bakeryPosition: Position = [1.7, 1, -6.45];

/** The bread crate's foot, before the bakery's front east of its door,
 *  where the hand stacks the job's loaves. */
export const cratePosition: Position = [4.6, 1, -6.35];

/** Where the guide's dog lies while the bread bakes: on the road before
 *  the crate's front, toward the camera, clear of the door's way in to
 *  its west and of the cover past the bakery's east end, which would hide
 *  it. */
export const bakeryDogRestPosition: Position = [4.6, 1, -5.3];

/** The cottage's middle, north of the woods' patch and off the path: it
 *  stands behind the patches from the camera, so it hides no plot. */
export const cottagePosition: Position = [-20.5, 1, -8.5];

/** The plot's centre, west of the path in front of the farmhouse. */
export const plotPosition: Position = [-5.5, 1, 1];

/** Hazel's post, north of the home plot. */
export const fieldsPostPosition: Position = [-5.5, 0, -3.2];

/** The meadow patch's middle, south of the home plot beside the path:
 *  the farm's second plot once it is bought at its sign. */
export const meadowPosition: Position = [-5.5, 1, 8];

/** The stall's counter front, where the player stands to sell. */
export const counterPosition: Position = [8.5, 1, 1.15];

/** The stall's keeper, at its path end: behind the counter the awning
 *  hides her from the diorama camera's pitch. */
export const keeperPosition: Position = [6.6, 1, 0.9];

//  A one-storey cottage of 5 by 3.4 m under thatch, as small as the
//  bakery and plainer, its door toward the camera.
/** Hazel's cottage: its size and its door's offset east of its middle. */
export const cottageShape = { width: 5, depth: 3.4, doorOffset: 0.9 };

/** The bakery: its size and its door's offset east of its middle. */
export const bakeryShape = { width: 5, depth: 3.4, doorOffset: -1.7 };

/** The bakery's middle, from where the player presses before its door. */
export const bakeryOffset: Position = [-bakeryShape.doorOffset, 0, -2.5];

/** Where the windmill's tower stands from the mill's press point, north
 *  of it, its door toward the camera. */
export const millOffset: Position = [0, 0, -2.4];

/** Tobin's post at the farm's crate, where his cart loads: east of the
 *  crate on the road, facing south-east, so the cart trails north-west
 *  of him with its bed beside the crate. Straight behind him from the
 *  camera his figure would cover it. Clear of the crate's south side, where the player takes
 *  the loaves. */
export const farmCartPost: Position = [6.5, 1, -5.35];

/** The cart's post on the farm, the sign that says what the cart
 *  carries, its next trip and a missed trip's reason: past the road's
 *  east end, and far enough east of the crate that their cards stand
 *  apart. */
export const farmCartSign: Position = [8.9, 1, -6.2];
