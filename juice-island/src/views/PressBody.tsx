import { type BufferGeometry, Color } from "three";
import { useJuicery } from "./ChainViews";
import { readPressSpeedTier } from "./pressHut";
import { GrowAxes, useGrowIn } from "./Rising";
import {
    addLathe,
    addPost,
    type Builder,
    finishGeometry,
    type Point,
    woodworkMaterial,
} from "./woodwork";

//  What a press's body wears for its speed upgrades, under the roof the
//  tiers raise: a brass hoop round the vat for each, and the hut's posts
//  a little stouter, as a tycoon's station gains trim and bulk as it
//  levels. Only the newest piece grows in as its upgrade lands.

const brass = new Color("#e2a83c");

/** Each hoop's height up the vat, as a share of it, the vat's radius
 *  there, and how far a hoop stands proud of the wood and how tall it
 *  is. */
const hoopShares = [0.36, 0.64];
const hoopRadius = 0.72;
const hoopProud = 0.05;
const hoopHeight = 0.13;
/** The vat's height, as the kit's barrel stands at the press's scale. */
const vatHeight = 1.35;

const builtHoops = new Map<number, BufferGeometry>();

/** Hoop `index` round a vat whose foot is at the origin. */
function buildHoop(index: number) {
    const cached = builtHoops.get(index);
    if (cached) return cached;
    const builder: Builder = { positions: [], colours: [] };
    const height = hoopShares[index] * vatHeight;
    const outer = hoopRadius + hoopProud;
    addLathe(builder, {
        outline: [
            [hoopRadius, height - hoopHeight / 2],
            [outer, height - hoopHeight / 2],
            [outer, height + hoopHeight / 2],
            [hoopRadius, height + hoopHeight / 2],
        ],
        segments: 20,
        at: [0, 0, 0],
        colourAt: () => brass,
    });
    const geometry = finishGeometry(builder);
    builtHoops.set(index, geometry);
    return geometry;
}

export interface PressHoopsProps {
    /** The vat's foot, on its stand. */
    foot: Point;
}

/** A brass hoop round the vat for each speed upgrade the island owns. */
export function PressHoops({ foot }: PressHoopsProps) {
    const juicery = useJuicery();
    const tier = readPressSpeedTier(juicery);
    const grown = useGrowIn(juicery && `${tier}`);
    if (tier === 0) return null;
    const top = tier - 1;
    const height = hoopShares[top] * vatHeight;
    return (
        <group position={foot}>
            {Array.from({ length: top }, (_, index) => (
                <BodyMesh key={index} geometry={buildHoop(index)} />
            ))}
            <group ref={grown} position-y={height}>
                <group position-y={-height}>
                    <BodyMesh geometry={buildHoop(top)} />
                </group>
            </group>
        </group>
    );
}

/** Each post's radius over the hut's own for each speed upgrade. */
const sleeveGains = [0.06, 0.12];

const builtSleeves = new Map<string, BufferGeometry>();

export interface PressPostSleevesProps {
    /** The hut's id, which keys its built sleeves. */
    hut: number;
    /** Each post's foot. */
    feet: readonly Point[];
    radius: number;
    height: number;
}

/** The sleeves round every post of hut `hut` for speed upgrade `index`,
 *  standing up from the plateau at the origin. */
function buildSleeves(
    { hut, feet, radius, height }: PressPostSleevesProps,
    index: number,
) {
    const key = `${hut}:${index}`;
    const cached = builtSleeves.get(key);
    if (cached) return cached;
    const builder: Builder = { positions: [], colours: [] };
    for (const [x, , z] of feet)
        addPost(builder, {
            foot: [x, 0, z],
            radius: radius + sleeveGains[index],
            height,
        });
    const geometry = finishGeometry(builder);
    builtSleeves.set(key, geometry);
    return geometry;
}

/** The hut's posts, a little stouter for each speed upgrade the island
 *  owns, the newest growing up from the ground as it lands. */
export function PressPostSleeves(sleeves: PressPostSleevesProps) {
    const juicery = useJuicery();
    const tier = readPressSpeedTier(juicery);
    const grown = useGrowIn(juicery && `${tier}`, GrowAxes.Up);
    if (tier === 0) return null;
    const top = tier - 1;
    const floor = sleeves.feet[0][1];
    return (
        <group position-y={floor}>
            {Array.from({ length: top }, (_, index) => (
                <BodyMesh key={index} geometry={buildSleeves(sleeves, index)} />
            ))}
            <group ref={grown}>
                <BodyMesh geometry={buildSleeves(sleeves, top)} />
            </group>
        </group>
    );
}

interface BodyMeshProps {
    geometry: BufferGeometry;
}

//  Too small to cast a shadow worth its draw: the hut's own posts cast
//  the posts' shadow.
function BodyMesh({ geometry }: BodyMeshProps) {
    return (
        <mesh geometry={geometry} material={woodworkMaterial} receiveShadow />
    );
}
