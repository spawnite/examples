// @vitest-environment node
import { Vector3 } from "three";
import { ClipSlot, Hand, HoldPlacement } from "@spawnite/engine";
import {
    ItemInHandTrait,
    playClip,
    PoseTrait,
    readRoomSeconds,
    requireAuthority,
} from "@spawnite/engine/core";
import { setTraitForTest } from "@spawnite/engine/testing";
import type { TickRate } from "@spawnite/schema";
import { describe, expect, it } from "vitest";
import { GunFamily } from "../src/weapons/gunFamily";
import {
    keeperRiflePose,
    readGunSockets,
    readGunSway,
} from "../src/weapons/keeperHolds";
import { WeaponId } from "../src/weapons/arms";
import { dressKeeper } from "./keeperPoses";

//  The keeper's crouch idle under the lowered rifle's crouched hold, read
//  over the clip's own length at 60 frames a second: in a world at 20
//  ticks and in one at 30, and played on a tick or a frame or two into
//  one. The drawn body keeps one clock whatever the room's rate, so each
//  frame stands alike, the clip's last included, and the world's tick
//  moves once a whole tick's 60ths pass.

/** The keeper holding the lowered rifle crouched, `leadFrames` 60ths after
 *  the dressing, and the right hand's item anchor: of the two `dressBody`
 *  hangs under the body, the one nearer the hand once posed. */
async function holdRifleCrouched(tickRate: TickRate, leadFrames: number) {
    const keeper = await dressKeeper({ tickRate });
    const { character, body } = keeper;
    setTraitForTest(character, ItemInHandTrait, {
        right: WeaponId.Rifle,
        left: null,
    });
    body.drawHold(Hand.Right, {
        placement: HoldPlacement.Pose,
        handSockets: readGunSockets(GunFamily.Rifle) ?? undefined,
        sway: readGunSway(GunFamily.Rifle),
    });
    setTraitForTest(character, PoseTrait, {
        isRaised: false,
        isAiming: false,
        aimPitchRadians: 0,
        heldPoseState: (keeperRiflePose.states as readonly string[]).indexOf(
            "crouched",
        ),
    });
    body.step(Math.max(1, leadFrames), 1 / 60);
    const hand = body.vrm.humanoid.getRawBoneNode("rightHand")!;
    const at = hand.getWorldPosition(new Vector3());
    const [rifle] = body.vrm.scene.children
        .filter(
            (child) =>
                child.type === "Group" &&
                !child.matrixAutoUpdate &&
                child.children.length === 0,
        )
        .sort(
            (one, two) =>
                new Vector3()
                    .setFromMatrixPosition(one.matrixWorld)
                    .distanceTo(at) -
                new Vector3()
                    .setFromMatrixPosition(two.matrixWorld)
                    .distanceTo(at),
        );
    return { ...keeper, hand, rifle };
}

/** On each frame of the crouch idle's length, played `leadFrames` 60ths
 *  after the dressing: the right hand, and the rifle's frame with a point
 *  half a metre along it and one a tenth across, so any turn of the rifle
 *  shows. Also the ticks the world moved over the clip. */
async function readCrouchIdle(tickRate: TickRate, leadFrames = 1) {
    const { world, character, body, hand, rifle } = await holdRifleCrouched(
        tickRate,
        leadFrames,
    );
    playClip(requireAuthority(world), character, "crouch-idle", {
        slot: ClipSlot.FullBody,
        fadeSeconds: 0,
    });
    const frames = Math.round(body.clips.get("crouch-idle")!.duration * 60);
    const fromTick = readRoomSeconds(world) * tickRate;
    const reads: Vector3[][] = [];
    for (let frame = 0; frame < frames; frame++) {
        body.step(1, 1 / 60);
        const frameOf = rifle.matrixWorld;
        reads.push([
            hand.getWorldPosition(new Vector3()),
            new Vector3().setFromMatrixPosition(frameOf),
            new Vector3(0, 0, 0.5).applyMatrix4(frameOf),
            new Vector3(0.1, 0, 0).applyMatrix4(frameOf),
        ]);
    }
    const ticks = Math.round(readRoomSeconds(world) * tickRate - fromTick);
    body.undress();
    world.destroy();
    return { reads, frames, ticks };
}

/** The most metres any point of two reads stands apart on one frame,
 *  after each read holds the same count of frames, and some. */
function measureMostApart(one: Vector3[][], two: Vector3[][]) {
    expect(one.length).toBeGreaterThan(0);
    expect(two.length).toBe(one.length);
    return Math.max(
        ...one.flatMap((points, frame) =>
            points.map((point, index) => point.distanceTo(two[frame][index])),
        ),
    );
}

describe("the keeper's drawn clock at the room's rate", () => {
    it("stands each frame of a clip alike at 20 and 30 ticks", async () => {
        const at20 = await readCrouchIdle(20);
        const at30 = await readCrouchIdle(30);
        expect(measureMostApart(at20.reads, at30.reads)).toBeLessThanOrEqual(
            0.001,
        );
        //  One tick a whole tick's 60ths, from a tick's start.
        expect(at20.ticks).toBe(Math.floor((at20.frames + 1) / 3));
        expect(at30.ticks).toBe(Math.floor((at30.frames + 1) / 2));
    }, 120_000);

    it("stands each frame alike played a frame or two into a tick", async () => {
        const onTick = await readCrouchIdle(20, 3);
        for (const leadFrames of [1, 2])
            expect(
                measureMostApart(
                    onTick.reads,
                    (await readCrouchIdle(20, leadFrames)).reads,
                ),
            ).toBeLessThanOrEqual(0.001);
    }, 120_000);

    it("poses nothing on a refused step, and the next steps as a fresh body", async () => {
        const read = async (isRefusedFirst: boolean) => {
            const { world, body, hand } = await holdRifleCrouched(20, 1);
            if (isRefusedFirst) {
                expect(() => body.step(1, Number.NaN)).toThrow(
                    /pass 0 to 60 seconds a frame/,
                );
                expect(() => body.step(Number.POSITIVE_INFINITY)).toThrow(
                    /pass a whole count of 0 or more/,
                );
            }
            body.step(30, 1 / 60);
            const at = hand.getWorldPosition(new Vector3());
            body.undress();
            world.destroy();
            return at;
        };
        const fresh = await read(false);
        expect(Number.isFinite(fresh.length())).toBe(true);
        expect((await read(true)).distanceTo(fresh)).toBeLessThanOrEqual(0.001);
    }, 120_000);
});
