import { useEffect, useMemo } from "react";
import { Color, type BufferGeometry } from "three";
import { ModelView, useWorldRead, Views } from "@spawnite/engine";
import { readBrand } from "../brand/brandRecord";
import { nameSignatureModel } from "../brand/brand";
import { countFairsTaken, readFestival } from "../dock/festival";
import { Palette, palettes } from "../brand/palettes";
import {
    addBox,
    addPost,
    addQuad,
    addTriangle,
    finishGeometry,
    type Builder,
    type Point,
    woodworkMaterial,
} from "./woodwork";
import { paintLettering } from "./lettering";

//  The brand's sign at the dock's foot, facing the beach and the
//  camera, +z: a cream board on a post, bordered in the brand's label,
//  its name in dark lettering and its signature juice's bottle on its arm,
//  and the label's pennant flying from the post's top once a fair earned
//  it, above the dock's clutter, so the sign and the pennant are one
//  landmark. A gold star on the pennant for each fair of its theme the
//  crew took, as a football club's stars count its titles, so a repeat
//  fair shows at the dock.

const cream = new Color("#f6ecd2");
const boardWood = new Color("#8a5a34");
const postX = 0.78;
const postHeight = 3.4;
const boardBottom = 1.15;
const boardTop = 1.75;
const halfBoard = 0.68;
const front = 0.05;
//  The pennant's size against its first metre: large enough that its stars
//  read from the dock's work camera.
const pennantScale = 1.6;
const starGold = new Color("#f4c534");
const starRadius = 0.07 * pennantScale;
//  ponytail: five stars at most, three down the hoist and two along the
//  fly, where the pennant still holds a star; the fair's sheet gives the
//  count past five. A numeral on the cloth if crews take a theme more.
const starSpots: readonly [number, number][] = [
    [0.1, -0.11],
    [0.1, -0.28],
    [0.1, -0.45],
    [0.56, -0.28],
    [0.72, -0.28],
];

interface SignState {
    palette: Palette;
    hasPennant: boolean;
    stars: number;
}

/** A five-pointed star facing +z, its centre at `centre`. */
function addStar(builder: Builder, centre: Point) {
    const [x, y, z] = centre;
    const point = (index: number): Point => {
        const radius = index % 2 === 0 ? starRadius : starRadius * 0.45;
        const angle = Math.PI / 2 + (index * Math.PI) / 5;
        return [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, z];
    };
    for (let index = 0; index < 10; index++)
        addTriangle(builder, {
            corners: [centre, point(index), point(index + 1)],
            colour: starGold,
        });
}

const sliceRadius = 0.12 * pennantScale;
const sliceSegments = 8;
const pith = new Color("#fbf6dc");

/** Part of a disc facing +z, fanned from `centre`. */
function addDisc(
    builder: Builder,
    centre: Point,
    { radius, colour, from = 0, to = Math.PI * 2 }: DiscOptions,
) {
    const [x, y, z] = centre;
    const steps = Math.max(2, Math.ceil(((to - from) / (Math.PI * 2)) * 24));
    const point = (index: number): Point => {
        const angle = from + ((to - from) * index) / steps;
        return [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, z];
    };
    for (let index = 0; index < steps; index++)
        addTriangle(builder, {
            corners: [centre, point(index), point(index + 1)],
            colour,
        });
}

interface DiscOptions {
    radius: number;
    colour: Color;
    from?: number;
    to?: number;
}

interface SliceOptions {
    centre: Point;
    /** The theme's fruit, which its rind darkens. */
    flesh: Color;
}

/** The theme's fruit cut across, as the fair-pennant icon draws it: a
 *  rind, its pale pith, and eight wedges of flesh round a pale core. */
function addSlice(builder: Builder, { centre, flesh }: SliceOptions) {
    const [x, y, z] = centre;
    const rind = flesh.clone().multiplyScalar(0.62);
    addDisc(builder, centre, { radius: sliceRadius, colour: rind });
    addDisc(builder, [x, y, z + 0.001], {
        radius: sliceRadius * 0.86,
        colour: pith,
    });
    const wedge = (Math.PI * 2) / sliceSegments;
    for (let index = 0; index < sliceSegments; index++)
        addDisc(builder, [x, y, z + 0.002], {
            radius: sliceRadius * 0.78,
            colour: flesh,
            from: index * wedge + wedge * 0.08,
            to: (index + 1) * wedge - wedge * 0.08,
        });
    addDisc(builder, [x, y, z + 0.003], {
        radius: sliceRadius * 0.12,
        colour: pith,
    });
}

function buildSign({ palette, hasPennant, stars }: SignState) {
    const builder: Builder = { positions: [], colours: [] };
    const row = palettes[palette];
    addPost(builder, {
        foot: [postX, 0, 0],
        height: postHeight,
        radius: 0.07,
    });
    //  An arm from the post's side the board hangs from.
    addBox(builder, {
        foot: [0.05, boardTop + 0.08, 0],
        size: [postX * 2 - 0.05, 0.08, 0.08],
        turn: 0,
        colour: boardWood,
    });
    addBox(builder, {
        foot: [0, boardBottom, 0],
        size: [halfBoard * 2, boardTop - boardBottom, 0.06],
        turn: 0,
        colour: new Color(row.rim),
    });
    addQuad(builder, {
        corners: [
            [-halfBoard + 0.06, boardBottom + 0.06, front],
            [halfBoard - 0.06, boardBottom + 0.06, front],
            [halfBoard - 0.06, boardTop - 0.06, front],
            [-halfBoard + 0.06, boardTop - 0.06, front],
        ],
        colour: cream,
    });
    if (hasPennant && row.pennant) {
        const top = postHeight + 0.02;
        addTriangle(builder, {
            corners: [
                [postX, top, 0],
                [postX, top - 0.55 * pennantScale, 0],
                [postX - pennantScale, top - 0.28 * pennantScale, 0],
            ],
            colour: new Color(row.pennant),
        });
        addSlice(builder, {
            centre: [
                postX - 0.32 * pennantScale,
                top - 0.26 * pennantScale,
                0.01,
            ],
            flesh: new Color(row.emblem ?? row.paper),
        });
        for (const [along, down] of starSpots.slice(0, stars))
            addStar(builder, [
                postX - along * pennantScale,
                top + down * pennantScale,
                0.012,
            ]);
    }
    return finishGeometry(builder);
}

const signs = new Map<string, BufferGeometry>();

/** What the sign shows: its palette, pennant, stars, signature and name. */
function readSign(world: Parameters<typeof readBrand>[0]) {
    const brand = readBrand(world);
    const palette = brand?.palette ?? Palette.Classic;
    const festival = readFestival(world);
    const hasPennant = festival?.pennants.includes(palette) ?? false;
    const stars = countFairsTaken(festival?.plaques ?? [], palette);
    return {
        palette,
        hasPennant,
        stars: Math.min(stars, starSpots.length),
        signature: brand?.signature ?? "",
        name: brand?.name ?? "",
    };
}

export function BrandSign() {
    const { signature, name, ...state } = useWorldRead(readSign);
    const geometry = useMemo(() => {
        const cacheKey = `${state.palette}|${state.hasPennant}|${state.stars}`;
        const cached = signs.get(cacheKey);
        if (cached) return cached;
        const built = buildSign(state);
        signs.set(cacheKey, built);
        return built;
    }, [state.palette, state.hasPennant, state.stars]);
    const model = signature && nameSignatureModel(signature, state.palette);
    const lettering = useMemo(
        () => (name ? paintLettering(name, "#3b2412") : null),
        [name],
    );
    useEffect(
        () => () => {
            lettering?.map?.dispose();
            lettering?.dispose();
        },
        [lettering],
    );
    return (
        <Views>
            <mesh
                name="brand-sign"
                geometry={geometry}
                material={woodworkMaterial}
                castShadow
                receiveShadow
            />
            {lettering && (
                <mesh
                    position={[
                        0.08,
                        (boardBottom + boardTop) / 2,
                        front + 0.01,
                    ]}
                    material={lettering}
                >
                    <planeGeometry args={[1.1, 0.34]} />
                </mesh>
            )}
            {model && (
                <group
                    position={[-halfBoard + 0.24, boardTop + 0.12, 0]}
                    scale={1.3}
                >
                    <ModelView name={model} />
                </group>
            )}
        </Views>
    );
}
