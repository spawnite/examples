import { Euler, MathUtils, Quaternion, type Vector3Like } from "three";
import {
    defineHeldPose,
    Grasp,
    heldPoses,
    Hand,
    HoldPlacement,
    HumanoidPart,
    registerClip,
    Stance,
    type HeldItemRecoil,
    type HeldItemSockets,
    type HeldSwayOptions,
    type KickKey,
    type Position,
} from "@spawnite/engine";
import gunHoldsFile from "./gunHolds.json";
import { GunFamily } from "./gunFamily";

//  The keeper's guns held through the engine's held poses, lowered and
//  raised: each gun's held pose takes his upper body, the engine places
//  the gun from that pose in the chest as the pose has it, and its hands
//  reach the gun's sockets. Lyra's item layers and
//  ALS's overlays hold a weapon so (from memory).

/** Each gun's lowered pose, one frame. The revolver's is the draw's last
 *  frame with the right arm re-keyed, baked by `spawnite model pose --clip
 *  <draw> --at 0.4 --joints scripts/woodsman/<clip>.joints.json`: hung low
 *  beside the thigh on an elbow bent 35 degrees, its muzzle 68 below level
 *  and ahead, the wrist keyed toward the little finger so the trigger
 *  grasp's diagonal draws it straight. The rifle's low ready is
 *  keyed by `scripts/woodsman/guns.py` (`blackwood-rifle-lowered`): in both
 *  hands close in, the grip by his lower right ribs, the stock along his
 *  right side and the muzzle down and to his left, ready to raise. From the player's camera it
 *  stands behind his torso and pack, which a port carry held out from his
 *  chest avoided but read as presenting the rifle. */
const loweredClips = {
    [GunFamily.Revolver]: "keeper-revolver-lowered",
    [GunFamily.Rifle]: "keeper-blackwood-rifle-lowered",
} as const;
/** The revolver raised in both hands, as Arc Raiders aims its Anvil, the
 *  elbows soft, baked by `spawnite model pose --clip
 *  public/assets/forest/keeper-idle.vrma --at 0 --joints
 *  scripts/woodsman/keeper-revolver-raised.joints.json`. The barrel is
 *  keyed on the aim over the stance, so the item stage's line-up turns it
 *  by under a degree. The left arm is the idle's first key, the arm he
 *  aims with standing, which the reach then lays on the grip, but for its
 *  shoulder, stood square as two hands on a pistol hold it, and its
 *  forearm, turned so the wrist's roll is shared with it. */
const revolverRaisedClip = "keeper-revolver-raised";
/** The rifle shouldered, one frame keyed by `scripts/woodsman/guns.py`
 *  (`blackwood-rifle-raised`): his chest bladed 20 degrees past the
 *  stance, the butt plate seated 6 cm ahead of his right shoulder joint
 *  and level on the aim, the support shoulder pushed out to the fore-end,
 *  and both hands reached onto their sockets. */
const rifleRaisedClip = "keeper-blackwood-rifle-raised";
/** Each gun's sprint, one frame each: the low ready's draw frame with the
 *  chest into the run and the head down with it, as Arc Raiders' sprint
 *  leans the torso with the arms drawn in. The revolver's frame
 *  leans 15 degrees, near the fitted empty sprint's 13, and holds the gun
 *  at the front of the belly with the elbow ahead of the pack, so both
 *  elbows read under 4 cm into the pack and the lantern. The
 *  rifle's leans 30 and goes to port arms across the chest, the grip
 *  arm held a little out from his side so the gun reads under 4 cm into
 *  his belly. Baked from `games/last-light` by `spawnite model
 *  pose --clip public/assets/forest/<draw>.vrma --at 0.4 --joints
 *  scripts/woodsman/<clip>.joints.json public/assets/forest/<clip>.vrma`.
 *  The rifle's frame takes only its right arm from a rebake, since the
 *  draw's left arm has moved since the frame was baked: write the rebake
 *  to `.work/<clip>.vrma` instead, then splice its arm onto the committed
 *  frame with `python3 scripts/woodsman/splice.py
 *  public/assets/forest/<clip>.vrma .work/<clip>.vrma
 *  public/assets/forest/<clip>.vrma rightUpperArm`. */
const sprintingClips = {
    [GunFamily.Revolver]: "keeper-revolver-sprinting",
    [GunFamily.Rifle]: "keeper-blackwood-rifle-sprinting",
} as const;
/** The revolver's low ready crouched, one frame: the elbow bent near 110
 *  degrees and the gun carried forward over the knee, out past his hip, as
 *  Arc Raiders' Anvil comes forward in a crouch. Baked by
 *  `spawnite model pose --clip keeper-revolver-draw.vrma --at 0.4 --joints
 *  scripts/woodsman/keeper-revolver-crouched.joints.json`.
 *  ponytail: a game-side stance state, set in `movement/sprint.ts` as the
 *  sprint's is, until the engine's held poses take a clip by stance,
 *  which would retire both. */
const revolverCrouchedClip = "keeper-revolver-crouched";
for (const clip of [
    ...Object.values(loweredClips),
    ...Object.values(sprintingClips),
    revolverRaisedClip,
    rifleRaisedClip,
    revolverCrouchedClip,
])
    registerClip(clip, `assets/forest/${clip}.vrma`, {
        lengthSeconds: 1 / 30,
    });

//  The parts the step's draw held on his upper body before: the spine, the
//  head, both arms and both hands, whole, so the lowered body reads as it
//  did: the rifle's, in both hands.
const whole = { override: 1, locomotionAdditive: 0 };
const upperBody = {
    [HumanoidPart.Spine]: whole,
    [HumanoidPart.Head]: whole,
    [HumanoidPart.RightArm]: whole,
    [HumanoidPart.RightHand]: whole,
    [HumanoidPart.LeftArm]: whole,
    [HumanoidPart.LeftHand]: whole,
};

/** The chest takes half the aim's pitch at the low ready, and none at the
 *  sprint, so a look up or down never tips a run's lean. */
const spineAimShare = { lowered: 0.5, sprinting: 0 };

//  The share of the locomotion's own motion the carried revolver lets onto
//  his chest and head: the idle's breath and glance and the gait's lean,
//  turn and roll, whole. Every carried state takes the same share, so a
//  change between them moves no weight and only the gait's own motion
//  shows. Provisional, read again once the gaits key their chest motion.
const carriedShare = 1;
const carried = { locomotionAdditive: carriedShare };
//  ponytail: the engine reads that motion off the standing idle in every
//  stance, so the standing idle moves the crouched frame's shoulder and
//  `keeper-revolver-crouched.joints.json` bends its right upper arm 5°
//  less forward to keep the gun off his thigh, until the engine reads the
//  crouch idle there.
const carriedParts = {
    [HumanoidPart.Spine]: carried,
    [HumanoidPart.Head]: carried,
};
//  Lowered, the gun arm takes 0.2 of the gait's arm motion, and the gun
//  rides it on its bent elbow, the muzzle well down through the stride
//  (`spawnite play body` on the page).
const loweredParts = {
    ...carriedParts,
    [HumanoidPart.RightArm]: { locomotionAdditive: 0.2 },
};

/** The right hand's turn on the revolver's grip aimed: 25 degrees about
 *  the grip's raked length, so the web between thumb and index sits behind
 *  the back strap rather than on its right edge, a trained shooter's
 *  high grip. The raised frame keys the right hand and forearm by the
 *  same turn, and lays the barrel level by 9 degrees more, so the drawn
 *  gun keeps the aim's line. */
const revolverRaisedGraspTurn: [number, number, number] = [
    0.038, -0.3955, 0.1893,
];

/** The keeper's revolver, carried in one hand lowered at his side,
 *  forward in a crouch and drawn in at a sprint, and raised in both, his
 *  left arm the raised frame's, which its hand's reach lays on the grip. */
export const keeperRevolverPose = defineHeldPose("keeper-revolver", {
    states: ["lowered", "raised", "sprinting", "crouched"],
    raisedState: "raised",
    priority: 30,
    clips: {
        lowered: loweredClips[GunFamily.Revolver],
        raised: revolverRaisedClip,
        sprinting: sprintingClips[GunFamily.Revolver],
        crouched: revolverCrouchedClip,
    },
    //  His free left arm and hand are left to the locomotion, the idle's
    //  breath and settle at rest and the gait's own swing on the move, as
    //  Lyra's and ALS's one-handed pistol layers leave the free arm
    //  (from memory). The chest takes the pose whole, since a share of the
    //  idle's leans the aimed body back and moves the aimed frame.
    parts: {
        [HumanoidPart.Spine]: whole,
        [HumanoidPart.Head]: whole,
        [HumanoidPart.RightArm]: whole,
        [HumanoidPart.RightHand]: whole,
    },
    //  Carried, the chest and the head keep the idle's breath and the
    //  gait's motion, and lowered the gun arm too. Crouched and at a
    //  sprint the right arm stays whole, since its clip draws the gun in.
    //  Raised, the left arm is the clip's too, so a walk keeps the
    //  standing arm behind the support hand: left to the gait, the walk
    //  brought his left shoulder 9 cm forward and rolled the forearm 15
    //  to 36 degrees off its standing turn under a hand that held still
    //  (`play step --sample` over the drawn bones).
    partsByState: {
        raised: upperBody,
        lowered: loweredParts,
        crouched: carriedParts,
        sprinting: carriedParts,
    },
    spineAimShare: { ...spineAimShare, crouched: spineAimShare.lowered },
    //  The left hand takes the grip raised alone, as Arc Raiders' Anvil
    //  is carried in one hand and aimed in two.
    supportStates: ["raised"],
    //  Aimed, the right hand sits high on the grip; the carried holds keep
    //  the plain trigger grasp their frames are keyed for.
    graspRotation: { raised: revolverRaisedGraspTurn },
    //  The chin onto the two-handed grip as the engine's pistol tips it,
    //  read off the Anvil's frames.
    raisedHeadTip: heldPoses.pistol.raisedHeadTip ?? undefined,
    //  Aimed, he stands on his idle's first key, standing or crouched, so
    //  the camera rides a still root and the sights hold still, as Arc
    //  Raiders' and Hunt's aimed bodies stand (from memory). Lowered, the
    //  idle breathes and shifts as before.
    idleHold: {
        raised: { [Stance.Standing]: true, [Stance.Crouched]: true },
    },
});

/** The rifle hand's thumb at the low ready, aimed and at a sprint, laid
 *  forward along the stock's right, as a bolt-action's shooter rests it. The grip's curl
 *  closed it through the stock, 11 mm deep, so its knuckle stood up beside
 *  the bolt and its tip came out of the left flank; this sinks 3 mm at
 *  most. */
const rifleForwardThumb = {
    baseRollRadians: 0.416,
    baseSpreadRadians: -0.3,
    baseBendRadians: -0.106,
    middleBendRadians: 0.05,
    tipBendRadians: 0.267,
};

/** The turn a held pose lays over the rifle's raked main socket so its
 *  fist stands at `fist` on the gun instead, Euler radians in the gun's
 *  axes as a socket's `rotation` reads them. */
const readGraspTurn = (fist: readonly number[]): [number, number, number] => {
    const [x = 0, y = 0, z = 0] =
        gunHoldsFile.guns["blackwood-rifle"].right.turn;
    const socket = new Quaternion().setFromEuler(new Euler(x, y, z));
    const [fx = 0, fy = 0, fz = 0] = fist;
    const turn = new Quaternion()
        .setFromEuler(new Euler(fx, fy, fz))
        .multiply(socket.invert());
    const { x: ex, y: ey, z: ez } = new Euler().setFromQuaternion(turn);
    return [ex, ey, ez];
};

/** The square trigger fist, the main socket's turn undone. */
const rifleSquareGraspTurn = readGraspTurn([0, 0, 0]);

/** The fist at a sprint, `sprintTurn` in gunHolds.json: rolled about the
 *  stock so his hanging right arm holds the rifle where the sprint's frame
 *  carries it. */
const rifleSprintGraspTurn = readGraspTurn(
    gunHoldsFile.guns["blackwood-rifle"].right.sprintTurn,
);

/** The keeper's rifle, in both hands at the low ready lowered and
 *  crouched, drawn in at a sprint, and shouldered on his own raised
 *  frame. */
export const keeperRiflePose = defineHeldPose("keeper-rifle", {
    states: ["lowered", "raised", "sprinting", "crouched"],
    raisedState: "raised",
    priority: 50,
    clips: {
        lowered: loweredClips[GunFamily.Rifle],
        raised: rifleRaisedClip,
        sprinting: sprintingClips[GunFamily.Rifle],
        crouched: loweredClips[GunFamily.Rifle],
    },
    thumbPose: {
        lowered: rifleForwardThumb,
        crouched: rifleForwardThumb,
        raised: rifleForwardThumb,
        sprinting: rifleForwardThumb,
    },
    parts: upperBody,
    //  Lowered, the chest and the head keep the idle's breath and the
    //  gait's lean, as the revolver's do, and the rifle rides them in both
    //  hands. The sprint's frame keeps its own chest.
    //  ponytail: crouched he takes the lowered frame whole, since the engine
    //  reads the gait's motion off the standing idle in every stance, which
    //  leans the chest over his thighs and the gun 9 cm into them. Once the
    //  engine reads the crouch idle there, the state can go.
    partsByState: { lowered: carriedParts },
    spineAimShare: { ...spineAimShare, crouched: spineAimShare.lowered },
    raisedHeadTip: heldPoses.rifle.raisedHeadTip ?? undefined,
    //  At the low ready the right fist stays square on the stock's wrist,
    //  as its lowered frame keys it, so the wrist keeps its range with the
    //  elbow low. At a sprint it rolls about the stock, as its frame keys
    //  it. Aimed it takes the socket's raked grip.
    graspRotation: {
        lowered: rifleSquareGraspTurn,
        crouched: rifleSquareGraspTurn,
        sprinting: rifleSprintGraspTurn,
    },
    //  Aimed, he stands on his idle's first key, as with the revolver.
    idleHold: {
        raised: { [Stance.Standing]: true, [Stance.Crouched]: true },
    },
});

/** The keeper's held poses, in the order the room and every page number
 *  them. */
export const keeperHeldPoses = [keeperRevolverPose, keeperRiflePose];

const guns = gunHoldsFile.guns;
const readAt = ({ at }: { at: readonly number[] }): Position => [
    at[0] ?? 0,
    at[1] ?? 0,
    at[2] ?? 0,
];

const readTurn = ({ turn }: { turn: readonly number[] }): Position => [
    turn[0] ?? 0,
    turn[1] ?? 0,
    turn[2] ?? 0,
];

/** The left hand's grip on a right hand at `grip`: 1.5 cm left of it,
 *  2 cm over it and 1.5 cm behind, so the support index sits under the
 *  trigger guard and the palm's heel closes on the grip's left side, a
 *  trained shooter's thumbs-forward hold. Lower and further left, the
 *  hand cupped the butt from below with its wrist cocked, and the grip's
 *  back strap showed between the hands at the player's camera. */
const readWrap = ([x, y, z]: Position): Position => [
    x - 0.015,
    y + 0.02,
    z + 0.015,
];

/** The left grip's turn over the wrap's own: the palm turned in onto the
 *  grip's left side, canted 35 degrees up, its fingers 20 degrees down
 *  across the right hand's, so the wrist runs straight behind the hand
 *  from his left and the thumb lies along the frame under the cylinder.
 *  Fitted on the page with the forearm the raised frame keys. */
const wrapTurn: [number, number, number] = [0.1995, 0.1378, -0.1883];

//  The rifle's right hand takes the engine's trigger grasp, raked by its
//  socket's turn aimed, square at the low ready and turned onto the
//  sprint's fist at a sprint, as its raised, lowered and sprinting frames
//  key it (`scripts/woodsman/guns.py` and the sprint's joints file). Its
//  left hand's socket carries the turn below. The aimed revolver turns its
//  right hand on the grip through its pose's grasp turn, and its raised
//  frame keys the hand by the same turn.

/** Each gun's sockets: the right hand's grip, and for the left the
 *  rifle's fore-end, or the revolver's grip wrapped round the right hand,
 *  which the raised revolver alone takes. */
/** The rifle's support hand's turn on the fore-end at the low carry, in
 *  radians about the gun's axes, in place of its socket's own turn: the
 *  turn at which the left wrist stands nearest straight there, found by a
 *  search over the turn with the arm's joint limits on. */
const lowCarrySupportTurn: [number, number, number] = [-0.298, 0.272, -0.218];

const sockets = {
    [GunFamily.Revolver]: {
        main: {
            position: readAt(guns.revolver.right),
            grasp: Grasp.Trigger,
        },
        support: {
            position: readWrap(readAt(guns.revolver.right)),
            grasp: Grasp.PistolWrap,
            rotation: wrapTurn,
            //  Looser fingers than the wrap's own curl, so his fingertips
            //  sink less into his right knuckles, and the thumb tucked, so
            //  thumb and index close no ring a player sees from 1.5 m (look
            //  reads).
            grip: {
                thumb: 0.95,
                index: 0.7,
                middle: 0.75,
                ring: 0.8,
                little: 0.8,
            },
        },
    },
    [GunFamily.Rifle]: {
        //  The rifle has no pistol grip, so the trigger grasp's fist is
        //  turned to close round the stock's wrist behind the guard, the
        //  bolt knob clear ahead of the hand.
        main: {
            position: readAt(guns["blackwood-rifle"].right),
            rotation: readTurn(guns["blackwood-rifle"].right),
            grasp: Grasp.Trigger,
        },
        support: {
            position: readAt(guns["blackwood-rifle"].left),
            //  Shouldered, the fore-end's socket stands 8 to 11 cm past his
            //  left arm's reach, which the shoulder's push and the chest's
            //  blade cannot close inside their joint ranges, so the engine
            //  slid the gun toward the hand, the stock into his chest. The
            //  raised hand takes the fore-end 11 cm nearer the grip, his arm
            //  at 0.96 of its length at every pitch. At the low
            //  ready the fore-end's socket left his arm straight at 0.98 of
            //  its length, so the hand takes the wood 10 cm nearer the
            //  receiver, the elbow bent 36 degrees at 0.95.
            positionByState: {
                raised: readAt({
                    at:
                        guns["blackwood-rifle"].raisedSupport ??
                        guns["blackwood-rifle"].left.at,
                }),
                lowered: readAt({ at: guns["blackwood-rifle"].loweredSupport }),
                crouched: readAt({
                    at: guns["blackwood-rifle"].loweredSupport,
                }),
            },
            grasp: Grasp.ForeEnd,
            //  The palm under the fore-end turned toward his left and up
            //  its side, the fingers raked forward: the facing his left
            //  arm reaches within its joint limits lowered, raised at every
            //  pitch and through the shot, within 3.5 degrees at a sprint,
            //  and no arm joint turns a degree a frame as the aim sweeps
            //  (`test/keeperHands.test.ts`).
            rotation: [-0.098, 0.672, 0.382],
            //  That facing bends the left wrist 44 degrees off the forearm at
            //  the low ready, where the wrist hangs low by his hip. The low
            //  carry's palm turns under the wood instead, and the wrist
            //  reads 5.7, standing, walking and crouched alike
            //  (`test/keeperHands.test.ts`). The hand turns between the two
            //  over the held pose's fade as it raises and lowers the gun.
            rotationByState: {
                lowered: lowCarrySupportTurn,
                crouched: lowCarrySupportTurn,
            },
            //  The socket stands 1.5 cm up the fore-end's side, and each
            //  finger at the curl that lays it on the slab: the drawn
            //  fingertips touch it and sink at most 6 mm, lowered, aimed and
            //  at a sprint. At the grasp's own curl under the fore-end's
            //  belly, the hand hung 1 to 5 cm off it. Higher still, the
            //  arm's reach slides the aimed gun off its fitted muzzle.
            grip: {
                thumb: 0.5,
                index: 0.4,
                middle: 0.8,
                ring: 0.8,
                little: 0.8,
            },
        },
    },
} as const satisfies Partial<Record<GunFamily, HeldItemSockets>>;

/** One plan's keys: seconds, the muzzle's rise in degrees, how far back
 *  the grip travels in metres, and how far it rises, none where left out. */
type Keys = readonly (readonly [number, number, number, number?])[];

/** The keys of an authored kick: the gun's turn about its right, its
 *  muzzle up, and its travel back and up, in his axes. */
const readCurve = (keys: Keys): KickKey[] =>
    keys.map(([seconds, degrees, travel, rise = 0]) => ({
        seconds,
        rotationRadians: { x: MathUtils.degToRad(degrees), y: 0, z: 0 },
        shift: { x: 0, y: rise, z: travel },
    }));

//  The revolver, aimed in both hands, tips up 30 degrees by 0.08 s and
//  comes straight back down, near the line by 0.25 s, under 5 degrees by
//  0.45 s, a degree under it, and home by 0.8 s. Arc Raiders' Anvil flips
//  65 degrees by 150 ms in one hand; held in two, a tip past
//  about 30 degrees reads as the wrist bent past what a wrist does, so it
//  stops there and the chest and the arm take the rest. The grip travels a few centimetres back and
//  up, since a kick's move along the arm never reaches the drawn bones.
const revolverKeys: Keys = [
    [0, 0, 0],
    [0.025, 11, 0.015, 0.005],
    [0.05, 24, 0.03, 0.014],
    [0.08, 30, 0.038, 0.019],
    [0.1, 29, 0.036, 0.018],
    [0.15, 21, 0.027, 0.013],
    [0.2, 13, 0.018, 0.008],
    [0.25, 7.5, 0.01, 0.005],
    [0.3, 4, 0.005, 0.002],
    [0.4, 1, 0.001, 0],
    [0.5, -1.2, 0, -0.001],
    [0.6, -1, 0, -0.001],
    [0.7, -0.3, 0, 0],
    [0.8, 0, 0],
];
const rifleKeys: Keys = [
    [0, 0, 0],
    [0.017, 1.5, 0.015],
    [0.05, 3, 0.025],
    [0.1, 1.5, 0.012],
    [0.2, 0.2, 0.001],
    [0.3, 0, 0],
];

/** Seconds after a shot each gun stays raised. The revolver's is Arc
 *  Raiders' Anvil's hip shot, muzzle down by about 0.5 s and back in its
 *  carry by 0.75 s, read at 60 frames a second. The rifle stays
 *  up through its bolt's stroke, as a bolt rifle is worked shouldered.
 *  Values for the play check. */
export const raisedAfterShotSeconds = {
    [GunFamily.Revolver]: 0.5,
    [GunFamily.Rifle]: 1,
} as const satisfies Record<GunFamily, number>;

/** Each gun's recoil, the one kick a shot gives: the item's authored
 *  curve and the numbers that bound it, and the share of it the chest and
 *  the shoulders take. */
export const gunRecoils = {
    //  The numbers bound the curve: their recovery, past 1 s, outlasts
    //  its 0.8 s. The chest takes 4 degrees of the tip, as the Anvil's
    //  shoulders bob without a lean back, and the arm 12 to absorb it.
    [GunFamily.Revolver]: {
        item: {
            curve: readCurve(revolverKeys),
            rotationRadians: { x: MathUtils.degToRad(30), y: 0, z: 0 },
            shift: { x: 0, y: 0, z: 0.025 },
            riseSeconds: 0.08,
            fallSeconds: 0.2,
        },
        body: { [HumanoidPart.Spine]: 0.12, [HumanoidPart.RightArm]: 0.4 },
    },
    [GunFamily.Rifle]: {
        item: {
            curve: readCurve(rifleKeys),
            rotationRadians: { x: MathUtils.degToRad(3), y: 0, z: 0 },
            shift: { x: 0, y: 0, z: 0.025 },
            riseSeconds: 0.05,
            fallSeconds: 0.08,
        },
        body: {
            [HumanoidPart.Spine]: 0.25,
            [HumanoidPart.RightArm]: 0.5,
            [HumanoidPart.Hips]: 0.1,
        },
    },
} as const satisfies Record<GunFamily, HeldItemRecoil>;

/** The cycle the revolver's keys are drawn for: the starter's 0.8 s, the
 *  gun home by its end. */
const revolverKeysCycleSeconds = 0.8;

/** The recoil of a gun of `family` whose shots come `cycleSeconds` apart.
 *  A revolver tier faster than the starter plays the starter's whole kick
 *  at its cycle's share of 0.8 s, its seconds and its size alike, so the
 *  tip turns as fast but is caught sooner, home by its own cycle, so no
 *  crest stacks on the next shot's. */
function readGunRecoil(
    family: GunFamily,
    cycleSeconds: number,
): HeldItemRecoil {
    const { item, body } = gunRecoils[family];
    const cycleShare =
        family === GunFamily.Revolver
            ? Math.min(1, cycleSeconds / revolverKeysCycleSeconds)
            : 1;
    if (cycleShare === 1) return { item, body };
    const scale = ({ x, y, z }: Vector3Like = { x: 0, y: 0, z: 0 }) => ({
        x: x * cycleShare,
        y: y * cycleShare,
        z: z * cycleShare,
    });
    return {
        item: {
            curve: item.curve.map((key) => ({
                seconds: key.seconds * cycleShare,
                rotationRadians: scale(key.rotationRadians),
                shift: scale(key.shift),
            })),
            rotationRadians: scale(item.rotationRadians),
            shift: scale(item.shift),
            riseSeconds: item.riseSeconds * cycleShare,
            fallSeconds: item.fallSeconds * cycleShare,
        },
        body,
    };
}

//  Each gun's motion in the hands, the engine's held sway at the gun's
//  sizes: breathing, a slow drift and a settle as it comes to its hold,
//  smaller aimed than at the hip. The shot leaves from the origin the step
//  computes (`readShotOrigin`), so it never moves the shot, the spread or
//  the crosshair. Hunt: Showdown's sway moves its first-person aim, and a
//  third-person shooter's, as Arc Raiders' breathing idle, moves only the
//  body (from memory), as here. Every value is an estimate for the play
//  check.
const degrees = MathUtils.degToRad;

/** The shouldered rifle sways least, and the revolver, held out in one
 *  hand, most. The periods, the settle's timing and the aimed share are
 *  the engine's. */
const swaySizes = {
    [GunFamily.Revolver]: {
        breathRise: 0.004,
        breathPitchRadians: degrees(0.4),
        driftYawRadians: degrees(0.7),
        driftPitchRadians: degrees(0.4),
        driftSideways: 0.003,
        settlePitchRadians: degrees(1.1),
        settleDrop: 0.005,
    },
    [GunFamily.Rifle]: {
        breathRise: 0.004,
        breathPitchRadians: degrees(0.35),
        driftYawRadians: degrees(0.45),
        driftPitchRadians: degrees(0.25),
        driftSideways: 0.003,
        settlePitchRadians: degrees(0.9),
        settleDrop: 0.005,
    },
} as const satisfies Record<GunFamily, HeldSwayOptions>;

/** The sway the drawn gun of `family` takes on its `HeldItem`. */
export const readGunSway = (family: GunFamily): HeldSwayOptions =>
    swaySizes[family];

//  Where each gun's shot leaves on the step: its pivot, in metres from
//  his capsule's middle, and its muzzle, metres from that pivot in the
//  aim's axes, from the composed check's calibration. The rifle pivots where his spine bends as he raises
//  it, the point the engine's pivot check names for his own frames. The
//  revolver's pivot and muzzle are fitted together to its drawn tip at
//  a level aim and 60 degrees up and down, since his raised arms do not
//  turn the tip about one fixed point, and its muzzle again on the same
//  pivot for the aimed hands' high grip. The rifle's are fitted
//  the same way on flat ground, the level aim weighted twice.
//  test/weapons/shotOrigin.test.tsx holds both guns to their drawn tips
//  on flat ground and names the gap to close; `pnpm --dir
//  games/last-light composed-check -- --shipping --only extremes`
//  confirms a fit on the page, where his drawn feet stand 1.8 cm low on
//  the valley's slope.
const shotOrigins = {
    [GunFamily.Revolver]: {
        aimPivot: [0.018, 0.505, 0.07],
        muzzle: [0.175, 0.394, -0.694],
    },
    [GunFamily.Rifle]: {
        aimPivot: [0.01, 0.522, 0.065],
        muzzle: [0.168, 0.301, -1.159],
    },
} as const satisfies Record<
    GunFamily,
    { aimPivot: Position; muzzle: Position }
>;

/** The engine's hold of a gun of `family` whose shots come `cycleSeconds`
 *  apart, beside its aim's pivot and its muzzle: its held pose, placed
 *  from that pose, its sockets and its recoil. */
export function readGunHold(family: GunFamily, cycleSeconds: number) {
    return {
        heldPose:
            family === GunFamily.Revolver
                ? keeperRevolverPose
                : keeperRiflePose,
        placement: HoldPlacement.Pose,
        hand: Hand.Right,
        handSockets: sockets[family],
        //  The step keeps the gun raised after a hip shot as long as the
        //  view's own raise does.
        raisedAfterShotSeconds: raisedAfterShotSeconds[family],
        ...shotOrigins[family],
        recoil: readGunRecoil(family, cycleSeconds),
    };
}

/** The sockets of a gun of `family`, as its view draws its hold. */
export const readGunSockets = (family: GunFamily): HeldItemSockets =>
    sockets[family];
