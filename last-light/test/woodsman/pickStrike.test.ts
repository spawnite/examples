// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Matrix4, Vector3 } from "three";
import { ClipSlot, Hand, readCurrentClip } from "@spawnite/engine";
import {
    ItemInHandTrait,
    playClip,
    requireAuthority,
    stopClip,
} from "@spawnite/engine/core";
import { setTraitForTest } from "@spawnite/engine/testing";
import { pickBite } from "../../src/gathering/bite";
import {
    chopStrikeSeconds,
    pickClip,
    pickLastClip,
} from "../../src/gathering/kinds";
import { maxStrikeLeanRadians } from "../../src/gathering/stoneFace";
import { Tool } from "../../src/gathering/tool";
import pickHold from "../../src/woodsman/pickHold.json";
import { keeperToolItemHolds } from "../../src/woodsman/toolPose";
import { dressKeeper } from "../keeperPoses";
import { readToolFrame } from "./heldAxe";
import { Carry, measurePassThrough, Target } from "./passThrough";
import { findMissingReads, readNoticeableDepth } from "./passThroughBaseline";

//  Where each pick stroke puts the pick, drawn by the game's own pose stack
//  and hold, read from above. The page turns him so `pickBite` meets the
//  stone's face, so a point off it strikes the air. A one-handed pick
//  driven down from over the head meets the stone straight ahead of the
//  body: its haft and its point come down in the upright plane along the
//  way he faces, where a haft standing out of his fist to one side reads
//  as a sideways hack.

const rate = 60;
/** The point lands on the bite here, and holds in the stone past the
 *  strike mark. */
const biteSeconds = 0.5;
/** The raise's top, where the downswing starts: the clip's key at 11
 *  thirtieths of a second. */
const topSeconds = 11 / 30 - 0.001;
/** Degrees from his facing within which the haft and the point's way
 *  read as straight ahead, seen from above. */
const straightDegrees = 10;
/** Keys a second in the pick's clips. */
const keyRate = 30;
/** Metres a step of the point between keys must cover across the ground
 *  for its way to be read: 1.5 m a second. */
const minStep = 0.05;
const bite = new Vector3(pickBite.right, pickBite.up, pickBite.ahead);

let keeper: Awaited<ReturnType<typeof dressKeeper>>;

beforeAll(async () => {
    keeper = await dressKeeper();
    setTraitForTest(keeper.character, ItemInHandTrait, {
        right: Tool.Pick,
        left: null,
    });
    keeper.body.drawHold(Hand.Right, keeperToolItemHolds[Tool.Pick]);
    keeper.body.step(60, 1 / rate);
}, 180_000);

afterAll(() => {
    keeper.body.undress();
    keeper.world.destroy();
});

interface Drawn {
    seconds: number;
    /** The point, metres from his feet to his right, up and ahead. */
    point: Vector3;
    /** The haft's way from the grip to the head, in the same axes. */
    haft: Vector3;
}

const frame = new Matrix4();
/** A world point in his axes: he faces -z with +x to his right. */
const toBody = (v: Vector3) => v.set(v.x, v.y, -v.z);

function readPick(): Omit<Drawn, "seconds"> {
    readToolFrame(keeper.character, Tool.Pick, frame);
    const point = toBody(
        new Vector3().fromArray(pickHold.point).applyMatrix4(frame),
    );
    const butt = new Vector3().applyMatrix4(frame);
    const head = new Vector3(0, 1, 0).applyMatrix4(frame);
    return { point, haft: toBody(head.sub(butt)) };
}

/** Each drawn frame of `clip` on his whole body as he stands, to
 *  `seconds` into it. */
function readStroke(clip: string, seconds: number) {
    const { world, character, body } = keeper;
    const authority = requireAuthority(world);
    for (const slot of [ClipSlot.FullBody, ClipSlot.UpperBody])
        playClip(authority, character, clip, { fadeSeconds: 0, slot });
    const frames: Drawn[] = [];
    for (;;) {
        body.step(1, 1 / rate);
        const drawn = readCurrentClip(character, { slot: ClipSlot.UpperBody });
        if (drawn?.clip !== clip || drawn.timeSeconds > seconds) break;
        frames.push({ seconds: drawn.timeSeconds, ...readPick() });
    }
    for (const slot of [ClipSlot.FullBody, ClipSlot.UpperBody])
        stopClip(authority, character, { slot });
    body.step(60, 1 / rate);
    return frames;
}

/** Degrees a way stands to his right of his facing, seen from above. */
const yawRight = (v: Vector3) => (Math.atan2(v.x, v.z) * 180) / Math.PI;
/** Degrees a way across the ground stands off the line of his facing,
 *  forward or back. */
const alongFacing = (v: Vector3) =>
    (Math.atan2(Math.abs(v.x), Math.abs(v.z)) * 180) / Math.PI;
/** Degrees a way stands out of the upright plane along his facing. */
const outOfLine = (v: Vector3) =>
    (Math.asin(Math.min(1, Math.abs(v.x) / v.length())) * 180) / Math.PI;

describe("the pick through his strokes, seen from above", () => {
    const strokes = [pickClip, pickLastClip];
    const framesOf = new Map<string, Drawn[]>();
    beforeAll(() => {
        for (const clip of strokes)
            framesOf.set(clip, readStroke(clip, chopStrikeSeconds + 0.05));
    });
    const lines = (frames: Drawn[]) =>
        frames
            .map(
                ({ seconds, haft, point }) =>
                    `${seconds.toFixed(3)} haft ${yawRight(haft).toFixed(1)} out ${outOfLine(haft).toFixed(1)} point ${point
                        .toArray()
                        .map((v) => v.toFixed(2))
                        .join(",")}`,
            )
            .join("\n");

    it.each(strokes)("lands %s's point on the bite at the strike", (clip) => {
        const bitten = framesOf
            .get(clip)!
            .filter(
                ({ seconds }) =>
                    seconds > biteSeconds - 0.001 &&
                    seconds <= chopStrikeSeconds,
            );
        expect(bitten.length).toBeGreaterThan(1);
        for (const { seconds, point } of bitten)
            expect(point.distanceTo(bite), `${seconds} s`).toBeLessThan(0.02);
    });

    it.each(strokes)(
        "strikes with %s's haft straight ahead of him through the strike mark",
        (clip) => {
            const frames = framesOf
                .get(clip)!
                .filter(({ seconds }) => seconds >= topSeconds);
            const struck = frames.filter(
                ({ seconds }) =>
                    seconds > biteSeconds - 0.001 &&
                    seconds < chopStrikeSeconds + 1 / rate,
            );
            expect(struck.length).toBeGreaterThan(2);
            for (const { seconds, haft } of struck)
                expect(
                    Math.abs(yawRight(haft)),
                    `${seconds} s\n${lines(frames)}`,
                ).toBeLessThan(straightDegrees);
        },
    );

    it.each(strokes)(
        "brings %s's haft and point down along his facing",
        (clip) => {
            const frames = framesOf
                .get(clip)!
                .filter(
                    ({ seconds }) =>
                        seconds >= topSeconds && seconds < biteSeconds + 0.001,
                );
            expect(frames.length).toBeGreaterThan(6);
            const why = lines(frames);
            for (const { seconds, haft } of frames)
                expect(outOfLine(haft), `${seconds} s\n${why}`).toBeLessThan(
                    straightDegrees,
                );
            //  Each step of the point between the clip's keys, seen from
            //  above, forward or back along his facing as it arcs down onto
            //  the stone. Between two keys the engine turns each bone on its
            //  own, which bows the drawn point up to 9 cm to the side at the
            //  downswing's pace, on the base's stroke as on this one. A step
            //  that barely moves across the ground has no way to read.
            const keys = frames.filter(
                ({ seconds }) =>
                    Math.abs(
                        seconds * keyRate - Math.round(seconds * keyRate),
                    ) < 0.01,
            );
            expect(keys.length).toBeGreaterThan(4);
            for (const [index, { seconds, point }] of keys.entries()) {
                if (index === 0) continue;
                const step = point
                    .clone()
                    .sub(keys[index - 1].point)
                    .setY(0);
                if (step.length() < minStep) continue;
                expect(alongFacing(step), `${seconds} s\n${why}`).toBeLessThan(
                    straightDegrees,
                );
            }
        },
    );
});

it("keeps the free arm clear of the coat, pack and lantern even on a low stone", async () => {
    const cases = [pickClip, pickLastClip].map((clip) => ({
        clip,
        state: "lowered" as const,
        //  The free arm returns to the original keys by 1.5 s.
        strokeSeconds: 1.5,
    }));
    //  The whole clip drives the free arm. The held pick poses only his right.
    const carries = [Carry.Empty];
    const reads = await measurePassThrough({
        cases,
        carries,
        leanRadians: [0, maxStrikeLeanRadians / 2, maxStrikeLeanRadians],
        frameSeconds: 1 / 30,
    });
    expect(findMissingReads(reads, cases, carries)).toEqual([]);
    expect(
        reads.filter(
            (read) =>
                read.side === "left" &&
                (read.target === Target.Body
                    ? read.depth >= readNoticeableDepth(read)
                    : (read.target === Target.Lantern ||
                          read.target === Target.Pack) &&
                      read.depth > 0),
        ),
    ).toEqual([]);
}, 180_000);
