import {
    definePixelTexture,
    LeafCards,
    TextureVariation,
    usePixelTexture,
    type LeafCard,
} from "@spawnite/engine";
import { useMemo } from "react";
import { Color } from "three";
import { KitMesh } from "../kits/diorama-village/kitMesh";
import {
    createLean,
    createMeshBuilder,
    type Point,
} from "../kits/diorama-village/meshes";
import {
    createNoise,
    drawWhole,
    palette,
} from "../kits/diorama-village/palette";
import { definePlantCard } from "../kits/diorama-village/painters/nature";

//  The grave Gatewick's map places, and the one that stands where a
//  player's character fell, so both read alike.

const { daisy, leaves, stone, soil } = palette.ramps;

/** A bundle of wilted flowers tied at the stems, heads drooping brown and
 *  dull rose: the grave's. */
export const wiltedFlowers = definePlantCard(
    "wilted-flowers",
    (set, random) => {
        const stems = [0x5d5a33, 0x6f6a3a];
        const heads = [0x7a4a3a, 0x93604a, 0x8a6a74, 0xa07a52];
        for (let stem = 0; stem < 5; stem += 1) {
            const x = 5 + stem + drawWhole(random, 0, 1);
            const top = drawWhole(random, 7, 9);
            for (let y = top; y < 16; y += 1) set(x, y, stems[stem % 2]);
            //  Each head drooped over to one side.
            const side = stem < 3 ? -1 : 1;
            const head = heads[drawWhole(random, 0, 3)];
            set(x + side, top, head);
            set(x + side, top + 1, head);
            set(x + 2 * side, top + 1, heads[0]);
        }
        for (let x = 6; x <= 10; x += 1) set(x, 12, 0x8c7a54);
        set(7, 15, leaves[1]);
    },
);

/** Bare soil heaped over a grave, darker than the path, with a few
 *  stones in it. */
export const graveSoil = definePixelTexture({
    name: "grave-soil",
    width: 16,
    height: 16,
    normalScale: 0.6,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const isStone = random() < 0.04;
                color.setPixel(
                    x,
                    y,
                    isStone ? stone[3] : soil[drawWhole(random, 2, 4)],
                );
                bump.setPixel(x, y, isStone ? 2 : random());
            }
    },
});

/** A headstone's dressed face: near-white limestone, mottled, with grey
 *  flecks, pale enough to read against grass and path with its face in
 *  shade, and to catch the moon at night. */
export const headstone = definePixelTexture({
    name: "headstone",
    width: 16,
    height: 16,
    normalScale: 0.4,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const mottle = createNoise(random, 4);
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const fleck = random() < 0.05;
                const tone = mottle(x / 4, y / 4) > 0.55 ? daisy[1] : daisy[2];
                color.setPixel(x, y, fleck ? stone[5] : tone);
                bump.setPixel(x, y, fleck ? 0.4 : 1);
            }
    },
});

/** The cut of a headstone's cross: the stone's own grey in shadow. */
export const headstoneCarving = definePixelTexture({
    name: "headstone-carving",
    width: 4,
    height: 4,
    paint: ({ size: [width, height], color, random }) => {
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1)
                color.setPixel(x, y, stone[random() < 0.3 ? 1 : 2]);
    },
});

//  A pale headstone with a rounded top and a cut cross is the grave every
//  player knows at a glance, as Stardew Valley's and Graveyard Keeper's
//  are, so it reads as a grave beside the character it replaces.
export const graveProportions = {
    stone: { width: 0.72, height: 1.5, depth: 0.16, lean: 0.1 },
    mound: { width: 0.78, length: 1, height: 0.18 },
};

const archSides = 10;
const moundSides = 6;
const moundRows = 4;

/** The stone's outline, seen from its front: a slab with a round top,
 *  counter-clockwise from its foot, sunk `sink` below the ground. */
function outlineHeadstone(ground: number, sink: number) {
    const { width, height } = graveProportions.stone;
    const radius = width / 2;
    const shoulder = ground + height - radius;
    const outline: [number, number][] = [
        [-radius, ground - sink],
        [radius, ground - sink],
    ];
    for (let side = 0; side <= archSides; side += 1) {
        const angle = (side / archSides) * Math.PI;
        outline.push([
            Math.cos(angle) * radius,
            shoulder + Math.sin(angle) * radius,
        ]);
    }
    return outline;
}

/** The grave's headstone, cross and mound, standing on `ground`. */
export function shapeGrave(ground: number) {
    const builder = createMeshBuilder({ ground });
    const { stone, mound } = graveProportions;
    const lean = createLean(stone.lean, ground);
    const front = stone.depth / 2;
    const back = -front;
    const outline = outlineHeadstone(ground, 0.1);
    const middle: Point = [0, ground + stone.height / 2, front];
    for (let index = 0; index < outline.length; index += 1) {
        const [x0, y0] = outline[index];
        const [x1, y1] = outline[(index + 1) % outline.length];
        builder.addTriangle(
            headstone,
            [lean(middle), lean([x0, y0, front]), lean([x1, y1, front])],
            [
                [middle[0], middle[1]],
                [x0, y0],
                [x1, y1],
            ],
        );
        builder.addTriangle(
            headstone,
            [
                lean([middle[0], middle[1], back]),
                lean([x1, y1, back]),
                lean([x0, y0, back]),
            ],
            [
                [middle[0], middle[1]],
                [x1, y1],
                [x0, y0],
            ],
        );
        const run = Math.hypot(x1 - x0, y1 - y0);
        builder.addQuad(headstone, {
            corners: [
                lean([x0, y0, back]),
                lean([x1, y1, back]),
                lean([x1, y1, front]),
                lean([x0, y0, front]),
            ],
            from: [0, 0],
            to: [run, stone.depth],
        });
    }
    //  The cross is cut a hand below the arch's crown, laid a centimetre
    //  proud of the face so it never flickers into it.
    const face = front + 0.01;
    const crossAt = ground + stone.height - 0.46;
    const cut = (x0: number, y0: number, x1: number, y1: number) =>
        builder.addQuad(headstoneCarving, {
            corners: [
                lean([x0, y0, face]),
                lean([x1, y0, face]),
                lean([x1, y1, face]),
                lean([x0, y1, face]),
            ],
            from: [x0, y0],
            to: [x1, y1],
        });
    cut(-0.035, crossAt - 0.2, 0.035, crossAt + 0.17);
    cut(-0.13, crossAt + 0.03, 0.13, crossAt + 0.1);
    //  The mound is a low barrow at the stone's foot, round across and
    //  sinking to the ground at its far end, all above the ground, so no
    //  buried part shows through it.
    const foot = ground - 0.02;
    const rise = (across: number, along: number) =>
        foot + mound.height * (1 - 4 * across * across) * (1 - along * along);
    for (let row = 0; row < moundRows; row += 1)
        for (let column = 0; column < moundSides; column += 1) {
            const a0 = column / moundSides - 0.5;
            const a1 = (column + 1) / moundSides - 0.5;
            const l0 = row / moundRows;
            const l1 = (row + 1) / moundRows;
            const [x0, x1] = [a0 * mound.width, a1 * mound.width];
            const [z0, z1] = [l0 * mound.length, l1 * mound.length];
            builder.addQuad(graveSoil, {
                corners: [
                    [x0, rise(a0, l1), z1],
                    [x1, rise(a1, l1), z1],
                    [x1, rise(a1, l0), z0],
                    [x0, rise(a0, l0), z0],
                ],
                from: [x0, -z1],
                to: [x1, -z0],
            });
        }
    return builder.build();
}

/** What `GraveMarker` takes. */
export interface GraveMarkerProps {
    /** The ground's height under the stone, in the marker's own space. */
    ground: number;
    /** Whether wilted flowers lie at the stone's foot. */
    flowers: boolean;
}

/** The grave's headstone, mound and flowers, standing on `ground`. */
export function GraveMarker({ ground, flowers }: GraveMarkerProps) {
    const parts = useMemo(() => shapeGrave(ground), [ground]);
    const { map } = usePixelTexture(wiltedFlowers);
    const cards = useMemo(
        (): LeafCard[] => [
            {
                position: [0.14, ground + 0.3, 0.2],
                crownCenter: [0.14, ground + 0.3, 0.2],
                size: 0.5,
                rollRadians: 0.1,
                color: new Color(1, 1, 1),
                windWeight: 0.1,
            },
        ],
        [ground],
    );
    return (
        <>
            {parts.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                />
            ))}
            {flowers && (
                <LeafCards cards={cards} map={map} rootDarkening={0.2} />
            )}
        </>
    );
}
