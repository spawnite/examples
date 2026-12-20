// @vitest-environment node
import { join } from "node:path";
import { expect, it } from "vitest";
import { checkModels } from "@spawnite/bake";

//  The test script runs no bake, so this fails, naming the command to run,
//  when src/models.json falls behind public/assets.
it("keeps src/models.json as the bake writes it from public/assets", async () => {
    expect(await checkModels(join(import.meta.dirname, ".."))).toBeUndefined();
});
