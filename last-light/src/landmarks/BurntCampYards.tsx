import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import {
    box,
    SurfaceType,
    triangleMesh,
    CoverClearing,
    Emitter,
    Entity,
    PointLight,
    useLookDaylight,
    Views,
    type InstancePlacement,
    type PointLightObject,
} from "@spawnite/engine";
import { hashNumbers } from "@spawnite/engine/core";
import {
    AdditiveBlending,
    BufferAttribute,
    BufferGeometry,
    Color,
    MeshBasicMaterial,
    Vector3,
} from "three";
//  The watchpost kit's models and the camp's own, registered with their
//  painted materials.
import "../models";
import models from "../models.json";
import canvasTriangles from "./campLeanToCanvas.json";
import { holdNightGlow } from "../effects/heldGlow";
import {
    readBankSeen,
    readBankSmokeSteps,
    readSmokeInBank,
    type BankSmokeSteps,
} from "../deep/deepBank";
import { useFrameSieges } from "../night/frameSieges";
import { campSmoke } from "../particles/effectFiles";
import {
    buildPatch,
    createGroundPatchMaterial,
    joinGround,
    type BarePatch,
} from "./LandmarkGround";
import {
    faceAlong,
    fitToGround,
    placeOnCopy,
    scaleModelShape,
    type CopySolid,
    type HulledModelId,
    type PlacedSolid,
} from "./yardFit";
import { useNearestYards } from "./nearestYards";
import { pickSmokeRates } from "./smokeReach";
import { placeInYard, type CampYard, type YardPoint } from "./sites";
import type { YardModelId } from "./yardReach";

const canvasShape = triangleMesh(canvasTriangles);

interface YardProp {
    model: HulledModelId & YardModelId;
    at: YardPoint;
    turnRadians: number;
}

interface ScaledYardProp extends YardProp {
    model: Exclude<YardProp["model"], "camp-cart" | "camp-lean-to">;
    scale: [number, number, number];
    sink?: number;
}

const fire = { right: 0, ahead: 0 };

const shelters: readonly YardPoint[] = [
    { right: -11.8, ahead: -4.7 },
    { right: -5.2, ahead: -11.3 },
    { right: 5.7, ahead: -11.6 },
    { right: 11.9, ahead: -4.8 },
];

const fenceRuns: readonly YardPoint[] = [
    { right: -13.2, ahead: 5.3 },
    { right: -11.4, ahead: 9.6 },
    { right: -7.3, ahead: 12.3 },
    { right: 13.4, ahead: 5.4 },
    { right: 11.5, ahead: 9.6 },
    { right: 7.1, ahead: 12.6 },
];

/** What the camp's sleepers left: bedrolls under the shelters, by the
 *  fire and between the shelters, packs and sacks by them, a woodpile, a
 *  crate with its sacks spilled, a barrel and sacks about the yard. Each
 *  stands
 *  clear of the guards' 9.5 m loop, the seats, the shelters' poles, the
 *  chest, the sulfur vein and each other. */
const campDressing: readonly YardProp[] = [
    {
        model: "watchpost-bedroll",
        at: { right: -2.9, ahead: 2.4 },
        turnRadians: 2.2,
    },
    {
        model: "watchpost-bedroll",
        at: { right: -2.0, ahead: -3.4 },
        turnRadians: -0.8,
    },
    {
        model: "watchpost-woodpile",
        at: { right: -5.8, ahead: -4.3 },
        turnRadians: 0.9,
    },
    {
        model: "watchpost-crate",
        at: { right: 6.0, ahead: -3.9 },
        turnRadians: -0.7,
    },
    {
        model: "watchpost-barrel",
        at: { right: 5.8, ahead: 4.6 },
        turnRadians: 1.9,
    },
    {
        model: "cargo-sack",
        at: { right: -12.8, ahead: -1.9 },
        turnRadians: 0.8,
    },
    {
        model: "cargo-sack",
        at: { right: 3.4, ahead: -12.9 },
        turnRadians: 2.1,
    },
    //  A pack dropped by the front bedroll, and sacks by the crate and
    //  the barrel.
    {
        model: "pack-rucksack",
        at: { right: -4.1, ahead: 3.2 },
        turnRadians: 0.7,
    },
    {
        model: "cargo-sack",
        at: { right: 7.1, ahead: -2.9 },
        turnRadians: 1.2,
    },
    {
        model: "cargo-sack",
        at: { right: 4.7, ahead: 5.7 },
        turnRadians: -0.4,
    },
    //  Between the side shelters and the back ones, where more slept: a
    //  bedroll and a sack each side.
    {
        model: "watchpost-bedroll",
        at: { right: -8.6, ahead: -8.2 },
        turnRadians: 0.8,
    },
    {
        model: "watchpost-bedroll",
        at: { right: 8.6, ahead: -8.2 },
        turnRadians: -0.8,
    },
    {
        model: "cargo-sack",
        at: { right: -9.6, ahead: -7.0 },
        turnRadians: 0.4,
    },
    {
        model: "cargo-sack",
        at: { right: 9.8, ahead: -6.8 },
        turnRadians: 2.6,
    }, //  Under each shelter, where someone slept and left in a hurry: a
    //  bedroll laid out under the canvas, with a pack or sacks beside it,
    //  each shelter's own way.
    {
        model: "watchpost-bedroll",
        at: { right: -11.66, ahead: -3.84 },
        turnRadians: 2.05,
    },
    {
        model: "pack-rucksack",
        at: { right: -12.03, ahead: -5.6 },
        turnRadians: 2.65,
    },
    {
        model: "cargo-sack",
        at: { right: -11.41, ahead: -5.41 },
        turnRadians: 3.05,
    },
    {
        model: "watchpost-bedroll",
        at: { right: -6.02, ahead: -11.53 },
        turnRadians: -1.88,
    },
    {
        model: "cargo-sack",
        at: { right: -4.38, ahead: -11.9 },
        turnRadians: 2.21,
    },
    {
        model: "watchpost-bedroll",
        at: { right: 5.68, ahead: -11.22 },
        turnRadians: -2.88,
    },
    {
        model: "cargo-sack",
        at: { right: 5.4, ahead: -12.81 },
        turnRadians: -0.68,
    },
    {
        model: "cargo-sack",
        at: { right: 4.78, ahead: -11.88 },
        turnRadians: -2.28,
    },
    {
        model: "watchpost-bedroll",
        at: { right: 12.91, ahead: -4.56 },
        turnRadians: 1.09,
    },
    {
        model: "pack-rucksack",
        at: { right: 11.49, ahead: -5.55 },
        turnRadians: -2.85,
    },
];

/** Four shelters face the fire. Short fence runs leave a wide entrance
 * and breaks on both sides of the yard. */
export const campProps: readonly (YardProp | ScaledYardProp)[] = [
    {
        model: "watchpost-fire",
        at: fire,
        turnRadians: 0,
        scale: [1.55, 1.05, 1.55],
    },
    ...shelters.map((at): YardProp => ({
        model: "camp-lean-to",
        at,
        turnRadians: Math.PI - Math.atan2(-at.right, -at.ahead),
    })),
    ...[-2.5, 2.5].map((right): YardProp => ({
        model: "log-fallen",
        at: { right, ahead: -0.6 },
        turnRadians: Math.PI / 2,
    })),
    ...fenceRuns.map((at, index): ScaledYardProp => ({
        model: "watchpost-palisade",
        at,
        turnRadians: -Math.atan2(at.right, at.ahead),
        scale: [1, index % 2 === 0 ? 0.31 : 0.36, 1],
        sink: 0.05,
    })),
    ...campDressing,
];

const spoil: readonly YardPoint[] = [
    { right: -14, ahead: 5 },
    { right: -14.5, ahead: -2 },
    { right: -10.5, ahead: -11 },
    { right: -3.4, ahead: -15 },
    { right: 7, ahead: -13.6 },
    { right: 13, ahead: -7 },
    { right: 14.7, ahead: 3.7 },
    { right: 9.2, ahead: 12.2 },
];

const workingProps: readonly (YardProp | ScaledYardProp)[] = [
    { model: "working-hoist", at: { right: 0, ahead: 0 }, turnRadians: 0.25 },
    { model: "camp-cart", at: { right: -3.3, ahead: -3.3 }, turnRadians: 0.65 },
    ...spoil.map((at, index): ScaledYardProp => ({
        model: "rock-painted-b",
        at,
        turnRadians: index * 1.8,
        scale: [2.05 + 0.13 * (index % 3), 0.87 + 0.08 * (index % 3), 2.15],
        sink: 0.175,
    })),
];

/** Fences, seats, heaps, the hoist and the camp's woodpile, crate and
 *  barrel use their registered collision. */
export const solidYardModels: ReadonlySet<YardModelId> = new Set([
    "watchpost-palisade",
    "log-fallen",
    "rock-painted-b",
    "working-hoist",
    "watchpost-woodpile",
    "watchpost-crate",
    "watchpost-barrel",
]);

/** The lean-to and cart use fitted boxes alongside the canvas mesh. */
export const campSolids: Readonly<
    Partial<Record<keyof typeof models, readonly CopySolid[]>>
> = {
    "camp-lean-to": [
        //  The two uprights and the ridge pole.
        { middle: [-1.45, 0.7, 1.15], size: [0.16, 0.16, 2.4] },
        //  The right one leans 0.23 m out toward +x: its box spans the lean.
        { middle: [1.585, 0.75, 1.15], size: [0.33, 0.2, 2.4] },
        //  The ridge sags 0.1 m to its right end, so its box is deeper.
        { middle: [0.025, 0.74, 2.24], size: [3.9, 0.16, 0.24] },
        //  The three rafters, from the ridge down to the ground behind, each
        //  at its middle across and as wide as its foot's wander, read from
        //  the model: the left foot strays 0.08 m out.
        ...(
            [
                [-1.44, 0.2],
                [0.056, 0.12],
                [1.357, 0.12],
            ] as const
        ).map(([right, width]): CopySolid => ({
            middle: [right, -0.675, 1.125],
            size: [width, 3.61, 0.12],
            tiltRadians: Math.atan2(2.45, 2.65),
        })),
    ],
    "camp-cart": [
        //  The bed and its sides, tipped 48 degrees on its tail.
        {
            middle: [0, -0.396, 0.624],
            size: [1.17, 1.45, 0.36],
            tiltRadians: (48 * Math.PI) / 180,
        },
        //  The wheel standing on its axle.
        { middle: [0.68, -0.25, 0.55], size: [0.1, 1.1, 1.1] },
    ],
};

/** The burnt ground: ash over most of the yard, the grass parted under
 *  it, and a darker scorch round the fire pit. */
const ashPatch: BarePatch = { right: 0, ahead: -0.4, radius: 15 };
const scorchPatch: BarePatch = { ...fire, radius: 2.2 };
/** The ash's tint over the trail's dirt: a pale cold grey, a value step
 *  over the Deep's dark ground so the camp sits on its own burnt ground
 *  rather than in a shadow (pass 1 drew it near black at noon). */
const ashTint = new Color("#9a958d");
/** The scorch's tint: near black, the ground the fire burnt. */
const scorchTint = new Color("#1e1a17");

/** The fire pit's embers over its foot, as the watchpost's lie in its. */
const emberLift = 0.08;
/** The ember light over the bed, and its reach: enough to light the
 *  seats near the fire and to reach the inside faces of the shelters. */
const lightLift = 0.6;
const emberLight = { intensity: 12, distance: 15.5, decay: 1.2 } as const;
/** The share of the light and the ground glow the embers keep by day,
 *  when the sun outshines them: none, since at full they stained the
 *  canvas rust at noon (pass 2). */
const dayEmberShare = 0;
const emberColor = "#ff7a2e";
/** The ember bed's lumps, each a coal: how many, and the bed's radius. */
const coalCount = 48;
const bedRadius = 0.7;
/** A coal's colours, glowing to dark, linear: the hot heart, the cooler
 *  orange and the char crusted over. */
const coalHot = new Color("#ffb060").multiplyScalar(2.2);
const coalWarm = new Color("#ff5a18").multiplyScalar(1.3);
const coalChar = new Color("#1c120c");

/** One geometry of every camp's ember bed: low lumps round each point,
 *  the hottest at the middle and crusted toward the rim. */
export function buildEmberBeds(points: readonly [number, number, number][]) {
    const positions: number[] = [];
    const colors: number[] = [];
    const colour = new Color();
    for (const [x, y, z] of points)
        for (let coal = 0; coal < coalCount; coal++) {
            const reach = bedRadius * Math.sqrt(hashNumbers(x, z, coal));
            const angle = hashNumbers(z, coal, 7) * Math.PI * 2;
            const size = 0.07 + 0.07 * hashNumbers(coal, x, 3);
            const cx = x + reach * Math.cos(angle);
            const cz = z + reach * Math.sin(angle);
            const heat = 1 - reach / bedRadius;
            const glow = hashNumbers(coal, 11, z);
            colour
                .copy(coalChar)
                .lerp(coalWarm, Math.min(1, heat * 1.4 * glow + 0.15))
                .lerp(coalHot, Math.max(0, heat - 0.55) * glow);
            //  A coal: a low four-sided pyramid, its peak lit as its heart.
            const corners = [0, 1, 2, 3].map((corner) => {
                const turn = angle + (corner * Math.PI) / 2;
                return [
                    cx + size * Math.cos(turn),
                    y,
                    cz + size * Math.sin(turn),
                ];
            });
            const peak = [cx, y + size * 0.9, cz];
            for (let side = 0; side < 4; side++) {
                const next = corners[(side + 1) % 4];
                positions.push(...corners[side], ...peak, ...next);
                colors.push(
                    coalChar.r,
                    coalChar.g,
                    coalChar.b,
                    colour.r,
                    colour.g,
                    colour.b,
                    coalChar.r,
                    coalChar.g,
                    coalChar.b,
                );
            }
        }
    const geometry = new BufferGeometry();
    geometry.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(positions), 3),
    );
    geometry.setAttribute(
        "color",
        new BufferAttribute(new Float32Array(colors), 3),
    );
    return geometry;
}

interface LayYardOptions {
    sites: readonly CampYard[];
    readHeight: (x: number, z: number) => number;
    layout: readonly (YardProp | ScaledYardProp)[];
}

function layYard({ sites, readHeight, layout }: LayYardOptions) {
    const props = new Map<YardProp["model"], InstancePlacement[]>();
    const embers: [number, number, number][] = [];
    const solids: PlacedSolid[] = [];
    const canvases: Pick<PlacedSolid, "position" | "rotation">[] = [];
    const prepared = layout.map((prop) => ({
        prop,
        shape:
            "scale" in prop
                ? scaleModelShape(models[prop.model], prop.scale)
                : models[prop.model],
    }));
    for (const site of sites)
        for (const { prop, shape } of prepared) {
            const at = placeInYard(site, prop.at);
            const yaw = faceAlong(site.gateBearing) + prop.turnRadians;
            const fit = fitToGround(readHeight, at, yaw, shape);
            const boxes = campSolids[prop.model];
            if (boxes) {
                const copy = placeOnCopy(shape, at, fit, yaw);
                for (const box of boxes) solids.push(copy.placeSolid(box));
                if (prop.model === "camp-lean-to")
                    canvases.push({
                        position: copy.placePoint(0, 0, 0),
                        rotation: [copy.facing.x, copy.facing.y, copy.facing.z],
                    });
            }
            const scaled = "scale" in prop ? prop : null;
            const placed = props.get(prop.model) ?? [];
            placed.push({
                position: [at.x, fit.y - (scaled?.sink ?? 0), at.z],
                rotation: fit.rotation,
                yawRadians: yaw,
                ...(scaled && { scale: scaled.scale }),
            });
            props.set(prop.model, placed);
            if (prop.model === "watchpost-fire")
                embers.push([at.x, readHeight(at.x, at.z) + emberLift, at.z]);
        }
    return { props: [...props], embers, solids, canvases };
}

/** Seats the camps' shared model copies and the fire's visual anchors. */
export function layCamps(
    sites: readonly CampYard[],
    readHeight: LayYardOptions["readHeight"],
) {
    return layYard({ sites, readHeight, layout: campProps });
}

/** Seats the working's hoist, cart and spoil heaps. */
export function layWorkings(
    sites: readonly CampYard[],
    readHeight: LayYardOptions["readHeight"],
) {
    return layYard({ sites, readHeight, layout: workingProps });
}

/** What `BurntCampYards` takes. */
export interface BurntCampYardsProps {
    sites: readonly CampYard[];
    readHeight: (x: number, z: number) => number;
    /** The camps as `layCamps` laid them. Their props draw in the yards'
     *  shared mounts (`LandmarkYards`), one batch for each file the camps
     *  and the watchposts both stand. */
    camps: ReturnType<typeof layCamps>;
}

/** Every burnt camp's solids, burnt ground, embers and smoke. */
export function BurntCampYards({
    sites,
    readHeight,
    camps,
}: BurntCampYardsProps) {
    return (
        <>
            <FittedYardColliders
                solids={camps.solids}
                canvases={camps.canvases}
            />
            {/*  The grass parted where the camp burnt. */}
            {sites.map((site) => {
                const at = placeInYard(site, ashPatch);
                return (
                    <CoverClearing
                        key={site.id}
                        center={[at.x, at.z]}
                        radius={ashPatch.radius * 0.85}
                        falloff={0.5}
                    />
                );
            })}
            <Views>
                <CampGround sites={sites} readHeight={readHeight} />
                <CampFires points={camps.embers} />
            </Views>
        </>
    );
}

/** The fitted timber and fabric shapes that accompany yard instances. */
export function FittedYardColliders({
    solids,
    canvases,
}: Pick<ReturnType<typeof layCamps>, "solids" | "canvases">) {
    return (
        <>
            {solids.map((solid) => (
                <Entity
                    key={solid.position.join(",")}
                    position={solid.position}
                    rotation={solid.rotation}
                    collider={{
                        shape: box({ size: solid.size }),
                        surface: SurfaceType.Wood,
                    }}
                    view={false}
                />
            ))}
            {canvases.map((canvas) => (
                <Entity
                    key={canvas.position.join(",")}
                    position={canvas.position}
                    rotation={canvas.rotation}
                    collider={{
                        shape: canvasShape,
                        surface: SurfaceType.Fabric,
                    }}
                    view={false}
                />
            ))}
        </>
    );
}

/** Every camp's ash as one geometry and its scorch as another, over the
 *  ground `readHeight` reads, or null where no camp stands. */
export function buildCampGround(
    sites: readonly CampYard[],
    readHeight: (x: number, z: number) => number,
) {
    const ash = joinGround(
        sites.map((site) => buildPatch(site, ashPatch, readHeight)),
    );
    const scorch = joinGround(
        sites.map((site) => buildPatch(site, scorchPatch, readHeight)),
    );
    return ash && scorch ? { ash, scorch } : null;
}

/** The ash and the scorch under each camp, as patches over the ground:
 *  every camp's ash in one draw, and the scorch over it in another. */
function CampGround({
    sites,
    readHeight,
}: Pick<BurntCampYardsProps, "sites" | "readHeight">) {
    const ash = useMemo(
        () => createGroundPatchMaterial("camp-ash", ashTint),
        [],
    );
    const scorch = useMemo(
        () => createGroundPatchMaterial("camp-scorch", scorchTint),
        [],
    );
    const ground = useMemo(
        () => buildCampGround(sites, readHeight),
        [sites, readHeight],
    );
    useEffect(
        () => () => {
            ash.dispose();
            scorch.dispose();
        },
        [ash, scorch],
    );
    useEffect(
        () => () => {
            ground?.ash.dispose();
            ground?.scorch.dispose();
        },
        [ground],
    );
    if (!ground) return null;
    return (
        <>
            <mesh
                geometry={ground.ash}
                material={ash}
                receiveShadow
                renderOrder={1}
            />
            <mesh
                geometry={ground.scorch}
                material={scorch}
                receiveShadow
                renderOrder={2}
            />
        </>
    );
}

/** The bed's glow on the ground round it: metres across its radius, its
 *  middle's colour, linear, and the rings it fades over to nothing. */
const glowRadius = 2.2;
const glowMiddle = new Color("#ff5a14").multiplyScalar(0.9);
const glowRings = 6;
const glowSections = 20;

/** One geometry of every camp's ember glow: a disc over the ground round
 *  each bed, its colour falling to black at its rim, added over the
 *  ground, so the fire reads as a glow at 25 m at every level. */
export function buildEmberGlows(points: readonly [number, number, number][]) {
    const positions: number[] = [];
    const colors: number[] = [];
    const ring = (radius: number, section: number, x: number, z: number) => {
        const angle = (section / glowSections) * Math.PI * 2;
        return [x + radius * Math.cos(angle), z + radius * Math.sin(angle)];
    };
    for (const [x, y, z] of points)
        for (let index = 0; index < glowRings; index++) {
            const inner = (index / glowRings) * glowRadius;
            const outer = ((index + 1) / glowRings) * glowRadius;
            //  The glow falls off as the square of the distance's share.
            const near = (1 - index / glowRings) ** 2;
            const far = (1 - (index + 1) / glowRings) ** 2;
            for (let section = 0; section < glowSections; section++) {
                const [ax, az] = ring(inner, section, x, z);
                const [bx, bz] = ring(inner, section + 1, x, z);
                const [cx, cz] = ring(outer, section + 1, x, z);
                const [dx, dz] = ring(outer, section, x, z);
                positions.push(ax, y, az, cx, y, cz, bx, y, bz);
                positions.push(ax, y, az, dx, y, dz, cx, y, cz);
                for (const share of [near, far, near, near, far, far])
                    colors.push(
                        glowMiddle.r * share,
                        glowMiddle.g * share,
                        glowMiddle.b * share,
                    );
            }
        }
    const geometry = new BufferGeometry();
    geometry.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(positions), 3),
    );
    geometry.setAttribute(
        "color",
        new BufferAttribute(new Float32Array(colors), 3),
    );
    return geometry;
}

/** The ember glow's material: its disc's colours added over the ground,
 *  held through the frame's exposure. */
export function createEmberGlowMaterial() {
    return holdNightGlow(
        new MeshBasicMaterial({
            name: "camp-ember-glow",
            vertexColors: true,
            blending: AdditiveBlending,
            transparent: true,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -4,
            //  Fog would light the disc's black rim and draw its edge.
            fog: false,
        }),
    );
}

/** What `CampFires` takes: each camp's fire pit's middle. */
interface CampFiresProps {
    points: readonly [number, number, number][];
}

/** The camps whose ember light stands, the nearest the camera: under the
 *  pool's 32 lights with the crowd's 10 carried lamps and the forts' cues
 *  (`litFortCount`). A camp further off keeps its drawn glow. */
export const litCampCount = 8;

/** Seconds between two writes of the camps' hour to their glow, lights
 *  and smoke: a dusk moves it over minutes. */
const fireHourSeconds = 0.25;

/** A camp's light at its share of the night. */
function readEmberIntensity(share: number) {
    return emberLight.intensity * Math.max(0, share);
}

/** Every camp's fire, one frame callback for all of them: each ember bed
 *  in one draw, its glow held through the frame's exposure, so it reads
 *  the same coals at noon and at night and at every level, drawn rather
 *  than bloomed. The nearest camps' lights, and the smoke of the camps a
 *  player can see from the camera (`pickSmokeRates`). */
function CampFires({ points }: CampFiresProps) {
    const geometry = useMemo(() => buildEmberBeds(points), [points]);
    const material = useMemo(
        () =>
            holdNightGlow(
                new MeshBasicMaterial({
                    name: "camp-ember-bed",
                    vertexColors: true,
                }),
            ),
        [],
    );
    const glow = useMemo(() => buildEmberGlows(points), [points]);
    const glowMaterial = useMemo(() => createEmberGlowMaterial(), []);
    //  Each camp's glow and light scale with its own hour, none by day and
    //  whole from the dusk: its range of the glow's colours, rewritten
    //  only as its share moves.
    const glowBase = useMemo(
        () => Float32Array.from(glow.getAttribute("color").array),
        [glow],
    );
    const sieges = useFrameSieges();
    const daylight = useLookDaylight();
    //  Each camp's share last written, kept with its geometry, so a rebuilt
    //  glow is written whole again at the hour it is built in.
    const shares = useMemo<number[]>(() => [], [glow]);
    const near = useNearestYards(points, litCampCount);
    const lightsRef = useRef(new Map<number, PointLightObject>());
    const [smokeStep, setSmokeStep] = useState(-1);
    //  How far the smoke has taken the Deep's bank's colour, and the
    //  bank's own hour and distance, as the bank last drew.
    const [bankSteps, setBankSteps] = useState<BankSmokeSteps>([0, 0, 0]);
    const [smoke, setSmoke] = useState(() => ({
        points,
        rates: new Map<number, number>(),
    }));
    const waitRef = useRef(0);
    useFrame(({ camera, scene }, deltaSeconds) => {
        waitRef.current -= deltaSeconds;
        if (waitRef.current > 0) return;
        waitRef.current = fireHourSeconds;
        const colors = glow.getAttribute("color");
        const span = glowBase.length / Math.max(points.length, 1);
        let isChanged = false;
        for (let camp = 0; camp < points.length; camp++) {
            const [x, , z] = points[camp];
            const night = sieges.readLampShareAt(x, z);
            const share = dayEmberShare + (1 - dayEmberShare) * night;
            if (shares[camp] === share) continue;
            shares[camp] = share;
            isChanged = true;
            for (let index = camp * span; index < (camp + 1) * span; index++)
                colors.array[index] = glowBase[index] * share;
            const light = lightsRef.current.get(camp);
            if (light) light.intensity = readEmberIntensity(share);
        }
        if (isChanged) colors.needsUpdate = true;
        const night = Math.min(1, Math.max(0, daylight.nightShare));
        const step = Math.round(night * smokeColorSteps);
        if (step !== smokeStep) setSmokeStep(step);
        camera.getWorldPosition(cameraAt);
        const steps = readBankSmokeSteps(readBankSeen(scene));
        if (steps.some((step, index) => step !== bankSteps[index]))
            setBankSteps(steps);
        setSmoke((last) => {
            const shown = last.points === points ? last.rates : noRates;
            const rates = pickSmokeRates(points, cameraAt, shown);
            return last.points === points && isSameRates(last.rates, rates)
                ? last
                : { points, rates };
        });
    });
    //  ponytail: a puff keeps the colour it was born in, since the
    //  emitter's colour reaches only new particles, so a camera crossing
    //  into the Deep sees the tinted puffs for their 8 to 11 s. A fog by
    //  world place that reaches particles lifts it.
    const smokeColor = useMemo(() => {
        const color = new Color().lerpColors(
            daySmoke,
            nightSmoke,
            Math.max(0, smokeStep) / smokeColorSteps,
        );
        return readSmokeInBank(color, bankSteps, color);
    }, [smokeStep, bankSteps]);
    useEffect(() => () => geometry.dispose(), [geometry]);
    useEffect(() => () => material.dispose(), [material]);
    useEffect(() => () => glow.dispose(), [glow]);
    useEffect(() => () => glowMaterial.dispose(), [glowMaterial]);
    return (
        <>
            <mesh geometry={geometry} material={material} />
            <mesh geometry={glow} material={glowMaterial} renderOrder={3} />
            {near.map((camp) => (
                <group key={camp} position={points[camp]}>
                    {/*  None by day, whole at night, rising through the
                         dusk as a lantern's lamp does, so it lights the
                         canvas's inner face at night and leaves it pale at
                         noon. A cue: it lights the guards round the fire
                         at every level. */}
                    <PointLight
                        ref={(light) => {
                            if (light) lightsRef.current.set(camp, light);
                            else lightsRef.current.delete(camp);
                        }}
                        position={[0, lightLift, 0]}
                        color={emberColor}
                        {...emberLight}
                        intensity={readEmberIntensity(shares[camp] ?? 0)}
                        flicker={0.3}
                        cue
                    />
                </group>
            ))}
            {/*  The first write knows the hour; until then, no column. */}
            {smokeStep >= 0 &&
                smoke.points === points &&
                [...smoke.rates].map(([camp, rate]) => (
                    <CampSmoke
                        key={points[camp].join(",")}
                        at={points[camp]}
                        color={smokeColor}
                        rate={rate}
                    />
                ))}
        </>
    );
}

const cameraAt = new Vector3();

const noRates: ReadonlyMap<number, number> = new Map();

function isSameRates(
    a: ReadonlyMap<number, number>,
    b: ReadonlyMap<number, number>,
) {
    if (a.size !== b.size) return false;
    for (const [camp, rate] of a) if (b.get(camp) !== rate) return false;
    return true;
}

/** Steps the smoke's colour moves in from day to night, so a dusk writes
 *  it a few dozen times rather than every frame. */
const smokeColorSteps = 24;

/** The smoke's grey by day, and a dim blue-grey by night, so an unlit
 *  puff never reads brighter than the canvas against the Deep's night:
 *  darker than the guns' smoke, whose night grey read near white over the
 *  camp (pass 1). */
const daySmoke = new Color(0.55, 0.535, 0.515);
const nightSmoke = new Color(0.03, 0.034, 0.045);

/** The fire's thin smoke column by day at its `rate`, its colour
 *  darkening through the dusk as it thins out. The scene's `Particles`
 *  holds `campSmoke`. */
function CampSmoke({
    at,
    color,
    rate,
}: {
    at: readonly [number, number, number];
    color: Color;
    rate: number;
}) {
    return (
        //  Turned so the effect's cone, along its own -z, points up.
        <group position={[at[0], at[1] + 0.3, at[2]]} rotation-x={Math.PI / 2}>
            {/*  None by night: unlit, a column over the dark read as a
                 pale cloud cut off from its embers (pass 3's reads). */}
            {/*  Paused while no camera sees its column: a camp a player
                 turns from or walks past costs no simulation, and its
                 column stands as it stood when the camera turns back. */}
            <Emitter
                effect={campSmoke}
                color={color}
                rateMultiplier={{ day: rate, night: 0 }}
                cullingMode="pause"
            />
        </group>
    );
}
