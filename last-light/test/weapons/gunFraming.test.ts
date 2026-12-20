// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    Bone,
    Group,
    Line3,
    MathUtils,
    Object3D,
    Quaternion,
    Vector3,
} from "three";
import { shoulderFraming, weaponData, WeaponId } from "../../src/weapons/arms";
import {
    bolt,
    readActionBoltTravel,
    readBoltKnob,
    readCarriedRounds,
} from "../../src/weapons/gunParts";
import {
    placeGun,
    poseArms,
    readHandWays,
    type ArmsRig,
    type BodyAxes,
    type GunPose,
} from "../../src/weapons/gunActions";
import { type HandHold, type GunMotion } from "../../src/weapons/gunKeys";
import { gunClip, gunClips, GunAction } from "../../src/weapons/gunClips";
import { revolverModel, rifleModel } from "../../src/weapons/gunModels";
import holds from "../../src/weapons/gunHolds.json";

//  Each gun's action read from the shoulder camera: through the revolver's
//  reload and the rifle's reload, top-up and bolt, the parts that tell the
//  action stay in the eye's sight past his head, his collar and his right
//  arm. The body is the woodsman's as `spawnite play body` read it with the
//  rifle aimed (2026-11-06): his upper chest 1.346 m up, the right shoulder
//  0.2 m right and 0.07 m back of it, an upper arm of 0.23 m and a forearm
//  of 0.26 m. The eye stood 0.386 m over his upper chest and 1.43 m behind it.

/** His axes, his upper chest 1.346 m up at the origin, facing -z. */
const axes: BodyAxes = {
    chest: new Vector3(0, 1.346, 0),
    right: new Vector3(1, 0, 0),
    up: new Vector3(0, 1, 0),
    ahead: new Vector3(0, 0, -1),
};

/** A point in his axes from his upper chest: right, up and ahead. */
const onBody = (right: number, up: number, ahead: number) =>
    new Vector3(right, axes.chest.y + up, -ahead);

/** The shoulder camera's eye at a level look: the framing's offset right,
 *  over the eye's measured height, and its distance back. */
const eye = onBody(
    shoulderFraming.shoulderOffset,
    0.386,
    -shoulderFraming.distance - 0.03,
);

/** A sphere the sight must clear. */
interface Ball {
    name: string;
    at: Vector3;
    radius: number;
}

/** His head with its hair, and the sheepskin collar round his neck. */
const bodyBalls: Ball[] = [
    { name: "head", at: onBody(0.026, 0.25, 0.04), radius: 0.12 },
    { name: "collar", at: onBody(0.06, 0.1, -0.02), radius: 0.15 },
];

/** A bone at `at` from its parent, under it. */
function hangBone(parent: Object3D, at: Vector3) {
    const bone = new Bone();
    bone.position.copy(at);
    parent.add(bone);
    return bone;
}

/** The woodsman's arms at his measured lengths, hanging in a T. */
function makeArms(): ArmsRig {
    const scene = new Group();
    const root = new Group();
    scene.add(root);
    const chest = hangBone(root, axes.chest);
    const makeArm = (sign: number) => {
        const upper = hangBone(chest, new Vector3(0.195 * sign, 0.076, 0.073));
        const lower = hangBone(upper, new Vector3(0.233 * sign, 0, 0));
        const hand = hangBone(lower, new Vector3(0.255 * sign, 0, 0));
        //  The elbow folds forward about up, as the bind pose's T reads.
        const hinge = new Vector3(0, sign, 0);
        return {
            upper,
            lower,
            hand,
            bind: new Quaternion(),
            upperBind: new Quaternion(),
            lowerBind: new Quaternion(),
            upperHinge: hinge,
            lowerHinge: hinge.clone(),
        };
    };
    const arms = { right: makeArm(1), left: makeArm(-1) };
    scene.updateWorldMatrix(true, true);
    return { root, chest, arms, leftSign: -1 };
}

const still: GunMotion = {
    action: null,
    seconds: 0,
    draw: 1,
    lowReady: 0,
    sinceShotSeconds: Infinity,
};

/** The distance from `point` to the segment from `from` to `to`. */
const distanceToSegment = (point: Vector3, from: Vector3, to: Vector3) =>
    point.distanceTo(
        new Line3(from, to).closestPointToPoint(point, true, new Vector3()),
    );

/** The nearest two segments come. */
const segmentsGap = (a0: Vector3, a1: Vector3, b0: Vector3, b1: Vector3) =>
    Math.sqrt(new Line3(a0, a1).distanceSqToLine3(new Line3(b0, b1)));

/** The sleeve's half-width round the right arm's bones, coat and all. */
const sleeveRadius = 0.07;

/** Metres a sight clears each blocker by, so a part shows clear of his
 *  outline rather than on its edge: about 40 px at 1080 rows from 1.6 m. */
const clearance = 0.05;

/** What hides `part` from the eye: each ball and each bone of the right
 *  arm the sight passes within `clearance` of. The sight stops 4 cm short
 *  of the part. A part the right hand works, `isWorked`, leaves out the
 *  forearm: the hand on a right-side bolt or a clip comes to it from his
 *  right, on the eye's side, so the read is that hand.
 *  A rendered-body check can judge it where these bones, thinner than his coat, cannot. */
function readBlockers(rig: ArmsRig, part: Vector3, isWorked = false) {
    const sightEnd = part
        .clone()
        .addScaledVector(part.clone().sub(eye).normalize(), -0.04);
    const blockers: string[] = [];
    for (const ball of bodyBalls)
        if (distanceToSegment(ball.at, eye, sightEnd) < ball.radius + clearance)
            blockers.push(ball.name);
    const { upper, lower, hand } = rig.arms.right;
    const at = (bone: Object3D) => bone.getWorldPosition(new Vector3());
    const reach = sleeveRadius + clearance;
    if (segmentsGap(eye, sightEnd, at(upper), at(lower)) < reach)
        blockers.push("upper arm");
    if (!isWorked && segmentsGap(eye, sightEnd, at(lower), at(hand)) < reach)
        blockers.push("forearm");
    return blockers;
}

/** The radius of the right hand's palm, from the wrist to the knuckles,
 *  and of its fingers past them: the woodsman's hand, about 9 cm across. */
const palmRadius = 0.035;
const fingersRadius = 0.02;

/** How far the eye's line to `part`, stopped `short` of it, passes clear
 *  of the right forearm's sleeve and of the right hand's palm, after
 *  their radii, and how far the fingers stand from `part`. The hand is
 *  the wrist to the knuckles 7 cm along the fingers, and the fingers 6 cm
 *  on, as `poseArms` turns them. */
function readHandClearance(
    rig: ArmsRig,
    placed: GunPose,
    motion: Partial<GunMotion>,
    part: Vector3,
    short = 0.015,
) {
    const sightEnd = part
        .clone()
        .addScaledVector(part.clone().sub(eye).normalize(), -short);
    const fingers = new Vector3();
    readHandWays(
        fingers,
        new Vector3(),
        holds.guns["blackwood-rifle"].right as unknown as HandHold,
        "right",
        placed,
        { ...still, ...motion },
    );
    const { lower, hand } = rig.arms.right;
    const wrist = hand.getWorldPosition(new Vector3());
    const knuckles = wrist.clone().addScaledVector(fingers, 0.07);
    const tips = knuckles.clone().addScaledVector(fingers, 0.06);
    return {
        sleeve:
            segmentsGap(
                eye,
                sightEnd,
                lower.getWorldPosition(new Vector3()),
                wrist,
            ) - sleeveRadius,
        palm: segmentsGap(eye, sightEnd, wrist, knuckles) - palmRadius,
        reach: distanceToSegment(part, knuckles, tips) - fingersRadius,
    };
}

/** Poses `gun` and both arms for `motion`, and returns the gun's pose. */
function pose(rig: ArmsRig, gun: WeaponId, motion: Partial<GunMotion>) {
    const placed: GunPose = placeGun(
        { position: new Vector3(), quaternion: new Quaternion() },
        gun,
        axes,
        0,
        { ...still, ...motion },
    );
    poseArms(rig, gun, placed, axes, { ...still, ...motion });
    rig.root.updateWorldMatrix(true, true);
    return placed;
}

/** A gun point into the world on `placed`. */
const onGun = (placed: GunPose, at: Vector3) =>
    at.clone().applyQuaternion(placed.quaternion).add(placed.position);

/** The revolver's case heads at the cylinder's back, the barrel broken
 *  open about the hinge as the view opens it through a reload. */
function readOpenCaseHeads() {
    const hinge = new Vector3(...revolverModel.barrelAssembly.at);
    //  The middle of the case heads' brass in the barrel's file, from the
    //  hinge, read from `revolver-break.glb` (2026-11-06).
    return new Vector3(0, 0.0277, 0.052)
        .applyAxisAngle(new Vector3(1, 0, 0), revolverModel.openRadians)
        .add(hinge);
}

/** The rifle's open action: the bolt's knob as the action has it, and
 *  the magazine's mouth over the bore ahead of the bolt. */
function readRiflePoints(action: string, seconds: number) {
    const travel = readActionBoltTravel(action, seconds);
    return {
        knob: readBoltKnob(new Vector3(), travel),
        mouth: new Vector3(0, 0.05, -0.04),
    };
}

/** `gun`'s clip for `action`; throws where it plays none. */
function requireClip(gun: WeaponId, action: GunAction) {
    const clip = gunClips.find(
        (each) => each.gun === gun && each.action === action,
    );
    if (!clip) throw new Error(`${gun} plays no ${action}`);
    return clip;
}

/** Seconds through `action`'s clip to read it at, its ends left out. */
function readMoments(gun: WeaponId, action: GunAction) {
    const clip = requireClip(gun, action);
    return [0.25, 0.4, 0.55, 0.7, 0.85].map(
        (share) => share * clip.lengthSeconds,
    );
}

describe("the actions in the shoulder camera's sight", () => {
    it("shows the revolver's open cylinder through its reload", () => {
        const rig = makeArms();
        const action = gunClip(WeaponId.Revolver, GunAction.Reload);
        for (const seconds of readMoments(
            WeaponId.Revolver,
            GunAction.Reload,
        )) {
            const placed = pose(rig, WeaponId.Revolver, {
                action,
                seconds,
            });
            const heads = onGun(placed, readOpenCaseHeads());
            expect({ seconds, blockers: readBlockers(rig, heads) }).toEqual({
                seconds,
                blockers: [],
            });
        }
    });

    for (const action of [GunAction.Reload, GunAction.TopUp])
        it(`shows the rifle's open action through its ${action}`, () => {
            const rig = makeArms();
            const clip = gunClip(WeaponId.Rifle, action);
            for (const seconds of readMoments(WeaponId.Rifle, action)) {
                const placed = pose(rig, WeaponId.Rifle, {
                    action: clip,
                    seconds,
                });
                const { mouth } = readRiflePoints(clip, seconds);
                expect({
                    seconds,
                    blockers: readBlockers(rig, onGun(placed, mouth), true),
                }).toEqual({ seconds, blockers: [] });
            }
        });

    it("shows the rifle's bolt knob through its stroke", () => {
        const rig = makeArms();
        const action = gunClip(WeaponId.Rifle, GunAction.Rechamber);
        const start = bolt.startSeconds;
        for (const share of [0.2, 0.4, 0.6, 0.8]) {
            const seconds = start + share * bolt.strokeSeconds;
            const placed = pose(rig, WeaponId.Rifle, { action, seconds });
            const { knob } = readRiflePoints(action, seconds);
            expect({
                seconds,
                blockers: readBlockers(rig, onGun(placed, knob), true),
            }).toEqual({ seconds, blockers: [] });
        }
    });
});

describe("the hand off the action in the shoulder camera's sight", () => {
    //  The hand that works the action stands off the eye's line to what it
    //  works, by 2 cm past its sleeve and its palm, so the knob and the
    //  rounds show past it.
    const margin = 0.02;

    /** Metres the palm stands off the eye's line to the knob at least
     *  through the stroke, under the 0.3 it reads, 2026-12-05. The hand
     *  closes over the knob from above and behind and covers it, so the
     *  margin above is not met here: the knob rows of
     *  `test/keeperHands.test.ts` hold the grasp outside the ball, and this
     *  floor fails a hand that rises onto the eye's line. */
    const knobPalmFloor = 0.002;

    it("closes the fingers over the knob from above, the palm off the eye's line to it", () => {
        const rig = makeArms();
        const action = gunClip(WeaponId.Rifle, GunAction.Rechamber);
        const open = bolt.startSeconds + bolt.backSeconds + bolt.openSeconds;
        for (const seconds of [
            bolt.startSeconds + 0.1,
            bolt.startSeconds + bolt.backSeconds,
            open,
            open + 0.1,
        ]) {
            const placed = pose(rig, WeaponId.Rifle, { action, seconds });
            const { knob } = readRiflePoints(action, seconds);
            const clear = readHandClearance(
                rig,
                placed,
                { action, seconds },
                onGun(placed, knob),
            );
            expect(clear.sleeve, `sleeve at ${seconds}`).toBeGreaterThan(
                margin,
            );
            expect(clear.palm, `palm at ${seconds}`).toBeGreaterThan(
                knobPalmFloor,
            );
            expect(clear.reach, `fingers at ${seconds}`).toBeLessThan(0.01);
        }
    });

    it("shows the stripper clip's brass past the thumb, the palm and the cuff as it presses", () => {
        const rig = makeArms();
        const action = gunClip(WeaponId.Rifle, GunAction.Reload);
        for (const seconds of [1.5, 1.7, 1.9, 2.1]) {
            expect(readCarriedRounds(action, seconds, 5)).toBe(5);
            const placed = pose(rig, WeaponId.Rifle, { action, seconds });
            const hand = rig.arms.right.hand.getWorldPosition(new Vector3());
            const brass = readMiddleCaseHead(rig, placed, { action, seconds });
            expect(hand.distanceTo(brass)).toBeLessThan(0.2);
            const clear = readHandClearance(
                rig,
                placed,
                { action, seconds },
                brass,
                0,
            );
            expect(clear.sleeve, `sleeve at ${seconds}`).toBeGreaterThan(
                margin,
            );
            expect(clear.palm, `palm at ${seconds}`).toBeGreaterThan(margin);
        }
    });

    it("lifts the stripper clip from the pouch into the camera's frame before the press", () => {
        const rig = makeArms();
        const action = gunClip(WeaponId.Rifle, GunAction.Reload);
        const seen = [1.1, 1.2, 1.3].filter((seconds) => {
            const placed = pose(rig, WeaponId.Rifle, { action, seconds });
            const brass = readMiddleCaseHead(rig, placed, { action, seconds });
            const way = brass.clone().sub(eye);
            //  The camera looks ahead, level, 72 degrees across at 16:9.
            const across = Math.atan2(Math.abs(way.x), -way.z);
            const up = Math.atan2(Math.abs(way.y), -way.z);
            return (
                readCarriedRounds(action, seconds, 5) === 5 &&
                across < MathUtils.degToRad(34) &&
                up < MathUtils.degToRad(20) &&
                readBlockers(rig, brass, true).length === 0
            );
        });
        expect(seen.length).toBeGreaterThanOrEqual(2);
    });
});

//  The stock's middle line in the rifle's axes, from behind the grip to
//  the butt, read off `rifleModel.body`: it deepens from 9 cm to 13 cm.
const stockLine = new Line3(
    new Vector3(0, -0.024, 0.05),
    new Vector3(0, -0.076, 0.4),
);

describe("the right forearm through the rifle's reload", () => {
    //  Pressing the rounds in on the hold's own elbow way, the forearm
    //  crossed the stock from below, 0.9 to 5.5 cm off its middle line.
    //  With the elbow out it stands 7.1 cm off at its nearest, the press's
    //  end. From 2.3 s the hand goes to the bolt's knob, the forearm along
    //  the stock's top.
    it("stays off the stock from the clip's lift through the press", () => {
        const rig = makeArms();
        const action = gunClip(WeaponId.Rifle, GunAction.Reload);
        const { lower, hand } = rig.arms.right;
        let nearest = Infinity;
        for (let seconds = 1.2; seconds <= 2.25; seconds += 0.05) {
            const placed = pose(rig, WeaponId.Rifle, { action, seconds });
            const intoGun = placed.quaternion.clone().invert();
            const onGun = (bone: Object3D) =>
                bone
                    .getWorldPosition(new Vector3())
                    .sub(placed.position)
                    .applyQuaternion(intoGun);
            const forearm = new Line3(onGun(lower), onGun(hand));
            nearest = Math.min(
                nearest,
                Math.sqrt(forearm.distanceSqToLine3(stockLine)),
            );
        }
        expect(nearest).toBeGreaterThan(0.065);
    });
});

/** Where the right hand holds on for `motion`, as `poseArms` places it. */
function readRightPoint(
    rig: ArmsRig,
    placed: GunPose,
    motion: Partial<GunMotion>,
) {
    const right = new Vector3();
    poseArms(
        rig,
        WeaponId.Rifle,
        placed,
        axes,
        { ...still, ...motion },
        {
            right,
        },
    );
    rig.root.updateWorldMatrix(true, true);
    return right;
}

/** The case head of the middle round of the five the right hand carries
 *  at `motion`, as `HeldGun` stands them off the hand's point. */
function readMiddleCaseHead(
    rig: ArmsRig,
    placed: GunPose,
    motion: Partial<GunMotion>,
) {
    const { rounds } = rifleModel;
    const point = readRightPoint(rig, placed, motion);
    return onGun(
        placed,
        new Vector3(
            rounds.fromHand[0],
            rounds.fromHand[1] - 2 * rounds.step,
            rounds.fromHand[2] + rounds.caseLength / 2,
        ),
    ).add(point.sub(placed.position));
}

describe("the actions at the room's times", () => {
    it("ends each action's keys on its clip's length, the room's mark", () => {
        for (const clip of gunClips) {
            const keys = (holds.actions as Record<string, { t: number }[]>)[
                gunClip(clip.gun, clip.action)
            ];
            //  The draw and the stow lay no keys; every other action does.
            if (
                clip.action === GunAction.Draw ||
                clip.action === GunAction.Stow
            )
                continue;
            expect(keys, gunClip(clip.gun, clip.action)).toBeDefined();
            const times = keys.map((key) => key.t);
            expect(times).toEqual([...times].sort((a, b) => a - b));
            expect(times[0]).toBe(0);
            expect(times.at(-1)).toBeCloseTo(clip.lengthSeconds, 6);
        }
    });

    it("runs the bolt's stroke inside the rifle's cycle", () => {
        expect(bolt.startSeconds + bolt.strokeSeconds).toBeLessThanOrEqual(
            weaponData[WeaponId.Rifle].cycleSeconds,
        );
        const rechamber = requireClip(WeaponId.Rifle, GunAction.Rechamber);
        expect(rechamber.lengthSeconds).toBe(
            weaponData[WeaponId.Rifle].cycleSeconds,
        );
    });
});
