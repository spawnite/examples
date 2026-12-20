import { lazy, Suspense, useEffect, useMemo } from "react";
import { DataTexture, LinearFilter, RGBAFormat } from "three";
import {
    SkyKind,
    Camera,
    CameraTarget,
    CharacterSpawn,
    GroundTrait,
    InstancedModel,
    Landscape,
    type DetailLevel,
    type InstancePlacement,
    type LightMaskOptions,
    type LookPick,
    type ModelMaterial,
    PointLight,
    useQueryFirst,
    useTrait,
    Views,
} from "@spawnite/engine";
import { createFixedDistanceProps } from "./forestEdgeCamera";
import { dusk } from "@spawnite/engine/looks/dusk";
import { night } from "@spawnite/engine/looks/night";
import { noon } from "@spawnite/engine/looks/noon";
import { MeshStandardMaterial } from "three";
//  The register's models by their files, with the colliders their
//  manifest baked, which a room that loads this scene alone reads too.
import "../models";
import { lanternKeeperAvatar } from "../woodsman/forestAvatars";
import { DetailRing } from "../register/DetailRing";
import {
    lanternAt,
    placeBackdrop,
    placeFerns,
    placeStand,
    poolRadius,
    readPoolEdge,
    resinTree,
    rocks,
    shades,
    woodsmanAt,
} from "../register/layout";
import { readSceneTime, SceneTime } from "./sceneTime";
import { bagSlots } from "../inventory/hotbar";
import { GunCrosshair } from "../weapons/GunCrosshair";

//  The dark and the shades are node materials, which import three's
//  WebGPU build; loaded where they first mount, so the game's first load
//  holds none of it, as its build test checks.
const Dark = lazy(async () => ({
    default: (await import("../register/Dark")).Dark,
}));
const Shades = lazy(async () => ({
    default: (await import("../register/Shades")).Shades,
}));

//  A room and `spawnite simulate` load this file alone, so it exports the
//  game's plugins.
export { game } from "../game";

//  Last Light in the painterly low-poly register, a one-day style test:
//  faceted spruces in vertex gradients on a floor painted in flat colours,
//  thick coloured air, and at night a lantern's pool with a hard edge and
//  the dark lying past it as a near-black fog with a hard top, shades
//  drifting in it. Not a level: the scene a look is picked from.

/** Day: a warm green-gold sun low in the morning, blue-grey shade, and
 *  thick blue air that lays the far rows of the stand back. */
const day: LookPick = {
    base: noon,
    hour: 3.2,
    sunElevationRadians: (34 * Math.PI) / 180,
    northOffsetRadians: (-150 * Math.PI) / 180,
    sun: 2.7,
    exposure: 2.3,
    environment: { intensity: 0.65 },
    fill: 0.8,
    daylight: {
        sunColor: "#ffd27a",
        fillSkyColor: "#86a2d6",
        fillGroundColor: "#55603a",
    },
    //  A painted sky, blue overhead and pale at the horizon, in place of
    //  the scattering sky's white band.
    sky: {
        kind: SkyKind.Gradient,
        topColor: "#4f86cc",
        horizonColor: "#a6c0e2",
        sunsetColor: "#f2c878",
        curve: 0.1,
        span: 0.2,
        clouds: false,
    },
    //  The plain fog for where the height fog does not draw: a look with
    //  `heightFog: false`, or a height fog a deployed build refused.
    fog: { color: "#8eaad6", near: 4, far: 105 },
    heightFog: {
        color: "#86a5d6",
        density: 0.006,
        height: 0,
        falloff: 0.03,
        start: 10,
        maxOpacity: 0.62,
        sunScatter: 0.3,
        skyDistance: 400,
    },
    grading: { saturation: 0.1, contrast: 0.08, tint: "#ffffff" },
    bloom: false,
    characterLight: { intensity: 0.3 },
    wind: { speed: 3, gust: 0.5 },
};

/** Night: near-black blue, a low moon, the lantern's pool and the resin
 *  the only warm things. */
const nightLook: LookPick = {
    base: night,
    sun: 1,
    environment: { intensity: 1.3 },
    fill: 2.4,
    daylight: {
        fillSkyColor: "#2c4c56",
        fillGroundColor: "#0c1416",
        moonColor: "#9ab8c8",
        nightFillColor: "#2c4c56",
        //  The engine's night keeps a quarter of the day's exposure; the
        //  register's night is near black but legible, so it keeps most.
        nightExposure: 0.85,
    },
    //  A painted night sky, so every quality level draws the same one.
    sky: {
        kind: SkyKind.Gradient,
        topColor: "#070d14",
        horizonColor: "#16262c",
        sunsetColor: "#16262c",
        curve: 0.12,
        span: 0.2,
        clouds: false,
    },
    exposure: 1.4,
    //  Dim teal air past the pool, so the trunks and the shades stand
    //  black against it while the dark lies near black on the ground.
    fog: { color: "#1c3238", near: 4, far: 50 },
    heightFog: {
        color: "#20383e",
        density: 0.05,
        height: 0,
        falloff: 0.08,
        start: 3,
        maxOpacity: 0.8,
        skyDistance: 300,
    },
    grading: {
        saturation: 0.05,
        contrast: 0.12,
        brightness: 0,
        tint: "#d4dccc",
    },
    bloom: { intensity: 1.3, threshold: 0.55 },
    characterLight: { intensity: 0.15 },
    wind: { speed: 2, gust: 0.4 },
};

/** Dusk: an orange sun on the horizon, violet air, the stand going dark
 *  as the dark pours in, and the lantern already lit. */
const duskLook: LookPick = {
    base: dusk,
    sun: 2.2,
    exposure: 1.7,
    fill: 1,
    daylight: {
        sunColor: "#ff9a5a",
        fillSkyColor: "#4a4a8a",
        fillGroundColor: "#1c1a2a",
    },
    sky: {
        kind: SkyKind.Gradient,
        topColor: "#2c3470",
        horizonColor: "#e8784a",
        sunsetColor: "#ff8a4a",
        curve: 0.1,
        span: 0.3,
        clouds: false,
    },
    fog: { color: "#363a6a", near: 6, far: 90 },
    heightFog: {
        color: "#3e4278",
        density: 0.03,
        height: 0,
        falloff: 0.1,
        start: 4,
        maxOpacity: 0.85,
        sunScatter: 0.2,
        skyDistance: 300,
    },
    grading: { saturation: 0.1, contrast: 0.1, tint: "#ece0f0" },
    bloom: { intensity: 1, threshold: 0.6 },
    characterLight: { intensity: 0.2 },
    wind: { speed: 2, gust: 0.4 },
};

/** Metres the pool's mask spans, centred on the lantern, and its texels. */
const maskSize = 96;
const maskTexels = 512;
/** Metres the mask's red ramps across the pool's line. */
const rampWidth = 1.6;

/** The pool as a light mask: red the distance to the pool's line, so the
 *  line is hard at every quality level, and green, blue and alpha the
 *  pool's own warm light, brightest at the post and still warm at the
 *  edge. The first texel is the mask's -x, -z corner; rows run along +z. */
function createPool(): DataTexture {
    const data = new Uint8Array(maskTexels * maskTexels * 4);
    const pool = [1, 0.62, 0.24];
    for (let row = 0; row < maskTexels; row++)
        for (let column = 0; column < maskTexels; column++) {
            const x = ((column + 0.5) / maskTexels - 0.5) * maskSize;
            const z = ((row + 0.5) / maskTexels - 0.5) * maskSize;
            const away = Math.hypot(x, z);
            const edge = readPoolEdge(Math.atan2(z, x));
            const inside = edge - away;
            const at = (row * maskTexels + column) * 4;
            data[at] = Math.round(
                Math.min(Math.max(0.5 + inside / rampWidth, 0), 1) * 255,
            );
            if (inside <= 0) continue;
            const strength = 0.55 + 0.45 * (1 - away / edge) ** 1.4;
            for (let channel = 0; channel < 3; channel++)
                data[at + 1 + channel] = Math.round(
                    pool[channel] * strength * 255,
                );
        }
    const texture = new DataTexture(data, maskTexels, maskTexels, RGBAFormat);
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearFilter;
    texture.needsUpdate = true;
    return texture;
}

const valleyLevels: DetailLevel[] = [
    { model: "register-spruce-valley-far", distance: 70 },
];
const oldLevels: DetailLevel[] = [
    { model: "register-spruce-old-far", distance: 90 },
];
const saplingLevels: DetailLevel[] = [
    { model: "register-spruce-sapling-far", distance: 25 },
];

/** Metres the day's painted ring reaches round the player's feet. */
const dayRingRadius = () => 6;

/** The lamp's glass and the resin's glow, dim by day and lit at night. */
function createGlowMaterial(glow: number): ModelMaterial {
    return (original) => {
        const made = original.clone();
        if (
            made instanceof MeshStandardMaterial &&
            (made.name === "flame" || made.name === "resin")
        )
            made.emissiveIntensity = made.name === "flame" ? glow * 4 : glow;
        return made;
    };
}
const dayGlow = createGlowMaterial(0.15);
const nightGlow = createGlowMaterial(2.4);

/** The stand, the rocks, the ferns and the lantern, each kind one
 *  instanced draw, stood on the ground. */
function Dressing({ time }: { time: SceneTime }) {
    const surface = useTrait(useQueryFirst(GroundTrait), GroundTrait)?.surface;
    const placed = useMemo(() => {
        if (!surface) return undefined;
        const on = (
            x: number,
            z: number,
            turn: number,
            scale: number,
            sink = 0.08,
        ): InstancePlacement => ({
            position: [x, surface.readHeightAt({ x, z }) - sink, z],
            yawRadians: turn,
            scale,
        });
        const stand = placeStand();
        const ofKind = (kind: string) =>
            stand
                .filter((tree) => tree.kind === kind)
                .map((tree) => on(tree.x, tree.z, tree.turn, tree.scale));
        return {
            old: ofKind("old"),
            valley: ofKind("valley"),
            sapling: ofKind("sapling"),
            resin: [on(resinTree.x, resinTree.z, resinTree.turn, 1)],
            ferns: placeFerns(stand).map((fern) =>
                on(fern.x, fern.z, fern.turn, fern.scale, 0.02),
            ),
            rocks: rocks.map((rock) => ({
                model: rock.model,
                placement: on(rock.x, rock.z, rock.turn, rock.scale, 0.15),
            })),
            lantern: [on(lanternAt.x, lanternAt.z, 0.4, 1, 0.1)],
            backdrop: placeBackdrop().map((tree) =>
                on(tree.x, tree.z, tree.turn, tree.scale),
            ),
        };
    }, [surface]);
    if (!placed) return null;
    const glow = time === SceneTime.Day ? dayGlow : nightGlow;
    return (
        <>
            <InstancedModel
                model="register-spruce-valley"
                instances={placed.valley}
                levels={valleyLevels}
            />
            <InstancedModel
                model="register-spruce-old"
                instances={placed.old}
                levels={oldLevels}
            />
            <InstancedModel
                model="register-spruce-old-resin"
                instances={placed.resin}
                levels={oldLevels}
                material={glow}
            />
            <InstancedModel
                model="register-spruce-valley-far"
                instances={placed.backdrop}
                collider={false}
            />
            <InstancedModel
                model="register-spruce-sapling"
                instances={placed.sapling}
                levels={saplingLevels}
                collider={false}
            />
            <InstancedModel
                model="register-fern"
                instances={placed.ferns}
                collider={false}
                castShadow={false}
            />
            {placed.rocks.map(({ model, placement }) => (
                <InstancedModel
                    key={`${placement.position.join(",")}`}
                    model={model}
                    instances={[placement]}
                />
            ))}
            {/*  A lamp where characters walk, which every player sees. */}
            <InstancedModel
                model="register-lantern"
                cue
                instances={placed.lantern}
                material={glow}
            />
        </>
    );
}

/** The lantern's own light, a warm point light at its glass that ends at
 *  the pool's edge; the pool's hard edge is the light mask's. */
function LanternLight({ time }: { time: SceneTime }) {
    const surface = useTrait(useQueryFirst(GroundTrait), GroundTrait)?.surface;
    if (!surface) return null;
    const y = surface.readHeightAt(lanternAt) + 1.62;
    return (
        <PointLight
            position={[lanternAt.x, y, lanternAt.z]}
            color="#ffb868"
            intensity={time === SceneTime.Day ? 1 : 55}
            distance={poolRadius + 0.5}
            decay={1.2}
        />
    );
}

/** The register test: the stand by day, the dark pouring in at dusk, or
 *  the lantern's edge at night. */
export function RegisterTest() {
    const time = useMemo(() => readSceneTime("register-test"), []);
    const isNight = time === SceneTime.Night;
    //  The lantern burns at dusk and at night: its pool, its painted
    //  detail and the dark past its line.
    const isLit = time !== SceneTime.Day;
    const pool = useMemo(() => (isLit ? createPool() : undefined), [isLit]);
    useEffect(() => () => pool?.dispose(), [pool]);
    const lightMask: LightMaskOptions | undefined = pool && {
        texture: pool,
        size: [maskSize, maskSize],
        center: [lanternAt.x, lanternAt.z],
        sky: 1,
        fog: { tint: "#ffffff", density: 1.8 },
        boundary: { rampWidth, blendWidth: 0.12 },
        irradiance: { intensity: 5.5 },
    };
    return (
        <Landscape
            map="register-test"
            look={isNight ? nightLook : isLit ? duskLook : day}
            lightMask={lightMask}
        >
            <CharacterSpawn
                bagSlots={bagSlots}
                avatar={lanternKeeperAvatar}
                position={[woodsmanAt.x, 2, woodsmanAt.z]}
                facing={Math.PI / 2}
            />
            <Dressing time={time} />
            {/*  Drawn on the page alone: a room and simulate run none of it. */}
            <Views>
                <LanternLight time={time} />
                {/*  Painted detail where the eye is drawn: in the pool at
                    night, ending on its line, and round the player's feet
                    by day. */}
                {isLit ? (
                    <DetailRing
                        centre={lanternAt}
                        radiusAt={readPoolEdge}
                        fade={0}
                        strength={0.9}
                    />
                ) : (
                    <DetailRing
                        centre="player"
                        radiusAt={dayRingRadius}
                        fade={2.5}
                        strength={0.75}
                    />
                )}
                <Suspense fallback={null}>
                    {isLit && (
                        <Dark
                            centre={lanternAt}
                            inner={poolRadius}
                            innerAt={readPoolEdge}
                            outer={70}
                            depth={isNight ? 1.05 : 0.8}
                            density={isNight ? 0.45 : 0.32}
                            colour="#020309"
                            warm="#2e1606"
                        />
                    )}
                    {isNight && (
                        <>
                            <Shades
                                shades={shades}
                                lantern={lanternAt}
                                radius={poolRadius}
                                colour="#141a2c"
                                litColour="#2a1a10"
                                fray={0.2}
                            />
                        </>
                    )}
                </Suspense>
            </Views>
            <Camera
                follow={CameraTarget.ViewTarget}
                {...createFixedDistanceProps(5)}
                crosshair={GunCrosshair}
                pitch={8}
                fieldOfView={65}
            />
        </Landscape>
    );
}
