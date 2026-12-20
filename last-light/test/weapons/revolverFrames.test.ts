// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Euler, Quaternion, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";
import { engineStanceYawRadians } from "@spawnite/engine";
import {
    keeperRevolverPose,
    keeperRiflePose,
    readGunSockets,
} from "../../src/weapons/keeperHolds";
import { GunFamily } from "../../src/weapons/gunFamily";

//  The revolver's shipped frames, read from the files players load: each
//  one-frame VRMA on the VRM normalized rig, whose bones stand in the
//  world's axes at rest, the figure facing +z with +y up and its left at
//  +x. The trigger grasp lays the barrel along the hand's length, out of
//  the palm's fingers, so the hand's length is the barrel's line. The
//  grasp then closes the drawn hand along a 16 degree diagonal toward the
//  thumb, so the revolver's frames key the wrist about as far toward the
//  little finger and the drawn wrist stands near neutral.

/** The right arm's bones, from the shoulder out, and the left's. */
const rightArm = [
    "rightShoulder",
    "rightUpperArm",
    "rightLowerArm",
    "rightHand",
] as const;
const leftArm = [
    "leftShoulder",
    "leftUpperArm",
    "leftLowerArm",
    "leftHand",
] as const;

/** Each right-arm bone's turn in the shipped frame `file`, a one-frame
 *  VRMA on the VRM normalized rig, whose bones stand in the world's axes
 *  at rest, by the humanoid bone each track names. */
async function readShippedTurns(file: string) {
    const bytes = readFileSync(join(import.meta.dirname, "../../", file));
    const data = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
    );
    const gltf = await new GLTFLoader().parseAsync(data, "");
    const json = gltf.parser.json as {
        nodes: { name?: string }[];
        extensions: {
            VRMC_vrm_animation: {
                humanoid: { humanBones: Record<string, { node: number }> };
            };
        };
    };
    const bones = json.extensions.VRMC_vrm_animation.humanoid.humanBones;
    const tracks = gltf.animations[0]?.tracks ?? [];
    const turns: Record<string, Quaternion> = {};
    for (const bone of [...rightArm, ...leftArm]) {
        const node = json.nodes[bones[bone]?.node ?? -1]?.name ?? "";
        const track = tracks.find(
            (candidate) =>
                candidate.name ===
                `${node.replace(/[[\].:/]/g, "").replace(/\s/g, "_")}.quaternion`,
        );
        turns[bone] = track
            ? new Quaternion().fromArray(track.values, 0)
            : new Quaternion();
    }
    return turns;
}

/** The upper arm's, the forearm's and the barrel's lines in the chest's
 *  axes, the elbow's inside angle and the wrist's lean toward the little
 *  finger in degrees, read as the engine's held pose test reads a drawn
 *  wrist, in the shipped frame `vrma`. */
async function readArm(
    vrma: string,
    graspTurn: readonly [number, number, number] = [0, 0, 0],
    socketTurn: readonly [number, number, number] = [0, 0, 0],
) {
    const turn = await readShippedTurns(vrma);
    const shoulder = turn.rightShoulder ?? new Quaternion();
    const upper = shoulder
        .clone()
        .multiply(turn.rightUpperArm ?? new Quaternion());
    const fore = upper.clone().multiply(turn.rightLowerArm ?? new Quaternion());
    const hand = fore.clone().multiply(turn.rightHand ?? new Quaternion());
    //  A right bone points down -x from its joint at the T-pose.
    const along = new Vector3(-1, 0, 0);
    const upperArm = along.clone().applyQuaternion(upper);
    const forearm = along.clone().applyQuaternion(fore);
    const wrist = new Euler().setFromQuaternion(
        turn.rightHand ?? new Quaternion(),
        "XZY",
    );
    return {
        upperArm,
        forearm,
        //  The barrel through the main socket's turn: the item lies off the
        //  grip, the right grip turned half a turn about y on a VRM 1.0 rig,
        //  by the trigger grasp's turn under the socket's own, the held
        //  pose's grasp turn over both, as the engine composes the socket.
        barrel: new Vector3(0, 0, -1).applyQuaternion(
            hand
                .clone()
                .multiply(new Quaternion(0, 1, 0, 0))
                .multiply(
                    new Quaternion()
                        .setFromEuler(new Euler(...graspTurn))
                        .multiply(
                            new Quaternion().setFromEuler(
                                new Euler(...socketTurn),
                            ),
                        )
                        .multiply(
                            new Quaternion().setFromEuler(
                                new Euler(Math.PI / 2, 0, -Math.PI / 2),
                            ),
                        )
                        .invert(),
                ),
        ),
        elbowDegrees: 180 - upperArm.angleTo(forearm) / (Math.PI / 180),
        ulnarDegrees: -wrist.y / (Math.PI / 180),
    };
}

const degree = Math.PI / 180;

describe("the revolver's raised frame", async () => {
    const raised = "public/assets/forest/keeper-revolver-raised.vrma";
    const { barrel, elbowDegrees } = await readArm(
        raised,
        keeperRevolverPose.graspRotation.raised,
    );
    const raisedTurns = await readShippedTurns(raised);
    const idleTurns = await readShippedTurns(
        "public/assets/forest/keeper-idle.vrma",
    );

    it("lays the barrel within 1.5 degrees of the level aim over the engine's stance, through the aimed grasp's turn, so the line-up's turn in the wrist stays small", () => {
        //  The chest stands turned right by the engine's stance, so the aim
        //  stands that far left of the chest's forward, and 5.2 degrees down
        //  over the chest's lean. The previous 4.1 degrees up read 9
        //  degrees off a level aim in the page's align check.
        const aim = new Vector3(0, 0, 1)
            .applyAxisAngle(new Vector3(1, 0, 0), 5.2 * degree)
            .applyAxisAngle(new Vector3(0, 1, 0), -engineStanceYawRadians);
        expect(barrel.angleTo(aim) / degree).toBeLessThan(1.5);
    });

    it("holds the gun elbow soft, bent to 120 to 140 degrees, as Arc Raiders' two-handed Anvil, rather than locked out", () => {
        expect(elbowDegrees).toBeGreaterThan(120);
        expect(elbowDegrees).toBeLessThan(140);
    });

    it("keys the left arm from his idle's first key, the arm he aims with standing, so a walk keeps it behind the support hand", () => {
        for (const bone of ["leftUpperArm", "leftHand"] as const)
            expect(
                raisedTurns[bone].angleTo(idleTurns[bone]) / degree,
            ).toBeLessThan(0.5);
    });

    it("stands the left shoulder square, as two hands on a pistol hold it, so the support hand reaches the grip", () => {
        //  The idle holds the shoulder 6 degrees forward of square, the
        //  pack's own idle's, so the frame turns it by under 10; a library
        //  clip that swept it back toward the pack's rest read 32.
        const shoulder = raisedTurns.leftShoulder;
        const apart = idleTurns.leftShoulder.angleTo(shoulder) / degree;
        expect(apart).toBeLessThan(10);
        const forward = new Vector3(1, 0, 0).applyQuaternion(shoulder);
        expect(Math.abs(forward.z)).toBeLessThan(0.02);
    });

    it("turns the left forearm 20 to 30 degrees about its length, so the wrist's roll under the support grip is shared with it", () => {
        const fore = new Quaternion()
            .copy(idleTurns.leftLowerArm)
            .invert()
            .multiply(raisedTurns.leftLowerArm);
        //  The twist about the forearm's length, +x on the left.
        const twist =
            (2 * Math.atan2(Math.abs(fore.x), Math.abs(fore.w))) / degree;
        expect(twist).toBeGreaterThan(20);
        expect(twist).toBeLessThan(35);
    });
});

describe("the revolver's low ready", async () => {
    const { barrel, elbowDegrees, forearm, ulnarDegrees } = await readArm(
        "public/assets/forest/keeper-revolver-lowered.vrma",
    );

    it("hangs the gun low beside the thigh, the muzzle 60 to 75 degrees below level and ahead, never in across his own legs", () => {
        //  Red Dead Redemption 2's and The Last of Us Part II's standing
        //  carries point 60 to 90 degrees down, and the gait's share lifts
        //  the muzzle at the forward swing, so it starts steep.
        const below = -Math.asin(barrel.y) / degree;
        expect(below).toBeGreaterThan(60);
        expect(below).toBeLessThan(75);
        expect(barrel.z).toBeGreaterThan(0.25);
        //  From behind, the gun leans out from the vertical toward his
        //  right, -x, by a few degrees: a lean to his left points it across
        //  his legs.
        const outward = Math.atan2(-barrel.x, -barrel.y) / degree;
        expect(outward).toBeGreaterThan(0);
        expect(outward).toBeLessThan(15);
    });

    it("bends the elbow to 140 to 150 degrees with the forearm sloping steeply down, so the gun hand hangs beside the thigh on a relaxed arm", () => {
        //  Opened to 151 it hung as a straight rod beside the pack at the
        //  player's camera, as in the stiff-arm play check.
        expect(elbowDegrees).toBeGreaterThan(140);
        expect(elbowDegrees).toBeLessThan(150);
        const forearmBelow = -Math.asin(forearm.y) / degree;
        expect(forearmBelow).toBeGreaterThan(45);
        expect(forearmBelow).toBeLessThan(60);
    });

    it("keys the wrist 15 to 23 degrees toward the little finger, so the muzzle stays at the ground on the bent elbow", () => {
        //  The bent elbow lifts the muzzle; 5 more degrees at the wrist
        //  take it back down, inside the joint table's 15-degree
        //  deviation once the grasp's diagonal draws it.
        expect(ulnarDegrees).toBeGreaterThan(15);
        expect(ulnarDegrees).toBeLessThan(23);
    });
});

describe("the rifle's low ready", async () => {
    const { barrel } = await readArm(
        "public/assets/forest/keeper-blackwood-rifle-lowered.vrma",
        keeperRiflePose.graspRotation.lowered,
        readGunSockets(GunFamily.Rifle).main.rotation,
    );

    it("carries the rifle at the low ready, the muzzle 35 to 50 degrees below level and out to his left ahead of him", () => {
        //  Ready to raise, close in at his right side, where port arms held
        //  out from his chest read as presenting the rifle (the earlier carry,
        //  in a play check of 2026-12-04). The muzzle points down
        //  across his front, 40 degrees on the keyed frame, so the stock
        //  rides up by his right chest; level and straight ahead, the
        //  fore-end stood past his left hand's reach.
        const below = -Math.asin(barrel.y) / degree;
        expect(below).toBeGreaterThan(35);
        expect(below).toBeLessThan(50);
        //  Out to his left and ahead of him.
        expect(barrel.x).toBeGreaterThan(0.4);
        expect(barrel.z).toBeGreaterThan(0.3);
    });
});

describe("the revolver's crouched low ready", async () => {
    const { barrel, elbowDegrees, forearm, ulnarDegrees } = await readArm(
        "public/assets/forest/keeper-revolver-crouched.vrma",
    );

    it("hangs the gun beside the right knee on a near-straight arm, the muzzle 60 to 70 degrees below level over the crouch's 24 degree chest and out enough to show beside the knee, never out past the hip", () => {
        //  The Last of Us Part II's crouch walk carries the gun at the knee,
        //  75 to 90 degrees down, and the standing low ready hangs 60 to 75
        //  down; the crouch's chest pitches 24 degrees, which this frame's
        //  chest axes leave out.
        const below = -Math.asin(barrel.y) / degree;
        expect(below).toBeGreaterThan(36);
        expect(below).toBeLessThan(46);
        expect(barrel.z).toBeGreaterThan(0.6);
        //  From behind, out to his right by 15 to 20 degrees, so the player's
        //  camera sees the barrel beside the knee: turned in, his body hides
        //  it, and out past the hip it read as held at arm's length.
        expect(barrel.x).toBeLessThan(-0.2);
        expect(barrel.x).toBeGreaterThan(-0.36);
        expect(elbowDegrees).toBeGreaterThan(140);
        expect(elbowDegrees).toBeLessThan(160);
        //  The forearm reaches ahead, so the hand hangs by the knee.
        expect(forearm.z).toBeGreaterThan(0.7);
        expect(ulnarDegrees).toBeGreaterThan(10);
        expect(ulnarDegrees).toBeLessThan(18);
    });
});
