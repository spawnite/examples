// @vitest-environment node
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { decodeDracoPrimitives } from "@spawnite/bake";
import { checkHandHoldForTest, handFitBounds } from "@spawnite/engine/testing";
import { lanternKeeperAvatar } from "../../src/woodsman/forestAvatars";
import { Tool } from "../../src/gathering/resources";
import { keeperToolHolds } from "../../src/woodsman/fittedHolds";
import { toolModels } from "../../src/woodsman/toolModels";

//  Each stored tool hold measured again on the keeper's hand, as
//  `spawnite model hold` measured it, so a change to the engine's grip,
//  its thumb or the keeper's body fails here rather than drifting unseen.

const project = join(import.meta.dirname, "../..");

/** The provisional lines each tool's hold is accepted with, each with its
 *  reason, and the record of the files they were read on: a changed model
 *  or body fails the record, so the lines are read again. A hold with no
 *  line needs no record. */
const accepted: Record<
    Tool,
    { lines: string[]; record?: { item: string; body: string } }
> = {
    [Tool.Axe]: {
        //  The hatchet's generated mesh is not closed, so a point near a
        //  hole may sign wrong; the board at the player's camera reads
        //  the fingers on the haft.
        lines: [
            "The item's mesh has holes or faces wound against each other, so the inside test cannot sign every point.",
        ],
        record: {
            item: "94cc9e985427f4f24f37dae3241c0a51c65ea3a7027bcb7f9f1dce6d38095baf",
            body: "2dfd97da32fd898a30b1fc06395d3b475e78d3031331a32e840a416e571618bb",
        },
    },
    [Tool.Pick]: { lines: [] },
};

/** `tool`'s stored hold measured on the keeper's hand, from the model he
 *  draws it with. */
async function checkToolHold(tool: Tool) {
    return checkHandHoldForTest({
        avatar: lanternKeeperAvatar,
        project,
        item: toolModels[tool],
        hold: keeperToolHolds[tool],
        decode: decodeDracoPrimitives,
    });
}

describe("the keeper's fitted tool holds", () => {
    for (const tool of Object.values(Tool))
        it(
            `holds the ${tool} as it was fitted: each fingertip in the contact band, the thumb and the skin inside their bars`,
            { timeout: 120_000 },
            async () => {
                const checked = await checkToolHold(tool);
                expect(checked.refusal).toBeUndefined();
                const { lines, record } = accepted[tool];
                if (lines.length > 0) expect(checked.record).toEqual(record);
                expect(checked.provisional).toEqual(lines);
                const tips = checked.rows.filter(
                    (row) =>
                        row.kind === "item" &&
                        row.part.endsWith(".distal") &&
                        !row.part.startsWith("thumb"),
                );
                expect(tips.map((row) => row.part)).toEqual([
                    "index.distal",
                    "middle.distal",
                    "ring.distal",
                    "little.distal",
                ]);
                for (const row of tips)
                    expect(row.value, row.part).toBeLessThanOrEqual(
                        handFitBounds.contactMaxMm,
                    );
            },
        );
});
