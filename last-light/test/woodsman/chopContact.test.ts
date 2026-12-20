// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Quaternion, QuaternionLinearInterpolant, Vector3 } from "three";
import { ClipSlot, Hand, readCurrentClip } from "@spawnite/engine";
import {
    ItemInHandTrait,
    playClip,
    requireAuthority,
    stopClip,
    type PlayClipOptions,
} from "@spawnite/engine/core";
import { setTraitForTest } from "@spawnite/engine/testing";
import { chopBite } from "../../src/gathering/bite";
import {
    chopChainSeconds,
    chopClip,
    chopClipSeconds,
    chopLastClip,
    chopSeconds,
    chopStrikeSeconds,
    strokeFadeSeconds,
} from "../../src/gathering/kinds";
import { Tool } from "../../src/gathering/tool";
import axeHold from "../../src/woodsman/axeHold.json";
import { keeperToolItemHolds, toolClips } from "../../src/woodsman/toolPose";
import { dressKeeper } from "../keeperPoses";
import { readAxeFrame } from "./heldAxe";

//  Where each shipped chop puts the hatchet's edge, drawn by the game's own
//  pose stack and hold. The page turns him so `chopBite` meets the bark
//  (`chopWarp.ts`), so a clip or a hold that moves the edge off it cuts
//  the air or the wood's inside, whatever its strike mark says. After the
//  hit the edge leaves the cut in one move: a chop that bounces out and
//  back, or drifts on after it lands, reads as two.

const rate = 60;
/** The edge lands on the bite here, and holds in the wood past the strike
 *  mark. */
const biteSeconds = 0.5;
/** Where the gather's play of the plain stroke ends. */
const chopFileEnd = chopSeconds + chopChainSeconds;
/** Where the gather's play of the last stroke starts its fade out. */
const chopLastFadeStart = chopClipSeconds - strokeFadeSeconds;
/** Seconds a page may draw past the strike before the room's swap to the
 *  last stroke reaches it: a link's round trip. */
const swapTripSeconds = 0.12;
const bite = new Vector3(chopBite.right, chopBite.up, chopBite.ahead);

let keeper: Awaited<ReturnType<typeof dressKeeper>>;

beforeAll(async () => {
    keeper = await dressKeeper();
    setTraitForTest(keeper.character, ItemInHandTrait, {
        right: Tool.Axe,
        left: null,
    });
    keeper.body.drawHold(Hand.Right, keeperToolItemHolds[Tool.Axe]);
    keeper.body.step(60, 1 / rate);
}, 180_000);

afterAll(() => {
    keeper.body.undress();
    keeper.world.destroy();
});

/** Plays `clip` as a standing press does, on his upper body and whole
 *  body. */
function play(
    clip: string,
    options: Pick<PlayClipOptions, "end" | "fadeSeconds">,
) {
    const { world, character } = keeper;
    for (const slot of [ClipSlot.FullBody, ClipSlot.UpperBody])
        playClip(requireAuthority(world), character, clip, {
            ...options,
            slot,
        });
}

/** The hatchet's edge as drawn now: metres from his feet to his right, up
 *  and ahead. */
function readEdge() {
    const edge = new Vector3()
        .fromArray(axeHold.edge)
        .applyMatrix4(readAxeFrame(keeper.character));
    return edge.set(edge.x, edge.y, -edge.z);
}

/** The edge at each drawn frame of the next `seconds`. */
function readNextEdges(seconds: number) {
    return Array.from({ length: Math.round(seconds * rate) }, () => {
        keeper.body.step(1, 1 / rate);
        return readEdge();
    });
}

/** The edge at each drawn frame of `clip` on his whole body as he stands,
 *  with the clip's second the frame drew. */
function readEdges(clip: string, seconds: number) {
    const { world, character, body } = keeper;
    const authority = requireAuthority(world);
    play(clip, { fadeSeconds: 0 });
    const edges: { seconds: number; edge: Vector3 }[] = [];
    for (;;) {
        body.step(1, 1 / rate);
        const drawn = readCurrentClip(character, { slot: ClipSlot.UpperBody });
        if (drawn?.clip !== clip || drawn.timeSeconds > seconds) break;
        edges.push({ seconds: drawn.timeSeconds, edge: readEdge() });
    }
    for (const slot of [ClipSlot.FullBody, ClipSlot.UpperBody])
        stopClip(authority, character, { slot });
    body.step(60, 1 / rate);
    return edges;
}

describe("the hatchet's edge through his chops", () => {
    //  `settled` is the edge's fastest pace in metres a second once it has
    //  landed. The felling stroke's arm ends on a carry that holds the edge
    //  out to his right, and its settle moves the edge at 0.39 at the most,
    //  at 1.42 s, where it moved 0.25 on the carry by his hip.
    const strokes = [
        {
            clip: chopClip,
            landed: chopSeconds,
            until: chopFileEnd,
            settled: 0.3,
        },
        {
            clip: chopLastClip,
            landed: 1.4,
            until: chopLastFadeStart,
            settled: 0.45,
        },
    ];
    const edgesOf = new Map<string, ReturnType<typeof readEdges>>();
    beforeAll(() => {
        for (const { clip, until } of strokes)
            edgesOf.set(clip, readEdges(clip, until));
    });

    it.each(strokes)("lands $clip on the bite at the strike", ({ clip }) => {
        const bitten = edgesOf
            .get(clip)!
            .filter(
                ({ seconds }) =>
                    seconds > biteSeconds - 0.001 &&
                    seconds < chopStrikeSeconds + 1 / rate,
            );
        expect(bitten.length).toBeGreaterThan(1);
        //  Both read 1.5 cm.
        for (const { seconds, edge } of bitten)
            expect(edge.distanceTo(bite), `${seconds} s`).toBeLessThan(0.02);
    });

    it.each(strokes)("pulls $clip clear as the trunk recoils", ({ clip }) => {
        const edges = edgesOf.get(clip)!;
        //  Two keys after the hold the edge should already have come
        //  back from the bark, even on the slower felling recovery.
        const at = (time: number) =>
            edges.find(({ seconds }) => Math.abs(seconds - time) < 0.001)!.edge;
        expect(at(biteSeconds).z - at(0.6).z).toBeGreaterThan(0.04);
    });

    it.each(strokes)(
        "takes $clip's edge out of the cut once and leaves it there",
        ({ clip, landed, settled }) => {
            const edges = edgesOf.get(clip)!;
            let farthest = 0;
            for (const [index, { seconds, edge }] of edges.entries()) {
                if (seconds < chopStrikeSeconds) continue;
                if (seconds <= landed) {
                    const away = edge.distanceTo(bite);
                    expect(away, `${seconds} s`).toBeGreaterThan(
                        farthest - 0.01,
                    );
                    farthest = Math.max(farthest, away);
                    continue;
                }
                //  Past the landing the arm is still slowing into the carry
                //  and his weight shifts as he watches the tree go over.
                const pace = edge.distanceTo(edges[index - 1].edge) * rate;
                expect(pace, `${seconds} s`).toBeLessThan(settled);
            }
            expect(farthest).toBeGreaterThan(0.8);
        },
    );

    it("keeps the two strokes together where the strike swaps one for the other", () => {
        const plain = edgesOf.get(chopClip)!;
        const last = edgesOf.get(chopLastClip)!;
        for (const [index, { seconds, edge }] of plain.entries()) {
            if (seconds > chopStrikeSeconds + swapTripSeconds) break;
            //  They read 6 cm apart at the trip's end.
            expect(
                edge.distanceTo(last[index].edge),
                `${seconds} s`,
            ).toBeLessThan(seconds <= chopStrikeSeconds ? 0.01 : 0.1);
        }
    });

    it.each([
        { clip: chopClip, end: chopFileEnd },
        { clip: chopLastClip, end: chopClipSeconds },
    ])("fades $clip into the carry clear of the bark", ({ clip, end }) => {
        const carry = readEdge();
        play(clip, { end, fadeSeconds: strokeFadeSeconds });
        keeper.body.step(
            Math.round((end - strokeFadeSeconds) * rate),
            1 / rate,
        );
        const edges = readNextEdges(strokeFadeSeconds + 0.5);
        //  The fade's path bows 7 to 12 cm toward the bark between the two
        //  poses, on any clip: a full body's play lets the bare idle arm
        //  through as it fades over a held pose. They read 69 and
        //  74 cm at the nearest, and the carry 81.
        for (const edge of edges)
            expect(edge.distanceTo(bite)).toBeGreaterThan(0.65);
        //  Then the carry alone: no slot plays, and the edge stands still but
        //  for his breath, 8 cm over his idle, where it stood before the
        //  press.
        const carried = edges.slice(
            Math.round((strokeFadeSeconds + 0.05) * rate),
        );
        for (const [index, edge] of carried.entries())
            if (index > 0)
                expect(edge.distanceTo(carried[index - 1]) * rate).toBeLessThan(
                    0.2,
                );
        for (const slot of [ClipSlot.FullBody, ClipSlot.UpperBody])
            expect(readCurrentClip(keeper.character, { slot })).toBeUndefined();
        expect(edges.at(-1)!.distanceTo(carry)).toBeLessThan(0.1);
    });

    it("holds the felling stroke's arm on the carry from 2.1 s to its end", () => {
        //  The arm lands on the carry in the recovery's one move, and the
        //  fade then hands it to the held pose where it already stands. An
        //  arm off the carry at the end leaves the fade to turn it the rest
        //  of the way, and a kick between leaves a second move after the
        //  hit.
        const readArm = (clip: string) =>
            keeper.body.clips
                .get(clip)!
                .tracks.filter(({ name }) =>
                    /Right(Shoulder|Arm|ForeArm|Hand)\.quaternion$/.test(name),
                );
        const carry = readArm(toolClips[Tool.Axe].carry);
        expect(carry).toHaveLength(4);
        const stroke = keeper.body.clips.get(chopLastClip)!;
        const tracks = new Map(
            readArm(chopLastClip).map((track) => [track.name, track]),
        );
        const turn = new Quaternion();
        const held = new Quaternion();
        for (const { name, values } of carry) {
            const track = tracks.get(name);
            expect(track, name).toBeDefined();
            held.fromArray(values, 0);
            //  The arm as the clip draws it at 2.1 s, at its end, and at
            //  each key between.
            const drawn = new QuaternionLinearInterpolant(
                track!.times,
                track!.values,
                4,
                new Float32Array(4),
            );
            const moments = [
                2.1,
                ...Array.from(track!.times).filter((at) => at > 2.1),
                stroke.duration,
            ];
            for (const seconds of moments) {
                turn.fromArray(drawn.evaluate(seconds)).normalize();
                expect(
                    turn.angleTo(held),
                    `${name} at ${seconds.toFixed(3)} s`,
                ).toBeLessThan(0.01);
            }
        }
    });

    it("swings once from a press chained on the last swing's end", () => {
        const options = { end: chopFileEnd, fadeSeconds: strokeFadeSeconds };
        play(chopClip, options);
        keeper.body.step(Math.round(chopSeconds * rate), 1 / rate);
        const held = readEdge();
        play(chopClip, options);
        const edges = readNextEdges(biteSeconds + 1 / rate);
        expect(edges[0].distanceTo(held)).toBeLessThan(0.01);
        //  Up to the top, then down to the bite, with no turn between.
        const away = edges.map((edge) => edge.distanceTo(bite));
        const top = away.indexOf(Math.max(...away));
        for (let index = 1; index < away.length; index++)
            expect(
                (away[index] - away[index - 1]) * (index <= top ? 1 : -1),
                `frame ${index}`,
            ).toBeGreaterThan(-0.005);
        expect(away.at(-1)).toBeLessThan(0.02);
    });
});
