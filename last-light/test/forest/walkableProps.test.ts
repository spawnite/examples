// @vitest-environment node
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { Matrix4, Vector3 } from "three";
import { beforeAll, expect, it } from "vitest";
import { loadRapier } from "@spawnite/engine";
import { measureColliderFit } from "@spawnite/engine/testing";
import "../../src/models";
import models from "../../src/models.json";

//  The props a keeper walks into or stands on, held to what they draw: each
//  registered collider, part by part, against its file's opaque triangles,
//  from its foot up. Most stand within 0.06 m both ways. The rest are held
//  at their measured stray plus about a centimetre, under the issue that
//  closes each. Left out on purpose: the trees, whose trunk stands as a
//  cylinder and whose branches a keeper walks under and through, and the
//  home's pieces and the lantern post. Their bounds hold these tolerances.

/** The line most props hold, in metres, each way. */
const line = 0.06;

/** Limits past `line`, in metres, for the collider and the drawn model. */
interface HeldOut {
    colliderOutside?: number;
    modelOutside?: number;
}

const props: Partial<Record<keyof typeof models, HeldOut>> = {
    //  The flat-crowned prism (`forest/fallenLog.ts`): 0.061 and 0.058.
    "log-fallen": { colliderOutside: 0.08, modelOutside: 0.07 },
    //  One hull around its root flare, 0.12. The model needs more than one hull.
    "stump-cut": { colliderOutside: 0.13 },
    //  32-corner hulls that cut the rock's bumps off, up to 0.129.
    "rock-painted-a": { modelOutside: 0.08 },
    "rock-painted-b": { modelOutside: 0.08 },
    "rock-painted-c": { modelOutside: 0.14 },
    "rock-painted-d": { modelOutside: 0.08 },
    "rock-painted-e": {},
    "rock-painted-f": {},
    stones: {},
    "register-rock-a": {},
    "register-rock-b": {},
    "ring-stone": {},
    "rune-stone": {},
    "seam-stone": {},
};

beforeAll(loadRapier);

/** The opaque triangles `path`'s file draws, in its own space.
 *  ponytail: a reader of the test's own, since the engine reads no model
 *  file in Node. Reading the drawn surface would let measureColliderFit compare it directly. */
async function readDrawn(path: string) {
    const document = await new NodeIO()
        .registerExtensions(ALL_EXTENSIONS)
        .read(join(import.meta.dirname, "../../public", path));
    const triangles: number[] = [];
    const corner = new Vector3();
    for (const node of document.getRoot().listNodes()) {
        const mesh = node.getMesh();
        if (!mesh) continue;
        const world = new Matrix4().fromArray(node.getWorldMatrix());
        for (const primitive of mesh.listPrimitives()) {
            const alpha = primitive.getMaterial()?.getAlphaMode() ?? "OPAQUE";
            if (alpha !== "OPAQUE") continue;
            const positions = primitive.getAttribute("POSITION");
            if (!positions) continue;
            //  A mesh with no indices lists its triangles' corners in order.
            const indices = primitive.getIndices();
            const count = indices?.getCount() ?? positions.getCount();
            for (let at = 0; at < count; at++)
                triangles.push(
                    ...corner
                        .fromArray(
                            positions.getElement(
                                indices?.getScalar(at) ?? at,
                                [],
                            ),
                        )
                        .applyMatrix4(world)
                        .toArray(),
                );
        }
    }
    return Float32Array.from(triangles);
}

it.each(Object.entries(props))(
    "holds %s's collider to what it draws",
    async (id, heldOut) => {
        const { path, bounds } = models[id as keyof typeof models];
        const fit = measureColliderFit(id, await readDrawn(path), {
            groundAt: () => bounds.min[1],
        });
        //  A side with no point read measured nothing, rather than a fit.
        expect(fit.colliderOutside.points).toBeGreaterThan(0);
        expect(fit.modelOutside.points).toBeGreaterThan(0);
        for (const part of fit.parts) expect(part.points).toBeGreaterThan(0);
        expect(fit.colliderOutside.distance).toBeLessThanOrEqual(
            heldOut.colliderOutside ?? line,
        );
        expect(fit.modelOutside.distance).toBeLessThanOrEqual(
            heldOut.modelOutside ?? line,
        );
    },
    120_000,
);

it.each([
    ["assets/granite/granite-boulder.glb", "granite-boulder", 0.035, 0.025],
    ["assets/forest/log-fallen-far.glb", "log-fallen", 0.09, 0.09],
] as const)(
    "holds %s to the hull used in play",
    async (path, id, colliderLimit, modelLimit) => {
        const drawn = await readDrawn(path);
        expect(drawn.length).toBeGreaterThan(0);
        const fit = measureColliderFit(id, drawn, { groundAt: () => 0 });
        expect(fit.colliderOutside.points).toBeGreaterThan(0);
        expect(fit.modelOutside.points).toBeGreaterThan(0);
        expect(fit.colliderOutside.distance).toBeLessThanOrEqual(colliderLimit);
        expect(fit.modelOutside.distance).toBeLessThanOrEqual(modelLimit);
    },
    120_000,
);
