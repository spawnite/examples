import {
    setExposureWeight,
    type StretchedBillboardSettings,
} from "@spawnite/engine";
import {
    AdditiveBlending,
    CustomBlending,
    MeshBasicMaterial,
    OneFactor,
    OneMinusSrcAlphaFactor,
    MeshStandardMaterial,
    type Material,
    type Texture,
} from "three";
import {
    Bezier,
    ColorOverLife,
    ConstantColor,
    ConstantValue,
    Gradient,
    PiecewiseBezier,
    SizeOverLife,
    Vector3,
    Vector4,
} from "three.quarks";
import { readGreyFireLick } from "../carEffects/carFireSprite";
import { readPuff, readSoftDot } from "./effectSprites";

/** Additive and held through the exposure, so a particle fades as its
 *  colour falls to black and glows as authored at any hour. */
function glowMaterial(map: Texture): Material {
    const material = new MeshBasicMaterial({
        map,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        toneMapped: false,
    });
    setExposureWeight(material, 0);
    return material;
}

let sparkMaterial: Material | undefined;
let hitSparkMaterial: MeshBasicMaterial | undefined;
let flameMaterial: Material | undefined;

/** The one material every spark effect draws with, so their particles
 *  share one batch and one draw. */
export function readSparkMaterial() {
    sparkMaterial ??= glowMaterial(readSoftDot());
    return sparkMaterial;
}

/** A hit's sparks: blended, so hot metal's orange holds over the pale sand
 *  and the ball's white panels, where an added glow would be white. */
export function readHitSparkMaterial() {
    if (!hitSparkMaterial) {
        hitSparkMaterial = new MeshBasicMaterial({
            map: readSoftDot(),
            transparent: true,
            depthWrite: false,
            toneMapped: false,
        });
        setExposureWeight(hitSparkMaterial, 0);
    }
    return hitSparkMaterial;
}

/** The flame puffs' material: the car's lick of fire, so each puff has the
 *  fire's white core and torn edge. Drawn over what is behind it with its
 *  colour premultiplied by its cover, whole where the lick is whole, so it
 *  keeps its orange over the sand where an added glow alone pales to a
 *  peach, and its colour past 1 still glows. Held through the exposure, as
 *  the glows are. */
export function readFlameMaterial() {
    if (!flameMaterial) {
        const made = new MeshBasicMaterial({
            map: readGreyFireLick(),
            transparent: true,
            depthWrite: false,
            blending: CustomBlending,
            blendSrc: OneFactor,
            blendDst: OneMinusSrcAlphaFactor,
            toneMapped: false,
        });
        setExposureWeight(made, 0);
        flameMaterial = made;
    }
    return flameMaterial;
}

/** Colour and cover from whole to none over a particle's life after
 *  `hold`, together, as a premultiplied flame goes out: one that went to
 *  black and kept its cover would darken what is behind it. */
export function burnOut(hold: number) {
    return new ColorOverLife(
        new Gradient(
            [
                [new Vector3(1, 1, 1), 0],
                [new Vector3(1, 1, 1), hold],
                [new Vector3(0, 0, 0), 1],
            ],
            [
                [1, 0],
                [1, hold],
                [0, 1],
            ],
        ),
    );
}

/** White to black over a particle's life after `hold` of it, its alpha
 *  held: an additive particle's colour times this fades it out. */
export function fadeOut(hold: number) {
    return new ColorOverLife(
        new Gradient(
            [
                [new Vector3(1, 1, 1), 0],
                [new Vector3(1, 1, 1), hold],
                [new Vector3(0, 0, 0), 1],
            ],
            [
                [1, 0],
                [1, 1],
            ],
        ),
    );
}

/** Alpha from whole to none over a particle's life after `hold`, its
 *  colour held: a blended particle's fade. */
export function alphaOut(hold: number) {
    return new ColorOverLife(
        new Gradient(
            [
                [new Vector3(1, 1, 1), 0],
                [new Vector3(1, 1, 1), 1],
            ],
            [
                [1, 0],
                [1, hold],
                [0, 1],
            ],
        ),
    );
}

/** Size from `start` to `end` of the start size over a particle's life. */
export function sizeOver(start: number, end: number) {
    const step = (end - start) / 3;
    return new SizeOverLife(
        new PiecewiseBezier([
            [new Bezier(start, start + step, start + 2 * step, end), 0],
        ]),
    );
}

/** A stretched spark `lengthFactor` widths long along its flight, and
 *  at least 2 across the view, so one flying at the camera keeps a streak. */
export function stretched(
    speedFactor: number,
    lengthFactor: number,
): StretchedBillboardSettings {
    return { speedFactor, lengthFactor, minLengthFactor: 2 };
}

/** One burst at the effect's start of `count` particles. */
export function burstOf(count: number) {
    return [
        {
            time: 0,
            count: new ConstantValue(count),
            cycle: 1,
            interval: 1,
            probability: 1,
        },
    ];
}

let sandMaterial: Material | undefined;

/** The sand a car throws, lit by the court's lights as the floor is: one
 *  material, so every spray and puff of it shares one draw. */
export function readSandMaterial() {
    sandMaterial ??= new MeshStandardMaterial({
        map: readPuff(),
        color: "#f4d9ae",
        transparent: true,
        depthWrite: false,
        roughness: 1,
    });
    return sandMaterial;
}

/** The sand a car lifts, a share of the material's pale one: a step
 *  lighter than the floor, so it shows over it. */
const liftedTone = [1, 0.74, 0.39] as const;
/** The sand a landing kicks up: paler and whiter than the lifted sand,
 *  so it stands off the floor in the car's own shadow. */
export const kickedTone = [1.4, 1.22, 0.95] as const;

/** Sand of `tone`, at `alpha` of its cover. */
export function liftedSand(
    alpha: number,
    tone: readonly [red: number, green: number, blue: number] = liftedTone,
) {
    return new ConstantColor(new Vector4(...tone, alpha));
}
