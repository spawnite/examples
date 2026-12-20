// @vitest-environment node
import { join } from "node:path";
import { expect, it } from "vitest";
import { checkModels } from "@spawnite/bake";

//  In this repository, against the committed manifest, which the test
//  target's bake leaves alone. In a created game, whose test script runs
//  no bake, against the working copy.
it("keeps src/models.json as the bake writes it from public/assets", async () => {
    expect(await checkModels(join(import.meta.dirname, ".."))).toBeUndefined();
});
