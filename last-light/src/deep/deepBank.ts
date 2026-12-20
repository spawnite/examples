import { cosine, measureLength, sine } from "@spawnite/engine/core";
import {
    BufferGeometry,
    Color,
    Float32BufferAttribute,
    MathUtils,
} from "three";
import { Band } from "../gathering/bands";
import { lineRadius, pinePosition } from "../lantern/land";
import { arenaPastRim } from "../night/table";
import { paintedNight } from "../scenes/forestLooks";
import { bandAirs } from "./DeepAir";
import {
    deepReachWidth,
    readDeepFogNightShare,
    woodsBackdropWidth,
    type HomeFog,
} from "./deepFog";

//  The bank of smoke along the Deep's line, for a camera in the valley.
//  The Deep's own air closes round a camera inside it (`DeepAir.tsx`), and
//  the scene's fog is a distance from the eye, so without more the Deep
//  stands as clear from the valley as the valley round it. A few unlit
//  layers stand past the line, each a ring round the Pine that follows the
//  ground, each hiding a share of what stands behind it: thin at the line,
//  nearly whole past the last, and rising band by band, so the edge reads
//  as a soft bank of the burn's smoke rather than a wall. Valheim's
//  Mistlands and the Swamp read so from outside, a wall of mist the player
//  walks into (from memory).
//  ponytail: unlit layers stand in for a fog by world place, which the
//  scene's fog lacks, and a transparent draw past them sorts over them. An
//  engine fog region that dims every ray through it, particles included,
//  lifts it.

/** One layer of the bank: metres past the line, the share of what is
 *  behind it it hides, and its height over the ground. */
export interface BankLayer {
    depth: number;
    opacity: number;
    height: number;
}

/** The bank's layers from the line out. Together they hide about two thirds
 *  of what stands 25 m past the line and nearly all past 52 m. Estimates
 *  the play check tunes. */
export const bankLayers: readonly BankLayer[] = [
    { depth: 2, opacity: 0.12, height: 26 },
    { depth: 6, opacity: 0.16, height: 30 },
    { depth: 11, opacity: 0.2, height: 34 },
    { depth: 17, opacity: 0.25, height: 39 },
    { depth: 24, opacity: 0.3, height: 44 },
    { depth: 32, opacity: 0.38, height: 50 },
    { depth: 41, opacity: 0.45, height: 56 },
    { depth: 52, opacity: 0.6, height: 62 },
];

/** Segments round each layer's circle: about 8 m a segment at the last
 *  layer, close enough that the ground between two columns stays over
 *  the buried foot. */
export const bankSegments = 512;

/** Metres each layer's foot stands under the ground, so a bump between
 *  two columns shows no gap under it. */
export const bankBuried = 4;

/** The share of what stands `depth` metres past the line that the
 *  layers' own opacities hide, from a camera far outside: the nominal
 *  cover the table sets. The drawn bank also thins at each layer's top,
 *  near the camera and by its noise. */
export function readNominalCover(depth: number): number {
    let through = 1;
    for (const layer of bankLayers)
        if (layer.depth <= depth) through *= 1 - layer.opacity;
    return 1 - through;
}

/** How much of the bank a camera `depthPastLine` metres past the line
 *  sees: whole up to the line, then gone over the same metres the Deep's
 *  air closes its reach in, so the inside keeps its own look. */
export function readBankEyeShare(depthPastLine: number): number {
    return 1 - MathUtils.smoothstep(depthPastLine, 0, deepReachWidth);
}

/** How much of the bank a camera at `eye` sees beside the running homes:
 *  none inside a home's arena, where its night's wall stands and a fight
 *  needs clear air, coming back over the backdrop's width past the wall. */
export function readBankHomeShare(
    eye: { x: number; z: number },
    homes: Iterable<HomeFog>,
): number {
    let hold = 0;
    for (const { x, z, radius, presence } of homes) {
        const wall = radius + arenaPastRim;
        const inside =
            1 -
            MathUtils.smoothstep(
                measureLength(eye.x - x, eye.z - z),
                wall,
                wall + woodsBackdropWidth,
            );
        hold = Math.max(hold, presence * inside);
    }
    return 1 - hold;
}

const firstBand = bandAirs[Band.First];
const dayColor = new Color(firstBand.day.fog.color);
const nightColor = new Color(firstBand.night.fog.color);

/** Metres outside the line over which the bank's colour turns from the
 *  Deep's air, met at the line, to the moonlit air of the valley round
 *  the camera. */
export const bankFarWidth = 60;

/** The share of the valley's night air the bank takes by night, seen
 *  from `bankFarWidth` or farther. Unlit in the Deep's warm night air, it
 *  read as a warm band behind the moonlit trees; the play check tunes it. */
export const bankMoonShare = 0.6;

const moonAir = new Color(paintedNight.fog.color);

/** How far the bank's colour has turned to the valley's night air, for a
 *  camera `depthPastLine` metres past the line: none at the line and
 *  inside, whole from `bankFarWidth` out. */
export function readBankFarShare(depthPastLine: number): number {
    return MathUtils.smoothstep(-depthPastLine, 0, bankFarWidth);
}

/** The bank's colour into `target`, `nightShare` of the way from the
 *  day's to the night's and `farShare` of the way out from the line. At
 *  the line it is the Deep's air drained by the Deep's own grade, about
 *  Rec. 709 luminance as the engine's grade drains it, so walking in
 *  meets the same smoke. Farther out by night it turns toward the
 *  valley's moonlit air. */
export function readBankColorAt(
    nightShare: number,
    farShare: number,
    target: Color,
): Color {
    target.copy(dayColor).lerp(nightColor, nightShare);
    const saturation = MathUtils.lerp(
        firstBand.day.saturation,
        firstBand.night.saturation,
        nightShare,
    );
    const luma = 0.2126 * target.r + 0.7152 * target.g + 0.0722 * target.b;
    return target
        .setRGB(
            MathUtils.lerp(luma, target.r, 1 + saturation),
            MathUtils.lerp(luma, target.g, 1 + saturation),
            MathUtils.lerp(luma, target.b, 1 + saturation),
        )
        .lerp(moonAir, bankMoonShare * nightShare * farShare);
}

/** The bank's colour at the line at a second of the cycle, into
 *  `target`: the Deep's air there as its grade shows it, so walking in
 *  passes into the same smoke. */
export const readBankColor = (cycleSecond: number, target: Color) =>
    readBankColorAt(readDeepFogNightShare(cycleSecond), 0, target);

/** The bank as a scene's last frame drew it: how much of it the camera
 *  saw, and its colour's night and far shares. */
export interface BankSeen {
    share: number;
    nightShare: number;
    farShare: number;
}

const seenByScene = new WeakMap<object, BankSeen>();

/** The bank `scene` last drew, which its `DeepBankDraw` writes each frame and
 *  a camp's smoke reads: none where no bank draws in that scene. */
export function readBankSeen(scene: object): BankSeen {
    let seen = seenByScene.get(scene);
    if (!seen) {
        seen = { share: 0, nightShare: 0, farShare: 0 };
        seenByScene.set(scene, seen);
    }
    return seen;
}

/** Every layer as one ring of quads round the Pine, its foot buried and its
 *  top over the ground `readHeight` gives. The `bank` attribute holds each
 *  vertex's layer opacity and its height up the layer, 0 at the foot and 1
 *  at the top. */
export function createBankGeometry(
    readHeight: (x: number, z: number) => number,
): BufferGeometry {
    const columns = bankSegments + 1;
    const positions: number[] = [];
    const bank: number[] = [];
    const indices: number[] = [];
    bankLayers.forEach(({ depth, opacity, height }, layer) => {
        const radius = lineRadius + depth;
        for (let column = 0; column < columns; column++) {
            const angle = (column / bankSegments) * Math.PI * 2;
            const x = pinePosition.x + cosine(angle) * radius;
            const z = pinePosition.z + sine(angle) * radius;
            const ground = readHeight(x, z);
            positions.push(x, ground - bankBuried, z, x, ground + height, z);
            bank.push(opacity, 0, opacity, 1);
            if (column === bankSegments) continue;
            const foot = (layer * columns + column) * 2;
            indices.push(
                foot,
                foot + 1,
                foot + 2,
                foot + 1,
                foot + 3,
                foot + 2,
            );
        }
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("bank", new Float32BufferAttribute(bank, 2));
    geometry.setIndex(indices);
    geometry.computeBoundingSphere();
    return geometry;
}

/** Steps a camp's smoke moves in toward the bank's colour, and in the
 *  bank's own hour, so a camera crossing the line or a dusk rewrites it a
 *  few dozen times rather than every frame. */
export const bankSmokeSteps = 8;

/** The share of the bank's colour a smoke column past the line takes while
 *  the camera sees the bank whole. A particle sorts after the bank whatever
 *  its depth, so an unlit column draws over the bank as a pale wisp; in the
 *  bank's colour it reads as part of the smoke. */
export const bankSmokeShare = 0.85;

/** A camp's smoke's steps toward the bank: how far toward its colour,
 *  and its night and far shares, each in `bankSmokeSteps`. */
export type BankSmokeSteps = readonly [
    step: number,
    nightStep: number,
    farStep: number,
];

/** The bank as a camp's smoke reads it, in `bankSmokeSteps`. */
export function readBankSmokeSteps({
    share,
    nightShare,
    farShare,
}: BankSeen): BankSmokeSteps {
    return [
        Math.round(share * bankSmokeSteps),
        Math.round(nightShare * bankSmokeSteps),
        Math.round(farShare * bankSmokeSteps),
    ];
}

const smokeBank = new Color();

/** `smoke` turned toward the bank's colour by `steps`, into `target`. */
export function readSmokeInBank(
    smoke: Color,
    [step, nightStep, farStep]: BankSmokeSteps,
    target: Color,
): Color {
    return target
        .copy(smoke)
        .lerp(
            readBankColorAt(
                nightStep / bankSmokeSteps,
                farStep / bankSmokeSteps,
                smokeBank,
            ),
            (bankSmokeShare * step) / bankSmokeSteps,
        );
}
