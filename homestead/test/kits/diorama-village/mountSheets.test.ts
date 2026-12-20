// @vitest-environment node
import horse from "@spawnite/assets/sprites/mounts/mount-horse.json";
import horseCaptain from "@spawnite/assets/sprites/mounts/mount-horse-captain.json";
import horseFarmer from "@spawnite/assets/sprites/mounts/mount-horse-farmer.json";
import horseScarecrow from "@spawnite/assets/sprites/mounts/mount-horse-scarecrow.json";
import { defineSpriteSheet } from "@spawnite/engine/2d";
import { describe, expect, it } from "vitest";
import { readWalkClips } from "../../../src/kits/diorama-village/characters";
import { readFigureClips } from "../../../src/kits/diorama-village/painters/figure";

//  The mount sheets carry the clips the kit's character reader builds
//  for locomotion, but no act rows, so a mount reads its idle and walk
//  clips and never the whole character reader, which also asks for each
//  act's frames.
const sheets = {
    horse,
    horseFarmer,
    horseCaptain,
    horseScarecrow,
};
const ways = [
    "down",
    "left",
    "right",
    "up",
    "down-left",
    "down-right",
    "up-left",
    "up-right",
] as const;
/** The canter's stride, one cycle's ground, as the sheets' catalog rows
 *  give it. */
const canterStride = 3.5;

describe.each(Object.entries(sheets))("the %s sheet", (_, data) => {
    it("defines an idle and a moving clip each of the eight ways", () => {
        const clips = {
            ...readFigureClips({ walkFrames: 8 }),
            ...readWalkClips(data, canterStride),
        };
        const sheet = defineSpriteSheet({
            image: "mount.png",
            data,
            pixelsPerMetre: 59,
            clips,
        });
        for (const way of ways) {
            expect(sheet.clips[`idle-${way}`], way).toBeDefined();
            expect(sheet.clips[`walk-${way}`], way).toBeDefined();
            expect(clips[`walk-${way}`]?.frames, way).toHaveLength(16);
        }
    });
});
