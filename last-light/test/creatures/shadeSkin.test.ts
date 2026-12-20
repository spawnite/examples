import { buildNodeShaders, nodeBackends } from "@spawnite/testing/node-build";
import { DataTexture } from "three";
import { describe, expect, it } from "vitest";
import { creatureFiles } from "../../src/creatures/kinds";
import { createShadeCoreMaterial } from "../../src/creatures/shadeMaterials";

//  The creatures' skin as three builds it on both backends. A strand's
//  trail by time alone grows with its bone's speed, so the skin reads its
//  bones again at the clip's own frame to bound it; the shots in the pull
//  request show the bound, since no test reads a shader's output.

describe("a creature's shag", () => {
    it.each(nodeBackends)(
        "builds on %s, reading the bones again to bound each strand's trail",
        (_, webgl) => {
            const bones = new DataTexture();
            const loads = (shag: boolean) => {
                const material = createShadeCoreMaterial(
                    bones,
                    creatureFiles.caster,
                    { shag },
                );
                const built = buildNodeShaders(material, { webgl });
                material.dispose();
                return (
                    built.vertex.match(/texelFetch|textureLoad/g)?.length ?? 0
                );
            };
            //  Four bones, three rows each, from two frames of two clips.
            expect(loads(true) - loads(false)).toBeGreaterThanOrEqual(48);
            bones.dispose();
        },
    );
});
