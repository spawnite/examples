import { useFrame, useThree } from "@react-three/fiber";
import {
    LookVolume,
    type LookVolumeKey,
    type LookVolumeValues,
} from "@spawnite/engine";
import { useMemo, useRef, useState } from "react";
import {
    type Camera,
    Color,
    MathUtils,
    Vector3,
    type ColorRepresentation,
    type Vector3Like,
} from "three";
import { Band, readBand, readDepthPastLine } from "../gathering/bands";
import { readCycleHour } from "../night/clock";
import {
    bandAirSteps,
    deepAirNightKeys,
    readBandAirStep,
    readDeepFogCrossing,
    readDeepFogNightShare,
    readDeepViewDepth,
} from "./deepFog";

//  The Deep's air round the player, band by band: past the line the scene's
//  look turns to the burn's over the metres its fog closes in, by day and
//  by night, as Valheim turns its whole environment on entering the Swamp
//  or the Mistlands (from memory). Each band deeper burned hotter, so its air
//  holds more of the fire's haze: by day one grey-brown smoke that closes
//  and darkens band by band, and by night a moonlit smoke, grey-brown
//  where the bowl's night is blue-black, which the black trunks stand
//  against. The light mask keeps the share of the sun and the moon each
//  band takes (`forestDark.ts`). Its keys stand at the forest's
//  own (`forestLooks.ts`), so the Deep turns with the hour as the wood
//  round it does.

/** Whether `position` stands past the line, in the Deep, as the bands,
 *  the beds and the HUD's line read it. */
export function isInDeep(position: Vector3Like) {
    return readBand(position.x, position.z) !== Band.Woods;
}

/** One band's air at one hour: its fog, its height fog, its grade and its
 *  frame's edge. */
export interface BandAir {
    fog: { color: string; near: number; far: number };
    air: string;
    airOpacity: number;
    /** Metres from the eye where the height fog starts, and its density
     *  there. */
    airStart: number;
    airDensity: number;
    saturation: number;
    tint: string;
    /** The grade's brightness. */
    dim: number;
    /** The grade's contrast, signed about 0: under 0 lifts the darks. */
    contrast: number;
    edge: number;
}

/** How much of the night grade's drain what burns is held out of, so an
 *  ember, a creature's lit crack and a glint in the char keep their orange
 *  while the world round them greys: a crack's lip read 113, 62, 52 at none and 137,
 *  37, 5 at 0.8, against the wood's 139, 43, 8. The keys take it
 *  by their night share, none by day. An estimate the play check tunes. */
const nightVividProtection = 0.8;

/** `air` as a key's look, at `nightShare` of the way from the day's to the
 *  night's. */
function readAirLook(
    {
        fog,
        air,
        airOpacity,
        airStart,
        airDensity,
        saturation,
        tint,
        dim,
        contrast,
        edge,
    }: BandAir,
    nightShare: number,
): LookVolumeValues {
    return {
        fog,
        //  Measured from the Deep's floor, the valley's ground past the
        //  line, 0 to 60 m up, where the bowl's measures from its lake.
        heightFog: {
            color: air,
            maxOpacity: airOpacity,
            start: airStart,
            density: airDensity,
            height: airFloor,
            falloff: airFalloff,
            //  The engine's sky takes the air at one and a half times the
            //  fog's far end; a painted panorama takes none.
            skyDistance: fog.far * 1.5,
            //  One colour near and far: the smoke holds its colour.
            farColor: air,
            farDistance: fog.far,
        },
        grading: {
            saturation,
            tint,
            brightness: dim,
            contrast,
            vividProtection: nightVividProtection * nightShare,
        },
        vignette: { darkness: edge },
    };
}

const mixColor = (
    from: ColorRepresentation,
    to: ColorRepresentation,
    share: number,
) => `#${new Color(from).lerp(new Color(to), share).getHexString()}`;
const mix = (from: number, to: number, share: number) =>
    from + (to - from) * share;

/** The height the Deep's height fog is measured from, and how fast it
 *  thins with height above it. */
const airFloor = 0;
const airFalloff = 0.012;

/** `day` turned `share` of the way to `night`: the dusk's and the dawn's
 *  air between the two. */
function mixAir(day: BandAir, night: BandAir, share: number): BandAir {
    return {
        fog: {
            color: mixColor(day.fog.color, night.fog.color, share),
            near: mix(day.fog.near, night.fog.near, share),
            far: mix(day.fog.far, night.fog.far, share),
        },
        air: mixColor(day.air, night.air, share),
        airOpacity: mix(day.airOpacity, night.airOpacity, share),
        airStart: mix(day.airStart, night.airStart, share),
        airDensity: mix(day.airDensity, night.airDensity, share),
        saturation: mix(day.saturation, night.saturation, share),
        tint: mixColor(day.tint, night.tint, share),
        dim: mix(day.dim, night.dim, share),
        contrast: mix(day.contrast, night.contrast, share),
        edge: mix(day.edge, night.edge, share),
    };
}

/** Each band's air by day and by night. By day one grey-brown smoke that
 *  darkens, closes and drains band by band, from Deep 1's neutral grey to
 *  Deep 4's dark grey-brown, so the sky darkens with each depth; a hue of
 *  its own each band read as the weather changing. It
 *  stays lighter than the floor and the black trunks at noon, so the frame
 *  reads as day under heavy smoke: Ghost of Tsushima's Kin and 7 Days to
 *  Die's Burnt Forest both lay a lighter air over black wood (from
 *  memory). The grade's contrast lifts the darks more band by band, so the
 *  ash and char at the player's feet keep their detail where they read
 *  black; a deeper band's dimmer sun and smoke still draw it darker. At
 *  noon the frame reads 64 to 46 mean luma from Deep 1 to Deep 4, against
 *  the bowl's 106. By night a moonlit grey-brown smoke where the
 *  bowl's night is blue-black, warmer band by band, as the Burnt Forest
 *  keeps a warm air after dark, under the moonlit night's grade. The
 *  painted panorama's snow past the map stays: it is sky, which no look
 *  volume blends. A charcoal air half as light read the floor and
 *  the trunks as one black. Every value is an estimate the play check
 *  tunes. */
export const bandAirs: Record<
    Exclude<Band, Band.Woods>,
    { day: BandAir; night: BandAir }
> = {
    //  A ground fire under a living stand: a neutral grey smoke, the colour
    //  a third gone.
    [Band.First]: {
        day: {
            fog: { color: "#545250", near: 6, far: 130 },
            air: "#62605e",
            airOpacity: 0.7,
            airStart: 20,
            airDensity: 0.01,
            saturation: -0.3,
            tint: "#eae6e0",
            dim: 0,
            contrast: -0.08,
            edge: 0.55,
        },
        night: {
            fog: { color: "#3a3632", near: 6, far: 120 },
            air: "#46413b",
            airOpacity: 0.7,
            airStart: 15,
            airDensity: 0.012,
            saturation: -0.55,
            tint: "#d6ccc2",
            dim: 0,
            contrast: 0,
            edge: 0.75,
        },
    },
    //  The crown fire's dead stand: a darker grey smoke, half the colour
    //  gone.
    [Band.Second]: {
        day: {
            fog: { color: "#4e4a46", near: 4, far: 120 },
            air: "#5c5854",
            airOpacity: 0.75,
            airStart: 12,
            airDensity: 0.016,
            saturation: -0.5,
            tint: "#ece4d8",
            dim: -0.02,
            contrast: -0.1,
            edge: 0.5,
        },
        night: {
            fog: { color: "#403b36", near: 5, far: 100 },
            air: "#4c463f",
            airOpacity: 0.85,
            airStart: 10,
            airDensity: 0.018,
            saturation: -0.65,
            tint: "#dccdbf",
            dim: 0,
            contrast: 0,
            edge: 0.75,
        },
    },
    //  The heartwood: a closer smoke, a warmer grey-brown.
    [Band.Third]: {
        day: {
            fog: { color: "#48423c", near: 3, far: 100 },
            air: "#56504a",
            airOpacity: 0.8,
            airStart: 8,
            airDensity: 0.022,
            saturation: -0.62,
            tint: "#eee2d2",
            dim: -0.03,
            contrast: -0.12,
            edge: 0.5,
        },
        night: {
            fog: { color: "#463c34", near: 4, far: 85 },
            air: "#54483e",
            airOpacity: 0.88,
            airStart: 6,
            airDensity: 0.024,
            saturation: -0.72,
            tint: "#e2c8b2",
            dim: 0,
            contrast: 0,
            edge: 0.75,
        },
    },
    //  The fire's heart: the closest smoke, a dark grey-brown.
    [Band.Fourth]: {
        day: {
            fog: { color: "#423a34", near: 3, far: 85 },
            air: "#504842",
            airOpacity: 0.85,
            airStart: 5,
            airDensity: 0.028,
            saturation: -0.7,
            tint: "#f0dfcc",
            dim: -0.04,
            contrast: -0.15,
            edge: 0.5,
        },
        night: {
            fog: { color: "#4a3e36", near: 3, far: 70 },
            air: "#584a40",
            airOpacity: 0.9,
            airStart: 4,
            airDensity: 0.03,
            saturation: -0.78,
            tint: "#e6c4aa",
            dim: 0,
            contrast: 0,
            edge: 0.75,
        },
    },
};

/** One band's air through the cycle, keyed at the forest's own seconds,
 *  so each hour holds where the wood's does: the dawn a quarter toward the
 *  night, the dusk two thirds. */
export function readBandAirKeys(
    band: Exclude<Band, Band.Woods>,
): readonly LookVolumeKey[] {
    const { day, night } = bandAirs[band];
    return readAirKeys(day, night);
}

/** An air through the cycle from its day's and its night's, keyed at the
 *  forest's own seconds, as each band's is. */
export function readAirKeys(
    day: BandAir,
    night: BandAir,
): readonly LookVolumeKey[] {
    return deepAirNightKeys.map(([second, nightShare]) => ({
        hour: readCycleHour(second),
        look: readAirLook(
            nightShare === 0
                ? day
                : nightShare === 1
                  ? night
                  : mixAir(day, night, nightShare),
            nightShare,
        ),
    }));
}

/** The burnt bands past the line, from the line out. */
const burntBands = [Band.First, Band.Second, Band.Third, Band.Fourth] as const;

/** Each band's grade step for a camera `depthPastLine` metres past the
 *  line: `last` itself while no band's step has changed, so a frame with
 *  no change allocates nothing, and a new array once one has. */
export function stepBandAirs(
    last: readonly number[],
    depthPastLine: number,
): readonly number[] {
    for (let index = 0; index < burntBands.length; index++)
        if (readBandAirStep(burntBands[index], depthPastLine) !== last[index])
            return burntBands.map((band) =>
                readBandAirStep(band, depthPastLine),
            );
    return last;
}

/** The depth past the line at which `camera` is drawn. */
function readCameraDepth(camera: Camera, eye: Vector3): number {
    camera.getWorldPosition(eye);
    return readDepthPastLine(eye.x, eye.z);
}

/** Each band's step before the camera is first read. */
const noSteps: readonly number[] = burntBands.map(() => -1);

/** The Deep's air: one volume a band, mixed over the shallower band's by
 *  priority. Each band's weight follows the camera's depth past the line,
 *  in the same metres as its fog (`readBandAirStep`), so walking in turns
 *  the grade with the fog and nothing turns at once at the line. The
 *  volumes hold everywhere and take no fade in time: the depth alone sets
 *  the look, so turning back retraces it, and its first render reads the
 *  camera where it stands. Page only, inside `<Views>`.
 *  ponytail: a weight reaches the engine through a React state update, so
 *  the grade follows the camera once that update commits, after the fog
 *  has read the same camera: little on a walk, a frame or more on a jump.
 *  A volume weight the engine reads each frame from a function lifts it. */
export function DeepAir() {
    const camera = useThree((state) => state.camera);
    const eye = useMemo(() => new Vector3(), []);
    const [steps, setSteps] = useState(() =>
        stepBandAirs(noSteps, readCameraDepth(camera, eye)),
    );
    const stepsRef = useRef(steps);
    useFrame(({ camera: drawn }) => {
        const next = stepBandAirs(
            stepsRef.current,
            readCameraDepth(drawn, eye),
        );
        if (next === stepsRef.current) return;
        stepsRef.current = next;
        setSteps(next);
    });
    return (
        <>
            {burntBands.map((band, index) => (
                <LookVolume
                    key={band}
                    priority={band}
                    contains={isAnywhere}
                    weight={steps[index] / bandAirSteps}
                    dayLooks={bandAirKeys[band]}
                    fadeInSeconds={0}
                    fadeOutSeconds={0}
                />
            ))}
        </>
    );
}

const isAnywhere = () => true;

/** Each band's keys, made once: the ones `DeepAir` mounts. */
export const bandAirKeys = Object.fromEntries(
    burntBands.map((band) => [band, readBandAirKeys(band)]),
) as Record<Exclude<Band, Band.Woods>, readonly LookVolumeKey[]>;

interface DeepFogFrameOptions {
    depthPastLine: number;
    cycleSecond: number;
    fullReach: number;
    dedicatedViewDepth?: number;
}

interface DeepFogFrame {
    share: number;
    viewDepth: number;
}

const bandFogColors = burntBands.map((band) => ({
    day: new Color(bandAirs[band].day.fog.color),
    night: new Color(bandAirs[band].night.fog.color),
}));
const nightFogColor = new Color();

/** The dedicated night sky meets the ground fog's green-grey upper edge:
 *  on screen at the held Depth 4 eye, the band's top reads within 4 levels
 *  of the closed sky. */
const dedicatedNightFogColor = new Color("#2b3b35");

/** The closing smoke and camera reach for the same frame. */
export function readDeepFogFrame(
    {
        depthPastLine,
        cycleSecond,
        fullReach,
        dedicatedViewDepth,
    }: DeepFogFrameOptions,
    color: Color,
): DeepFogFrame {
    const crossing = readDeepFogCrossing(depthPastLine);
    const share = dedicatedViewDepth === undefined ? crossing.backdropShare : 1;
    if (share === 0) return { share, viewDepth: fullReach };
    const nightShare = readDeepFogNightShare(cycleSecond);

    if (dedicatedViewDepth !== undefined) {
        const deepest = bandFogColors[Band.Fourth - Band.First];
        color.copy(deepest.day).lerp(dedicatedNightFogColor, nightShare);
        return { share, viewDepth: dedicatedViewDepth };
    }

    const { fromBand, toBand, bandShare, reachShare } = crossing;
    const from = bandFogColors[fromBand - Band.First];
    const to = bandFogColors[toBand - Band.First];
    color
        .copy(from.day)
        .lerp(to.day, bandShare)
        .lerp(
            nightFogColor.copy(from.night).lerp(to.night, bandShare),
            nightShare,
        );
    const settledReach = Math.min(fullReach, readDeepViewDepth(cycleSecond));
    return {
        share,
        viewDepth: MathUtils.lerp(fullReach, settledReach, reachShare),
    };
}
