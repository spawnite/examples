import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
    Emitter,
    Entity,
    InstancedModel,
    registerGlowSprite,
    useLookDaylight,
    useWorld,
    type DetailLevel,
    type InstancePlacement,
    type ModelMaterial,
} from "@spawnite/engine";
import { Color, Vector3 } from "three";
import models from "../models.json";
import {
    fallenGlowShare,
    heartStumpAt,
    heartStumpCollider,
    heartStumpFoot,
    heartStumpGlowShare,
    heartStumpNight,
    heartStumpKind,
    heartStumpLevels,
    heartStumpMeasures,
    heartStumpSolidModel,
    setHeartStumpGlow,
} from "../content/heart-stump";
import type * as HeartStumpMaterial from "../content/heartStumpMaterial";
import { Band } from "../gathering/bands";
import { bandAirs } from "../deep/DeepAir";
import { campSmoke } from "../particles/effectFiles";
import { nightScreenExposure } from "../scenes/forestLooks";
import { faceAlong } from "./yardFit";
import { pickSmokeRates } from "./smokeReach";
import { placeInYard, type HeartSite } from "./sites";
import { LampLight } from "../lantern/LampLight";

//  The Heart's yard: open ash ground round its stump, the stump's hollow
//  facing the gate's side with the chest in its mouth. The stump stands
//  solid by its baked mesh, and its hollow glows from the state every page
//  holds: bright while the warden stands, its embers dull once it falls.

/** Metres in from the hollow's mouth, and up from its floor, where its
 *  glow's point stands: over the coals, under the arch. */
const hollowGlow = { in: 0.55, lift: 1.1 };
/** Metres up from the ground where the crown's smoke stands: over the
 *  embers in the broken top's cavity. */
const crownLift = 8.4;
/** The crown's smoke by day and by night, a darker grey than the burnt
 *  camps' by day so the column reads as smoke rather than steam, and the
 *  steps it darkens by through the dusk, so a column already risen reads
 *  dark against the night rather than as a pale cloud. */
const daySmoke = new Color(0.3, 0.29, 0.28);
const nightSmoke = new Color(0.03, 0.034, 0.045);
const smokeColorSteps = 24;
/** The hollow's light: the coals' orange, warm on the stump's foot, the
 *  chest and a fighter before the mouth, no shadow. */
export const hollowLightColor = "#ff6a24";
const hollowLight = { intensity: 7, fallenIntensity: 1.2, reach: 13 };
/** Seconds the glow takes to settle to the site's state. */
const glowSeconds = 1.6;
/** Seconds between reads of the crown smoke's reach. */
const smokePickSeconds = 0.5;
const cameraAt = new Vector3();
const noRates: ReadonlyMap<number, number> = new Map();

/** Where `site`'s stump stands and turns, and where its solid and its
 *  hollow's glow stand. A tree grows upright, so it stands level whatever
 *  the ash's slope: the engine seats a leaning copy on its lowest point,
 *  which would lift its foot off the ground on the slope's high side. */
export function layHeartStump(
    site: HeartSite,
    readHeight: (x: number, z: number) => number,
) {
    const model = models["heart-stump"];
    const at = placeInYard(site, heartStumpAt);
    const yaw = faceAlong(site.gateBearing);
    const mouth =
        heartStumpMeasures.footRadius *
        Math.cos((heartStumpMeasures.mouthHalfDegrees * Math.PI) / 180);
    //  The stump's origin stands on the ground at the hollow's middle, so
    //  its bed of coals lies on the ash inside, neither buried nor
    //  floating; its foot reaches far enough below to meet the ash all
    //  round under the yard's slope.
    const inside = mouth - heartStumpMeasures.hollowDepth / 2;
    const ground = readHeight(
        at.x + inside * Math.sin(yaw),
        at.z + inside * Math.cos(yaw),
    );
    //  A copy stands on its lowest point, its foot's skirt below the
    //  ground, and the solid's foot reaches as deep.
    const position: [number, number, number] = [
        at.x,
        ground + model.bounds.min[1],
        at.z,
    ];
    const stump: InstancePlacement = { position, yawRadians: yaw };
    const glow = new Vector3(0, hollowGlow.lift, mouth - hollowGlow.in)
        .applyAxisAngle(new Vector3(0, 1, 0), yaw)
        .add(new Vector3(at.x, ground, at.z));
    return {
        stump,
        foot: new Vector3(at.x, ground, at.z),
        //  An entity's model faces its front a half turn round from a
        //  copy's.
        solid: {
            position,
            rotation: [0, yaw + Math.PI, 0] as [number, number, number],
        },
        glow: [glow.x, glow.y, glow.z] as [number, number, number],
        crown: [at.x, ground + crownLift, at.z] as [number, number, number],
    };
}

/** What `HeartYards` takes. */
interface HeartYardsProps {
    sites: readonly HeartSite[];
    readHeight: (x: number, z: number) => number;
}

/** The smoke the Heart stands in, its band's at night, the thickest, which
 *  the stump's embers outburn. */
const { fog: heartFog, ...heartAir } = bandAirs[Band.Fourth].night;
const heartSmoke = {
    near: heartFog.near,
    far: heartFog.far,
    start: heartAir.airStart,
    density: heartAir.airDensity,
    opacity: heartAir.airOpacity,
};

/** The stump's material once its code has landed, and its one fetch. */
let landed: ModelMaterial | undefined;
let loading: Promise<ModelMaterial> | undefined;

/** Fetches the stump's material code, once a page. */
function loadHeartStumpMaterial() {
    loading ??= import("../content/heartStumpMaterial").then(
        ({ createHeartStumpMaterial }: typeof HeartStumpMaterial) =>
            (landed = createHeartStumpMaterial({
                share: heartStumpGlowShare,
                fallenShare: fallenGlowShare,
                foot: heartStumpFoot,
                night: heartStumpNight,
                nightExposure: nightScreenExposure,
                smoke: heartSmoke,
            })),
    );
    return loading;
}

/** The stump's material, or none until its code lands: the stump draws a
 *  moment after its solid stands, far from where a player starts. A failed
 *  fetch stops the page on the game's failure screen, whose button
 *  reloads, since a browser keeps a failed import's answer for the page's
 *  life, as the ore seams' does (`gathering/OreSeams.tsx`). */
function useHeartStumpMaterial() {
    const [material, setMaterial] = useState(() => landed);
    const [failure, setFailure] = useState<Error | null>(null);
    useEffect(() => {
        if (material) return;
        let isLive = true;
        loadHeartStumpMaterial().then(
            (made) => {
                if (isLive) setMaterial(() => made);
            },
            (cause: unknown) => {
                if (isLive)
                    setFailure(
                        new Error(
                            "The Heart's stump could not load its material's code. Reload the page to try again.",
                            { cause },
                        ),
                    );
            },
        );
        return () => {
            isLive = false;
        };
    }, [material]);
    if (failure) throw failure;
    return material;
}

/** Each Heart's stump, drawn near and far, and its solid. */
export function HeartYards({ sites, readHeight }: HeartYardsProps) {
    const laid = useMemo(
        () => sites.map((site) => layHeartStump(site, readHeight)),
        [sites, readHeight],
    );
    useLayoutEffect(() => {
        if (laid.length > 0) heartStumpFoot.value.copy(laid[0].foot);
    }, [laid]);
    const material = useHeartStumpMaterial();
    const levels = useMemo(
        () =>
            material
                ? heartStumpLevels.map(
                      ({ model, distance, castShadow }): DetailLevel => ({
                          model,
                          distance,
                          castShadow,
                          material,
                      }),
                  )
                : heartStumpLevels,
        [material],
    );
    return (
        <>
            {material && (
                <InstancedModel
                    {...heartStumpKind}
                    levels={levels}
                    material={material}
                    instances={laid.map(({ stump }) => stump)}
                />
            )}
            {laid.map(({ solid }) => (
                <Entity
                    key={solid.position.join(",")}
                    name="Heart stump"
                    position={solid.position}
                    rotation={solid.rotation}
                    model={heartStumpSolidModel}
                    collider={heartStumpCollider}
                    view={false}
                />
            ))}
        </>
    );
}

/** What `HeartGlow` takes: the hollow's point, the crown's for its
 *  smoke, whether its guardian stands, and whether its light stands among
 *  the nearest yards'. */
interface HeartGlowProps {
    at: readonly [number, number, number];
    crown: readonly [number, number, number];
    isLit: boolean;
    hasLight: boolean;
}

/** The hollow's glow: the stump's embers eased to the site's state, its
 *  far point, its light and the smoke off its crown while it burns. */
export function HeartGlow({ at, crown, isLit, hasLight }: HeartGlowProps) {
    const world = useWorld();
    const share = useRef(isLit ? 1 : fallenGlowShare);
    //  The smoke's rate, as a camp's: whole within the reach a player
    //  sees a column from, fading out past it, none past its leave reach.
    const [smokeRate, setSmokeRate] = useState<number | null>(null);
    const smokeWait = useRef(0);
    const daylight = useLookDaylight();
    const [smokeStep, setSmokeStep] = useState(0);
    useFrame(({ camera }, deltaSeconds) => {
        const target = isLit ? 1 : fallenGlowShare;
        share.current +=
            (target - share.current) *
            Math.min(1, deltaSeconds / (glowSeconds / 3));
        setHeartStumpGlow(share.current);
        heartStumpNight.value = Math.min(1, Math.max(0, daylight.nightShare));
        smokeWait.current -= deltaSeconds;
        if (smokeWait.current > 0) return;
        smokeWait.current = smokePickSeconds;
        camera.getWorldPosition(cameraAt);
        const shown = smokeRate === null ? noRates : new Map([[0, smokeRate]]);
        const rate = pickSmokeRates([crown], cameraAt, shown).get(0) ?? null;
        if (rate !== smokeRate) setSmokeRate(rate);
        const night = Math.min(1, Math.max(0, daylight.nightShare));
        const step = Math.round(night * smokeColorSteps);
        if (step !== smokeStep) setSmokeStep(step);
    });
    const smokeColor = useMemo(
        () =>
            new Color().lerpColors(
                daySmoke,
                nightSmoke,
                smokeStep / smokeColorSteps,
            ),
        [smokeStep],
    );
    useLayoutEffect(() => {
        if (!isLit) return;
        //  The far point: the hollow read as one ember at every hour. The
        //  shader holds it at 10 px and fades it as its own size grows to
        //  20 px: at 150 m it stays drawn through the 52-degree rifle scope
        //  at 1080 px and the 90-degree lens at 2160 px (about 13 px), and
        //  on the 90-degree lens at 900 px it fades out between 80 and
        //  40 m, where the coals themselves read.
        return registerGlowSprite(world, {
            position: new Vector3(...at),
            color: hollowLightColor,
            intensity: 6,
            size: 1,
            minPixels: 10,
        });
    }, [world, at, isLit]);
    return (
        <>
            {isLit && smokeRate !== null && (
                //  Turned so the effect's cone, along its own -z, points
                //  up. By day only, as a camp's: unlit, a column over the
                //  dark reads as a pale cloud. Paused while no camera sees
                //  it.
                <group position={crown} rotation-x={Math.PI / 2}>
                    <Emitter
                        effect={campSmoke}
                        color={smokeColor}
                        rateMultiplier={{ day: smokeRate, night: 0 }}
                        cullingMode="pause"
                    />
                </group>
            )}
            <group position={at}>
                {hasLight && (
                    <LampLight
                        color={hollowLightColor}
                        intensity={
                            isLit
                                ? hollowLight.intensity
                                : hollowLight.fallenIntensity
                        }
                        distance={hollowLight.reach}
                        decay={1}
                        flicker={0.18}
                        priority={1}
                        cue
                    />
                )}
            </group>
        </>
    );
}
