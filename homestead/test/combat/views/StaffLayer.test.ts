import { holdTestTempo } from "../tempo";
import { describe, expect, it } from "vitest";
import {
    readCadencedSheet,
    requireAppearanceSheet,
} from "../../../src/kits/diorama-village/appearance";
import { CharacterPreset } from "../../../src/combat/kits/diorama-village/characters";
import {
    readLayerMark,
    readLayerSheet,
} from "../../../src/combat/kits/diorama-village";
import { footstepMark } from "../../../src/combat/kits/diorama-village/strides";
import { staffCarryClips, staffLayer } from "../../../src/combat/views/Staff";

holdTestTempo();

const body = requireAppearanceSheet({
    kind: CharacterPreset.Adventurer,
    seed: 7,
});

describe("readLayerSheet", () => {
    const layer = readLayerSheet(body, staffLayer);

    it("plays the body's own clips, the run's stride and the idle's pace with them", () => {
        expect(Object.keys(layer.clips)).toEqual(Object.keys(body.clips));
        for (const [name, clip] of Object.entries(body.clips)) {
            const drawn = layer.clips[name as keyof typeof layer.clips];
            expect(drawn.strideSpeed, name).toBe(clip.strideSpeed);
            expect(drawn.loop, name).toBe(clip.loop);
            expect(drawn.lengthSeconds, name).toBe(clip.lengthSeconds);
            expect(
                drawn.frames.map(({ frame, startSeconds }) => [
                    frame,
                    startSeconds,
                ]),
                name,
            ).toEqual(
                clip.frames.map(({ frame, startSeconds }) => [
                    frame,
                    startSeconds,
                ]),
            );
        }
    });

    //  The body raises each footstep and strike: a layer that raised them
    //  again would count each one twice on the same character. Playback
    //  picks a gait's phase and a one-shot's row by a sheet's marks, so
    //  the layer keeps every mark where the body has it, under another name.
    it("raises none of the body's marks, each renamed on the frame the body carries it", () => {
        const marks = (clips: typeof body.clips) =>
            Object.values(clips).flatMap(({ frames }) =>
                frames.map(({ marks }) => marks),
            );
        expect(marks(body.clips).flat()).toContain(footstepMark);
        expect(marks(layer.clips)).toEqual(
            marks(body.clips).map((frame) => frame.map(readLayerMark)),
        );
        expect(marks(layer.clips).flat()).not.toContain(footstepMark);
    });

    it("gives every frame a clip plays the body's cell, so the staff stays in the fist", () => {
        for (const [name, clip] of Object.entries(body.clips))
            for (const { frame } of clip.frames) {
                const drawn = layer.frames[frame];
                const under = body.frames[frame];
                expect(
                    [drawn?.sourceWidth, drawn?.sourceHeight],
                    `${name} frame ${frame}`,
                ).toEqual([under.sourceWidth, under.sourceHeight]);
            }
    });

    const ways = ["down", "left", "right", "up"] as const;
    const readClip = (name: string) =>
        body.clips[name as keyof typeof body.clips];

    //  The body holds the staff in rows drawn holding it, so its hand
    //  closes round the shaft: the bare idle's open hand never grips it.
    it("plays the body's staff rows, not the bare ones, while the staff is held", () => {
        for (const way of ways)
            for (const move of ["idle", "walk", "run"] as const) {
                const clip = staffCarryClips[move];
                const held = readClip(`${clip}-${way}`);
                expect(held, `${clip}-${way}`).toBeDefined();
                expect(held.loop, `${clip}-${way}`).toBe(
                    readClip(`${move}-${way}`).loop,
                );
                const bare = new Set(
                    readClip(`${move}-${way}`).frames.map(({ frame }) => frame),
                );
                expect(
                    held.frames.some(({ frame }) => bare.has(frame)),
                    `${clip}-${way}`,
                ).toBe(false);
            }
    });

    //  The staff run is drawn with a longer stride than the bare run, so
    //  at the same ground speed it plays fewer cycles a second. It keeps
    //  the run's footsteps and cadence.
    it("plays the staff run at its own longer stride, the bare run's footsteps and cadence", () => {
        const held = (way: string) => `${staffCarryClips.run}-${way}`;
        const readMarks = (name: string) =>
            readClip(name).frames.map(({ marks }) => marks);
        for (const way of ways) {
            const bare = readClip(`run-${way}`);
            expect(readClip(held(way)).strideSpeed, way).toBeGreaterThan(
                bare.strideSpeed ?? Infinity,
            );
            expect(readMarks(held(way)), way).toEqual(readMarks(`run-${way}`));
        }
        let cadence = 1;
        //  A copy, since the game's own cadence keys the body's sheet.
        const cadenced = readCadencedSheet({ ...body }, () => cadence);
        const readStride = () =>
            cadenced.clips[held("right") as keyof typeof cadenced.clips]
                ?.strideSpeed ?? 0;
        const paced = readStride();
        cadence = 2;
        expect(paced).toBeGreaterThan(0);
        expect(readStride()).toBe(paced / 2);
        //  A layer over the cadenced body keeps the stride live.
        const layered = readLayerSheet(cadenced, staffLayer);
        const readLayerStride = () =>
            layered.clips[held("right") as keyof typeof layered.clips]
                ?.strideSpeed ?? 0;
        expect(readLayerStride()).toBe(paced / 2);
        cadence = 1;
        expect(readLayerStride()).toBe(paced);
    });

    it("draws the staff in every frame of the staff's idle and run", () => {
        for (const way of ways)
            for (const clip of new Set(Object.values(staffCarryClips)))
                for (const { frame } of readClip(`${clip}-${way}`).frames)
                    expect(
                        layer.frames[frame].width,
                        `${clip}-${way}`,
                    ).toBeGreaterThan(1);
    });
});
