import {
    defineMapObject,
    MapObjectPlacement,
    type MapObjectViewProps,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useEffect, useMemo } from "react";
import { MeshBasicMaterial } from "three";

export const chasmShadeFields = z.strictObject({
    height: z
        ._default(z.number().check(z.gt(0), z.lte(12)), 2.4)
        .check(
            z.describe(
                "Metres over the chasm's floor the dark reaches: under the rim, so the rim's capstones and the head of its wall stay lit.",
            ),
        ),
});

//  A pit in Stardew Valley's mines and the chasms of Core Keeper fall
//  away into black, though a lamp lights their rims: the light dies with
//  depth. The engine's walls shade toward their foot over about a metre,
//  so a few dark layers stacked over the floor carry the fade further.
export const chasmShadeLayers = { count: 6, opacity: 0.55 };

/** The dark over a chasm's floor: translucent black layers stacked up to
 *  `height`, so its walls fade into black toward the floor. */
function ChasmShadeView({
    fields,
    placement,
}: MapObjectViewProps<typeof chasmShadeFields, MapObjectPlacement.Rectangle>) {
    const material = useMemo(
        () =>
            new MeshBasicMaterial({
                color: 0x000000,
                transparent: true,
                opacity: chasmShadeLayers.opacity,
                depthWrite: false,
            }),
        [],
    );
    useEffect(() => () => material.dispose(), [material]);
    const [width, depth] = placement.size;
    return Array.from({ length: chasmShadeLayers.count }, (_, layer) => (
        <mesh
            key={layer}
            position-y={(fields.height * (layer + 1)) / chasmShadeLayers.count}
            rotation-x={-Math.PI / 2}
            material={material}
        >
            <planeGeometry args={[width, depth]} />
        </mesh>
    ));
}

export const chasmShade = defineMapObject("chasm-shade", {
    category: "lights",
    placement: MapObjectPlacement.Rectangle,
    icon: { glyph: "▼", color: "#050408" },
    help: "The dark in a chasm: stand it over the chasm's floor, and its walls fade into black toward the floor.",
    fields: chasmShadeFields,
    build: ({ fields, placement }) => ({
        bounds: {
            size: [placement.size[0], fields.height, placement.size[1]],
            offset: [0, fields.height / 2, 0],
        },
    }),
    view: ChasmShadeView,
});
