import {
    BufferGeometry,
    Color,
    Float32BufferAttribute,
    Matrix4,
    MeshStandardMaterial,
} from "three";
import fountainJet from "@spawnite/assets/particles/fountain-jet.json";
import waterGlints from "@spawnite/assets/particles/water-glints.json";
import {
    Emitter,
    type GroundSurface,
    type InstancePlacement,
    type ModelMaterial,
    WaterfallMaterial,
    WaterMaterial,
} from "@spawnite/engine";
import { plaza } from "../land/layout";
import { useIsRiseStarted } from "./Rising";
import {
    addLathe,
    addPost,
    addQuad,
    type Builder,
    type Point,
} from "./woodwork";

//  The plaza.

/** The fountain's stone, turned, slim and tall as the frame's: a basin, a
 *  small bowl on a tall column over it and a smaller one over that,
 *  crowned by the spout. */
const fountainOutline: [radius: number, height: number][] = [
    [0, 0.02],
    [2.2, 0.02],
    [2.3, 0.12],
    [2.3, 0.5],
    [2.16, 0.62],
    [1.96, 0.62],
    [1.9, 0.32],
    [0.42, 0.32],
    [0.3, 0.4],
    [0.26, 1.3],
    [0.5, 1.4],
    [0.95, 1.5],
    [1, 1.6],
    [0.9, 1.64],
    [0.82, 1.54],
    [0.24, 1.54],
    [0.2, 2.35],
    [0.46, 2.44],
    [0.52, 2.54],
    [0.45, 2.58],
    [0.4, 2.5],
    [0.14, 2.5],
    [0.09, 2.85],
    [0.05, 2.9],
    [0, 2.94],
];
const fountainStone = new Color("#e6dccb");
const fountainRim = new Color("#c9b9a1");
/** The paving round the fountain: a flat ring of pale stone. */
const pavingRadius = 4.2;
const pavingColour = new Color("#e3cfa6");

/** The fountain's water: the pool in each bowl, by its radius and height,
 *  and the streams that arc from each bowl's rim out and down into the
 *  pool below, as the frame's do. */
const pools: [radius: number, height: number][] = [
    [1.92, 0.52],
    [0.84, 1.58],
    [0.41, 2.53],
];
/** A ring of streams: how many, how wide, and the rim each leaves and the
 *  point it lands on, by radius and height. */
interface StreamRing {
    count: number;
    width: number;
    rim: [radius: number, height: number];
    landing: [radius: number, height: number];
}
const streamRings: StreamRing[] = [
    { count: 6, width: 0.15, rim: [0.52, 2.54], landing: [0.74, 1.58] },
    { count: 10, width: 0.24, rim: [1, 1.6], landing: [1.45, 0.52] },
];
/** A point on a ring about the fountain's middle: its radius, its height
 *  over the plaza and its angle about the vertical. */
interface RingSpot {
    radius: number;
    height: number;
    angle: number;
}
/** Rows down each stream, enough for its curve to read. */
const streamRows = 8;
/** The jet over the spout: its foot's and top's height and radius. */
const jet = { foot: [0.06, 2.85], top: [0.03, 3.8] } as const;

/** The posts the light strings hang from, round the plaza's north half and
 *  its sides, from the fountain, and the strings' sag at their middle. */
export const plazaPosts: [x: number, z: number][] = [
    [-4.7, 2.8],
    [-4.7, -2.9],
    [0, -4.4],
    [4.7, -2.9],
    [4.7, 2.8],
];
export const plazaPost = { radius: 0.13, height: 3.4 };
const stringSag = 0.55;
/** Metres between two bulbs along a string. */
const bulbSpacing = 0.55;
const cordColour = new Color("#3b2a1c");
const cordWidth = 0.04;

/** A point on a light string from `from` to `to`, `share` of the way along,
 *  hanging in a curve. */
/** A share of the way along a light string from one post's top to the
 *  next's. */
interface StringShare {
    from: Point;
    to: Point;
    share: number;
}

export function hangString({ from, to, share }: StringShare): Point {
    return [
        from[0] + (to[0] - from[0]) * share,
        from[1] +
            (to[1] - from[1]) * share -
            4 * stringSag * share * (1 - share),
        from[2] + (to[2] - from[2]) * share,
    ];
}

/** The tops of the plaza's posts, where the strings tie on. */
function listStringEnds(ground: GroundSurface): Point[] {
    const [centreX, centreZ] = plaza.centre;
    return plazaPosts.map(([x, z]) => [
        centreX + x,
        ground.readHeightAt({ x: centreX + x, z: centreZ + z }) +
            plazaPost.height -
            0.15,
        centreZ + z,
    ]);
}

/** The plaza's flag, yellow as the frame's, behind the fountain to the
 *  east, and a bench either side of the fountain facing it, from the
 *  fountain. */
const flagSpot: [x: number, z: number] = [2.7, -3.6];
const flagScale = 1.5;
const benches: [x: number, z: number, turn: number][] = [
    [-3.4, -0.4, -Math.PI / 2],
    [3.4, -0.4, Math.PI / 2],
];
const benchScale = 1.6;
/** The bench's wood, flat brown in place of the kit's orange. */
export const benchWood: ModelMaterial = (original) => {
    const material = original.clone();
    if (material instanceof MeshStandardMaterial) {
        material.map = null;
        material.color.set("#8f6040");
    }
    return material;
};

/** The plaza's flag and benches, stood on the ground. */
export interface PlazaProps {
    flag: InstancePlacement[];
    benches: InstancePlacement[];
}

export function layPlazaProps(ground: GroundSurface): PlazaProps {
    const [x, z] = plaza.centre;
    const at = (spotX: number, spotZ: number): Point => [
        x + spotX,
        ground.readHeightAt({ x: x + spotX, z: z + spotZ }),
        z + spotZ,
    ];
    return {
        flag: [{ position: at(...flagSpot), scale: flagScale }],
        benches: benches.map(([spotX, spotZ, turn]) => ({
            position: at(spotX, spotZ),
            yawRadians: turn,
            scale: benchScale,
        })),
    };
}

export function addPlaza(builder: Builder, ground: GroundSurface) {
    const [x, z] = plaza.centre;
    const foot = ground.readHeightAt({ x, z });
    addLathe(builder, {
        outline: [
            [pavingRadius, 0.03],
            [0, 0.03],
        ],
        segments: 24,
        at: [x, foot, z],
        colourAt: () => pavingColour,
    });
    addLathe(builder, {
        outline: fountainOutline,
        segments: 16,
        at: [x, foot, z],
        colourAt: (height) =>
            (height > 0.45 && height < 0.65) ||
            (height > 1.45 && height < 1.66) ||
            (height > 2.4 && height < 2.6)
                ? fountainRim
                : fountainStone,
    });
    for (const [postX, postZ] of plazaPosts)
        addPost(builder, {
            foot: [
                x + postX,
                ground.readHeightAt({ x: x + postX, z: z + postZ }),
                z + postZ,
            ],
            ...plazaPost,
        });
    const ends = listStringEnds(ground);
    for (let span = 0; span + 1 < ends.length; span++)
        addCord(builder, { from: ends[span], to: ends[span + 1] });
}

/** A light string's cord from one post's top to the next, hung in the
 *  curve its bulbs hang on. */
export function addCord(
    builder: Builder,
    { from, to }: Omit<StringShare, "share">,
) {
    const steps = 12;
    for (let step = 0; step < steps; step++) {
        const a = hangString({ from, to, share: step / steps });
        const b = hangString({ from, to, share: (step + 1) / steps });
        addQuad(builder, {
            corners: [
                a,
                b,
                [b[0], b[1] - cordWidth, b[2]],
                [a[0], a[1] - cordWidth, a[2]],
            ],
            colour: cordColour,
        });
    }
}

/** The fountain's streams and its jet, as sheets the waterfall material
 *  falls down: u across each, v from 1 where the water leaves to 0 where
 *  it lands. */
export function buildFountainStreams(ground: GroundSurface): BufferGeometry {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const [x, z] = plaza.centre;
    const foot = ground.readHeightAt({ x, z });
    /** A strip of rows, each row its two edges, from the top down. */
    const addStrip = (rows: [left: Point, right: Point][]) => {
        const first = positions.length / 3;
        rows.forEach(([left, right], row) => {
            const v = 1 - row / (rows.length - 1);
            positions.push(...left, ...right);
            uvs.push(0, v, 1, v);
        });
        for (let row = 0; row + 1 < rows.length; row++) {
            const corner = first + row * 2;
            indices.push(corner, corner + 2, corner + 1);
            indices.push(corner + 1, corner + 2, corner + 3);
        }
    };
    const calculateRingPoint = ({ radius, height, angle }: RingSpot): Point => [
        x + Math.sin(angle) * radius,
        foot + height,
        z + Math.cos(angle) * radius,
    ];
    for (const { count, width, rim, landing } of streamRings)
        for (let stream = 0; stream < count; stream++) {
            const angle = ((stream + 0.5) / count) * Math.PI * 2;
            const rows: [Point, Point][] = [];
            for (let row = 0; row <= streamRows; row++) {
                //  Leaving the rim level, then falling as a thrown stream
                //  does: out evenly, down with the square of the way.
                const share = row / streamRows;
                const radius = rim[0] + (landing[0] - rim[0]) * share;
                const height = rim[1] - (rim[1] - landing[1]) * share * share;
                const half = width / 2 / radius;
                rows.push([
                    calculateRingPoint({ radius, height, angle: angle - half }),
                    calculateRingPoint({ radius, height, angle: angle + half }),
                ]);
            }
            addStrip(rows);
        }
    //  The jet: a crossed pair of strips, so it reads from every side.
    for (const angle of [0, Math.PI / 2]) {
        const across = (radius: number, height: number): [Point, Point] => [
            calculateRingPoint({ radius, height, angle: angle - Math.PI / 2 }),
            calculateRingPoint({ radius, height, angle: angle + Math.PI / 2 }),
        ];
        addStrip([across(...jet.top), across(...jet.foot)]);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
}

/** A light string's two ends, from one post's top to the next. */
export type StringSpan = readonly [from: Point, to: Point];

/** The bulbs along each span, a bulb's spacing apart, ends left bare. */
export function layBulbs(spans: readonly StringSpan[]): Matrix4[] {
    const matrices: Matrix4[] = [];
    for (const [from, to] of spans) {
        const length = Math.hypot(to[0] - from[0], to[2] - from[2]);
        const count = Math.round(length / bulbSpacing);
        for (let bulb = 1; bulb < count; bulb++) {
            const [bulbX, bulbY, bulbZ] = hangString({
                from,
                to,
                share: bulb / count,
            });
            matrices.push(
                new Matrix4().makeTranslation(bulbX, bulbY - 0.09, bulbZ),
            );
        }
    }
    return matrices;
}

/** The plaza's strings, from each post's top to the next's. */
export function listPlazaSpans(ground: GroundSurface): StringSpan[] {
    const ends = listStringEnds(ground);
    return ends.slice(1).map((end, index) => [ends[index], end] as const);
}

/** The fountain's streams and its foot, on the plaza's ground. */
interface FountainWaterProps {
    streams: BufferGeometry;
    foot: Point;
}

/** The glints' disc, two metres across in the effect, over the basin. */
const glintScale = 2;

/** The fountain's water: its streams and jet on the engine's falling
 *  water, a pond in each bowl, drops thrown from the spout, and glints on
 *  the basin that the string lights catch at dusk. */
export function FountainWater({
    streams,
    foot: [x, y, z],
}: FountainWaterProps) {
    const isFlowing = useIsRiseStarted();
    return (
        <>
            <mesh geometry={streams}>
                <WaterfallMaterial
                    color="#8fdcf2"
                    fallSpeed={2}
                    streakWidth={0.08}
                    topFoamHeight={0.12}
                    bottomFoamHeight={0.25}
                />
            </mesh>
            {pools.map(([radius, height]) => (
                <mesh
                    key={height}
                    position={[x, y + height, z]}
                    rotation={[-Math.PI / 2, 0, 0]}
                >
                    <planeGeometry args={[radius * 2, radius * 2]} />
                    <WaterMaterial
                        round
                        color="#2a9fd0"
                        shallowColor="#8fe3f2"
                        foamDepth={0.6}
                        rippleSize={0.25}
                        rippleSpeed={1.6}
                    />
                </mesh>
            ))}
            {/*  The water plays once the plaza starts to rise. */}
            {isFlowing && (
                <>
                    <group position={[x, y + jet.top[1] - 0.15, z]}>
                        <Emitter effect={fountainJet} />
                    </group>
                    <group
                        position={[x, y + pools[0][1] + 0.04, z]}
                        scale={glintScale}
                    >
                        <Emitter effect={waterGlints} />
                    </group>
                </>
            )}
        </>
    );
}
