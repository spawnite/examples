// @vitest-environment node
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import {
    BufferAttribute,
    BufferGeometry,
    DoubleSide,
    Mesh,
    MeshBasicMaterial,
    Raycaster,
    Vector3,
} from "three";
import { describe, expect, it } from "vitest";
import models from "../../src/models.json";
import {
    heartStumpFarModel,
    heartStumpMeasures,
    heartStumpModel,
    heartStumpSolidModel,
} from "../../src/content/heart-stump";
import { heartSlam } from "../../src/night/table";
import { keeperCapsule } from "../../src/movement/keeperBody";
import { ShadeKind, shadeCapsules } from "../../src/night/shades";

//  The Heart's stump, read from its three files: the far level's outline
//  stands where the near level's does and the solid stands round the
//  near's bark, at a standing and a crouching eye, so no level and no shot
//  sees through cover another does not; and its hollow is shallow enough that the
//  warden, its body against the trunk, slams a player at the hollow's back.

const assets = join(import.meta.dirname, "../../public");
const manifest = models as Record<string, { path: string }>;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

/** A file's every triangle as one mesh, both faces hit. */
async function readMesh(id: string) {
    const document = await io.read(join(assets, manifest[id].path));
    const positions: number[] = [];
    for (const node of document.getRoot().listNodes()) {
        const mesh = node.getMesh();
        if (!mesh) continue;
        for (const primitive of mesh.listPrimitives()) {
            const corners = primitive.getAttribute("POSITION")!.getArray()!;
            const indices = primitive.getIndices()!.getArray()!;
            for (const index of indices)
                positions.push(
                    corners[index * 3],
                    corners[index * 3 + 1],
                    corners[index * 3 + 2],
                );
        }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(positions), 3),
    );
    return new Mesh(geometry, new MeshBasicMaterial({ side: DoubleSide }));
}

/** How far out from the stump's axis its outline stands, on `side` of a
 *  level sight line along `bearing` at height `y`: the farthest offset
 *  at which the line still meets `mesh`, to a centimetre. */
function readOutline(mesh: Mesh, bearing: number, y: number, side: number) {
    const along = new Vector3(-Math.sin(bearing), 0, -Math.cos(bearing));
    const across = new Vector3(Math.cos(bearing), 0, -Math.sin(bearing));
    const meets = (offset: number) =>
        new Raycaster(
            across
                .clone()
                .multiplyScalar(side * offset)
                .setY(y)
                .addScaledVector(along, -20),
            along,
            0,
            40,
        ).intersectObject(mesh, false).length > 0;
    let inside = 8;
    while (inside > 0 && !meets(inside)) inside -= 0.1;
    let outside = inside + 0.1;
    while (outside - inside > 0.005) {
        const middle = (inside + outside) / 2;
        if (meets(middle)) inside = middle;
        else outside = middle;
    }
    return inside;
}

describe("the Heart's stump", () => {
    it.each([
        ["a crouching", 0.95],
        ["a standing", 1.55],
    ])(
        "shows the same outline to %s eye at its far level and stops a shot by its solid at its near level's bark",
        async (_, eye) => {
            const [near, far, solid] = await Promise.all([
                readMesh(heartStumpModel),
                readMesh(heartStumpFarModel),
                readMesh(heartStumpSolidModel),
            ]);
            for (let step = 0; step < 72; step++) {
                const bearing = (step / 72) * Math.PI * 2;
                for (const side of [-1, 1]) {
                    const bark = readOutline(near, bearing, eye, side);
                    expect(bark).toBeGreaterThan(
                        heartStumpMeasures.trunkRadius - 0.5,
                    );
                    //  The far level's coarser ring stands within a hand of
                    //  the near's bark ridges, either way: a few pixels at
                    //  the 60 m it draws from.
                    expect(
                        Math.abs(readOutline(far, bearing, eye, side) - bark),
                    ).toBeLessThan(0.2);
                    //  The solid stands round the bark's crests, never
                    //  inside them, and a hand's width out at most.
                    const reach = readOutline(solid, bearing, eye, side) - bark;
                    expect(reach).toBeGreaterThan(-0.02);
                    expect(reach).toBeLessThan(0.3);
                }
            }
        },
        120_000,
    );

    it("keeps its hollow shallow enough that the warden against the trunk slams a player at its back", async () => {
        const solid = await readMesh(heartStumpSolidModel);
        const mouthHalf = (heartStumpMeasures.mouthHalfDegrees * Math.PI) / 180;
        //  Read at a player's chest, 1 m up, along the hollow's middle.
        const hit = (from: Vector3, along: Vector3) =>
            new Raycaster(from, along.normalize(), 0, 20).intersectObject(
                solid,
                false,
            )[0]?.point;
        const back = hit(new Vector3(0, 1, 12), new Vector3(0, 0, -1));
        expect(back).toBeDefined();
        //  The mouth's edges: rays in at the mouth's bearing either side.
        const edges = [-1, 1].map((side) =>
            hit(
                new Vector3(
                    12 * Math.sin(side * mouthHalf),
                    1,
                    12 * Math.cos(side * mouthHalf),
                ),
                new Vector3(
                    -Math.sin(side * mouthHalf),
                    0,
                    -Math.cos(side * mouthHalf),
                ),
            ),
        );
        for (const edge of edges) expect(edge).toBeDefined();
        const chord = (edges[0].z + edges[1].z) / 2;
        const depth = chord - back.z;
        expect(depth).toBeGreaterThan(0.5);
        //  The solid's lip stands round the bark's crests, a little
        //  proud of the drawn chord.
        expect(depth).toBeLessThanOrEqual(
            heartStumpMeasures.hollowDepth + 0.15,
        );
        //  The warden's middle stands at least a body out from the chord,
        //  and a player at the back stands a body in from the back wall:
        //  the slam reaches between the two middles.
        const wardenRadius = shadeCapsules[ShadeKind.Warden].radius;
        const reach = wardenRadius + depth - keeperCapsule.radius;
        expect(reach).toBeLessThan(heartSlam.radius);
    }, 30_000);
});
