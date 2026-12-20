// @vitest-environment node
import { Vector3 } from "three";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { VRMHumanBoneName } from "@pixiv/three-vrm";
import { ClipSlot } from "@spawnite/engine";
import {
    ItemInHandTrait,
    playClip,
    PoseTrait,
    requireAuthority,
} from "@spawnite/engine/core";
import { addTraitForTest, setTraitForTest } from "@spawnite/engine/testing";
import { dressKeeper } from "../keeperPoses";
import {
    ArmPart,
    Carry,
    measurePassThrough,
    Target,
    type PassThroughRead,
} from "./passThrough";
import { readNoticeableDepth } from "./passThroughBaseline";

//  The keeper's empty hands through his standing idle, posed by the game's
//  own pose stack at the camera's pitch: each hand hangs beside his thigh,
//  level with the hip joints or ahead of them, and each upper arm along
//  his torso's line, and neither hand in his body or his coat by the pass-through
//  measure's line. The camera's default pitch is 8 degrees down, and a
//  player looks further down often, so the reads run at 0, -8 and -20.

const idleSeconds = 7.5;
const frameSeconds = 1 / 60;
/** Frames between reads: 10 a second over the whole loop. */
const readEvery = 6;
const pitches = [0, -8, -20];
/** Metres a hand may sit behind the line through his hip joints, level
 *  with them within a few centimetres, and the degrees an upper arm may
 *  swing behind his torso's line and ahead of it, the idle's own swing of
 *  the arms through the breath and the shift included. Its worst frames
 *  read 8.4 degrees behind, at the shift at -20, and 4.7 ahead,
 *  2026-11-19. */
const handBehindLimit = 0.04;
const armBackLimit = 9;
const armAheadLimit = 8;

interface Read {
    pitch: number;
    seconds: number;
    side: "left" | "right";
    /** Metres the hand stands behind the hip line, negative ahead. */
    handBehind: number;
    /** Degrees the upper arm swings behind his torso's line, from his hip
     *  joints to his neck, in his side plane; negative ahead. */
    armBack: number;
}

let keeper: Awaited<ReturnType<typeof dressKeeper>>;
const reads: Read[] = [];

beforeAll(async () => {
    keeper = await dressKeeper();
    const { world, character, body } = keeper;
    const authority = requireAuthority(world);
    const { humanoid } = body.vrm;
    const at = (name: VRMHumanBoneName) =>
        humanoid.getRawBoneNode(name)!.getWorldPosition(new Vector3());
    if (character.has(ItemInHandTrait))
        setTraitForTest(character, ItemInHandTrait, {
            right: null,
            left: null,
        });
    else
        addTraitForTest(character, ItemInHandTrait, {
            right: null,
            left: null,
        });
    for (const pitch of pitches) {
        setTraitForTest(character, PoseTrait, {
            isRaised: false,
            isAiming: false,
            //  The camera's lock, which the page holds on him, so the aim
            //  leans his chest by the pitch.
            strafe: true,
            aimPitchRadians: (pitch * Math.PI) / 180,
            heldPoseState: 0,
        });
        playClip(authority, character, "idle", {
            slot: ClipSlot.FullBody,
            fadeSeconds: 0,
        });
        //  The pose's pitch reaches the body about 7.5 s after the record
        //  changes, read 2026-11-19: ten seconds to settle on it.
        body.step(600, frameSeconds);
        for (let frame = 0; frame < idleSeconds / frameSeconds; frame++) {
            body.step(1, frameSeconds);
            if (frame % readEvery !== 0) continue;
            //  His front, the world's z as he was spawned facing, turned
            //  the way his toes point: a toe line alone stands bladed.
            const toes = new Vector3()
                .subVectors(at("leftToes"), at("leftFoot"))
                .add(
                    new Vector3().subVectors(at("rightToes"), at("rightFoot")),
                );
            const ahead = new Vector3(0, 0, Math.sign(toes.z));
            const hips = new Vector3()
                .addVectors(at("leftUpperLeg"), at("rightUpperLeg"))
                .multiplyScalar(0.5);
            //  His torso's tip forward of upright, so an arm is read against
            //  the body it hangs from rather than the world: the chest
            //  leans into a look down.
            const torso = new Vector3().subVectors(at("neck"), hips);
            const torsoPitch =
                (Math.atan2(torso.dot(ahead), torso.y) * 180) / Math.PI;
            for (const side of ["left", "right"] as const) {
                const shoulder = at(`${side}UpperArm`);
                const elbow = at(`${side}LowerArm`);
                const hand = at(`${side}Hand`);
                const arm = new Vector3().subVectors(elbow, shoulder);
                reads.push({
                    pitch,
                    seconds: frame * frameSeconds,
                    side,
                    handBehind: -new Vector3()
                        .subVectors(hand, hips)
                        .dot(ahead),
                    armBack:
                        (Math.atan2(-arm.dot(ahead), -arm.y) * 180) / Math.PI -
                        torsoPitch,
                });
            }
        }
    }
}, 600_000);

afterAll(() => {
    keeper?.body.undress();
    keeper?.world.destroy();
});

/** Each hand's depth in his body and coat through the idle at each pitch,
 *  read after the revolver is put away: the measure holds the revolver
 *  through its idle at every pitch first, then empty hands. */
let handReads: PassThroughRead[] = [];

beforeAll(async () => {
    handReads = (
        await measurePassThrough({
            cases: pitches.map((pitchDegrees) => ({
                clip: "idle",
                state: "lowered" as const,
                pitchDegrees,
            })),
            carries: [Carry.Revolver, Carry.Empty],
            frameSeconds: 1 / 10,
        })
    ).filter(
        (read) =>
            read.carry === Carry.Empty &&
            read.part === ArmPart.Hand &&
            read.target === Target.Body,
    );
}, 900_000);

/** The worst read of `pick` at `pitch`, with its frame. */
function worst(pitch: number, pick: (read: Read) => number) {
    return reads
        .filter((read) => read.pitch === pitch)
        .reduce((most, read) => (pick(read) > pick(most) ? read : most));
}

describe("the keeper's empty hands through his standing idle", () => {
    for (const pitch of pitches) {
        it(`hangs each hand beside his thigh, never behind his hips, at a pitch of ${pitch} degrees`, () => {
            const deepest = worst(pitch, (read) => read.handBehind);
            expect(
                deepest.handBehind,
                `${deepest.side} hand at ${deepest.seconds.toFixed(2)} s`,
            ).toBeLessThan(handBehindLimit);
        });

        it(`keeps each hand out of his body and coat at a pitch of ${pitch} degrees, after the revolver is put away`, () => {
            const at = handReads.filter((read) => read.pitchDegrees === pitch);
            expect(new Set(at.map((read) => read.side))).toEqual(
                new Set(["left", "right"]),
            );
            for (const read of at)
                expect(
                    read.depth,
                    `${read.side} hand at ${read.seconds.toFixed(2)} s`,
                ).toBeLessThan(readNoticeableDepth(read));
        });

        it(`hangs each upper arm along his torso at a pitch of ${pitch} degrees`, () => {
            const back = worst(pitch, (read) => read.armBack);
            expect(
                back.armBack,
                `${back.side} arm at ${back.seconds.toFixed(2)} s`,
            ).toBeLessThan(armBackLimit);
            const ahead = worst(pitch, (read) => -read.armBack);
            expect(
                -ahead.armBack,
                `${ahead.side} arm at ${ahead.seconds.toFixed(2)} s`,
            ).toBeLessThan(armAheadLimit);
        });
    }
});
