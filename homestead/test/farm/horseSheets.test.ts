// @vitest-environment node
import { expect, it, vi } from "vitest";
import {
    mountHorse,
    mountHorseCaptain,
    mountHorseFarmer,
    mountHorseScarecrow,
    mountHorseScarecrowMillpond,
} from "@spawnite/assets/sprites";
import type { SpriteClip } from "@spawnite/engine/2d";
import { walkCycleSeconds } from "../../src/kits/diorama-village/painters/figure";
import {
    hoofbeatMark,
    horseStride,
    requireRiddenSheet,
    requireRiderlessSheet,
    type RiderPreset,
} from "../../src/farm/horseSheets";
import { outfits } from "../../src/farm/outfits";
import { CharacterPreset } from "../../src/kits/diorama-village/characters";

/** The sheet images a page would start, as each sheet is defined. */
const started = vi.hoisted(() => [] as string[]);
vi.mock("@spawnite/engine/2d", async (importOriginal) =>
    (await import("../sheetStarts")).recordSheetStarts(
        await importOriginal(),
        started,
    ),
);

//  Each outfit rides its own sheet of the horse, whose canter plays one
//  cycle over the horse's stride whatever the speed.

/** The horse's sheets that seat each look. */
const riddenFiles: Readonly<Record<RiderPreset, readonly string[]>> = {
    [CharacterPreset.Farmer]: [mountHorseFarmer],
    [CharacterPreset.Captain]: [mountHorseCaptain],
    [CharacterPreset.Scarecrow]: [
        mountHorseScarecrow,
        mountHorseScarecrowMillpond,
    ],
};

it("rides every outfit on its own sheet, the canter paced by the horse's stride", () => {
    for (const { preset, colours } of outfits)
        for (const { cloth } of colours) {
            const sheet = requireRiddenSheet({ preset, topColor: cloth });
            //  The diagonals' clips ride beside the facing rows' named ones.
            const clips: Readonly<Record<string, SpriteClip>> = sheet.clips;
            expect(riddenFiles[preset]).toContain(sheet.image);
            for (const way of ["right", "down", "up-right", "down-left"])
                expect(clips[`walk-${way}`]).toMatchObject({
                    frames: expect.toSatisfy(
                        (frames: unknown[]) => frames.length === 16,
                    ),
                    strideSpeed: horseStride / walkCycleSeconds.walk,
                });
            expect(clips["idle-up-left"]).toBeDefined();
        }
});

/** The frames of `clip` a hoof lands on. */
const readHoofbeats = (clip: SpriteClip) =>
    clip.frames.flatMap(({ marks }, frame) =>
        marks.includes(hoofbeatMark) ? [frame] : [],
    );

//  The drawn frame each way's first hoof, a hind one, lands on: each way
//  was filmed on its own and starts at its own point of the stride.
const firstHoofbeats: Readonly<Record<string, number>> = {
    down: 7,
    up: 1,
    left: 9,
    right: 9,
    "down-left": 5,
    "down-right": 5,
    "up-left": 13,
    "up-right": 13,
};

it("starts every way's canter on its first hoof and marks the same three beats, so a turn keeps the stride", () => {
    const sheets = outfits.flatMap(({ preset, colours }) =>
        colours.map(({ cloth }) =>
            requireRiddenSheet({ preset, topColor: cloth }),
        ),
    );
    for (const sheet of new Set(sheets)) {
        const clips: Readonly<Record<string, SpriteClip>> = sheet.clips;
        for (const [way, first] of Object.entries(firstHoofbeats))
            for (const name of [`walk-${way}`, `run-${way}`]) {
                //  The hind hoof, the pair four frames on, the leading fore
                //  four on from that, then the leap. The engine carries a
                //  stride's phase through a turn only between clips whose
                //  marks fall at the same shares of the round.
                const { frames, lengthSeconds } = clips[name];
                const shares = readHoofbeats(clips[name]).map(
                    (frame) => frames[frame].startSeconds / lengthSeconds,
                );
                expect(shares, name).toEqual([
                    0,
                    expect.closeTo(0.25),
                    expect.closeTo(0.5),
                ]);
                const drawn = clips[name].frames.map(({ frame }) => frame);
                const row = [...drawn].sort((a, b) => a - b);
                expect(drawn, name).toEqual([
                    ...row.slice(first),
                    ...row.slice(0, first),
                ]);
            }
        for (const clip of Object.keys(clips))
            if (!/^(walk|run)-/.test(clip))
                expect(readHoofbeats(clips[clip]), clip).toEqual([]);
    }
});

it("seats each colour of the Scarecrow, its own drawing, on a sheet of its own", () => {
    const scarecrow = outfits.find(({ id }) => id === "scarecrow")!;
    const images = scarecrow.colours.map(
        ({ cloth }) =>
            requireRiddenSheet({ preset: scarecrow.preset, topColor: cloth })
                .image,
    );
    expect(new Set(images).size).toBe(scarecrow.colours.length);
});

it("refuses a colour no ridden sheet draws its look in, naming the fix", () => {
    expect(() =>
        requireRiddenSheet({
            preset: CharacterPreset.Scarecrow,
            topColor: "plum",
        }),
    ).toThrow(/No ridden horse seats the scarecrow in plum: draw its sheet/);
});

it("starts the riderless horse's file at its first ask, not as the module loads", () => {
    const isRiderless = (image: string) => image === mountHorse;
    const atImport = started.filter(isRiderless);
    const sheet = requireRiderlessSheet();
    expect(atImport).toEqual([]);
    expect(started.filter(isRiderless)).toEqual([sheet.image]);
    //  A second ask starts no second download.
    requireRiderlessSheet();
    expect(started.filter(isRiderless)).toEqual([sheet.image]);
});

it("leaves the riderless horse's canter as drawn, since no hoof sounds as it comes and goes", () => {
    const clips: Readonly<Record<string, SpriteClip>> =
        requireRiderlessSheet().clips;
    for (const name of ["walk-down", "walk-up"]) {
        const drawn = clips[name].frames.map(({ frame }) => frame);
        expect(drawn, name).toEqual([...drawn].sort((a, b) => a - b));
        expect(readHoofbeats(clips[name]), name).toEqual([]);
    }
});
