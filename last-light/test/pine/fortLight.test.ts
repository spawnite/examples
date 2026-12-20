// @vitest-environment node
import { NodeIO } from "@gltf-transform/core";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { pineFortDimensions } from "../../src/pine/fortLayout";
import { readLampResponse } from "../../src/pine/fortMaterial";

const { lanterns: hangs } = pineFortDimensions;

describe("the lanterns' light on the fort's timber", () => {
    it("keeps two lamps' meeting pools apart from a lamp's bright core", () => {
        //  A lamp's full light is half the headroom; two at once fill it.
        expect(readLampResponse(1) - readLampResponse(0.5)).toBeGreaterThan(
            0.15,
        );
        //  A dim tail a fifth of a lamp's full light still shows on the wood.
        expect(readLampResponse(0.1)).toBeGreaterThan(
            0.3 * readLampResponse(0.5),
        );
    });

    it("lights the wall's logs behind a road lantern brightest at its height", async () => {
        const file = await readFile(
            new URL(
                "../../public/assets/pine-fort/pine-fort-palisade.glb",
                import.meta.url,
            ),
        );
        const document = await new NodeIO().readBinary(new Uint8Array(file));
        const flame = hangs.wall.hook - 0.5;
        const across = hangs.wall.across[1];
        //  The brightest light in each band of height on the logs' road
        //  face behind the lamp, clear of the rail and the bracket.
        const bands = { foot: 0, lamp: 0, shoulder: 0 };
        for (const mesh of document.getRoot().listMeshes())
            for (const primitive of mesh.listPrimitives()) {
                if (primitive.getMaterial()?.getName() !== "pine-fort-timber")
                    continue;
                const place = primitive.getAttribute("POSITION")!;
                const light = primitive.getAttribute("TEXCOORD_1")!;
                for (let index = 0; index < place.getCount(); index += 1) {
                    const [x, y, z] = place.getElement<
                        [number, number, number]
                    >(index, [0, 0, 0]);
                    if (Math.abs(x - across) > 0.5 || z < 0.05 || z > 0.24)
                        continue;
                    const [u] = light.getElement<[number, number]>(
                        index,
                        [0, 0],
                    );
                    const band =
                        y < 0.3
                            ? "foot"
                            : Math.abs(y - flame) < 0.3
                              ? "lamp"
                              : y > 3.6
                                ? "shoulder"
                                : undefined;
                    if (band) bands[band] = Math.max(bands[band], u);
                }
            }
        expect(bands.lamp).toBeGreaterThan(bands.foot + 0.05);
        expect(bands.lamp).toBeGreaterThan(bands.shoulder + 0.05);
    });
});
