import waterfallMist from "@spawnite/assets/particles/waterfall-mist.json";
import waterfallSplash from "@spawnite/assets/particles/waterfall-splash.json";
import waterGlints from "@spawnite/assets/particles/water-glints.json";
import { useFrame } from "@react-three/fiber";
import {
    defineMapObject,
    Emitter,
    PixelWaterfallMaterial,
    useLookDaylight,
    type MapObjectBuildContext,
    type MapObjectPlacement,
    type MapObjectViewProps,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useEffect, useMemo, useState } from "react";
import { BufferAttribute, BufferGeometry } from "three";

export const waterfallFields = z.strictObject({
    width: z
        ._default(z.number().check(z.positive()), 2)
        .check(
            z.describe(
                "Metres across the sheet, the river's width at its lip: Luminati's run 1 to 6.",
            ),
        ),
});

/** The scene's `Particles` holds these, so a waterfall's mist, splash and
 *  glints play: the library's presets, made for Juice Island's falls. */
export const waterfallEffects = [waterfallSplash, waterfallMist, waterGlints];

/** The spray's colour by day and by night: the particles draw unlit, so a
 *  pale spray would stand white against the moonlit falls. */
const sprayColors = { day: "#cfe8ff", night: "#2c4680" };

/** What the waterfall reads of its place. */
export type WaterfallShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof waterfallFields>,
    "fields" | "readGroundHeight" | "findWaterHeight"
>;

//  The point stands at the cliff's foot of the lip, +z downstream: the
//  river's water behind it, its pool or the ground ahead.
const behind = -0.4;
const ahead = 0.6;

/** The lip's height and the foot's in the object's own metres, read off
 *  the water behind it and the water or the ground ahead, or a throw
 *  naming the fix. */
export function measureWaterfall({
    fields,
    readGroundHeight,
    findWaterHeight,
}: WaterfallShapeOptions) {
    const half = fields.width / 2;
    const across = [-half * 0.8, 0, half * 0.8];
    const tops = across.map((x) => findWaterHeight(x, behind));
    if (tops.some((top) => top === null))
        throw new Error(
            "A waterfall finds no water behind its lip: stand it at a river's end, its front facing downstream, or narrow its width to the river's.",
        );
    const lips = tops as number[];
    const top = Math.max(...lips);
    if (top - Math.min(...lips) > 0.1)
        throw new Error(
            "A waterfall's lip stands on water of two heights: narrow its width to one reach of the river.",
        );
    const foot = findWaterHeight(0, ahead) ?? readGroundHeight(0, ahead);
    if (top - foot < 0.25)
        throw new Error(
            `A waterfall falls ${(top - foot).toFixed(2)} m, too little to draw: stand it where the river drops a step or more.`,
        );
    return { top, foot, half };
}

/** The sheet's side view, out from the lip and down, as (z, y) points:
 *  the water curls over the lip and falls a hand's width off the cliff. */
function listProfile(top: number, foot: number): [number, number][] {
    return [
        [behind + 0.05, top],
        [-0.12, top - 0.01],
        [0.03, top - 0.08],
        [0.09, top - 0.3],
        [0.12, foot],
    ];
}

/** The sheet, u across and v down from the lip at 1 to the foot at 0, by
 *  its length along the curl. */
export function shapeWaterfallSheet(options: WaterfallShapeOptions) {
    const { top, foot, half } = measureWaterfall(options);
    const profile = listProfile(top, foot);
    const lengths = [0];
    for (let index = 1; index < profile.length; index++)
        lengths.push(
            lengths[index - 1] +
                Math.hypot(
                    profile[index][0] - profile[index - 1][0],
                    profile[index][1] - profile[index - 1][1],
                ),
        );
    const total = lengths[lengths.length - 1];
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    profile.forEach(([z, y], row) => {
        for (const side of [0, 1]) {
            positions.push(side === 0 ? -half : half, y, z);
            uvs.push(side, 1 - lengths[row] / total);
        }
        if (row > 0) {
            const at = row * 2;
            indices.push(at - 2, at, at - 1, at - 1, at, at + 1);
        }
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(positions), 3),
    );
    geometry.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return { geometry, foot };
}

/** Luminati's splash disc is the library's 2.6 m across; a fall's splash
 *  spans its sheet. */
const splashWidth = 2.6;

function WaterfallView(props: MapObjectViewProps<typeof waterfallFields>) {
    const { fields, readGroundHeight, findWaterHeight } = props;
    const { geometry, foot } = useMemo(
        () =>
            shapeWaterfallSheet({ fields, readGroundHeight, findWaterHeight }),
        [fields, readGroundHeight, findWaterHeight],
    );
    useEffect(() => () => geometry.dispose(), [geometry]);
    const scale = fields.width / splashWidth;
    //  Switched once as the hour passes half night, since a new colour
    //  restarts an emitter.
    const daylight = useLookDaylight();
    const [isNight, setIsNight] = useState(false);
    useFrame(() => {
        if (daylight.nightShare > 0.5 !== isNight) setIsNight(!isNight);
    });
    const spray = isNight ? sprayColors.night : sprayColors.day;
    return (
        <group>
            <mesh geometry={geometry} name="waterfall">
                <PixelWaterfallMaterial />
            </mesh>
            <group position={[0, foot, ahead]} scale={scale}>
                <Emitter effect={waterfallSplash} color={spray} />
                <Emitter effect={waterGlints} />
            </group>
            <group position={[0, foot + 0.3, ahead + 0.2]} scale={scale}>
                <Emitter effect={waterfallMist} color={spray} />
            </group>
        </group>
    );
}

export const waterfall = defineMapObject("waterfall", {
    category: "water",
    icon: { glyph: "≋", color: "#4b8fd6" },
    scales: false,
    help: "A sheet of falling water from a river's end to the pool or the ground below, with its mist and splash; its front faces downstream.",
    fields: waterfallFields,
    build: (options) => {
        const { top, foot, half } = measureWaterfall(options);
        //  Water: nothing stands on it or against it.
        return {
            bounds: {
                size: [half * 2, top - foot + 1, 1.6],
                offset: [0, (top + foot) / 2, 0.3],
            },
        };
    },
    view: WaterfallView,
});
