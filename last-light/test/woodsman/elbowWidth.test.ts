// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Vector3, type SkinnedMesh } from "three";
import { ClipSlot, Hand } from "@spawnite/engine";
import {
    ItemInHandTrait,
    playClip,
    requireAuthority,
    stopClip,
} from "@spawnite/engine/core";
import { addTraitForTest, setTraitForTest } from "@spawnite/engine/testing";
import { dressKeeper, requireKeeperBodyMesh } from "../keeperPoses";
import {
    chopChainSeconds,
    chopClip,
    chopClipSeconds,
    chopLastClip,
    chopSeconds,
    pickClip,
    pickLastClip,
} from "../../src/gathering/kinds";
import { Tool } from "../../src/gathering/tool";
import { keeperToolItemHolds } from "../../src/woodsman/toolPose";

//  How wide the keeper's right elbow reads through his strokes: the least
//  width across the forearm's line of a band of his skin round the elbow
//  joint, posed by the game's own pose stack with the hatchet in hand,
//  against the same band in his carry. A forearm turned far about its own
//  line, or an elbow bent deep, draws the skin between the upper arm and
//  the forearm in to a waist. The forearm's twist nodes spread the turn
//  (`scripts/woodsman/twist.ts`) and the elbow's half-bend node takes half
//  the bend (`scripts/woodsman/halfBend.ts`): the bite's 103 degrees reads
//  0.65 of the carry's width with the half-bend and 0.41 without it.

/** Half the band's length along the forearm, and how far from its line a
 *  vertex may stand, in metres. */
const bandHalf = 0.01;
const bandRadius = 0.1;
/** Poses read a second. */
const rate = 30;

type Keeper = Awaited<ReturnType<typeof dressKeeper>>;

let keeper: Keeper;
let mesh: SkinnedMesh;
let band: number[];

beforeAll(async () => {
    keeper = await dressKeeper();
    mesh = requireKeeperBodyMesh(keeper.body.vrm.scene);
    //  The joints and the skin at rest, in the world: the forearm's own
    //  bone weighs no vertex since its twist nodes took its weight, so the
    //  skeleton no longer lists it.
    keeper.body.vrm.scene.updateMatrixWorld(true);
    const bindOf = (name: string) => {
        const node = keeper.body.vrm.scene.getObjectByName(name);
        if (!node) throw new Error(`The keeper has no node named ${name}.`);
        return node.getWorldPosition(new Vector3());
    };
    const elbow = bindOf("RightForeArm");
    const line = bindOf("RightHand").sub(elbow).normalize();
    const at = new Vector3();
    band = [];
    const position = mesh.geometry.attributes.position;
    for (let vertex = 0; vertex < position.count; vertex++) {
        mesh.getVertexPosition(vertex, at)
            .applyMatrix4(mesh.matrixWorld)
            .sub(elbow);
        const along = at.dot(line);
        const out = at.addScaledVector(line, -along).length();
        if (Math.abs(along) < bandHalf && out < bandRadius) band.push(vertex);
    }
    hold(Tool.Axe);
}, 180_000);

/** `tool` in his right hand, as its carry holds it. */
function hold(tool: Tool.Axe | Tool.Pick) {
    const value = { right: tool, left: null };
    if (keeper.character.has(ItemInHandTrait))
        setTraitForTest(keeper.character, ItemInHandTrait, value);
    else addTraitForTest(keeper.character, ItemInHandTrait, value);
    keeper.body.drawHold(Hand.Right, keeperToolItemHolds[tool]);
    keeper.body.step(60, 1 / rate);
}

afterAll(() => {
    keeper.body.undress();
    keeper.world.destroy();
});

const humanoid = () => keeper.body.vrm.humanoid;

/** The band's least width across the forearm's line as posed now, in
 *  metres: the narrowest of its widths at each degree round the line. */
function readElbowWidth() {
    mesh.updateMatrixWorld(true);
    const elbow = humanoid()
        .getRawBoneNode("rightLowerArm")!
        .getWorldPosition(new Vector3());
    const line = humanoid()
        .getRawBoneNode("rightHand")!
        .getWorldPosition(new Vector3())
        .sub(elbow)
        .normalize();
    const across = new Vector3(0, 1, 0).cross(line);
    if (across.length() < 0.1) across.set(1, 0, 0).cross(line);
    across.normalize();
    const other = line.clone().cross(across);
    const at = new Vector3();
    const points = band.map((vertex) => {
        mesh.getVertexPosition(vertex, at).applyMatrix4(mesh.matrixWorld);
        return [at.dot(across), at.dot(other)] as const;
    });
    let least = Infinity;
    for (let degree = 0; degree < 180; degree++) {
        const cos = Math.cos((degree * Math.PI) / 180);
        const sin = Math.sin((degree * Math.PI) / 180);
        let low = Infinity;
        let high = -Infinity;
        for (const [x, y] of points) {
            const along = x * cos + y * sin;
            low = Math.min(low, along);
            high = Math.max(high, along);
        }
        least = Math.min(least, high - low);
    }
    return least;
}

/** The band's least width at each frame of `clip` on his upper body, from
 *  its first pose to its pose at `until` seconds, each with its second. */
function readStroke(clip: string, until: number) {
    if (!keeper.body.clips.get(clip))
        throw new Error(`The keeper loads no clip "${clip}".`);
    const authority = requireAuthority(keeper.world);
    playClip(authority, keeper.character, clip, {
        slot: ClipSlot.UpperBody,
        fadeSeconds: 0,
        hold: true,
    });
    const frames: { seconds: number; width: number }[] = [];
    //  A step draws the clip's time before it, so the first draws 0 and
    //  the last a time at or past `until`.
    for (let frame = 0; frame <= Math.ceil(until * rate); frame++) {
        keeper.body.step(1, 1 / rate);
        frames.push({ seconds: frame / rate, width: readElbowWidth() });
    }
    stopClip(authority, keeper.character, { slot: ClipSlot.UpperBody });
    keeper.body.step(30, 1 / rate);
    return frames;
}

describe("the keeper's right elbow through his hatchet's strokes", () => {
    let carried: number;
    beforeAll(() => {
        carried = readElbowWidth();
    });

    it("picks a band round his whole elbow", () => {
        expect(band.length).toBeGreaterThan(20);
        //  12 to 15 cm across in the carry.
        expect(carried).toBeGreaterThan(0.12);
    });

    //  A stroke another swing may follow plays to the end of its hold, a
    //  last stroke through its file. The narrowest frame is the bite's, at
    //  0.65.
    for (const { clip, until } of [
        { clip: chopClip, until: chopSeconds + chopChainSeconds },
        { clip: chopLastClip, until: chopClipSeconds },
    ])
        it(`keeps ${clip}'s elbow at 0.6 of its carried width or more`, () => {
            const frames = readStroke(clip, until);
            const share = (width: number) => width / carried;
            const lines = frames
                .map(
                    ({ seconds, width }) =>
                        `${seconds.toFixed(3)} ${(width * 100).toFixed(1)} cm ${share(width).toFixed(2)}`,
                )
                .join("\n");
            for (const { seconds, width } of frames)
                expect(
                    share(width),
                    `${clip} at ${seconds.toFixed(3)} s\n${lines}`,
                ).toBeGreaterThanOrEqual(0.6);
        });
});

describe("the keeper's right elbow through his pick's strokes", () => {
    let carried: number;
    beforeAll(() => {
        hold(Tool.Pick);
        carried = readElbowWidth();
    });
    afterAll(() => hold(Tool.Axe));

    //  The narrowest frame is the raise's top, at 0.92: the forearm's
    //  twist nodes take the roll that turns the haft along his facing.
    for (const { clip, until } of [
        { clip: pickClip, until: chopSeconds + chopChainSeconds },
        { clip: pickLastClip, until: chopClipSeconds },
    ])
        it(`keeps ${clip}'s elbow at 0.6 of its carried width or more`, () => {
            const frames = readStroke(clip, until);
            for (const { seconds, width } of frames)
                expect(
                    width / carried,
                    `${clip} at ${seconds.toFixed(3)} s`,
                ).toBeGreaterThanOrEqual(0.6);
        });
});
