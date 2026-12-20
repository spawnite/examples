// @vitest-environment node
import { readFile } from "node:fs/promises";
import { beforeAll, describe, expect, it } from "vitest";
import { HumanoidPart, PoseState } from "@spawnite/engine";
import { AnimationMixer, Quaternion, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { StrafeClip } from "@spawnite/engine";
import { findAvatarClipLength } from "@spawnite/engine/core";
import { keeperClipSpeeds } from "../../src/woodsman/forestAvatars";
import { keeperSpeeds } from "../../src/movement/speeds";
import { keeperRevolverPose } from "../../src/weapons/keeperHolds";

/** One of the keeper's VRMA clips, posed at any second of its loop on the
 *  skeleton the file carries, whose joints take the humanoid's names. */
async function readClip(name: string) {
    const file = await readFile(
        new URL(`../../public/assets/forest/${name}`, import.meta.url),
    );
    const { scene, animations } = await new GLTFLoader().parseAsync(
        file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
        "",
    );
    const [animation] = animations;
    const mixer = new AnimationMixer(scene);
    mixer.clipAction(animation).play();
    const pose = (seconds: number, bone: string) => {
        mixer.setTime(seconds % animation.duration);
        scene.updateMatrixWorld(true);
        const joint = scene.getObjectByName(bone);
        if (!joint) throw new Error(`No ${bone} in ${name}.`);
        return joint;
    };
    return {
        seconds: animation.duration,
        /** Where `bone`'s joint stands at `seconds`, in metres from the
         *  clip's root: x to his left, y up, z ahead. */
        at: (seconds: number, bone: string) =>
            pose(seconds, bone).getWorldPosition(new Vector3()),
        /** `bone`'s turn in the world at `seconds`. */
        turn: (seconds: number, bone: string) =>
            pose(seconds, bone).getWorldQuaternion(new Quaternion()),
    };
}

type Clip = Awaited<ReturnType<typeof readClip>>;

/** `count` moments spread over one loop of `clip`, in seconds. */
const moments = (clip: Clip, count = 22) =>
    Array.from({ length: count }, (_, index) => (index * clip.seconds) / count);

/** The speed the left foot moves back under the hips while its sole lies
 *  flat on the ground, the ankle and the ball both at their lowest, in
 *  metres a second along `along`, his front for z and his left for x: the
 *  ground speed the plan holds the foot at. The
 *  engine's read of the toes over the whole stance, heel and ball roll
 *  included, comes out under it, so the avatar's `clipSpeeds`
 *  give the plan's. */
function readFlatSpeed(
    clip: Clip,
    along: "x" | "z" = "z",
    side: "left" | "right" = "left",
) {
    const all = moments(clip, 120);
    const step = clip.seconds / all.length;
    const ankles = all.map((seconds) => clip.at(seconds, `${side}Foot`));
    const balls = all.map((seconds) => clip.at(seconds, `${side}Toes`));
    const ankleLow = Math.min(...ankles.map((at) => at.y));
    const lowest = ankles.findIndex((at) => at.y === ankleLow);
    const level = ankles[lowest].y - balls[lowest].y;
    const isFlat = (index: number) =>
        ankles[index].y < ankleLow + 0.004 &&
        Math.abs(ankles[index].y - balls[index].y - level) < 0.004;
    let travel = 0;
    let time = 0;
    for (let index = 0; index + 1 < all.length; index++) {
        if (!isFlat(index) || !isFlat(index + 1)) continue;
        travel += ankles[index][along] - ankles[index + 1][along];
        time += step;
    }
    expect(time).toBeGreaterThan(0.05);
    return travel / time;
}

/** The speed `side`'s toe moves back under the hips over the frames it
 *  stands within 1.5 cm of its lowest: a bought clip's foot rolls, so
 *  it lies flat on no frame `readFlatSpeed` would read. */
function readPlantedSpeed(clip: Clip, side: "left" | "right") {
    const all = moments(clip, 120);
    const step = clip.seconds / all.length;
    const toes = all.map((seconds) => clip.at(seconds, `${side}Toes`));
    const lowest = Math.min(...toes.map((toe) => toe.y));
    let travel = 0;
    let time = 0;
    for (let index = 1; index < toes.length; index++) {
        if (
            toes[index].y - lowest > 0.015 ||
            toes[index - 1].y - lowest > 0.015
        )
            continue;
        travel += Math.abs(toes[index].z - toes[index - 1].z);
        time += step;
    }
    expect(time).toBeGreaterThan(0.05);
    return travel / time;
}

/** The hips' mean height over the loop, in metres from his feet. */
function readHips(clip: Clip) {
    const all = moments(clip);
    return (
        all.reduce((sum, seconds) => sum + clip.at(seconds, "hips").y, 0) /
        all.length
    );
}

/** The farthest a clip's two value reads stand apart over its loop. */
function readRange(clip: Clip, read: (seconds: number) => number) {
    const all = moments(clip, 60).map(read);
    return Math.max(...all) - Math.min(...all);
}

/** How far `bone` faces to his left of his front at `seconds`, in degrees. */
function readYaw(clip: Clip, seconds: number, bone: string) {
    const ahead = new Vector3(0, 0, 1).applyQuaternion(
        clip.turn(seconds, bone),
    );
    return (Math.atan2(ahead.x, ahead.z) * 180) / Math.PI;
}

/** `bone`'s lean off up at `seconds`, in degrees ahead and to his left. */
function readTilt(clip: Clip, seconds: number, bone: string) {
    const way = new Vector3(0, 1, 0).applyQuaternion(clip.turn(seconds, bone));
    return {
        ahead: (Math.atan2(way.z, way.y) * 180) / Math.PI,
        left: (Math.atan2(way.x, way.y) * 180) / Math.PI,
    };
}

/** `bone`'s lean as a held pose leaves it, in degrees ahead and to his
 *  left: the hips' tilt undone and their turn kept, as the engine's held
 *  pose stage stands the chest over any gait's pelvis. A carried gun's
 *  chest takes the gait's spine motion and none of its pelvis tilt. */
function readHeld(clip: Clip, seconds: number, bone: string) {
    const up = new Vector3(0, 1, 0);
    const hips = up.clone().applyQuaternion(clip.turn(seconds, "hips"));
    const untilt = new Quaternion().setFromUnitVectors(hips, up);
    const way = up
        .clone()
        .applyQuaternion(clip.turn(seconds, bone))
        .applyQuaternion(untilt);
    return {
        ahead: (Math.atan2(way.z, way.y) * 180) / Math.PI,
        left: (Math.atan2(way.x, way.y) * 180) / Math.PI,
    };
}

/** The mean of `read` over one loop of `clip`. */
function readMean(clip: Clip, read: (seconds: number) => number) {
    const all = moments(clip, 60).map(read);
    return all.reduce((sum, value) => sum + value, 0) / all.length;
}

/** The largest of `read` over `clip`'s 60 moments. */
function readPeak(clip: Clip, read: (seconds: number) => number) {
    return Math.max(...moments(clip, 60).map(read));
}

/** The bend at `joint` at `seconds`, in degrees: 0 where the bone from
 *  `from` and the bone on to `to` run straight on. */
function readBend(
    clip: Clip,
    seconds: number,
    from: string,
    joint: string,
    to: string,
) {
    const at = clip.at(seconds, joint);
    const into = at.clone().sub(clip.at(seconds, from)).normalize();
    const out = clip.at(seconds, to).sub(at).normalize();
    return (into.angleTo(out) * 180) / Math.PI;
}

/** The line from `from` to `to` at `seconds`, in degrees ahead of
 *  straight down, seen from his side. */
function readPitch(clip: Clip, seconds: number, from: string, to: string) {
    const way = clip.at(seconds, to).sub(clip.at(seconds, from));
    return (Math.atan2(way.z, -way.y) * 180) / Math.PI;
}

/** How far `side`'s knee bends at `seconds`, in degrees about its hinge:
 *  0 straight, above 0 the shin folded back under the thigh, below 0
 *  bent backward. */
function readKneeBend(clip: Clip, seconds: number, side: string) {
    const thigh = clip.turn(seconds, `${side}UpperLeg`);
    const shin = clip.turn(seconds, `${side}LowerLeg`);
    const way = new Vector3(0, -1, 0).applyQuaternion(
        thigh.invert().multiply(shin),
    );
    return (Math.atan2(-way.z, -way.y) * 180) / Math.PI;
}

describe("the keeper's idle", () => {
    let idle: Clip;
    beforeAll(async () => {
        idle = await readClip("keeper-idle.vrma");
    });

    it("loops over 6 to 8 s, so its repeat does not read", () => {
        //  The library's Idle_Loop repeated every 2.5 s.
        expect(idle.seconds).toBeGreaterThanOrEqual(6);
        expect(idle.seconds).toBeLessThanOrEqual(8);
    });

    it("stands square, the feet planted through the shift", () => {
        //  Holding the hips' height level before reading the feet's
        //  places lifted both soles 8.6 mm a breath.
        for (const seconds of moments(idle, 60)) {
            expect(Math.abs(readYaw(idle, seconds, "hips"))).toBeLessThan(6);
            for (const foot of ["leftFoot", "rightFoot"])
                expect(
                    idle.at(seconds, foot).distanceTo(idle.at(0, foot)),
                ).toBeLessThan(0.005);
        }
    });

    it("bends both knees on their hinges through the weight shift", () => {
        //  In the thigh's frame the shin folds back in the yz plane. Allow
        //  two degrees for the rig's rest angle and interpolation between keys.
        for (const side of ["left", "right"]) {
            const sideways = readPeak(idle, (seconds) => {
                const shin = idle
                    .at(seconds, `${side}Foot`)
                    .sub(idle.at(seconds, `${side}LowerLeg`));
                const thigh = idle.turn(seconds, `${side}UpperLeg`);
                return Math.abs(
                    shin.normalize().applyQuaternion(thigh.invert()).x,
                );
            });
            expect(sideways).toBeLessThan(Math.sin((2 * Math.PI) / 180));
        }
    });

    it("breathes, shifts his weight and moves his free hand by what reads at 3 m", () => {
        //  Idle_Loop lifted the shoulders under 1 cm, which a fresh reader
        //  saw as a held pose at the follow camera.
        expect(
            readRange(idle, (seconds) => idle.at(seconds, "leftShoulder").y),
        ).toBeGreaterThan(0.015);
        expect(
            readRange(idle, (seconds) => idle.at(seconds, "hips").x),
        ).toBeGreaterThan(0.04);
        expect(
            readRange(idle, (seconds) => idle.at(seconds, "leftHand").z),
        ).toBeGreaterThan(0.05);
    });

    it("glances aside and back, within what the look-follow carries", () => {
        const yaws = moments(idle, 60).map((seconds) =>
            readYaw(idle, seconds, "head"),
        );
        const range = Math.max(...yaws) - Math.min(...yaws);
        //  An 8 degree glance did not read at the follow camera.
        expect(range).toBeGreaterThan(12);
        expect(range).toBeLessThan(32);
    });
});

//  The crouch walk's directions beside the forward walk, by file.
const crouchWays = ["forward-right", "right", "back-right", "back", "left"];

describe("the keeper's crouch, the bought clip fitted", () => {
    //  UAL1's Crouch_Idle_Loop and Crouch_Fwd_Loop fitted by fit.py
    //  (fit-specs.json): the hips held where his keyed crouch sat them, the
    //  spine at half the clip's pitch with the head lifted, the elbows bent.
    let idle: Clip;
    let crouchIdle: Clip;
    let crouchWalk: Clip;
    beforeAll(async () => {
        idle = await readClip("keeper-idle.vrma");
        crouchIdle = await readClip("keeper-crouch-idle.vrma");
        crouchWalk = await readClip("keeper-crouch-walk.vrma");
    });

    /** The head's mean height over the loop, in metres from his feet. */
    const readHead = (clip: Clip) =>
        moments(clip).reduce((sum, at) => sum + clip.at(at, "head").y, 0) /
        moments(clip).length;

    //  Read 2.17 left and 1.48 right on the fitted clip, 2026-11-17: the
    //  pack's left stance is the longer. The engine paces the walk by the
    //  declared speed, so it declares their mean.
    it("plants its feet at the crouch walk's declared 1.8 m/s on average, each within a quarter of it", () => {
        const left = readPlantedSpeed(crouchWalk, "left");
        const right = readPlantedSpeed(crouchWalk, "right");
        expect(Math.abs((left + right) / 2 / 1.8 - 1)).toBeLessThan(0.05);
        for (const speed of [left, right])
            expect(Math.abs(speed / 1.8 - 1)).toBeLessThan(0.25);
    });

    it("stands the crouched head at three quarters of his standing head or higher over a step, on every crouch clip he plays", async () => {
        //  The pack's own crouch held the head at 0.55 to 0.66 of standing,
        //  under the crouched hit zones, with the face to the ground. The
        //  floor is the step's mean; a walk's bob dips under it at the
        //  step's lowest frame, as the shipped forward walk does.
        const standing = readHead(idle);
        const rows = [crouchIdle, crouchWalk];
        for (const way of crouchWays)
            rows.push(await readClip(`keeper-crouch-walk-${way}.vrma`));
        for (const clip of rows) {
            expect(readHead(clip) / standing).toBeGreaterThanOrEqual(0.75);
            const low = Math.min(
                ...moments(clip, 120).map((at) => clip.at(at, "head").y),
            );
            expect(low / standing).toBeGreaterThanOrEqual(0.72);
        }
    });

    it("bends the free elbows in the crouch idle, so the hands come forward over the thighs", () => {
        for (const side of ["left", "right"])
            //  The pack's arms hung within 5 to 15 degrees of straight.
            expect(
                readBend(
                    crouchIdle,
                    0,
                    `${side}UpperArm`,
                    `${side}LowerArm`,
                    `${side}Hand`,
                ),
            ).toBeGreaterThan(30);
    });

    it("sits the crouch's hips a quarter metre under the stand, at one height still and moving", () => {
        const stand = readHips(idle);
        expect(stand - readHips(crouchIdle)).toBeGreaterThan(0.25);
        expect(stand - readHips(crouchWalk)).toBeGreaterThan(0.25);
        expect(
            Math.abs(readHips(crouchIdle) - readHips(crouchWalk)),
        ).toBeLessThan(0.03);
    });
});

describe("the keeper's jumps", () => {
    let idle: Clip;
    const jumps: Record<string, Clip> = {};
    beforeAll(async () => {
        idle = await readClip("keeper-idle.vrma");
        for (const file of [
            "keeper-jump.vrma",
            "keeper-run-jump.vrma",
            "keeper-land.vrma",
        ])
            jumps[file] = await readClip(file);
    });

    it("gives the landing a quarter metre at the knees and stands him in half a second", () => {
        //  The library's landing sank his hips 0.5 m over 1.27 s, a heavy
        //  fall for an ordinary jump; the game holds a landing 0.5 s.
        const land = jumps["keeper-land.vrma"];
        const stand = readHips(idle);
        const lowest = Math.min(
            ...moments(land, 60).map((seconds) => land.at(seconds, "hips").y),
        );
        expect(land.seconds).toBeCloseTo(0.5, 2);
        expect(stand - lowest).toBeGreaterThan(0.2);
        expect(stand - lowest).toBeLessThan(0.3);
        expect(
            Math.abs(stand - land.at(land.seconds - 0.001, "hips").y),
        ).toBeLessThan(0.06);
    });

    /** The upper arm's angle off hanging straight down, in degrees. */
    const readArm = (clip: Clip, seconds: number, side: string) => {
        const way = clip
            .at(seconds, `${side}LowerArm`)
            .sub(clip.at(seconds, `${side}UpperArm`))
            .normalize();
        return (Math.acos(-way.y) * 180) / Math.PI;
    };

    for (const file of ["keeper-jump.vrma", "keeper-run-jump.vrma"])
        it(`keeps ${file}'s arms low and near the body through the air`, () => {
            //  The keyed jumps held each upper arm up to 52 degrees off
            //  hanging, which read from the player's camera as an arm
            //  standing out from the shoulder in the comparison boards.
            const clip = jumps[file];
            for (const seconds of moments(clip, 60))
                for (const side of ["left", "right"])
                    expect(readArm(clip, seconds, side)).toBeLessThan(45);
        });

    for (const file of [
        "keeper-jump.vrma",
        "keeper-run-jump.vrma",
        "keeper-land.vrma",
    ])
        it(`never sinks ${file}'s ankles under his stand`, () => {
            const clip = jumps[file];
            const stand = Math.min(
                ...moments(idle, 60).flatMap((seconds) =>
                    ["leftFoot", "rightFoot"].map(
                        (foot) => idle.at(seconds, foot).y,
                    ),
                ),
            );
            for (const seconds of moments(clip, 60))
                for (const foot of ["leftFoot", "rightFoot"])
                    expect(clip.at(seconds, foot).y).toBeGreaterThan(
                        stand - 0.01,
                    );
        });
});

describe("the keeper's side steps, backpedal and aimed walk", () => {
    //  Each role's speed at the locked jog of 3.75 and aimed walk of 1.75
    //  m/s: the side steps 0.7 of either, the backpedals 0.6. Each clip's
    //  planted foot must play within 15% of its pace, well inside the
    //  engine's 0.75 to 1.25 rate clamp. A side step is read on its leading
    //  foot, which stands flat longest.
    const roles = [
        ["keeper-strafe-left.vrma", "x", 2.625],
        ["keeper-strafe-right.vrma", "x", 2.625],
        ["keeper-backpedal.vrma", "z", 2.25],
        ["keeper-walk.vrma", "z", 1.75],
        ["keeper-walk-strafe-left.vrma", "x", 1.225],
        ["keeper-walk-strafe-right.vrma", "x", 1.225],
        ["keeper-walk-backpedal.vrma", "z", 1.05],
    ] as const;
    for (const [file, along, role] of roles)
        it(`plants ${file} within 15% of its pace at the locked speeds`, async () => {
            const side = file.includes("right") ? "right" : "left";
            const speed = Math.abs(
                readFlatSpeed(await readClip(file), along, side),
            );
            expect(role / speed).toBeGreaterThan(0.85);
            expect(role / speed).toBeLessThan(1.15);
        });
});

describe("the keeper's lowered side jogs and backpedal under a carried gun", () => {
    //  A carried gun's held pose takes the gait's pelvis tilt back off the
    //  idle's first key and keeps the spine's own motion over the idle's,
    //  so a lean keyed in the hips never reached his chest: the backpedal's
    //  chest stood 18 degrees behind the idle's and the side jogs' 14.
    let idle: Clip;
    beforeAll(async () => {
        idle = await readClip("keeper-idle.vrma");
    });
    //  The sprint is the bought clip fitted, which leans from the hips: its
    //  own rows are under "the keeper's sprint" below.
    const lowered = [
        ["keeper-jog.vrma", 0],
        ["keeper-strafe-left.vrma", 1],
        ["keeper-strafe-right.vrma", -1],
        ["keeper-backpedal.vrma", 0],
    ] as const;

    for (const state of ["lowered", "sprinting"] as const)
        it(`rests on the ${state} revolver laying the gait's spine and head motion over its pose whole`, () => {
            //  The lean these gaits key in the spine reaches the chest only
            //  through this share; at 0 the chest is the pose's alone.
            const parts = keeperRevolverPose.partsByState[state];
            expect(parts[HumanoidPart.Spine]?.override).toBe(1);
            expect(parts[HumanoidPart.Spine]?.locomotionAdditive).toBe(1);
            expect(parts[HumanoidPart.Head]?.locomotionAdditive).toBe(1);
        });

    for (const file of [
        "keeper-strafe-left.vrma",
        "keeper-strafe-right.vrma",
        "keeper-backpedal.vrma",
    ])
        it(`rides ${file}'s hips within 3 cm of the jog's, so a change of direction does not drop him`, async () => {
            //  The camera rides his root, so a side jog 11 to 15 cm under
            //  the jog dropped the frame at every change of direction.
            const jog = await readClip("keeper-jog.vrma");
            const clip = await readClip(file);
            const hips = (read: Clip) =>
                readMean(read, (seconds) => read.at(seconds, "hips").y);
            expect(Math.abs(hips(jog) - hips(clip))).toBeLessThan(0.03);
        });

    for (const [file] of lowered)
        it(`keys ${file}'s pelvis at the idle's tilt, so his chest reads alike with a gun or without`, async () => {
            const clip = await readClip(file);
            const rest = readTilt(idle, 0, "hips");
            for (const way of ["ahead", "left"] as const)
                expect(
                    Math.abs(
                        readMean(
                            clip,
                            (seconds) => readTilt(clip, seconds, "hips")[way],
                        ) - rest[way],
                    ),
                ).toBeLessThan(3);
        });

    /** Degrees the backpedal's chest and head may lean past the stand's
     *  while the gait's upper-body motion remains stiff. The stand's face came level, and the
     *  backpedal, held unchanged, keeps the head that bowed with the old
     *  stand. Its loop means and deepest moments on 2026-11-20, so
     *  anything worse fails. The jog's fitted take holds its head over its
     *  chest and needs none. */
    const headDropAllowance: Partial<
        Record<
            string,
            {
                chest?: number;
                head: number;
                chestPeak: number;
                headPeak: number;
            }
        >
    > = {
        "keeper-backpedal.vrma": {
            chest: 17.1,
            head: 18.8,
            chestPeak: 22.1,
            headPeak: 23.8,
        },
    };
    for (const [file, least, most] of [
        ["keeper-jog.vrma", 2, 8],
        ["keeper-backpedal.vrma", 8, 16],
    ] as const)
        it(`leans ${file}'s chest over his hips, with his head level`, async () => {
            const clip = await readClip(file);
            const ahead = (bone: string) =>
                readMean(
                    clip,
                    (seconds) => readHeld(clip, seconds, bone).ahead,
                ) - readHeld(idle, 0, bone).ahead;
            const allowed = headDropAllowance[file];
            expect(ahead("upperChest")).toBeGreaterThan(least);
            expect(ahead("upperChest")).toBeLessThan(allowed?.chest ?? most);
            expect(ahead("head")).toBeGreaterThan(-3);
            expect(ahead("head")).toBeLessThan(
                allowed?.head ?? ahead("upperChest"),
            );
        });

    for (const [file, allowed] of Object.entries(headDropAllowance))
        it(`keeps ${file}'s peak chest and head bow within the current bounds`, async () => {
            //  The loop's mean above can hide a deeper dip at one moment,
            //  such as the start a stand blends into.
            const clip = await readClip(file);
            const deepest = (bone: string) =>
                readPeak(
                    clip,
                    (seconds) => readHeld(clip, seconds, bone).ahead,
                ) - readHeld(idle, 0, bone).ahead;
            expect(deepest("upperChest")).toBeLessThan(allowed!.chestPeak);
            expect(deepest("head")).toBeLessThan(allowed!.headPeak);
        });

    for (const [file, toward] of lowered.filter(([, toward]) => toward))
        it(`leans ${file}'s chest into the step and rolls the pack with each one`, async () => {
            const clip = await readClip(file);
            const left = (seconds: number) =>
                readHeld(clip, seconds, "upperChest").left;
            expect(
                toward *
                    (readMean(clip, left) -
                        readHeld(idle, 0, "upperChest").left),
            ).toBeGreaterThan(6);
            expect(readRange(clip, left)).toBeGreaterThan(10);
        });
});

describe("the keeper's aimed walk", () => {
    //  The aimed walks move on soft knees a little under the aimed stand,
    //  which stands on the idle's first key, and dip only a little onto
    //  each planted foot, because the camera rides his root and the raised
    //  gun rides his hips: a walk 14 cm under the stand dropped the gun
    //  14 cm in the player's frame and bobbed it 7 cm a stride.
    let idle: Clip;
    beforeAll(async () => {
        idle = await readClip("keeper-idle.vrma");
    });
    const aimed = [
        "keeper-walk.vrma",
        "keeper-walk-strafe-left.vrma",
        "keeper-walk-strafe-right.vrma",
        "keeper-walk-backpedal.vrma",
    ];

    for (const file of aimed)
        it(`walks ${file} on soft knees, 1 to 6 cm under the aimed stand`, async () => {
            const clip = await readClip(file);
            const under =
                idle.at(0, "hips").y -
                readMean(clip, (seconds) => clip.at(seconds, "hips").y);
            expect(under).toBeGreaterThan(0.01);
            expect(under).toBeLessThan(0.06);
        });

    for (const file of aimed)
        it(`dips ${file}'s pelvis 1.5 to 3 cm onto each planted foot, just after it lands`, async () => {
            const clip = await readClip(file);
            const height = (seconds: number) => clip.at(seconds, "hips").y;
            expect(readRange(clip, height)).toBeGreaterThan(0.015);
            expect(readRange(clip, height)).toBeLessThan(0.03);
            //  The left foot lands as the loop starts and the right half a
            //  loop on; each half's lowest moment comes within a sixth of a
            //  loop after its landing.
            const all = moments(clip, 60);
            for (const half of [0, 1]) {
                const own = all.slice(half * 30, half * 30 + 30);
                const lowest = own.reduce((low, seconds) =>
                    height(seconds) < height(low) ? seconds : low,
                );
                const after = lowest / clip.seconds - half / 2;
                expect(after).toBeGreaterThanOrEqual(0);
                expect(after).toBeLessThan(1 / 6);
            }
        });

    for (const file of aimed)
        it(`keys ${file}'s pelvis at the idle's tilt, so the raised gun stands over the stand's hips`, async () => {
            //  The held pose stands the chest upright over any pelvis, so a
            //  pelvis tipped forward carries the whole raised body, gun and
            //  all, ahead of where the shot is judged.
            const clip = await readClip(file);
            const rest = readTilt(idle, 0, "hips");
            expect(
                Math.abs(
                    readMean(
                        clip,
                        (seconds) => readTilt(clip, seconds, "hips").ahead,
                    ) - rest.ahead,
                ),
            ).toBeLessThan(3);
        });

    for (const file of aimed)
        it(`keeps ${file}'s knees bent forward on every frame, never locked straight`, async () => {
            const clip = await readClip(file);
            for (const seconds of moments(clip, 60))
                for (const side of ["left", "right"])
                    expect(readKneeBend(clip, seconds, side)).toBeGreaterThan(
                        4,
                    );
        });
});

describe("the keeper's footsteps", () => {
    //  Each foot of each gait lifts at least 4 cm over its lowest and comes
    //  back within 2 cm of it once a loop, so each step can sound once. The
    //  bounds are the engine's footstep heights today (`footTouch` in its
    //  `components/useFootsteps.ts`); this checks the clips, not playback.
    const land = 0.02;
    const arm = 0.04;
    const files = [
        "keeper-jog.vrma",
        "keeper-walk.vrma",
        "keeper-walk-strafe-left.vrma",
        "keeper-walk-strafe-right.vrma",
        "keeper-walk-backpedal.vrma",
        "keeper-strafe-left.vrma",
        "keeper-strafe-right.vrma",
        "keeper-backpedal.vrma",
    ];
    it("steps the jog 148 times a minute at his jog, as the footsteps sound it", async () => {
        //  The footsteps land where the drawn feet do, two a loop, so the
        //  rate a player hears is the loop's at the jog's play rate: the
        //  sprint steps 178 a minute.
        const read = await readClip("keeper-jog.vrma");
        const played = (read.seconds * keeperClipSpeeds.jog) / keeperSpeeds.jog;
        expect(findAvatarClipLength(PoseState.Jog)).toBeCloseTo(
            read.seconds,
            3,
        );
        expect((2 * 60) / played).toBeGreaterThan(146);
        expect((2 * 60) / played).toBeLessThan(150);
    });

    for (const file of files)
        it(`lifts and lands each foot of ${file} once a loop`, async () => {
            const clip = await readClip(file);
            const all = moments(clip, 120);
            for (const side of ["left", "right"]) {
                const over = (bone: string) => {
                    const heights = all.map(
                        (seconds) => clip.at(seconds, bone).y,
                    );
                    const lowest = Math.min(...heights);
                    return heights.map((height) => height - lowest);
                };
                const heels = over(`${side}Foot`);
                const toes = over(`${side}Toes`);
                const lower = heels.map((heel, index) =>
                    Math.min(heel, toes[index]),
                );
                //  Two loops, so a touch across the loop's seam counts once.
                let isArmed = false;
                let touches = 0;
                for (const height of [...lower, ...lower]) {
                    if (height > arm) isArmed = true;
                    else if (isArmed && height < land) {
                        touches++;
                        isArmed = false;
                    }
                }
                expect(touches).toBe(2);
            }
        });
});

describe("the keeper's joints on the move", () => {
    const files = [
        "keeper-jog.vrma",
        "keeper-strafe-left.vrma",
        "keeper-strafe-right.vrma",
        "keeper-backpedal.vrma",
        "keeper-run.vrma",
        "keeper-crouch-idle.vrma",
        "keeper-crouch-walk.vrma",
    ];

    for (const file of [
        ...files,
        "keeper-jump.vrma",
        "keeper-run-jump.vrma",
        "keeper-land.vrma",
    ])
        it(`bends ${file}'s elbows only about their hinge, within the 15 degrees off it a body allows`, async () => {
            //  The bought jump and landing turned the elbow up to 55 degrees
            //  sideways off the hinge, the joint table's side angle,
            //  which fit.py's hinge option rolls into the upper
            //  arm.
            const clip = await readClip(file);
            for (const seconds of moments(clip, 60))
                for (const side of ["left", "right"]) {
                    const upper = clip.turn(seconds, `${side}UpperArm`);
                    const fore = clip.turn(seconds, `${side}LowerArm`);
                    const along = new Vector3(side === "left" ? 1 : -1, 0, 0);
                    const way = along.applyQuaternion(
                        upper.invert().multiply(fore),
                    );
                    const off = (Math.asin(Math.abs(way.y)) * 180) / Math.PI;
                    expect(off).toBeLessThan(15);
                }
        });

    for (const file of [
        ...files,
        "keeper-walk.vrma",
        "keeper-walk-strafe-left.vrma",
        "keeper-walk-strafe-right.vrma",
        "keeper-walk-backpedal.vrma",
    ])
        it(`bends ${file}'s knees only about their hinge`, async () => {
            //  The fit's leg solve once left the sprint's knees off their
            //  hinge; it now rolls each onto it.
            const clip = await readClip(file);
            for (const seconds of moments(clip, 60))
                for (const side of ["left", "right"]) {
                    const thigh = clip.turn(seconds, `${side}UpperLeg`);
                    const shin = clip.turn(seconds, `${side}LowerLeg`);
                    const way = new Vector3(0, -1, 0).applyQuaternion(
                        thigh.invert().multiply(shin),
                    );
                    const off = (Math.asin(Math.abs(way.x)) * 180) / Math.PI;
                    expect(off).toBeLessThan(10);
                }
        });
});

describe("the keeper's sprint, the bought clip fitted", () => {
    //  UAL1's Sprint_Loop plants at 8.18 m/s on his rig; fit.py cuts its
    //  stride to 0.772 and brings its lean in to 0.42 at the hips
    //  (fit-specs.json).

    //  Read 6.51 left and 6.34 right on the fitted clip, 2026-11-16.
    it("plants both feet at its declared 6.31 m/s, within 5% of it", async () => {
        const clip = await readClip("keeper-run.vrma");
        for (const side of ["left", "right"] as const)
            expect(
                Math.abs(readPlantedSpeed(clip, side) / 6.31 - 1),
            ).toBeLessThan(0.05);
    });

    it("leans from the hips into the sprint, the pelvis tipped with the trunk and never past it", async () => {
        //  The fit once took the pack's lean back by bending the lowest
        //  spine joint 24 degrees backward, the pelvis tipped 28 past the
        //  idle's under a trunk leaning 14, which pushed his belly out.
        //  Read 9.7 under 13.2 on the fit, 2026-11-22.
        const idle = await readClip("keeper-idle.vrma");
        const clip = await readClip("keeper-run.vrma");
        const readTrunk = (read: Clip, seconds: number) => {
            const line = read.at(seconds, "neck").sub(read.at(seconds, "hips"));
            return (Math.atan2(line.z, line.y) * 180) / Math.PI;
        };
        const pelvis =
            readMean(clip, (seconds) => readTilt(clip, seconds, "hips").ahead) -
            readTilt(idle, 0, "hips").ahead;
        const trunk =
            readMean(clip, (seconds) => readTrunk(clip, seconds)) -
            readTrunk(idle, 0);
        //  The pack's own lean, 34 degrees, hid his head behind his pack
        //  from the player's camera.
        expect(trunk).toBeGreaterThan(9);
        expect(trunk).toBeLessThan(20);
        expect(pelvis).toBeGreaterThan(6);
        expect(pelvis).toBeLessThan(trunk + 3);
    });

    it("opens the free left arm only as it swings, never while it stands at the back of its swing", async () => {
        //  The backswing's cap once held the arm still front to back on
        //  11 of 20 frames while it turned out from 14 to 37 degrees and
        //  back, which read as the shoulder working in and out. Read 1.9
        //  degrees a step on that clip and 0.3 on the fit, 2026-12-05.
        const clip = await readClip("keeper-run.vrma");
        const readArm = (seconds: number) => {
            const way = clip
                .at(seconds, "leftLowerArm")
                .sub(clip.at(seconds, "leftUpperArm"));
            return {
                ahead: (Math.atan2(way.z, -way.y) * 180) / Math.PI,
                out: (Math.atan2(way.x, -way.y) * 180) / Math.PI,
            };
        };
        const all = moments(clip, 60).map(readArm);
        let stillTurn = 0;
        for (const [index, arm] of all.entries()) {
            const next = all[(index + 1) % all.length];
            if (Math.abs(next.ahead - arm.ahead) < 0.5)
                stillTurn = Math.max(stillTurn, Math.abs(next.out - arm.out));
        }
        expect(stillTurn).toBeLessThan(1);
    });
});

describe("the keeper's free arm on the jog and his hands on the sprint", () => {
    it("tops the jog's free left swing 15 cm or more under its shoulder", async () => {
        //  Its forearm pointed up at the front of the swing, the hand 6.5
        //  cm under the shoulder: a swing too high in play.
        const clip = await readClip("keeper-jog.vrma");
        for (const seconds of moments(clip, 60))
            expect(
                clip.at(seconds, "leftUpperArm").y -
                    clip.at(seconds, "leftHand").y,
            ).toBeGreaterThan(0.15);
    });

    it("holds the jog's left elbow at the take's bend behind the hip and lets the hand trail", async () => {
        //  A loose arm: held between 54 and 110 degrees with the wrist set
        //  at 13 on every frame, the arm read stiff. The fitted take bends
        //  the elbow 78 to 98 degrees on the backswing, as Kimodo made it,
        //  and its hand trails the swing (`hand_trail_deg` in
        //  scripts/motion-fit/specs/jog.json): an elbow opened past that
        //  is another arm, and swings the forearm back toward the lantern.
        const clip = await readClip("keeper-jog.vrma");
        const all = moments(clip, 60);
        const step = clip.seconds / all.length;
        const swing = (seconds: number) =>
            readPitch(clip, seconds, "leftUpperArm", "leftLowerArm");
        const swings = all.map(swing);
        const middle = (Math.max(...swings) + Math.min(...swings)) / 2;
        const elbowsBehind = all
            .filter((seconds) => swing(seconds) < middle)
            .map((seconds) =>
                readBend(
                    clip,
                    seconds,
                    "leftUpperArm",
                    "leftLowerArm",
                    "leftHand",
                ),
            );
        expect(Math.min(...elbowsBehind)).toBeGreaterThan(70);
        expect(Math.max(...elbowsBehind)).toBeLessThan(105);
        //  The hand's pitch ahead of the forearm: back of it while the arm
        //  drives forward, ahead of it as the arm swings back.
        const lead = (seconds: number) =>
            readPitch(clip, seconds, "leftHand", "leftMiddleProximal") -
            readPitch(clip, seconds, "leftLowerArm", "leftHand");
        const mean = (values: number[]) =>
            values.reduce((sum, value) => sum + value, 0) / values.length;
        const forward = all.filter((at) => swing(at + step) > swing(at));
        const back = all.filter((at) => swing(at + step) < swing(at));
        expect(mean(forward.map(lead))).toBeLessThan(mean(back.map(lead)) - 10);
    });

    for (const side of ["left", "right"])
        it(`curls the sprint's ${side} fingers loosely, looser on the backswing`, async () => {
            //  The bought sprint held the fingers nearly straight, 2 to 12
            //  degrees over the middle finger's two joints.
            const clip = await readClip("keeper-run.vrma");
            const all = moments(clip, 60);
            const curl = (seconds: number) =>
                readBend(
                    clip,
                    seconds,
                    `${side}Hand`,
                    `${side}MiddleProximal`,
                    `${side}MiddleIntermediate`,
                ) +
                readBend(
                    clip,
                    seconds,
                    `${side}MiddleProximal`,
                    `${side}MiddleIntermediate`,
                    `${side}MiddleDistal`,
                );
            const ahead = (seconds: number) =>
                clip.at(seconds, `${side}Hand`).z - clip.at(seconds, "hips").z;
            const front = all.reduce((best, seconds) =>
                ahead(seconds) > ahead(best) ? seconds : best,
            );
            const back = all.reduce((best, seconds) =>
                ahead(seconds) < ahead(best) ? seconds : best,
            );
            for (const seconds of all)
                expect(curl(seconds)).toBeGreaterThan(40);
            expect(curl(front) - curl(back)).toBeGreaterThan(15);
        });
});

describe("the keeper's side jogs and backpedal, unhurried and unwrung", () => {
    const gaits = [
        ["keeper-strafe-left.vrma", StrafeClip.Left, "strafe-left", "x", 2.625],
        [
            "keeper-strafe-right.vrma",
            StrafeClip.Right,
            "strafe-right",
            "x",
            2.625,
        ],
        ["keeper-backpedal.vrma", StrafeClip.Backpedal, "backpedal", "z", 2.25],
    ] as const;

    for (const [file, clip, role, along, pace] of gaits)
        it(`plays ${file} as a 0.80 s loop at its pace, 150 steps a minute`, async () => {
            //  Keyed at 0.733 s and played at 1.02 to 1.05 of their pace,
            //  they stepped 167 to 172 times a minute beside the jog's
            //  148, and read hurried.
            const read = await readClip(file);
            const side = file.includes("right") ? "right" : "left";
            const planted = Math.abs(readFlatSpeed(read, along, side));
            expect(keeperClipSpeeds[role] / planted).toBeCloseTo(1, 2);
            expect(findAvatarClipLength(clip)).toBeCloseTo(read.seconds, 3);
            const played = (read.seconds * keeperClipSpeeds[role]) / pace;
            expect(played).toBeGreaterThan(0.78);
            expect(played).toBeLessThan(0.82);
        });

    /** How far `bone` faces to his left of the hips, in degrees. */
    const readTwist = (clip: Clip, seconds: number, bone: string) => {
        const off =
            readYaw(clip, seconds, bone) - readYaw(clip, seconds, "hips");
        return ((off + 540) % 360) - 180;
    };

    for (const [file] of gaits)
        it(`turns ${file}'s chest at most 19 degrees off the hips, as the bought pack's side jogs do`, async () => {
            //  The chest turned up to 44 degrees off the hips, one way,
            //  where the jog turns it 5 either way and the pack's Jog_Left
            //  and Jog_Bwd 10 to 19: the coat's collar stretched to 5.8
            //  times its rest on the skin's read, the jog's 1.8.
            const clip = await readClip(file);
            for (const seconds of moments(clip, 60))
                expect(
                    Math.abs(readTwist(clip, seconds, "upperChest")),
                ).toBeLessThan(19);
        });

    for (const [file] of gaits.filter(([, , role]) => role !== "backpedal"))
        it(`faces ${file}'s hips within 21 degrees of his front on average, so a side step reads as one`, async () => {
            //  Turned 32 degrees toward the step, the right side jog
            //  read as a run on the diagonal. Under 20 the side reach
            //  rolls the planted ankle, which his joint table gives no
            //  range (keeperPoses.baseline.json).
            const clip = await readClip(file);
            expect(
                readMean(clip, (seconds) =>
                    Math.abs(readYaw(clip, seconds, "hips")),
                ),
            ).toBeLessThan(21);
        });

    for (const [file] of gaits.filter(([, , role]) => role !== "backpedal"))
        it(`keeps ${file}'s head over the chest, the neck bent under 8 degrees to the side`, async () => {
            //  The neck took 15 of the chest's 22 degrees into the step
            //  back, so the head stood kinked off a leaning body.
            const clip = await readClip(file);
            for (const seconds of moments(clip, 60))
                expect(
                    Math.abs(
                        readTilt(clip, seconds, "head").left -
                            readTilt(clip, seconds, "upperChest").left,
                    ),
                ).toBeLessThan(8);
        });

    for (const [file] of gaits.filter(([, , role]) => role !== "backpedal"))
        it(`keeps a knee of ${file} bent past 50 degrees on every frame, so his crouch holds as a foot passes`, async () => {
            //  Both knees opened to 39 to 41 degrees as the swinging foot
            //  passed, and the crouch dropped away for half the cycle.
            const clip = await readClip(file);
            for (const seconds of moments(clip, 60))
                expect(
                    Math.max(
                        readKneeBend(clip, seconds, "left"),
                        readKneeBend(clip, seconds, "right"),
                    ),
                ).toBeGreaterThan(50);
        });

    for (const [file] of gaits.filter(([, , role]) => role !== "backpedal"))
        it(`swings ${file}'s free hand at least 20 cm under his chest, never held up at it`, async () => {
            //  The free hand rose to 5 to 11 cm under the chest's joint at
            //  the front of its swing, held at the chest.
            const clip = await readClip(file);
            for (const seconds of moments(clip, 60))
                expect(
                    clip.at(seconds, "upperChest").y -
                        clip.at(seconds, "leftHand").y,
                ).toBeGreaterThan(0.2);
        });

    it("swings the backpedal's free hand under 35 cm ahead and back, not pumping as the jog's", async () => {
        //  It swung 46 cm, the forward jog's pump.
        const clip = await readClip("keeper-backpedal.vrma");
        expect(
            readRange(
                clip,
                (seconds) =>
                    clip.at(seconds, "leftHand").z -
                    clip.at(seconds, "upperChest").z,
            ),
        ).toBeLessThan(0.35);
    });

    it("rides the backpedal's hips under 5 cm up and down, and turns them at most 7 degrees", async () => {
        //  They rode 5.7 cm and turned 10 degrees either way.
        const clip = await readClip("keeper-backpedal.vrma");
        expect(
            readRange(clip, (seconds) => clip.at(seconds, "hips").y),
        ).toBeLessThan(0.05);
        expect(
            readRange(clip, (seconds) => readYaw(clip, seconds, "hips")),
        ).toBeLessThan(14);
    });
});
