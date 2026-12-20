// @vitest-environment node
import { findMapObjectProblem } from "@spawnite/engine/devtools";
import { mapPropsSchema } from "@spawnite/schema";
import { describe, expect, it } from "vitest";
import { village } from "../../../src/kits/diorama-village";

//  The kit's own shape tests run on games/diorama's copy, which
//  copy.test.ts holds this one equal to. These read what this game's map
//  builds on.

describe("the kit's mine pieces in this game's copy", () => {
    it("places a mine entrance with its fields, and refuses one wider than it frames", () => {
        const place = (fields: object) =>
            findMapObjectProblem(
                mapPropsSchema.parse({
                    mouth: { kind: "mine-entrance", position: [0, 0], fields },
                }),
            );
        expect(place({ width: 2.6, height: 2.6 })).toBeFalsy();
        expect(place({ width: 4 })).toMatch(/props.mouth.fields/);
    });

    it("stands the stone block under a wall no one walks through", () => {
        expect(village.blocks[village.indexOf("stone")]).toMatchObject({
            blocked: true,
        });
    });
});
