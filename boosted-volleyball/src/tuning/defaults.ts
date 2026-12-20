import { endTiming } from "../rules/endTiming";

//  Every number of the game in one record: its default, its range, its step,
//  its unit and the dev panel's group it sits in. A switch is a number too,
//  0 for off and 1 for on, so one creator command, `{ key, value }`, sets
//  any of them.

/** The dev panel's groups, in the order the panel lists them. */
export enum TuningGroup {
    Car = "car",
    Body = "body",
    Air = "air",
    Boosters = "boosters",
    CarMotion = "car-motion",
    Camera = "camera",
    Hit = "hit",
    Ball = "ball",
    Set = "set",
    Rules = "rules",
    Arena = "arena",
    Practice = "practice",
    Bots = "bots",
    Look = "look",
}

/** One number of the tuning record. */
export interface TuningEntry {
    group: TuningGroup;
    /** What the panel's slider is labelled with. */
    label: string;
    default: number;
    min: number;
    max: number;
    step: number;
    /** The unit the panel prints beside the value, empty for a ratio or a
     *  switch. */
    unit: string;
    /** Whether the number is a switch, 0 for off and 1 for on, which the
     *  panel draws as a toggle. */
    isSwitch?: boolean;
    /** Whether the number counts something, so it takes whole values
     *  alone. */
    isWhole?: boolean;
    /** Whether the number changes only what a page draws, never a hit, a
     *  drill or the arena, so a write of it keeps the revision a hit was
     *  made under. */
    isView?: boolean;
}

/** A switch: 0 for off, 1 for on. */
function onOff(group: TuningGroup, label: string, isOn: boolean): TuningEntry {
    return {
        group,
        label,
        default: isOn ? 1 : 0,
        min: 0,
        max: 1,
        step: 1,
        unit: "",
        isSwitch: true,
    };
}

const {
    Car: car,
    Body: body,
    Air: air,
    Boosters: boosters,
    CarMotion: motion,
    Camera: camera,
    Hit: hit,
    Ball: ball,
    Set: set,
    Rules: rules,
    Arena: arena,
    Practice: practice,
    Bots: botsGroup,
    Look: look,
} = TuningGroup;

/** Every tuning number, by key. `satisfies` keeps each key literal, so
 *  `TuningKey` lists them. */
export const tuningEntries = {
    //  Car: ground driving.
    throttleAcceleration: {
        group: car,
        label: "Throttle at rest",
        default: 16,
        min: 4,
        max: 40,
        step: 0.1,
        unit: "m/s²",
    },
    throttleTaperSpeed: {
        group: car,
        label: "Throttle taper speed",
        default: 14,
        min: 5,
        max: 30,
        step: 0.1,
        unit: "m/s",
    },
    throttleTaperAcceleration: {
        group: car,
        label: "Throttle at taper speed",
        default: 1.6,
        min: 0,
        max: 10,
        step: 0.1,
        unit: "m/s²",
    },
    throttleTopSpeed: {
        group: car,
        label: "Top speed on throttle",
        default: 14.1,
        min: 5,
        max: 30,
        step: 0.1,
        unit: "m/s",
    },
    brakeDeceleration: {
        group: car,
        label: "Brake",
        default: 35,
        min: 5,
        max: 80,
        step: 0.5,
        unit: "m/s²",
    },
    coastDeceleration: {
        group: car,
        label: "Coast",
        default: 5.25,
        min: 0,
        max: 20,
        step: 0.05,
        unit: "m/s²",
    },
    reverseTopSpeed: {
        group: car,
        label: "Reverse top speed",
        default: 7,
        min: 2,
        max: 20,
        step: 0.5,
        unit: "m/s",
    },
    steeringScale: {
        group: car,
        label: "Steering scale",
        default: 1,
        min: 0.3,
        max: 3,
        step: 0.05,
        unit: "",
    },
    steeringRampSeconds: {
        group: car,
        label: "Steering ramp",
        default: 0.05,
        min: 0,
        max: 0.3,
        step: 0.01,
        unit: "s",
    },
    sideGrip: {
        group: car,
        label: "Side grip",
        default: 12,
        min: 1,
        max: 40,
        step: 0.5,
        unit: "/s",
    },
    powerslideGrip: {
        group: car,
        label: "Powerslide grip",
        default: 1.2,
        min: 0,
        max: 12,
        step: 0.1,
        unit: "/s",
    },
    powerslideRampIn: {
        group: car,
        label: "Powerslide ramp in",
        default: 5,
        min: 0.5,
        max: 30,
        step: 0.5,
        unit: "/s",
    },
    powerslideRampOut: {
        group: car,
        label: "Powerslide ramp out",
        default: 2,
        min: 0.5,
        max: 30,
        step: 0.5,
        unit: "/s",
    },
    carGravity: {
        group: car,
        label: "Car gravity",
        default: 6.5,
        min: 2,
        max: 20,
        step: 0.1,
        unit: "m/s²",
    },

    //  The sprung car, Rocket League's Octane as RocketSim models it, with
    //  RocketSim's constants. Each rate per unit mass ports from Bullet's
    //  units as it stands.
    springStiffness: {
        group: body,
        label: "Spring stiffness",
        default: 500,
        min: 50,
        max: 2000,
        step: 10,
        unit: "/s²",
    },
    springCompressionDamping: {
        group: body,
        label: "Spring damping, closing",
        default: 25,
        min: 0,
        max: 200,
        step: 1,
        unit: "/s",
    },
    springReboundDamping: {
        group: body,
        label: "Spring damping, opening",
        default: 40,
        min: 0,
        max: 200,
        step: 1,
        unit: "/s",
    },
    //  Below this share of the car's up along the court's normal, a
    //  spring's gain stops growing and its damper reads nothing.
    tiltGainCutoff: {
        group: body,
        label: "Spring tilt cutoff",
        default: 0.1,
        min: 0.01,
        max: 0.9,
        step: 0.01,
        unit: "",
    },
    //  The share of a wheel's depth past the stop that one substep's push
    //  takes back: Bullet's error reduction.
    stopDepthBias: {
        group: body,
        label: "Stop's depth bias",
        default: 0.2,
        min: 0,
        max: 1,
        step: 0.01,
        unit: "",
    },
    surfacePull: {
        group: body,
        label: "Pull toward the court",
        default: 3.25,
        min: 0,
        max: 20,
        step: 0.05,
        unit: "m/s²",
    },
    //  More pull the further the court tilts from level, while the car
    //  drives.
    wallPull: {
        group: body,
        label: "Pull on a wall, driving",
        default: 6.5,
        min: 0,
        max: 20,
        step: 0.05,
        unit: "m/s²",
    },
    hullFriction: {
        group: body,
        label: "Hull friction",
        default: 0.3,
        min: 0,
        max: 2,
        step: 0.05,
        unit: "",
    },
    hullBounce: {
        group: body,
        label: "Hull bounce",
        default: 0.3,
        min: 0,
        max: 1,
        step: 0.05,
        unit: "",
    },
    //  The tyres' side grip: the share of a wheel's side speed one
    //  substep's impulse takes, through the body's effective mass.
    tyreSideDamping: {
        group: body,
        label: "Tyre side damping",
        default: 0.2,
        min: 0,
        max: 1,
        step: 0.01,
        unit: "",
    },
    rollingBrakeGain: {
        group: body,
        label: "Rolling brake gain",
        default: 113.74,
        min: 0,
        max: 500,
        step: 0.01,
        unit: "/s",
    },
    //  The coast's brake, as a share of the full brake, with no throttle.
    coastBrakeShare: {
        group: body,
        label: "Coast",
        default: 0.15,
        min: 0,
        max: 1,
        step: 0.01,
        unit: "",
    },
    roofRecoverySpeed: {
        group: body,
        label: "Roof recovery push",
        default: 2,
        min: 0,
        max: 10,
        step: 0.1,
        unit: "m/s",
    },
    roofRecoveryTorque: {
        group: body,
        label: "Roof recovery turn",
        default: 50,
        min: 0,
        max: 200,
        step: 1,
        unit: "rad/s²",
    },
    //  The longest roof recovery, at a roll of a half turn: shorter as the
    //  roll is less.
    roofRecoverySeconds: {
        group: body,
        label: "Roof recovery time",
        default: 0.4,
        min: 0,
        max: 2,
        step: 0.05,
        unit: "s",
    },
    sideRecoveryForce: {
        group: body,
        label: "Side recovery pull",
        default: 1,
        min: 0,
        max: 10,
        step: 0.1,
        unit: "m/s²",
    },
    sideRecoveryTorque: {
        group: body,
        label: "Side recovery turn",
        default: 80,
        min: 0,
        max: 300,
        step: 1,
        unit: "rad/s²",
    },

    //  How fast the ride height is held, as a share of the gap a second: a
    //  stiff spring under a kinematic box. Guess.
    suspensionRate: {
        group: car,
        label: "Suspension",
        default: 20,
        min: 2,
        max: 60,
        step: 1,
        unit: "/s",
    },

    //  Air: jumps, the roll, air control and levelling. Every default is
    //  Rocket League's, as RocketSim has it at commit c2baacb. The air
    //  steps at 120 a second, two
    //  substeps a tick, and its timers count substeps.
    //  The jump's press: along the car's up.
    jumpSpeed: {
        group: air,
        label: "Jump",
        default: 2.9167,
        min: 0.5,
        max: 8,
        step: 0.0001,
        unit: "m/s",
    },
    jumpHoldAcceleration: {
        group: air,
        label: "Jump hold",
        default: 14.5833,
        min: 0,
        max: 40,
        step: 0.0001,
        unit: "m/s²",
    },
    jumpHoldSeconds: {
        group: air,
        label: "Jump hold time",
        default: 0.2,
        min: 0,
        max: 0.6,
        step: 0.0001,
        unit: "s",
    },
    //  A tap holds the jump this long, at `jumpEarlyShare` of the hold.
    jumpMinSeconds: {
        group: air,
        label: "Least jump hold",
        default: 0.025,
        min: 0,
        max: 0.2,
        step: 0.0001,
        unit: "s",
    },
    //  How long after a short jump's least hold the car still counts as
    //  leaving the floor, so wheels still touching keep the second action.
    jumpResetPadSeconds: {
        group: air,
        label: "Jump reset pad",
        default: 0.025,
        min: 0,
        max: 0.2,
        step: 0.005,
        unit: "s",
    },
    jumpEarlyShare: {
        group: air,
        label: "Least hold's share",
        default: 0.62,
        min: 0,
        max: 1,
        step: 0.01,
        unit: "",
    },
    doubleJumpSpeed: {
        group: air,
        label: "Double jump",
        default: 2.9167,
        min: 0,
        max: 8,
        step: 0.0001,
        unit: "m/s",
    },
    //  One second action, a double jump or a roll, not both, as Rocket
    //  League's. Off gives each its own, the game's earlier rule.
    secondActionShared: onOff(air, "One second action", true),
    //  The second action waits at most `secondActionWindowSeconds` after the
    //  jump's hold ends. Off lets it wait the whole airborne stretch. A car
    //  that drove off the floor has no window either way.
    secondActionWindow: onOff(air, "Second action window", true),
    //  Flips a car has in one airborne stretch, each spent once and given
    //  back on landing: a trial past Rocket League's one, for casual
    //  flying. A flip waits for the last one's torque to end.
    airFlips: {
        group: air,
        label: "Flips in the air",
        default: 1,
        min: 1,
        max: 2,
        step: 1,
        unit: "",
        isWhole: true,
    },
    secondActionWindowSeconds: {
        group: air,
        label: "Second action window time",
        default: 1.25,
        min: 0.1,
        max: 5,
        step: 0.01,
        unit: "s",
    },
    //  The roll's kick: a level push along its direction, growing with the
    //  forward speed's share of the top speed, to 1 + the growth times at
    //  top speed. A kick against the car's motion is backward.
    rollKick: {
        group: air,
        label: "Roll kick",
        default: 5,
        min: 0,
        max: 15,
        step: 0.01,
        unit: "m/s",
    },
    rollForwardGrowth: {
        group: air,
        label: "Roll forward kick growth",
        default: 0,
        min: 0,
        max: 3,
        step: 0.05,
        unit: "",
    },
    rollSideGrowth: {
        group: air,
        label: "Roll side kick growth",
        default: 0.9,
        min: 0,
        max: 3,
        step: 0.05,
        unit: "",
    },
    rollBackGrowth: {
        group: air,
        label: "Roll back kick growth",
        default: 1.5,
        min: 0,
        max: 3,
        step: 0.05,
        unit: "",
    },
    rollBackShare: {
        group: air,
        label: "Roll back kick share",
        default: 1.0667,
        min: 0.5,
        max: 2,
        step: 0.0001,
        unit: "",
    },
    //  A second press is a roll when the pitch's and the steering's sizes
    //  add to this, else a double jump: Rocket League's dodge dead zone.
    rollDirectionThreshold: {
        group: air,
        label: "Roll dead zone",
        default: 0.5,
        min: 0.1,
        max: 2,
        step: 0.05,
        unit: "",
    },
    //  A part of the roll's direction under this is dropped: both under it
    //  is a roll with no direction, which turns nothing.
    rollDirectionCut: {
        group: air,
        label: "Roll direction cut",
        default: 0.1,
        min: 0,
        max: 0.5,
        step: 0.01,
        unit: "",
    },
    //  The roll's turn: a torque along its direction, held for
    //  `rollTorqueSeconds`, the spin then carrying on.
    rollPitchTorque: {
        group: air,
        label: "Roll pitch torque",
        default: 224,
        min: 0,
        max: 600,
        step: 1,
        unit: "rad/s²",
    },
    rollSideTorque: {
        group: air,
        label: "Roll side torque",
        default: 260,
        min: 0,
        max: 600,
        step: 1,
        unit: "rad/s²",
    },
    rollTorqueSeconds: {
        group: air,
        label: "Roll torque time",
        default: 0.65,
        min: 0.1,
        max: 1.5,
        step: 0.01,
        unit: "s",
    },
    //  W and S pitch nothing for this long after the torque ends.
    rollPitchLockSeconds: {
        group: air,
        label: "Pitch lock after a roll",
        default: 0.3,
        min: 0,
        max: 1,
        step: 0.01,
        unit: "s",
    },
    rollPeakSeconds: {
        group: air,
        label: "Roll peak",
        default: 0.15,
        min: 0.05,
        max: 0.5,
        step: 0.01,
        unit: "s",
    },
    //  The flip's strike window, after its press: the roll's peak sits in
    //  it, and the slam's `flipHitGain` reads it. It opens at the press, so
    //  a flip into a ball already at the nose slams too, and closes while
    //  the torque runs.
    rollStrikeFromSeconds: {
        group: air,
        label: "Strike window from",
        default: 0,
        min: 0,
        max: 0.3,
        step: 0.01,
        unit: "s",
    },
    rollStrikeToSeconds: {
        group: air,
        label: "Strike window to",
        default: 0.4,
        min: 0.1,
        max: 1.2,
        step: 0.01,
        unit: "s",
    },
    //  After the kick, the level speed may be held to the boost's top
    //  speed with the vertical speed kept. Rocket League caps the whole
    //  speed alone.
    rollKickCapsSpeed: onOff(air, "Roll kick capped at top speed", false),
    //  The roll holds the car's height: its vertical speed keeps this share
    //  each substep from `rollDampFromSeconds`, either way until
    //  `rollDampToSeconds`, then falling alone until the torque ends.
    rollVerticalKeep: {
        group: air,
        label: "Roll vertical keep",
        default: 0.65,
        min: 0,
        max: 1,
        step: 0.01,
        unit: "/substep",
    },
    rollDampFromSeconds: {
        group: air,
        label: "Roll hold from",
        default: 0.15,
        min: 0,
        max: 1,
        step: 0.01,
        unit: "s",
    },
    rollDampToSeconds: {
        group: air,
        label: "Roll hold rising to",
        default: 0.21,
        min: 0,
        max: 1.5,
        step: 0.01,
        unit: "s",
    },
    //  The flip's kick by the player's own mode, Assisted by default: a
    //  flip near the ball turns its kick, at the kick's own size, so the
    //  car's flight after it runs at where the ball will be. The spin
    //  stays the flip asked for. Manual tilts the kick down along the
    //  asked face's pitch, within the dive's turn, and Classic keeps
    //  Rocket League's level kick. `src/car/flipAssist.ts` reads these.
    //  The ball within this share of what the flip reaches: the car,
    //  flipping now with the kick turned toward it, meets it within this
    //  share of the flip's own time, `rollTorqueSeconds`. So the reach
    //  grows with the car's speed, as the flip's travel does.
    flipAssistReachShare: {
        group: air,
        label: "Flip assist reach",
        default: 0.9,
        min: 0,
        max: 1,
        step: 0.05,
        unit: "",
    },
    //  The ball's heading within this of the asked direction, on the
    //  floor.
    flipAssistConeDegrees: {
        group: air,
        label: "Flip assist cone",
        default: 55,
        min: 0,
        max: 90,
        step: 1,
        unit: "°",
    },
    //  A trial, 0 for off: the cone narrowed at the led ball to the
    //  directions that pass within this many metres of it, so a flip at
    //  speed past a far ball stays the player's own. The panel steps from
    //  0 to 1 m, about the ball's radius: a narrower corridor still turns a
    //  flip already on the ball, near the opposite of 0, whose cone stays
    //  whole.
    flipAssistCorridor: {
        group: air,
        label: "Flip assist corridor",
        default: 0,
        min: 0,
        max: 10,
        step: 1,
        unit: "m",
    },
    //  The kick's heading turns by at most this.
    flipAssistTurnDegrees: {
        group: air,
        label: "Flip assist turn",
        default: 90,
        min: 0,
        max: 90,
        step: 1,
        unit: "°",
    },
    //  A ball down to this far below the car's level, the spike from
    //  above, is aimed at.
    flipAssistDiveDegrees: {
        group: air,
        label: "Flip assist lowest ball",
        default: 75,
        min: 0,
        max: 89,
        step: 1,
        unit: "°",
    },
    //  The kick tilts down by at most this.
    flipAssistDiveTurnDegrees: {
        group: air,
        label: "Flip assist dive",
        default: 65,
        min: 0,
        max: 89,
        step: 1,
        unit: "°",
    },
    //  The kick tilts up by at most this, toward a ball no higher, and by
    //  less over the fade's angle below it: past it the kick turns in
    //  heading alone, since a flip's nose comes down and a ball above
    //  meets the roof or the tail. A jump or the lift reaches up.
    flipAssistRiseDegrees: {
        group: air,
        label: "Flip assist rise",
        default: 15,
        min: 0,
        max: 60,
        step: 1,
        unit: "°",
    },
    //  A ball up to this far above the car's level is aimed at, in
    //  heading.
    flipAssistHighDegrees: {
        group: air,
        label: "Flip assist highest ball",
        default: 60,
        min: 0,
        max: 89,
        step: 1,
        unit: "°",
    },
    //  The car's roof within this of straight up: past it, on its side or
    //  its roof, the flip's spin turns its face away from the kick.
    flipAssistTiltDegrees: {
        group: air,
        label: "Flip assist car tilt",
        default: 60,
        min: 0,
        max: 180,
        step: 1,
        unit: "°",
    },
    //  Each edge fades the assist to none over this angle or distance, so
    //  a ball a hair either side of an edge turns the kick a hair apart.
    flipAssistFadeDegrees: {
        group: air,
        label: "Flip assist fade angle",
        default: 10,
        min: 0,
        max: 45,
        step: 1,
        unit: "°",
    },
    flipAssistFadeMetres: {
        group: air,
        label: "Flip assist fade distance",
        default: 1,
        min: 0,
        max: 4,
        step: 0.1,
        unit: "m",
    },
    //  The aim point slides across the ball toward the side a stick's
    //  direction leans past the ball, by up to this share of its radius
    //  at the cone's edge, from none at the dead zone's edge: 0 aims at
    //  the centre. The keys' direction aims at the centre.
    flipAssistAimSide: {
        group: air,
        label: "Flip aim across the ball",
        default: 0.4,
        min: 0,
        max: 1,
        step: 0.05,
        unit: "",
    },
    flipAssistAimSideDeadZoneDegrees: {
        group: air,
        label: "Flip aim across dead zone",
        default: 12,
        min: 0,
        max: 45,
        step: 1,
        unit: "°",
    },
    //  The aim point slides up the ball as the asked face pitches below
    //  level, or down it as the face pitches above, by up to this share of
    //  its radius at the cone's angle, from none at the dead zone's edge:
    //  0 aims at the centre.
    flipAssistAimHeight: {
        group: air,
        label: "Flip aim up and down the ball",
        default: 0,
        min: 0,
        max: 1,
        step: 0.05,
        unit: "",
    },
    flipAssistAimHeightDeadZoneDegrees: {
        group: air,
        label: "Flip aim up and down dead zone",
        default: 12,
        min: 0,
        max: 45,
        step: 1,
        unit: "°",
    },
    pitchTorque: {
        group: air,
        label: "Pitch torque",
        default: 12.4636,
        min: 0,
        max: 40,
        step: 0.0001,
        unit: "rad/s²",
    },
    pitchDamping: {
        group: air,
        label: "Pitch damping",
        default: 2.8762,
        min: 0,
        max: 10,
        step: 0.0001,
        unit: "/s",
    },
    yawTorque: {
        group: air,
        label: "Yaw torque",
        default: 9.108,
        min: 0,
        max: 40,
        step: 0.0001,
        unit: "rad/s²",
    },
    yawDamping: {
        group: air,
        label: "Yaw damping",
        default: 1.9175,
        min: 0,
        max: 10,
        step: 0.0001,
        unit: "/s",
    },
    rollTorque: {
        group: air,
        label: "Air roll torque",
        default: 38.3495,
        min: 0,
        max: 80,
        step: 0.0001,
        unit: "rad/s²",
    },
    rollDamping: {
        group: air,
        label: "Air roll damping",
        default: 4.7937,
        min: 0,
        max: 15,
        step: 0.0001,
        unit: "/s",
    },
    //  W and S push the car along its nose in the air.
    airThrottleAcceleration: {
        group: air,
        label: "Air throttle",
        default: 0.6667,
        min: 0,
        max: 5,
        step: 0.0001,
        unit: "m/s²",
    },
    spinCap: {
        group: air,
        label: "Spin cap",
        default: 5.5,
        min: 1,
        max: 15,
        step: 0.1,
        unit: "rad/s",
    },
    //  The car turns its roof back up once the keys leave pitch and roll
    //  alone, a departure from Rocket League, whose car keeps its tilt: off
    //  in the baseline.
    airLevelling: onOff(air, "Self-levelling", false),
    levelDelaySeconds: {
        group: air,
        label: "Levelling delay",
        default: 0.15,
        min: 0,
        max: 1,
        step: 0.01,
        unit: "s",
    },
    levelTorque: {
        group: air,
        label: "Levelling torque",
        default: 6,
        min: 0,
        max: 30,
        step: 0.1,
        unit: "rad/s²",
    },
    //  Damping beyond the air control's own pitch and roll damping, which
    //  already damp the levelling: its pitch settles at 0.57 of critical
    //  and its roll at 0.92. More slows it to a creep.
    levelDamping: {
        group: air,
        label: "Levelling damping",
        default: 0,
        min: 0,
        max: 10,
        step: 0.1,
        unit: "/s",
    },
    uprightAngleDegrees: {
        group: air,
        label: "Upright past",
        default: 60,
        min: 10,
        max: 180,
        step: 1,
        unit: "°",
    },
    uprightSeconds: {
        group: air,
        label: "Upright time",
        default: 0.3,
        min: 0.05,
        max: 1.5,
        step: 0.01,
        unit: "s",
    },

    //  Boosters: the rear boost and the lift booster, each with its own bar
    //  that drains while its key is held and refills on its own after a
    //  rest, like a sprint bar. The switch is for testing: both bars full.
    //  The bars are generous from the first play test, where they ran out
    //  too soon and refilled too late: twice as long, refilling a tenth of
    //  a second after release, full from empty in 2 s.
    boostUnlimited: onOff(boosters, "Unlimited bars", false),
    boostAcceleration: {
        group: boosters,
        label: "Boost on the ground",
        default: 9.917,
        min: 0,
        max: 30,
        step: 0.001,
        unit: "m/s²",
    },
    //  Rocket League's boost with fewer than three wheels down.
    airBoostAcceleration: {
        group: boosters,
        label: "Boost in the air",
        default: 10.583,
        min: 0,
        max: 30,
        step: 0.001,
        unit: "m/s²",
    },
    boostTopSpeed: {
        group: boosters,
        label: "Top speed on boost",
        default: 23,
        min: 10,
        max: 50,
        step: 0.5,
        unit: "m/s",
    },
    boostSeconds: {
        group: boosters,
        label: "Boost bar",
        default: 5,
        min: 0.5,
        max: 20,
        step: 0.1,
        unit: "s",
    },
    //  Rocket League's shortest boost: a tap fires this long while the
    //  bar lasts.
    boostShortestSeconds: {
        group: boosters,
        label: "Shortest boost",
        default: 0.1,
        min: 0,
        max: 1,
        step: 0.05,
        unit: "s",
    },
    boostRefillDelaySeconds: {
        group: boosters,
        label: "Boost refill delay",
        default: 0.35,
        min: 0,
        max: 5,
        step: 0.05,
        unit: "s",
    },
    //  From empty to full, at a steady rate.
    boostRefillSeconds: {
        group: boosters,
        label: "Boost refill time",
        default: 3.5,
        min: 0.5,
        max: 30,
        step: 0.1,
        unit: "s",
    },
    liftAcceleration: {
        group: boosters,
        label: "Lift",
        default: 15,
        min: 0,
        max: 40,
        step: 0.1,
        unit: "m/s²",
    },
    liftClimbCap: {
        group: boosters,
        label: "Lift climb cap",
        default: 9,
        min: 1,
        max: 25,
        step: 0.1,
        unit: "m/s",
    },
    liftSeconds: {
        group: boosters,
        label: "Lift bar",
        default: 3.2,
        min: 0.5,
        max: 10,
        step: 0.1,
        unit: "s",
    },
    liftRefillDelaySeconds: {
        group: boosters,
        label: "Lift refill delay",
        default: 0.35,
        min: 0,
        max: 5,
        step: 0.05,
        unit: "s",
    },
    //  From empty to full, independent of the forward boost bar.
    liftRefillSeconds: {
        group: boosters,
        label: "Lift refill time",
        default: 3,
        min: 0.5,
        max: 30,
        step: 0.1,
        unit: "s",
    },
    //  While the lift fires in the air with no pitch or air roll input, a
    //  W the aerial safety holds back counting as none, the levelling
    //  turns the car toward the angle of level, so the lift climbs: a
    //  departure from Rocket League, which has no thruster under the
    //  chassis to steady.
    liftHelp: onOff(boosters, "Help while lifting", true),
    //  On pushes along the car's roof, square to the rear boost, so a tilt
    //  aims the climb; off pushes straight up whatever the tilt. A trial
    //  key, to compare the two in one sitting.
    liftAlongRoof: onOff(boosters, "Lift along the roof", true),
    //  The keyboard aerial safety on a lift from the floor: W or S held at
    //  the lift's take-off pitches nothing until it is pressed again, as W
    //  on a jump. The player's safety switch must be on too.
    liftPitchSafety: onOff(boosters, "Aerial safety on a lift", true),
    liftHelpAngleDegrees: {
        group: boosters,
        label: "Lean while lifting",
        default: 20,
        min: 0,
        max: 90,
        step: 1,
        unit: "°",
    },
    bigPadBoost: {
        group: boosters,
        label: "Big pad gives",
        default: 100,
        min: 0,
        max: 100,
        step: 1,
        unit: "",
    },
    bigPadSeconds: {
        group: boosters,
        label: "Big pad back after",
        default: 10,
        min: 1,
        max: 30,
        step: 0.5,
        unit: "s",
    },
    smallPadBoost: {
        group: boosters,
        label: "Small pad gives",
        default: 12,
        min: 0,
        max: 100,
        step: 1,
        unit: "",
    },
    smallPadSeconds: {
        group: boosters,
        label: "Small pad back after",
        default: 4,
        min: 1,
        max: 30,
        step: 0.5,
        unit: "s",
    },

    //  Car motion: how the sprung car is drawn over its physics, which
    //  drives level. No number here reaches a hit, the room or the camera's
    //  frame but the camera's own two at the end. Rocket League's body
    //  settles from a landing in 0.37 to 0.53 s with no rebound, read off
    //  footage at 60 frames a second, and its pitch and lean are slight.
    //  This body is a buggy's: it squats, dives and leans further, and
    //  rebounds once from a landing, as off-road cars in other car games
    //  do, within a few centimetres of the box at the car's ends.
    //  The body's every move times this: 0 draws the physics alone. The
    //  exhaust, the sand and the camera have their own.
    carMotion: {
        group: motion,
        label: "Body motion, all of it",
        default: 1,
        min: 0,
        max: 2,
        step: 0.05,
        unit: "×",
        isView: true,
    },
    motionNoseLift: {
        group: motion,
        label: "Nose lift on a throttle start",
        default: 2.5,
        min: 0,
        max: 6,
        step: 0.1,
        unit: "°",
        isView: true,
    },
    motionBoostLift: {
        group: motion,
        label: "Nose lift more under boost",
        default: 1,
        min: 0,
        max: 4,
        step: 0.1,
        unit: "°",
        isView: true,
    },
    motionNoseDive: {
        group: motion,
        label: "Nose dive on a full brake",
        default: 3,
        min: 0,
        max: 6,
        step: 0.1,
        unit: "°",
        isView: true,
    },
    motionLean: {
        group: motion,
        label: "Lean out of the tightest turn at 15 m/s",
        default: 2,
        min: -6,
        max: 6,
        step: 0.1,
        unit: "°",
        isView: true,
    },
    motionSlideLean: {
        group: motion,
        label: "Lean onto the side a powerslide slides toward",
        default: 3,
        min: 0,
        max: 8,
        step: 0.1,
        unit: "°",
        isView: true,
    },
    motionLeanSeconds: {
        group: motion,
        label: "Time to lift, dive or lean",
        default: 0.16,
        min: 0.05,
        max: 0.6,
        step: 0.01,
        unit: "s",
        isView: true,
    },
    //  Over what the physics' springs give, as far as the model's travel
    //  lets the body go.
    motionLandingDip: {
        group: motion,
        label: "Dip at a jump's landing",
        default: 0.05,
        min: 0,
        max: 0.08,
        step: 0.001,
        unit: "m",
        isView: true,
    },
    motionSettleSeconds: {
        group: motion,
        label: "Time to rise from a landing",
        default: 0.35,
        min: 0.1,
        max: 1,
        step: 0.01,
        unit: "s",
        isView: true,
    },
    motionDamping: {
        group: motion,
        label: "Damping (lower: more rebound)",
        default: 0.5,
        min: 0.2,
        max: 0.95,
        step: 0.01,
        unit: "",
        isView: true,
    },
    //  The hit box, the touch and the physics' wheels never move with the
    //  drawn body, so it is held this close to the box at the car's ends.
    motionMostLeave: {
        group: motion,
        label: "Most the body leaves its box at the car's ends",
        default: 0.05,
        min: 0.01,
        max: 0.1,
        step: 0.005,
        unit: "m",
        isView: true,
    },
    motionWheelSeconds: {
        group: motion,
        label: "Time a wheel takes to drop in the air",
        default: 0.2,
        min: 0,
        max: 0.6,
        step: 0.01,
        unit: "s",
        isView: true,
    },
    //  The physics turns the front wheels a few degrees at speed. This
    //  share of the rest of their full steer is drawn over that.
    motionWheelSteer: {
        group: motion,
        label: "Steer drawn past the physics'",
        default: 0.5,
        min: 0,
        max: 1,
        step: 0.05,
        unit: "",
        isView: true,
    },
    motionTremble: {
        group: motion,
        label: "Idle tremble",
        default: 1,
        min: 0,
        max: 5,
        step: 0.1,
        unit: "mm",
        isView: true,
    },
    motionExhaust: {
        group: motion,
        label: "Exhaust flash on the throttle",
        default: 1,
        min: 0,
        max: 2,
        step: 0.05,
        unit: "×",
        isView: true,
    },
    motionFlip: {
        group: motion,
        label: "Flash and dust as a flip is pressed",
        default: 1,
        min: 0,
        max: 2,
        step: 0.05,
        unit: "×",
        isView: true,
    },
    motionJump: {
        group: motion,
        label: "Flash as the car jumps",
        default: 1,
        min: 0,
        max: 2,
        step: 0.05,
        unit: "×",
        isView: true,
    },
    motionSand: {
        group: motion,
        label: "Sand thrown by the car",
        default: 1,
        min: 0,
        max: 2,
        step: 0.05,
        unit: "×",
        isView: true,
    },
    motionTrackSeconds: {
        group: motion,
        label: "Tyre tracks last",
        default: 6,
        min: 0,
        max: 20,
        step: 0.5,
        unit: "s",
        isView: true,
    },
    motionStrike: {
        group: motion,
        label: "Flip's strike, recoil and sand",
        default: 1,
        min: 0,
        max: 2,
        step: 0.1,
        unit: "×",
        isView: true,
    },
    cameraSpringRate: {
        group: motion,
        label: "Camera takes up the springs at",
        default: 6,
        min: 1,
        max: 20,
        step: 0.5,
        unit: "/s",
        isView: true,
    },
    //  The car's own effects past its body's: the fire the boost throws back
    //  as it lights, and the thin trails off the rear wheels at top speed,
    //  from this speed and laid this long. Rocket League's supersonic trails
    //  start at 22 of its 23 m/s.
    motionBoostStart: {
        group: motion,
        label: "Fire as the boost lights",
        default: 1,
        min: 0,
        max: 2,
        step: 0.05,
        unit: "×",
        isView: true,
    },
    motionSpeedTrailFrom: {
        group: motion,
        label: "Wheel trails from",
        default: 22,
        min: 5,
        max: 40,
        step: 0.5,
        unit: "m/s",
        isView: true,
    },
    motionSpeedTrailSeconds: {
        group: motion,
        label: "Wheel trails last",
        default: 0.15,
        min: 0.05,
        max: 1.5,
        step: 0.05,
        unit: "s",
        isView: true,
    },

    //  Camera: the ball camera's numbers no player setting holds. The page
    //  reads them, and the room keeps them so the panel can move them.
    //  The ball camera turns its boom about the car until it looks this
    //  high. A car on the sand stops the look sooner, where its tires stand
    //  on the frame's lower edge, and a higher ball then goes off the top
    //  of the frame.
    ballCamHighest: {
        group: camera,
        label: "Ball cam highest look",
        default: 75,
        min: 10,
        max: 85,
        step: 1,
        unit: "°",
    },
    //  At zero the car stays in frame. A high pass can take the view
    //  above the car once the sand stops the boom.
    ballCamTiltPastCar: {
        group: camera,
        label: "Ball cam tilt past the car",
        default: 45,
        min: 0,
        max: 45,
        step: 1,
        unit: "°",
    },
    //  The most the ball camera's heading turns a second as it follows the
    //  ball, apart from the player's own look round. With no limit, a ball
    //  that passes close over the car whips the view half round. A lower one
    //  leaves a ball that flies on past the car out of the frame for longer.
    //  At the default stiffness 720 slows only turns past about 65 degrees.
    //  While the heading is far off the ball, the look up and down is held to
    //  half of it.
    ballCamFastestTurn: {
        group: camera,
        label: "Ball cam fastest turn (0: no limit)",
        default: 720,
        min: 0,
        max: 1500,
        step: 20,
        unit: "°/s",
        isView: true,
    },
    //  Whether a wall between the car and the eye pulls the eye in. Off,
    //  the eye passes outside the wall, which draws from the court's side
    //  alone, as Rocket League's camera does: pulled in, it framed only
    //  the car at a wall.
    cameraMeetsWalls: {
        ...onOff(camera, "Camera meets walls", false),
        isView: true,
    },

    //  Hit: the collision's numbers, the timed rule's gains and the
    //  re-touch gap.
    //  Which response a touch gives: off, the collision; on, the timed
    //  rule, kept for the first evening's comparison.
    hitResponse: onOff(hit, "Timed hit (off: collision)", false),
    //  The slam: under the collision, a flip's touch in its strike window
    //  leaves this many times faster, to the cap. 1 is Rocket League's, where
    //  a flip hits as hard as a jump at the same closing speed.
    flipHitGain: {
        group: hit,
        label: "Flip hit gain",
        default: 1,
        min: 1,
        max: 2,
        step: 0.05,
        unit: "",
    },
    //  The car's recoil from a collision, as a share of the bounce's
    //  impulse turned back on it at the contact point: 1 is Rocket
    //  League's physics, 0 a car the ball never moves.
    carRecoil: {
        group: hit,
        label: "Car recoil from the ball",
        default: 1,
        min: 0,
        max: 1,
        step: 0.05,
        unit: "",
    },
    //  The touch is tested at the end of each of this many equal parts of
    //  a tick: 4 at 60 a second, against Rocket League's 120.
    hitSubsteps: {
        group: hit,
        label: "Touch substeps",
        default: 4,
        min: 1,
        max: 8,
        step: 1,
        unit: "",
        isWhole: true,
    },
    //  The collision's bounce off the car's body. RocketSim's car-ball
    //  contact is 0.0, its ball off the world 0.6 (`RLConst.h`).
    hitRestitution: {
        group: hit,
        label: "Hit bounce",
        default: 0.6,
        min: 0,
        max: 1,
        step: 0.01,
        unit: "",
    },
    //  The car's and the ball's masses, Rocket League's 180 and 30: only
    //  their ratio counts, for the bounce and the car's recoil.
    carMass: {
        group: hit,
        label: "Car mass",
        default: 180,
        min: 1,
        max: 1000,
        step: 1,
        unit: "",
    },
    ballMass: {
        group: hit,
        label: "Ball mass",
        default: 30,
        min: 1,
        max: 1000,
        step: 1,
        unit: "",
    },
    //  Rocket League's push on a hit: the ball's speed relative to the car,
    //  capped here, times a gain that is flat to the slow speed, then falls
    //  in lines to the middle and to the cap.
    pushSpeedCap: {
        group: hit,
        label: "Push speed cap",
        default: 46,
        min: 1,
        max: 80,
        step: 0.5,
        unit: "m/s",
    },
    pushSlowSpeed: {
        group: hit,
        label: "Push slow speed",
        default: 5,
        min: 0,
        max: 40,
        step: 0.5,
        unit: "m/s",
    },
    pushMidSpeed: {
        group: hit,
        label: "Push middle speed",
        default: 23,
        min: 0,
        max: 60,
        step: 0.5,
        unit: "m/s",
    },
    pushGainSlow: {
        group: hit,
        label: "Push gain, slow",
        default: 0.65,
        min: 0,
        max: 2,
        step: 0.01,
        unit: "",
    },
    pushGainMid: {
        group: hit,
        label: "Push gain, middle",
        default: 0.55,
        min: 0,
        max: 2,
        step: 0.01,
        unit: "",
    },
    pushGainFast: {
        group: hit,
        label: "Push gain, at the cap",
        default: 0.3,
        min: 0,
        max: 2,
        step: 0.01,
        unit: "",
    },
    //  The push's line from the car's centre to the ball's keeps this share
    //  of its vertical part, up or down, as Rocket League's does, and loses
    //  this share of its part along the car's nose.
    pushVertical: {
        group: hit,
        label: "Push vertical share",
        default: 0.35,
        min: 0,
        max: 1,
        step: 0.01,
        unit: "",
    },
    pushForwardCut: {
        group: hit,
        label: "Push nose cut",
        default: 0.35,
        min: 0,
        max: 1,
        step: 0.01,
        unit: "",
    },
    //  A hit's launch keeps this share of its speed across the sand and
    //  all of its speed up, so a hard hit climbs as before and carries
    //  less far: 1 is Rocket League's. The ball's own bounce off a car
    //  that already pushed it keeps all of it.
    hitAcrossShare: {
        group: hit,
        label: "Hit's speed across the sand",
        default: 0.8,
        min: 0.5,
        max: 1,
        step: 0.01,
        unit: "",
    },
    //  A touch closing at most this fast keeps its whole speed across, so
    //  a dribble's bounce and a catch on the roof keep the car's pace. A
    //  2 m drop onto a level roof closes at about 4.1 m/s.
    hitAcrossSoftSpeed: {
        group: hit,
        label: "Whole speed across under",
        default: 4.5,
        min: 0,
        max: 10,
        step: 0.1,
        unit: "m/s",
    },
    //  From this closing speed a hit keeps `hitAcrossShare`, eased in from
    //  the soft speed. A hover spike closes at about 6 m/s and a serve at
    //  8.5.
    hitAcrossFirmSpeed: {
        group: hit,
        label: "Share across from",
        default: 5.5,
        min: 0,
        max: 15,
        step: 0.1,
        unit: "m/s",
    },
    //  A hit ball leaves the contact point at least this fast, so a ball
    //  on a roof hops in clear steps.
    hitLeaveSpeed: {
        group: hit,
        label: "Leave speed",
        default: 1,
        min: 0,
        max: 5,
        step: 0.1,
        unit: "m/s",
    },
    //  The collision's grades, by the speed out.
    goodHitSpeed: {
        group: hit,
        label: "Good from speed",
        default: 10,
        min: 0,
        max: 60,
        step: 0.5,
        unit: "m/s",
    },
    cleanHitSpeed: {
        group: hit,
        label: "Clean from speed",
        default: 20,
        min: 0,
        max: 60,
        step: 0.5,
        unit: "m/s",
    },
    touchFloorSpeed: {
        group: hit,
        label: "Touch floor",
        default: 5,
        min: 0,
        max: 15,
        step: 0.1,
        unit: "m/s",
    },
    rollPower: {
        group: hit,
        label: "Roll power",
        default: 9,
        min: 0,
        max: 25,
        step: 0.1,
        unit: "m/s",
    },
    rollClosingGain: {
        group: hit,
        label: "Roll closing gain",
        default: 0.85,
        min: 0,
        max: 2,
        step: 0.01,
        unit: "",
    },
    bodyClosingGain: {
        group: hit,
        label: "Body closing gain",
        default: 0.45,
        min: 0,
        max: 2,
        step: 0.01,
        unit: "",
    },
    rollPush: {
        group: hit,
        label: "Roll push",
        default: 0.5,
        min: 0,
        max: 2,
        step: 0.01,
        unit: "",
    },
    weakLift: {
        group: hit,
        label: "Weak lift",
        default: 0.5,
        min: 0,
        max: 2,
        step: 0.01,
        unit: "",
    },
    //  The cone a hit counts as central in, as the cosines the hit rule's
    //  centrality reads: `C` is 0 at or below `from` and 1 at or above
    //  `full`.
    centralityFrom: {
        group: hit,
        label: "Centrality from",
        default: 0.3,
        min: -1,
        max: 0.9,
        step: 0.01,
        unit: "cos",
    },
    centralityFull: {
        group: hit,
        label: "Centrality full at",
        default: 0.8,
        min: 0,
        max: 1,
        step: 0.01,
        unit: "cos",
    },
    //  The roll's timing window, seconds after its press: `T` is 1 across
    //  the sweet window about the peak and linear from each sweet edge to
    //  its window edge, where it reads `timingAtOpen` or `timingAtClose`.
    hitOpenSeconds: {
        group: hit,
        label: "Hit window opens",
        default: 0,
        min: 0,
        max: 0.3,
        step: 0.01,
        unit: "s",
    },
    hitPeakSeconds: {
        group: hit,
        label: "Hit peak",
        default: 0.1,
        min: 0,
        max: 0.6,
        step: 0.01,
        unit: "s",
    },
    hitCloseSeconds: {
        group: hit,
        label: "Hit window closes",
        default: 0.35,
        min: 0.1,
        max: 1.2,
        step: 0.01,
        unit: "s",
    },
    sweetWindowSeconds: {
        group: hit,
        label: "Sweet half-width",
        default: 0.04,
        min: 0,
        max: 0.2,
        step: 0.005,
        unit: "s",
    },
    timingAtOpen: {
        group: hit,
        label: "Timing at the window's open",
        default: 0.2,
        min: 0,
        max: 1,
        step: 0.01,
        unit: "",
    },
    timingAtClose: {
        group: hit,
        label: "Timing at the window's close",
        default: 0,
        min: 0,
        max: 1,
        step: 0.01,
        unit: "",
    },
    //  A roll whose timing is under this grades Weak.
    weakTiming: {
        group: hit,
        label: "Weak below timing",
        default: 0.35,
        min: 0,
        max: 1,
        step: 0.01,
        unit: "",
    },
    attackSpeed: {
        group: hit,
        label: "Attack from speed",
        default: 3,
        min: 0,
        max: 10,
        step: 0.1,
        unit: "m/s",
    },
    //  The room keeps each hit it accepted this long, so a hit command
    //  that arrives late is matched to the hit its own test already made.
    lateHitSeconds: {
        group: hit,
        label: "Late hit memory",
        default: 0.5,
        min: 0.1,
        max: 2,
        step: 0.05,
        unit: "s",
    },
    //  Contacts by one car inside this count as one touch, and a car's
    //  page starts it at each hit.
    retouchGapSeconds: {
        group: hit,
        label: "Re-touch gap",
        default: 0.35,
        min: 0,
        max: 2,
        step: 0.01,
        unit: "s",
    },
    cleanTiming: {
        group: hit,
        label: "Clean from timing",
        default: 0.9,
        min: 0,
        max: 1,
        step: 0.01,
        unit: "",
    },
    cleanCentrality: {
        group: hit,
        label: "Clean from centrality",
        default: 0.7,
        min: 0,
        max: 1,
        step: 0.01,
        unit: "",
    },

    //  Ball.
    ballRadius: {
        group: ball,
        label: "Ball radius",
        default: 1.15,
        min: 0.4,
        max: 1.5,
        step: 0.05,
        unit: "m",
    },
    ballGravity: {
        group: ball,
        label: "Ball gravity",
        default: 4.25,
        min: 1,
        max: 15,
        step: 0.05,
        unit: "m/s²",
    },
    ballDrag: {
        group: ball,
        label: "Ball drag",
        default: 0.0015,
        min: 0,
        max: 0.01,
        step: 0.0001,
        unit: "/m",
    },
    ballBounce: {
        group: ball,
        label: "Ball bounce",
        default: 0.6,
        min: 0,
        max: 1,
        step: 0.01,
        unit: "",
    },
    //  The landing guides, both off: the first play test found the marker
    //  took skill out of reading the ball. The ball's shadow stays. The
    //  marker rings where the ball will land and dots where it will first
    //  turn off a wall. The arc draws the next 1.5 s of flight.
    landingMarker: {
        ...onOff(ball, "Landing guide: landing marker", false),
        isView: true,
    },
    flightArc: {
        ...onOff(ball, "Landing guide: flight arc", false),
        isView: true,
    },
    //  A hit's glow burns on the drawn ball from this speed up.
    ballTrailSpeed: {
        group: ball,
        label: "Hit glow from",
        default: 6,
        min: 0,
        max: 30,
        step: 0.5,
        unit: "m/s",
        isView: true,
    },
    //  Puts back a landed ball no try judged, such as one that comes down
    //  under the lobby's menu. Free play's own lands as a pack's does, after
    //  `drillResetAfterLanding`.
    ballReturnSeconds: {
        group: ball,
        label: "Ball returns after",
        default: 1,
        min: 0,
        max: 5,
        step: 0.1,
        unit: "s",
    },
    ballSpeedCap: {
        group: ball,
        label: "Ball speed cap",
        default: 36,
        min: 10,
        max: 60,
        step: 0.5,
        unit: "m/s",
    },
    //  The ball's own trail, in the colour of the side whose touch it flies
    //  on, shows from the first speed and is whole from the second: a
    //  soft touch leaves under the first, a hover spike at 9.9 to 12.5 m/s
    //  just over it, and a run-up spike at about 26 past the second.
    ballSpeedTrailFrom: {
        group: ball,
        label: "Ball trail from",
        default: 10,
        min: 0,
        max: 40,
        step: 0.5,
        unit: "m/s",
        isView: true,
    },
    ballSpeedTrailWhole: {
        group: ball,
        label: "Ball trail whole from",
        default: 18,
        min: 1,
        max: 50,
        step: 0.5,
        unit: "m/s",
        isView: true,
    },

    //  Both domes start at the strike box roof. The reach adds to the
    //  ball radius horizontally and the factor stretches that addition vertically.
    setReach: {
        group: set,
        label: "Set reach",
        default: 1.5,
        min: 0.5,
        max: 8,
        step: 0.1,
        unit: "m",
    },
    setCleanReach: {
        group: set,
        label: "Clean set reach",
        default: 1,
        min: 0,
        max: 8,
        step: 0.1,
        unit: "m",
    },
    setHeightFactor: {
        group: set,
        label: "Set height factor",
        default: 1.45,
        min: 1,
        max: 3,
        step: 0.05,
        unit: "×",
    },
    setFastestBall: {
        group: set,
        label: "Fastest ball it takes",
        default: 20,
        min: 2,
        max: 60,
        step: 0.5,
        unit: "m/s",
    },
    //  How far a clean set, and the ball machine's set, lifts the ball's
    //  centre over where it was pressed, the same at any height under the
    //  roof: a press from the sand at 2.5 m tops out at 11 m.
    setRise: {
        group: set,
        label: "Clean set rise",
        default: 8.5,
        min: 1,
        max: 18,
        step: 0.1,
        unit: "m",
    },
    setLooseRise: {
        group: set,
        label: "Loose set rise",
        default: 6.5,
        min: 1,
        max: 18,
        step: 0.1,
        unit: "m",
    },
    //  0 freezes a loose set's motion across, as a clean set's: the ball
    //  rises straight up from where it was caught.
    setLooseKeep: {
        group: set,
        label: "Loose set keeps of its speed across",
        default: 0,
        min: 0,
        max: 1,
        step: 0.05,
        unit: "",
    },
    setRoofMargin: {
        group: set,
        label: "Set apex under the roof",
        default: 0.5,
        min: 0,
        max: 3,
        step: 0.1,
        unit: "m",
    },
    setCooldownSeconds: {
        group: set,
        label: "Set cooldown",
        default: 8,
        min: 0,
        max: 30,
        step: 0.5,
        unit: "s",
    },
    //  How far past the dome a ball shows the standing bands.
    setRingNear: {
        group: set,
        label: "Reach rings show within",
        default: 3,
        min: 0,
        max: 10,
        step: 0.5,
        unit: "m",
    },
    setWhiffSeconds: {
        group: set,
        label: "Whiff cooldown",
        default: 2,
        min: 0,
        max: 10,
        step: 0.1,
        unit: "s",
    },

    //  Rules. The whole floor of each half scores, with no slider.
    touchLimit: onOff(rules, "Touch limit", true),
    touchesPerSide: {
        group: rules,
        label: "Touches a side",
        default: 3,
        min: 1,
        max: 6,
        step: 1,
        unit: "",
        isWhole: true,
    },
    doubleTouchFault: onOff(rules, "Double-touch fault", true),
    //  A ball hopping on a car's roof meets it again at once, so one car's
    //  contacts inside this window count as one touch.
    touchWindowSeconds: {
        group: rules,
        label: "One touch's window",
        default: 0.35,
        min: 0,
        max: 1,
        step: 0.05,
        unit: "s",
    },
    //  0 for off.
    sideClockSeconds: {
        group: rules,
        label: "Side clock",
        default: 0,
        min: 0,
        max: 30,
        step: 0.5,
        unit: "s",
    },
    serveClockSeconds: {
        group: rules,
        label: "Serve clock",
        default: 8,
        min: 1,
        max: 20,
        step: 0.5,
        unit: "s",
    },
    serveRaiseLanding: {
        group: rules,
        label: "Raised serve lands past the net",
        default: 8,
        min: 2,
        max: 25,
        step: 0.5,
        unit: "m",
    },
    stallSeconds: {
        group: rules,
        label: "Stall after",
        default: 1.5,
        min: 0.5,
        max: 10,
        step: 0.1,
        unit: "s",
    },
    stallSpeed: {
        group: rules,
        label: "Stall under",
        default: 1,
        min: 0,
        max: 5,
        step: 0.1,
        unit: "m/s",
    },
    //  0 for off: each net crossing multiplies the next launch's speed by
    //  1 + heat × crossings, before the cap. 0.05 is the first to try.
    rallyHeat: {
        group: rules,
        label: "Rally heat",
        default: 0,
        min: 0,
        max: 0.3,
        step: 0.01,
        unit: "",
    },
    pointsToWin: {
        group: rules,
        label: "Points to win",
        default: 7,
        min: 1,
        max: 25,
        step: 1,
        unit: "",
        isWhole: true,
    },
    winBy: {
        group: rules,
        label: "Win by",
        default: 2,
        min: 1,
        max: 3,
        step: 1,
        unit: "",
        isWhole: true,
    },
    pointsCap: {
        group: rules,
        label: "Points cap",
        default: 9,
        min: 1,
        max: 30,
        step: 1,
        unit: "",
        isWhole: true,
    },
    betweenPointsSeconds: {
        group: rules,
        label: "Between points",
        default: 3.5,
        min: 0.5,
        max: 10,
        step: 0.1,
        unit: "s",
    },
    countdownSeconds: {
        group: rules,
        label: "Countdown",
        default: 1,
        min: 0,
        max: 5,
        step: 0.1,
        unit: "s",
    },
    //  0 for off: a served hit faster than this is slowed to it, its
    //  direction kept, a trial until a returned serve is measured.
    serveSpeedCap: {
        group: rules,
        label: "Serve cap",
        default: 24,
        min: 0,
        max: 60,
        step: 0.5,
        unit: "m/s",
    },
    //  A served hit that would meet the net wall or land on its own half
    //  is raised to land past the wall.
    serveRaise: onOff(rules, "Raise a short serve", true),
    //  How far over the net wall's top the timeout lob and a raised serve
    //  carry the ball's underside.
    serveNetMargin: {
        group: rules,
        label: "Serve's clearance over the net",
        default: 0.5,
        min: 0,
        max: 3,
        step: 0.1,
        unit: "m",
    },
    //  The match's end: the verdict and the winners' line-up on the
    //  court, then the scoreboard over it until the way home.
    celebrationSeconds: {
        group: rules,
        label: "Winners' celebration",
        default: (endTiming.board - endTiming.verdict) / 1000,
        min: 0,
        max: 15,
        step: 0.5,
        unit: "s",
    },
    resultSeconds: {
        group: rules,
        label: "Scoreboard before the way home",
        default: 30,
        min: 1,
        max: 90,
        step: 1,
        unit: "s",
    },

    //  The touch rule's marks in the HUD: the small crossed ball at the
    //  ball while the local player may not touch it, off by default since
    //  the meter plate's locked set key carries the rule, and the pulse's
    //  peak as the locked-out player drives at the ball (the values
    //  weighed ranged from 1.15 to 1.6).
    touchBallMark: {
        ...onOff(look, "Crossed ball at the ball", false),
        isView: true,
    },
    touchAlertScale: {
        group: look,
        label: "Lockout pulse peak",
        default: 1.3,
        min: 1,
        max: 2,
        step: 0.05,
        unit: "",
        isView: true,
    },
    //  Look: the court's dressing, live on the page.
    courtLattice: {
        group: look,
        label: "Wall lattice strength",
        default: 1,
        min: 0,
        max: 4,
        step: 0.05,
        unit: "",
        isView: true,
    },
    //  A light tint on each end face's lowest row of panels, 0 to 10%.
    courtEndTint: {
        group: look,
        label: "End face tint",
        default: 0.05,
        min: 0,
        max: 0.1,
        step: 0.01,
        unit: "",
        isView: true,
    },
    //  A trial: the cage's top line and side joints as a thin lit frame,
    //  0 none. Off, the glass compiles without it.
    courtCageFrame: {
        group: look,
        label: "Cage frame line",
        default: 0,
        min: 0,
        max: 1,
        step: 0.05,
        unit: "",
        isView: true,
    },
    //  On, the end face's tint is its half's colour; off, a neutral slate.
    courtEndTintTeam: {
        ...onOff(look, "End tint in team colour", false),
        isView: true,
    },
    //  A ring on the floor straight under the ball.
    courtBallRing: {
        ...onOff(look, "Ring under the ball", true),
        isView: true,
    },
    courtAirShadow: {
        ...onOff(look, "Shadow under an airborne car", true),
        isView: true,
    },
    courtCrowd: {
        group: look,
        label: "Crowd density",
        default: 0.6,
        min: 0,
        max: 1,
        step: 0.05,
        unit: "",
        isView: true,
    },
    courtSandTone: {
        group: look,
        label: "Sand tone",
        default: 0.5,
        min: 0,
        max: 1,
        step: 0.05,
        unit: "",
        isView: true,
    },
    //  A hit's strength, the geometric mean of its closing and leave speeds,
    //  sets its sound, contact and rumble: light under the medium cut, heavy
    //  from the heavy cut. The flight's flame rises from the medium cut and
    //  is whole at the flame's strength. Of 102 car hits in six 60 s bot
    //  matches, a fifth fall under the medium cut and one in six reach the
    //  heavy one, its 85th percentile; a 1 m hover spike, about 7.8, is
    //  medium.
    hitMediumStrength: {
        group: look,
        label: "Hit medium from",
        default: 7.5,
        min: 1,
        max: 30,
        step: 0.5,
        unit: "m/s",
        isView: true,
    },
    hitHeavyStrength: {
        group: look,
        label: "Hit heavy from",
        default: 11,
        min: 2,
        max: 40,
        step: 0.5,
        unit: "m/s",
        isView: true,
    },
    hitFlameStrength: {
        group: look,
        label: "Flame whole at",
        default: 20,
        min: 2,
        max: 40,
        step: 0.5,
        unit: "m/s",
        isView: true,
    },
    //  A heavy hit's accent, a trial off at 0: the striker's drawn car
    //  holds its pose this long. The striker's camera kick is the
    //  player's own setting, in `settings/cameraSettings.ts`.
    hitPoseHoldSeconds: {
        group: look,
        label: "Heavy hit pose hold",
        default: 0,
        min: 0,
        max: 0.06,
        step: 0.005,
        unit: "s",
        isView: true,
    },
    //  The ball's speed into the sand from which a landing throws a low fan
    //  of dust, and a wider one with a dry thud: about the median and the
    //  88th percentile of 56 sand landings in the same matches.
    landingMediumSpeed: {
        group: look,
        label: "Landing dust from",
        default: 7.5,
        min: 1,
        max: 30,
        step: 0.5,
        unit: "m/s",
        isView: true,
    },
    landingHeavySpeed: {
        group: look,
        label: "Landing thud from",
        default: 10,
        min: 2,
        max: 40,
        step: 0.5,
        unit: "m/s",
        isView: true,
    },
    //  How long a hit's contact and its flight's glow last, as a share of
    //  their base lives, at every strength.
    hitEffectLife: {
        group: look,
        label: "Hit effect life",
        default: 1.5,
        min: 0.5,
        max: 3,
        step: 0.1,
        unit: "×",
        isView: true,
    },

    //  Arena: the court's shape, applied by Rebuild arena, and where things
    //  stand on the orange half (-x), mirrored for blue.
    arenaLength: {
        group: arena,
        label: "Floor length",
        default: 76,
        min: 32,
        max: 110,
        step: 1,
        unit: "m",
    },
    arenaWidth: {
        group: arena,
        label: "Floor width",
        default: 50,
        min: 30,
        max: 90,
        step: 1,
        unit: "m",
    },
    //  At most 6 m, so the biggest ball clears it by a metre under the
    //  lowest roof.
    netHeight: {
        group: arena,
        label: "Net wall height",
        default: 5,
        min: 1,
        max: 6,
        step: 0.1,
        unit: "m",
    },
    netThickness: {
        group: arena,
        label: "Net wall thickness",
        default: 0.2,
        min: 0.1,
        max: 1,
        step: 0.05,
        unit: "m",
    },
    roofHeight: {
        group: arena,
        label: "Roof height",
        default: 23.5,
        min: 10,
        max: 40,
        step: 0.5,
        unit: "m",
    },
    //  0 for square corners.
    cornerCut: {
        group: arena,
        label: "Corner wall cut",
        default: 8,
        min: 0,
        max: 14,
        step: 0.5,
        unit: "m",
    },
    //  0 for square top edges.
    topEdge: {
        group: arena,
        label: "Top edge face",
        default: 3,
        min: 0,
        max: 6,
        step: 0.25,
        unit: "m",
    },
    //  Every edge of the court rounded by this radius, so the car drives
    //  from the floor up a wall and onto the roof. Rocket League's floor to
    //  side wall curve is 2.56 m, 256 uu. Clamped to what the applied court
    //  leaves room for.
    curveRadius: {
        group: arena,
        label: "Wall curve radius",
        default: 2.56,
        min: 0,
        max: 6,
        step: 0.01,
        unit: "m",
    },
    serverX: {
        group: arena,
        label: "Server x",
        default: -22,
        min: -50,
        max: -2,
        step: 0.5,
        unit: "m",
    },
    partnerX: {
        group: arena,
        label: "Server's partner x",
        default: -28,
        min: -50,
        max: -2,
        step: 0.5,
        unit: "m",
    },
    partnerZ: {
        group: arena,
        label: "Server's partner z",
        default: 6,
        min: 0,
        max: 40,
        step: 0.5,
        unit: "m",
    },
    receiverX: {
        group: arena,
        label: "Receiver x",
        default: -22,
        min: -50,
        max: -2,
        step: 0.5,
        unit: "m",
    },
    receiverZ: {
        group: arena,
        label: "Receiver z",
        default: 8,
        min: 0,
        max: 40,
        step: 0.5,
        unit: "m",
    },
    serveBallX: {
        group: arena,
        label: "Serve ball x",
        default: -16,
        min: -50,
        max: -2,
        step: 0.5,
        unit: "m",
    },
    serveBallHeight: {
        group: arena,
        label: "Serve ball height",
        default: 1.4,
        min: 1,
        max: 10,
        step: 0.1,
        unit: "m",
    },
    practiceSpawnX: {
        group: arena,
        label: "Practice spawn x",
        default: -14,
        min: -50,
        max: -2,
        step: 0.5,
        unit: "m",
    },
    practiceSpawnZ: {
        group: arena,
        label: "Practice spawn z",
        default: 0,
        min: -40,
        max: 40,
        step: 0.5,
        unit: "m",
    },
    bigPadInset: {
        group: arena,
        label: "Big pads in from the walls",
        default: 4,
        min: 1,
        max: 15,
        step: 0.5,
        unit: "m",
    },
    smallPadNearLine: {
        group: arena,
        label: "Near small pads from the net",
        default: 10,
        min: 2,
        max: 40,
        step: 0.5,
        unit: "m",
    },
    smallPadFarLine: {
        group: arena,
        label: "Far small pads from the net",
        default: 20,
        min: 2,
        max: 50,
        step: 0.5,
        unit: "m",
    },
    smallPadsPerLine: {
        group: arena,
        label: "Small pads a line",
        default: 4,
        min: 1,
        max: 8,
        step: 1,
        unit: "",
        isWhole: true,
    },

    //  Practice: the smash drill's set at the net, which rises the Set
    //  group's `setRise` from the machine's launch height, and its reset.
    drillSetFromNet: {
        group: practice,
        label: "Drill set from the net",
        default: 4,
        min: 1,
        max: 20,
        step: 0.5,
        unit: "m",
    },
    //  The Smash pack's still first ball, still until a car touches it,
    //  where a jump and a forward flip send it over the net in the widest
    //  band of take-offs and flip timings: 7 of 24 in a room sweep, against
    //  4 at 3.1 m and 3 at 3.5 m.
    drillHangHeight: {
        group: practice,
        label: "Smash still ball height",
        default: 3.3,
        min: 1,
        max: 8,
        step: 0.1,
        unit: "m",
    },
    drillHangFromNet: {
        group: practice,
        label: "Smash still ball from the net",
        default: 4,
        min: 1,
        max: 20,
        step: 0.5,
        unit: "m",
    },
    //  The playtest's slow feed onto the car, to try the set alone: in the
    //  Set group, beside the numbers it tries.
    feedDistance: {
        group: set,
        label: "Slow feed comes from",
        default: 5,
        min: 1,
        max: 20,
        step: 0.5,
        unit: "m",
    },
    feedHeight: {
        group: set,
        label: "Slow feed starts above its target",
        default: 2.5,
        min: 0,
        max: 10,
        step: 0.5,
        unit: "m",
    },
    //  Guess: no source gives a height for the machine's launch.
    //  A player's press height from the sand, so the smash drill's set
    //  tops out where a player's does, 11 m at the default rise.
    machineLaunchHeight: {
        group: practice,
        label: "Machine launches from",
        default: 2.5,
        min: 1,
        max: 6,
        step: 0.1,
        unit: "m",
    },
    drillResetAfterLanding: {
        group: practice,
        label: "Drill resets after landing",
        default: 1,
        min: 0,
        max: 5,
        step: 0.1,
        unit: "s",
    },
    drillDigSpeed: {
        group: practice,
        label: "Dig speed",
        default: 24,
        min: 5,
        max: 60,
        step: 0.5,
        unit: "m/s",
    },
    drillDigAngle: {
        group: practice,
        label: "Dig launch angle",
        default: -16,
        min: -35,
        max: 0,
        step: 1,
        unit: "°",
    },
    drillDigHeight: {
        group: practice,
        label: "Dig launch height",
        //  With the angle, the drive clears the default net wall by about
        //  0.9 m and comes down about 16.7 m past it, ahead of the dig's car.
        default: 8.2,
        min: 1,
        max: 18,
        step: 0.1,
        unit: "m",
    },
    //  The wait before a feed the court blocked tries again: an unblocked
    //  shot starts on the player's first input.
    drillDigInterval: {
        group: practice,
        label: "Dig feed interval",
        default: 4,
        min: 1,
        max: 15,
        step: 0.1,
        unit: "s",
    },
    drillDigTargetZ: {
        group: practice,
        label: "Dig side target",
        default: 0,
        min: -45,
        max: 45,
        step: 0.5,
        unit: "m",
    },
    drillWallReadAngle: {
        group: practice,
        label: "Wall read launch angle",
        default: 12,
        min: -15,
        max: 25,
        step: 1,
        unit: "°",
    },
    drillWallReadHeight: {
        group: practice,
        label: "Wall read launch height",
        //  With the angle, the feed clears the default net wall at the
        //  speed the machine solves to bring it down on its aim line.
        default: 6.5,
        min: 1,
        max: 18,
        step: 0.1,
        unit: "m",
    },
    //  The wait before a feed the court blocked tries again: an unblocked
    //  shot starts on the player's first input.
    drillWallReadInterval: {
        group: practice,
        label: "Wall read feed interval",
        default: 5,
        min: 1,
        max: 15,
        step: 0.1,
        unit: "s",
    },
    drillWallReadTargetZ: {
        group: practice,
        label: "Wall read side target",
        default: 0,
        min: -4,
        max: 4,
        step: 0.5,
        unit: "m",
    },
    //  The Easy lob: the lesson's receive and the Dig's Easy pace, about
    //  half the Match drive's speed and twice its time in the air. Flat
    //  from its height, it clears the default net wall by about 0.25 m and
    //  comes down about 17 m past it. Its angle stays at or under 0, as the
    //  dig's fit needs.
    drillEasyLobSpeed: {
        group: practice,
        label: "Easy lob speed",
        default: 12.5,
        min: 5,
        max: 30,
        step: 0.5,
        unit: "m/s",
    },
    drillEasyLobAngle: {
        group: practice,
        label: "Easy lob launch angle",
        default: 0,
        min: -35,
        max: 0,
        step: 1,
        unit: "°",
    },
    drillEasyLobHeight: {
        group: practice,
        label: "Easy lob launch height",
        default: 6.5,
        min: 1,
        max: 18,
        step: 0.1,
        unit: "m",
    },
    drillEasyLobInterval: {
        group: practice,
        label: "Easy lob feed interval",
        default: 4,
        min: 1,
        max: 15,
        step: 0.1,
        unit: "s",
    },
    drillEasyLobTargetZ: {
        group: practice,
        label: "Easy lob side target",
        default: 0,
        min: -45,
        max: 45,
        step: 0.5,
        unit: "m",
    },
    //  Far enough back that the ball camera shows Kai, waiting right of
    //  the set's ball, from the start.
    lessonSetFromNet: {
        group: practice,
        label: "Lesson set: car from the net",
        default: 24,
        min: 4,
        max: 30,
        step: 0.5,
        unit: "m",
    },
    //  Far enough back that a flip that meets the ball sends it over: 66
    //  of 90 scripted flips cross at 7 m with a 12 m run-up, every one
    //  that touched, against 42 of 90 at 4 m with 10 m
    //  (test/practice/lessonFlipSweep.extended.test.ts).
    lessonFlipFromNet: {
        group: practice,
        label: "Lesson flip: ball from the net",
        default: 7,
        min: 2,
        max: 20,
        step: 0.5,
        unit: "m",
    },
    lessonFlipRunUp: {
        group: practice,
        label: "Lesson flip: car behind the ball",
        default: 12,
        min: 3,
        max: 20,
        step: 0.5,
        unit: "m",
    },
    //  The player can see the whole car and the ball at takeoff, then
    //  react to the boost cue without a double jump reaching the ball
    //  (test/practice/lessonPlay.test.ts and lessonLiftReach.extended.test.ts).
    lessonLiftFromNet: {
        group: practice,
        label: "Lesson lift: ball from the net",
        default: 8,
        min: 2,
        max: 20,
        step: 0.5,
        unit: "m",
    },
    lessonRunUp: {
        group: practice,
        label: "Lesson lift: car behind the ball",
        default: 4.8,
        min: 0,
        max: 20,
        step: 0.1,
        unit: "m",
    },
    lessonFlipHeight: {
        group: practice,
        label: "Lesson flip: ball height",
        default: 2.5,
        min: 1.5,
        max: 8,
        step: 0.1,
        unit: "m",
    },
    lessonLiftHeight: {
        group: practice,
        label: "Lesson lift: ball height",
        default: 5.3,
        min: 1.5,
        max: 10,
        step: 0.1,
        unit: "m",
    },
    //  Seconds after the player's latest touch a held ball's step waits
    //  on a ball that rests or rolls on the top of the net before it
    //  judges the touch. A ball in flight waits for its landing.
    lessonNetRestSeconds: {
        group: practice,
        label: "Lesson: wait on a ball resting on the net",
        default: 6,
        min: 0.5,
        max: 10,
        step: 0.1,
        unit: "s",
    },
    //  The smash's ball by the net, high enough that a strike anywhere in
    //  its reach clears it, and the car 9 m back, the nearest where the
    //  ball camera frames the whole car, the ball and the net at the
    //  start. The lift with a boost added from 0.6 s to 1.05 s up and the
    //  press on green score (test/practice/lessonSmashSweep.extended.test.ts).
    lessonSmashFromNet: {
        group: practice,
        label: "Lesson smash: ball from the net",
        default: 1.5,
        min: 1,
        max: 10,
        step: 0.1,
        unit: "m",
    },
    lessonSmashHeight: {
        group: practice,
        label: "Lesson smash: ball height",
        default: 8,
        min: 3,
        max: 10,
        step: 0.1,
        unit: "m",
    },
    lessonSmashRunUp: {
        group: practice,
        label: "Lesson smash: car behind the ball",
        default: 9,
        min: 3,
        max: 25,
        step: 0.1,
        unit: "m",
    },
    //  Kai's own skill, for play off the set's script.
    lessonPartnerSkill: {
        group: practice,
        label: "Lesson set: Kai's skill",
        default: 0.9,
        min: 0,
        max: 1,
        step: 0.05,
        unit: "",
    },
    //  Seconds a clear's result shows while the car drives on, before the
    //  room places the next step: enough to read ten words, since a
    //  newcomer waits here to go on.
    lessonResultSeconds: {
        group: practice,
        label: "Lesson result shows",
        default: 2.2,
        min: 0.5,
        max: 10,
        step: 0.1,
        unit: "s",
    },
    //  Seconds the last clear shows before the player chooses what to do next.
    lessonFinishSeconds: {
        group: practice,
        label: "Lesson finish shows",
        default: 4,
        min: 1,
        max: 30,
        step: 0.5,
        unit: "s",
    },
    //  The drills' authored shots, which the leader steps through: the
    //  Dig's, the Smash's and the Hang's wide shots to one side, which
    //  Mirror moves to the other, the Smash's deep set, and the Hang's
    //  high, wide and deep balls, each where its own move reaches it.
    drillDigWideZ: {
        group: practice,
        label: "Dig wide shot: side target",
        default: 3,
        min: 0,
        max: 20,
        step: 0.5,
        unit: "m",
    },
    drillSmashWideZ: {
        group: practice,
        label: "Smash wide shot: set off the centre line",
        default: 2.5,
        min: 0,
        max: 10,
        step: 0.5,
        unit: "m",
    },
    //  Twice the centre set's 4 m: a run of about 6 m from the practice
    //  spawn, and clear of the shortest court's end wall.
    drillSmashDeepFromNet: {
        group: practice,
        label: "Smash deep shot: set from the net",
        default: 8,
        min: 1,
        max: 20,
        step: 0.5,
        unit: "m",
    },
    //  Wholly over the net's 5 m top and near it, so a car that lifts
    //  above it can flip down through it into the far court.
    drillHangHighHeight: {
        group: practice,
        label: "Hang high shot: ball height",
        default: 7,
        min: 1,
        max: 8,
        step: 0.1,
        unit: "m",
    },
    drillHangHighFromNet: {
        group: practice,
        label: "Hang high shot: ball from the net",
        default: 2.5,
        min: 1,
        max: 20,
        step: 0.5,
        unit: "m",
    },
    //  About a 31° turn off the 10 m run-up, inside the narrowest court's
    //  side walls, and out of a jump's reach, so the lift takes it.
    drillHangWideZ: {
        group: practice,
        label: "Hang wide shot: ball off the centre line",
        default: 6,
        min: 0,
        max: 10,
        step: 0.5,
        unit: "m",
    },
    drillHangWideHeight: {
        group: practice,
        label: "Hang wide shot: ball height",
        default: 5,
        min: 1,
        max: 8,
        step: 0.1,
        unit: "m",
    },
    drillHangWideFromNet: {
        group: practice,
        label: "Hang wide shot: ball from the net",
        default: 6,
        min: 1,
        max: 20,
        step: 0.5,
        unit: "m",
    },
    //  Far back, so the hit must carry the ball the whole way over the net.
    drillHangDeepHeight: {
        group: practice,
        label: "Hang deep shot: ball height",
        default: 5,
        min: 1,
        max: 8,
        step: 0.1,
        unit: "m",
    },
    drillHangDeepFromNet: {
        group: practice,
        label: "Hang deep shot: ball from the net",
        default: 14,
        min: 1,
        max: 20,
        step: 0.5,
        unit: "m",
    },
    //  The wall read's car and landing stand on a lane this far towards
    //  the bank wall, which keeps the bank's path off the wall short.
    drillWallReadLaneZ: {
        group: practice,
        label: "Wall read lane off the centre line",
        default: 12,
        min: 0,
        max: 20,
        step: 0.5,
        unit: "m",
    },
    //  Where each wall read shot meets the side wall, past the net on the
    //  receiving half.
    drillWallReadBankFromNet: {
        group: practice,
        label: "Wall read short bank past the net",
        default: 3,
        min: 0,
        max: 20,
        step: 0.5,
        unit: "m",
    },
    drillWallReadDeepBankFromNet: {
        group: practice,
        label: "Wall read deep bank past the net",
        default: 7,
        min: 0,
        max: 20,
        step: 0.5,
        unit: "m",
    },
    //  The flight course: a touch of anything but a deck's top, the sea, the
    //  sand or a deck's side, or leaving the circuit's bounds, starts the
    //  circuit again from its start pad, as the sea does in the ring maps.
    //  Off, the car may land anywhere and fly on.
    courseSandRestarts: onOff(practice, "Sand restarts a circuit", true),
    //  The flight course's bars: the boost never runs out there, and on, the
    //  lift stays full the whole circuit too, as Rocket League's ring maps
    //  run with unlimited boost, so no bar ends a run. Off, the lift is
    //  limited as in a match and filled on a platform's top.
    courseUnlimitedBars: onOff(practice, "Unlimited bars on the course", true),

    //  The bots' skill: one slider from 0 to 1 each for the returning pair
    //  and the person's partner. Casual is
    //  0.5.
    botSkill: {
        group: botsGroup,
        label: "Returning pair's skill",
        default: 0.5,
        min: 0,
        max: 1,
        step: 0.05,
        unit: "",
    },
    botPartnerSkill: {
        group: botsGroup,
        label: "Partner's skill",
        default: 0.6,
        min: 0,
        max: 1,
        step: 0.05,
        unit: "",
    },
} satisfies Record<string, TuningEntry>;

/** A key of the tuning record, such as `"ballGravity"`. */
export type TuningKey = keyof typeof tuningEntries;

/** The whole tuning record: every key with its value. */
export type Tuning = Record<TuningKey, number>;

/** Every key, in the panel's order. */
export const tuningKeys = Object.keys(tuningEntries) as TuningKey[];

/** Each key's default. */
export const tuningDefaults: Readonly<Tuning> = Object.freeze(
    Object.fromEntries(
        tuningKeys.map((key) => [key, tuningEntries[key].default]),
    ) as Tuning,
);

/** Whether `key` names a tuning number, for a command's key from outside. */
export function isTuningKey(key: string): key is TuningKey {
    return Object.hasOwn(tuningEntries, key);
}

/** Why `value` cannot go under `key`, or null where it can: a finite
 *  number inside the key's range. A switch takes 0 or 1 alone. */
export function findTuningValueProblem(
    key: TuningKey,
    value: number,
): string | null {
    const entry: TuningEntry = tuningEntries[key];
    if (!Number.isFinite(value)) return `${key} takes a finite number.`;
    if (entry.isSwitch && value !== 0 && value !== 1)
        return `${key} is a switch: give 0 for off or 1 for on.`;
    if (entry.isWhole && !Number.isInteger(value))
        return `${key} takes a whole number, and was given ${value}.`;
    const unit = entry.unit === "" ? "" : ` ${entry.unit}`;
    if (value < entry.min || value > entry.max)
        return `${key} takes ${entry.min} to ${entry.max}${unit}, and was given ${value}.`;
    return null;
}

/** The pairs of keys a record keeps in order: each first one under its
 *  second, or at most it where `orEqual` says so. */
const orderedPairs: readonly [
    first: TuningKey,
    second: TuningKey,
    orEqual: boolean,
][] = [
    ["throttleTaperSpeed", "throttleTopSpeed", false],
    ["rollStrikeFromSeconds", "rollStrikeToSeconds", false],
    ["rollStrikeFromSeconds", "rollPeakSeconds", true],
    ["rollPeakSeconds", "rollStrikeToSeconds", true],
    ["rollDampFromSeconds", "rollDampToSeconds", false],
    ["rollDampToSeconds", "rollTorqueSeconds", true],
    ["jumpMinSeconds", "jumpHoldSeconds", true],
    ["centralityFrom", "centralityFull", false],
    ["hitOpenSeconds", "hitPeakSeconds", true],
    ["hitPeakSeconds", "hitCloseSeconds", false],
    ["pushSlowSpeed", "pushMidSpeed", false],
    ["pushMidSpeed", "pushSpeedCap", false],
    ["goodHitSpeed", "cleanHitSpeed", true],
    ["pointsToWin", "pointsCap", true],
    ["smallPadNearLine", "smallPadFarLine", false],
    ["setCleanReach", "setReach", true],
    ["setLooseRise", "setRise", true],
    ["hitAcrossSoftSpeed", "hitAcrossFirmSpeed", false],
    ["hitMediumStrength", "hitHeavyStrength", false],
    ["hitMediumStrength", "hitFlameStrength", false],
    ["landingMediumSpeed", "landingHeavySpeed", false],
    ["ballSpeedTrailFrom", "ballSpeedTrailWhole", false],
];

/** How long before the flip's torque ends its strike window must close:
 *  a 60 Hz tick and a 120 Hz substep. */
const strikeCloseMarginSeconds = 0.025;

/** What is wrong with `record` as a whole, beyond each value's own range:
 *  each ordered pair out of order. Check a record a command would write,
 *  one value or a preset, before writing it. */
export function findTuningRecordProblems(record: Readonly<Tuning>): string[] {
    const problems: string[] = [];
    for (const [first, second, orEqual] of orderedPairs) {
        const [a, b] = [record[first], record[second]];
        if (orEqual ? a <= b : a < b) continue;
        problems.push(
            `${first}, ${a}, must be ${orEqual ? "at most" : "under"} ${second}, ${b}.`,
        );
    }
    //  The room hands a hit the flip only while its torque runs at the
    //  tick's end, so every tick that starts inside the window ends inside
    //  the torque.
    const { rollStrikeToSeconds: strikeTo, rollTorqueSeconds: torque } = record;
    if (strikeTo + strikeCloseMarginSeconds > torque + 1e-9)
        //  Both sliders' labels, inside the room's 64-character detail.
        problems.push(
            `Strike window to must end ${strikeCloseMarginSeconds} s before Roll torque time.`,
        );
    return problems;
}

/** The farthest the hit command takes a ball from the car's centre,
 *  metres: its `target({ range })`. A touch's contact keeps inside it: the
 *  strike box's farthest corner, the largest ball and a tick of travel at
 *  the fastest ball and car. */
export const commandTargetRange = 8;

/** The presets the panel applies, each the keys it changes from the
 *  defaults. Applying one writes the whole record: the defaults, then the
 *  preset's keys. */
export enum TuningPreset {
    Default = "default",
    LightBall = "light-ball",
    VideoRules = "video-rules",
    FastBall = "fast-ball",
    EasyFlight = "easy-flight",
}

/** What each preset changes from the defaults. */
export const tuningPresets: Readonly<
    Record<TuningPreset, Readonly<Partial<Tuning>>>
> = {
    [TuningPreset.Default]: {},
    [TuningPreset.LightBall]: { ballGravity: 4.2, ballBounce: 0.65 },
    //  The reference video's rules but for its smaller target: no touch
    //  limit and a 10 s side clock.
    [TuningPreset.VideoRules]: {
        touchLimit: 0,
        sideClockSeconds: 10,
        serveClockSeconds: 5,
    },
    [TuningPreset.FastBall]: {
        ballGravity: 6.5,
        rollPower: 12,
        ballSpeedCap: 42,
    },
    [TuningPreset.EasyFlight]: { liftAcceleration: 18, levelTorque: 10 },
};

/** The whole record `preset` writes: the defaults with its changes. */
export function readPresetTuning(preset: TuningPreset): Tuning {
    return { ...tuningDefaults, ...tuningPresets[preset] };
}

/** The full-lock turn radius, metres, at each speed in metres a second,
 *  linear between: a curve, not a slider, which `steeringScale` scales. */
export const turnRadiusCurve: readonly (readonly [
    speed: number,
    radius: number,
])[] = [
    [0, 1.45],
    [5, 2.5],
    [10, 4.35],
    [15, 7.27],
    [23, 11.36],
];
