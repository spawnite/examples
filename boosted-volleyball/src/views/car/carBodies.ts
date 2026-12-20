import { carRideHeight, sprungBodyLift } from "../../car/rideHeight";
import type { CarBodyKey } from "../../car/carLook";
import models from "../../models.json";

//  The bodies a car can be drawn as, and where each sits on today's car.

/** A body the page draws a car as. */
export enum CarBody {
    /** The first car: the rally hatch, built on today's box. */
    RallyHatch = "rally-hatch",
    /** The sprung hatch, built on Rocket League's hatchback box. */
    SprungHatch = "sprung-hatch",
    /** The desert buggy, on the same box, with travel at all four corners. */
    DesertBuggy = "desert-buggy",
    /** The rally buggy: the bolted-sheet body on the kit's running gear,
     *  with travel at all four corners and a flap on each wheel. */
    RallyBuggy = "rally-buggy",
    /** Night Tide, the subscribers' skin: the rally buggy in its own file,
     *  with a surfboard on the roof and lit turquoise sills. */
    NightTide = "rally-buggy-night-tide",
    /** Apex GT, sold as Predator: the rally buggy in its own file, with a
     *  wing over the roof and twin side exits. */
    ApexGt = "rally-buggy-apex-gt",
}

/** A body with a build of its own, which no skin shares. */
export type BaseBody = Exclude<CarBody, CarBody.NightTide | CarBody.ApexGt>;

/** The body `body` is built as. A sold skin is the rally buggy's body,
 *  running gear, stance and materials in a file of its own, so it is
 *  measured and lit as the rally buggy. Any other body is its own. */
export function readBaseBody(body: CarBody): BaseBody {
    return body === CarBody.NightTide || body === CarBody.ApexGt
        ? CarBody.RallyBuggy
        : body;
}

/** What the page needs of a body beyond its file. */
export interface CarBodyShape {
    /** Where the model's origin stands from the centre of today's car's
     *  box, in the car's frame, metres: its tyres on the floor and its
     *  length centred on the box. */
    seat: readonly [number, number, number];
    /** The front wheels' hubs in the model's frame, left then right. */
    frontHubs: readonly (readonly [number, number, number])[];
    /** The front tyres' radius and half width, metres. */
    frontTyre: { radius: number; halfWidth: number };
    /** Where the body has rear arms: metres out from an arm's inner pivot
     *  to its carrier, which meets the wheel's spindle, and up to it. */
    rearArms?: { carrierReach: number; carrierRise: number };
    /** The same for the front arms, where the body has them. */
    frontArms?: { carrierReach: number; carrierRise: number };
    /** How far each wheel may rise and hang from its built place, metres:
     *  the travel the model's parts were checked clear through. */
    travel?: { bump: number; droop: number };
    /** The tail lamps' glow under full braking, where it is not
     *  carFinish's `tailLampGlow`. */
    tailLampGlow?: number;
}

const sprungBounds = models[CarBody.SprungHatch].bounds;
const buggyBounds = models[CarBody.DesertBuggy].bounds;
const rallyBounds = models[CarBody.RallyBuggy].bounds;

const shapes = drawShapes();

/** A body's shape, shared by every car that wears it. */
export function readCarBodyShape(body: CarBody): Readonly<CarBodyShape> {
    return shapes[body];
}

/** The rally hatch's origin is today's box's centre. The sprung hatch's and
 *  the buggy's is the centre of mass, so on today's car each stands with
 *  its lowest point, the tyres' bottom, at the floor, and its length,
 *  lamps included, centred on the box. */
function drawShapes(): Record<CarBody, CarBodyShape> {
    const rallyBuggy = drawRallyBuggy();
    return {
        [CarBody.RallyHatch]: {
            seat: [0, 0, 0],
            frontHubs: [
                [-0.3225, -0.208, -0.398],
                [0.3225, -0.208, -0.398],
            ],
            frontTyre: { radius: 0.142, halfWidth: 0.0992 },
        },
        [CarBody.SprungHatch]: {
            seat: [
                0,
                -carRideHeight - sprungBounds.min[1],
                -(sprungBounds.min[2] + sprungBounds.max[2]) / 2,
            ],
            frontHubs: [
                [-0.39, -0.03, -0.5125],
                [0.39, -0.03, -0.5125],
            ],
            frontTyre: { radius: 0.14, halfWidth: 0.065 },
            //  The arms' pivot and carrier as models/sprung-hatch.py places
            //  them, which its build prints.
            rearArms: { carrierReach: 0.21, carrierRise: 0.045 },
            travel: { bump: 0.025, droop: 0.06 },
        },
        [CarBody.DesertBuggy]: {
            seat: [
                0,
                -carRideHeight - buggyBounds.min[1],
                -(buggyBounds.min[2] + buggyBounds.max[2]) / 2,
            ],
            frontHubs: [
                [-0.39, -0.03, -0.5125],
                [0.39, -0.03, -0.5125],
            ],
            frontTyre: { radius: 0.14, halfWidth: 0.046 },
            //  The arms' pivots and carriers as models/desert-buggy.py places
            //  them, which its build prints, and the travel its parts clear:
            //  the arms rise in to their pivots, as concept 2's do.
            frontArms: { carrierReach: 0.165, carrierRise: -0.04 },
            rearArms: { carrierReach: 0.185, carrierRise: -0.045 },
            travel: { bump: 0.02, droop: 0.1 },
        },
        [CarBody.RallyBuggy]: rallyBuggy,
        //  A skin is the rally buggy's body and running gear in its own file.
        [CarBody.NightTide]: rallyBuggy,
        [CarBody.ApexGt]: rallyBuggy,
    };
}

/** The rally buggy, which its skins share. */
function drawRallyBuggy(): CarBodyShape {
    return {
        seat: [
            0,
            -carRideHeight - rallyBounds.min[1],
            -(rallyBounds.min[2] + rallyBounds.max[2]) / 2,
        ],
        //  The kit's wheel nodes, which models/rally-buggy.py prints,
        //  and the wheel's farthest reach from its hub, 4.9 cm, so the
        //  steered wheel's envelope holds its rim and shoulder knobs.
        frontHubs: [
            [-0.344, -0.042, -0.5125],
            [0.344, -0.042, -0.5125],
        ],
        frontTyre: { radius: 0.1297, halfWidth: 0.049 },
        //  The kit keeps the desert buggy's arms. Its wheels and flaps
        //  stand outboard of the body, and rise 6 cm with 2 cm or more
        //  to every fixed part, measured over the kit's and the
        //  body's files, which the physics' landing
        //  takes 3 cm of. The rear arms' carriers sit 3.2 cm higher than
        //  the desert buggy's: the model tips down about the front axle
        //  so its rear sits lower, and its rear arms are built to the
        //  raised carrier.
        frontArms: { carrierReach: 0.165, carrierRise: -0.04 },
        rearArms: { carrierReach: 0.185, carrierRise: -0.013 },
        travel: { bump: 0.06, droop: 0.1 },
        //  Its lens is a crimson with no green under a hot core. Brighter,
        //  the tone curve turns the lens salmon and the core no longer
        //  stands out: at 2 the bar reads as a lit red tube at the chase
        //  camera.
        tailLampGlow: 2,
    };
}

/** The body a car with no skin is drawn as. */
export const carBody = CarBody.RallyBuggy;

/** The body each body key draws: the stock car, or the skin the product
 *  key sells. */
export const keyBodies: Readonly<Record<CarBodyKey, CarBody>> = {
    stock: carBody,
    nightTide: CarBody.NightTide,
    predator: CarBody.ApexGt,
};

/** The body a car whose driver wears `key` draws, `readCarBodyKey`'s
 *  answer: the stock body for a key no model draws. */
export function readKeyBody(key: string): CarBody {
    return Object.hasOwn(keyBodies, key)
        ? keyBodies[key as CarBodyKey]
        : carBody;
}

/** The car's transform is its centre of mass, the sprung hatch's and the
 *  buggy's own origin. */
const atCentreOfMass = [0, 0, 0] as const;
/** Where the rally hatch's seat, the box's centre, stands over the car's
 *  centre of mass, in the car's frame. */
const overCentreOfMass = [0, sprungBodyLift, 0] as const;

/** Where `body`'s origin stands from the car's transform, its centre of
 *  mass, in the car's frame. */
export function readCarSeat(body: CarBody): readonly [number, number, number] {
    return body === CarBody.RallyHatch ? overCentreOfMass : atCentreOfMass;
}
