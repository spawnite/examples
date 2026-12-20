// @vitest-environment node
import { readFileSync } from "node:fs";
import type { InstancedModelProps } from "@spawnite/engine";
import type { ReactElement } from "react";
import { MeshStandardMaterial, Texture } from "three";
import { expect, it } from "vitest";
import { RepeatedTrees } from "../../src/views/RepeatedTrees";

it("declares the same near and far model ids for the bake and the placement", () => {
    const trees = RepeatedTrees({
        instances: [],
    }) as ReactElement<InstancedModelProps>;
    const manifest = JSON.parse(
        readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
    ) as { models: { detailLevels: unknown } };
    expect(manifest.models.detailLevels).toEqual({
        [String(trees.props.model)]: trees.props.levels?.map(
            (level) => level.model,
        ),
    });
});

it("shares the tall tree paint without replacing a texture on another level", () => {
    const trees = RepeatedTrees({
        instances: [],
    }) as ReactElement<InstancedModelProps>;
    const nearPaint = trees.props.material;
    const farPaint = trees.props.levels?.[0].material;
    if (!nearPaint || !farPaint)
        throw new Error("Both tree levels need paint.");

    const map = new Texture();
    const normalMap = new Texture();
    const material = new MeshStandardMaterial({ map, normalMap });
    const near = nearPaint(material);
    expect(farPaint(material.clone())).toBe(near);
    const incompatible = material.clone();
    incompatible.normalMap = new Texture();
    expect(() => farPaint(incompatible)).toThrow(
        "The tall tree levels must share their material textures and samplers.",
    );
    expect(near).toMatchObject({ map, normalMap });
});
