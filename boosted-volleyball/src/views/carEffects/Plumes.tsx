import { createPortal, useFrame, useThree } from "@react-three/fiber";
import {
    Emitter,
    useActiveQualityLevel,
    useParticles,
    type ParticleHandle,
} from "@spawnite/engine";
import {
    useEffect,
    useImperativeHandle,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type Ref,
} from "react";
import {
    AdditiveBlending,
    BufferAttribute,
    Color,
    DoubleSide,
    Group,
    LatheGeometry,
    MathUtils,
    Mesh,
    MeshBasicMaterial,
    Vector2,
    Vector3,
    type BufferGeometry,
    type ColorRepresentation,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { gameTime, inverseExposure } from "@spawnite/engine/nodes";
import {
    abs,
    dot,
    float,
    normalView,
    positionViewDirection,
    pow,
    uv,
    vec2,
    vec4,
    vertexColor,
} from "three/tsl";
import { MeshBasicNodeMaterial, type Node } from "three/webgpu";
import type { CarModelParts } from "../car/CarModel";
import {
    beadRates,
    readBoostBeads,
    readBoostFlame,
    readLiftFlame,
} from "../effects/courtEffects";
import { courtColors } from "../court/courtMaterials";
import { readGlow } from "../effects/effectSprites";
import {
    createGlowCard,
    isLowQuality,
    readGlowHue,
} from "../effects/effectLook";
import { aimLiftMount } from "./liftMount";
import { atlasTiles, sampleSkinAtlas } from "./skinAtlas";

//  The booster's and the lift's flames. At each exit, one additive mesh of
//  three nested open cones, a wide soft glow, the flame in the side's
//  colour and a white-hot core, faded from the exit to the tip by their
//  vertex colours, so a car's plume is one draw and needs no texture. Each
//  points along its exit's plume and stretches with the thrust. While the
//  boost burns, short licks stream down its jet from the nozzle and a trail
//  of overlapping streaks of flame drops from its end into the world,
//  hanging where it passed; the lift streams licks that carry its jet down
//  as gas. Each plume's light falls on the sand below. Everything mounts on the model's
//  two exits, `booster` and `thruster`, and on nothing else of it.

/** A plume's size at full thrust, metres. */
const boostSize = { radius: 0.08, length: 0.55 };
/** Widen the stock jet over bright sand without raising its white core. */
const flameRadius = 0.105;
/** Where the beads drop from, as a share of the boost's full length: near
 *  the jet's end, so the chain starts where the solid flame stops. */
const beadsFrom = 0.8;
const liftSize = { radius: 0.14, length: 1 };
/** How long a plume is at the least thrust that shows it, as a share of
 *  its full length. */
const leastLength = 0.3;
/** The throttle's flash at its most, as a boost's thrust: a flame a third
 *  of the boost's length. */
const flashThrust = 0.12;
/** How far the boost's flame sways off its exit's line, radians. */
const plumeSway = 0.05;
/** Thrust under this hides the plume, so an idle car draws none. */
const hiddenUnder = 0.02;
/** One shell of a plume: its widest radius and its length as shares of the
 *  plume's, its brightness, and how far its colour is lifted toward
 *  white. */
interface PlumeCone {
    radius: number;
    length: number;
    brightness: number;
    heat: number;
    /** Whether it burns the plume's core colour, where one is given,
     *  rather than its sheath's. */
    isCore?: boolean;
    /** How many times it necks down its length, past the shape's own. */
    necks?: number;
}
/** The boost's shells, from the outside in: a faint glow, the flame in the
 *  side's colour and a white-hot core that burns past white, which the
 *  bloom takes. All of them as narrow as the nozzle, so the boost reads as
 *  a jet, as Rocket League's twin jets do, and not a ball. The shells
 *  round the core add little: added light over the sand turns peach, so
 *  the flame's licks, which cover, carry the jet's orange. */
const boostCones: readonly PlumeCone[] = [
    { radius: 1, length: 0.95, brightness: 0.12, heat: 0 },
    { radius: 0.7, length: 1, brightness: 0.5, heat: 0.2 },
    { radius: 0.35, length: 0.5, brightness: 1.5, heat: 0.95 },
];
/** The lift's shells: a faint glow, the flame and a hot core that burns
 *  past white at the exit, so the jet reads as a thruster and its glow
 *  never as a fog round it. All short: the licks the jet streams carry
 *  its length as gas that breaks up, so no shell draws a spike. */
const liftCones: readonly PlumeCone[] = [
    { radius: 1.6, length: 0.5, brightness: 0.2, heat: 0 },
    { radius: 1, length: 0.55, brightness: 0.8, heat: 0 },
    { radius: 0.45, length: 0.35, brightness: 2.2, heat: 0.5 },
];
/** The share of a shell's length where it is widest, and its width at the
 *  exit as a share of that: a flame swells out of the nozzle, then tapers
 *  to its tip. */
const widestAt = 0.2;
const exitWidth = 0.6;
/** Rings along each shell, and sides around it. */
const shellRings = 10;
const shellSides = 14;
/** The streams' rates at the higher levels and at Low, as multipliers of
 *  the effects' own. */
const streamRates = { full: 1, low: 0.45 };
/** The lift's licks' rates at the higher levels and at Low: near whole
 *  at Low, where they are the jet's whole length. */
const liftFlameRates = { full: 1, low: 0.8 };
/** The streams' colours: brightness, and how far lifted toward white. */
const flameGlow = { brightness: 1.2, heat: 0.3 };
/** The beads' colour: the side's, a little past 1 and lifted a little
 *  toward its hot white, so a warm side's streaks read a saturated orange
 *  lighter than the sand. Brighter, the tone curve turns them salmon, and
 *  hotter, beige. */
const beadGlow = { brightness: 1.4, heat: 0.15 };
/** The light each plume throws on the sand: the pool's size, metres, how
 *  bright, and the exit's height above the sand where it is gone. */
const boostPool = {
    across: 1.8,
    along: 2.8,
    behind: 0.9,
    glow: 1.1,
    reach: 1.6,
};
const liftPool = { across: 3.2, along: 3.2, behind: 0, glow: 1.6, reach: 2.6 };

/** The two plumes, each under its exit, and the thrust last set on each. */
export interface PlumeMeshes {
    boost: Mesh;
    lift: Mesh;
    /** The lift's flame and sparks, on the thruster, turned to where the
     *  lift pushes from. */
    liftMount: Group;
    /** The thrust `setPlumes` last set, which the streams and the light
     *  on the sand follow. */
    thrust: { boost: number; lift: number };
}

/** What a booster burns. */
export type PlumeKind = "flame" | "afterburner" | "stream";

/** How hard each exit pushes, 0 to 1. */
export interface PlumeThrust {
    boost: number;
    lift: number;
    /** The throttle's flash at the booster, 0 to 1: a short flame with no
     *  stream behind it and no light on the sand. */
    flash?: number;
    /** Seconds of play: the flames flicker with it. Leave it out for a
     *  steady flame. */
    seconds?: number;
    /** Whether the lift pushes along the roof: its flame leaves the car's
     *  floor, else it points straight down. */
    isLiftAlongRoof?: boolean;
    /** A backfire's swell of the boost as it lights, 0 to 1: wider and
     *  a little longer. */
    pop?: number;
}

export interface PlumesProps {
    /** Thin the cover of the outer streaks in a close rear view. */
    isTrailFaded?: boolean;
    /** The car's exits, from `CarModel`'s ref. */
    parts: CarModelParts;
    /** The side's glow colour. */
    color: ColorRepresentation;
    /** Receives the plumes, for `setPlumes`. */
    ref?: Ref<PlumeMeshes>;
    /** The boost's kind: the stock flame, an afterburner or a stream of
     *  water. A skin's draws no licks, beads or pool of its own, which
     *  its own effects carry. @defaultValue `"flame"` */
    kind?: PlumeKind;
    /** The boost's core colour, for an afterburner or a stream, its
     *  sheath in `color`. */
    core?: ColorRepresentation;
}

/** A shell's width at `along`, 0 at the exit to 1 at the tip, as a
 *  share of its widest. */
function shellWidth(along: number) {
    if (along <= widestAt)
        return (
            exitWidth +
            (1 - exitWidth) * Math.sin(((along / widestAt) * Math.PI) / 2)
        );
    return ((1 - along) / (1 - widestAt)) ** 0.8;
}

/** How a plume's shells are drawn: how many times each necks down its
 *  length, how far each is paled toward a cool white, and the rings along
 *  each. */
interface PlumeShape {
    necks: number;
    paler: number;
    rings: number;
    cones: readonly PlumeCone[];
}

/** The boost's plume: one swell out of the nozzle and a taper. */
const boostShape: PlumeShape = {
    necks: 0,
    paler: 0,
    rings: shellRings,
    cones: boostCones,
};
/** The lift's jet: a cool blue-white with a little of the side's colour,
 *  so the lift reads apart from the boost's fire at a glance, and no neck,
 *  which drew a pinched outline. */
const liftShape: PlumeShape = {
    necks: 0,
    paler: 0.85,
    rings: 30,
    cones: liftCones,
};
/** An afterburner, as Apex GT's twin exits burn: a faint glow and a
 *  sheath in its sheath colour, and a hot core in its core colour cut
 *  into crisp shock diamonds down its length. No shell swells wide at the
 *  exit, which drew a flat ring facing the chase camera. */
const afterburnerShape: PlumeShape = {
    necks: 0,
    paler: 0,
    rings: 32,
    cones: [
        { radius: 1, length: 0.9, brightness: 0.1, heat: 0 },
        { radius: 0.86, length: 1, brightness: 0.84, heat: 0 },
        {
            radius: 0.36,
            length: 0.94,
            // From behind, the diamonds overlap the pale outlet. Keep
            // their combined light below the white of the ball.
            brightness: 0.38,
            heat: 0,
            isCore: true,
            necks: 4,
        },
    ],
};
/** An afterburner's light where the frame blooms, against Low's: the
 *  bloom spreads a bright core into a blob that hides its diamonds and its
 *  lime hue. */
const afterburnerBloomedLight = 0.6;
/** Night Tide's jet: a tight stream of water, a sea green body round a
 *  white core, longer than the stock flame and no wider than its nozzle,
 *  with no glow round it. */
const streamShape: PlumeShape = {
    necks: 0,
    paler: 0,
    rings: shellRings,
    cones: [
        { radius: 0.62, length: 1.3, brightness: 0.55, heat: 0 },
        { radius: 0.3, length: 1.2, brightness: 1.1, heat: 0.6, isCore: true },
    ],
};
/** How narrow a neck draws, as a share of the shell's width there. */
const neckWidth = 0.3;
/** How much brighter a diamond draws at its widest. */
const bandGlow = 0.5;

/** One plume a unit long along +y from its base at the origin, its shells
 *  coloured from `color` by their brightness and heat. The colours fall
 *  to black at the tip, which adds nothing. */
export function plumeGeometry(
    radius: number,
    color: ColorRepresentation = "#ffffff",
): BufferGeometry {
    return buildPlume(radius, color, boostShape);
}

/** An afterburner a unit long, as `plumeGeometry` draws the boost: its
 *  sheath in `sheath` and its core in `core`, at `light` of its own. */
export function afterburnerGeometry(
    radius: number,
    sheath: ColorRepresentation,
    core: ColorRepresentation,
    light = 1,
): BufferGeometry {
    return buildPlume(radius, sheath, afterburnerShape, core, light);
}

/** Night Tide's stream of water a unit long, its body in `body` and its
 *  core in `core`. */
export function streamGeometry(
    radius: number,
    body: ColorRepresentation,
    core: ColorRepresentation,
): BufferGeometry {
    return buildPlume(radius, body, streamShape, core);
}

/** The lift's jet, as `plumeGeometry` draws the boost's. */
export function liftPlumeGeometry(
    radius: number,
    color: ColorRepresentation = "#ffffff",
): BufferGeometry {
    return buildPlume(radius, color, liftShape);
}

function buildStockPlumes(color: ColorRepresentation) {
    return {
        boost: plumeGeometry(flameRadius, color),
        lift: liftPlumeGeometry(liftSize.radius, color),
    };
}

// Keep only the two team colours. The hidden meshes populate this cache
// during loading. They and each car dispose of their own copies.
const stockJets = new Map<string, ReturnType<typeof buildStockPlumes>>();

/** Copy the team's cones without building their shells again at kickoff. */
export function createStockPlumes(color: ColorRepresentation) {
    if (color !== courtColors.orange && color !== courtColors.blue)
        return buildStockPlumes(color);
    let jets = stockJets.get(color);
    if (!jets) {
        jets = buildStockPlumes(color);
        stockJets.set(color, jets);
    }
    return { boost: jets.boost.clone(), lift: jets.lift.clone() };
}

function buildPlume(
    radius: number,
    color: ColorRepresentation,
    { necks: shapeNecks, paler, rings, cones }: PlumeShape,
    coreColor?: ColorRepresentation,
    light = 1,
): BufferGeometry {
    const side = readGlowHue(color);
    const core = coreColor === undefined ? side : readGlowHue(coreColor);
    const tint = new Color();
    const cone = ({
        radius: radiusShare,
        length,
        brightness,
        heat,
        isCore = false,
        necks = shapeNecks,
    }: PlumeCone) => {
        /** 1 midway between two necks, 0 at a neck, straight between,
         *  so each band draws a diamond with crisp sides. */
        const readBand = (along: number) => {
            if (necks === 0) return 1;
            const cell = (along * necks) % 1;
            return 1 - Math.abs(2 * cell - 1);
        };
        const own = isCore ? core : side;
        const profile = Array.from({ length: rings + 1 }, (_, ring) => {
            const along = ring / rings;
            const band = readBand(along);
            return new Vector2(
                radius *
                    radiusShare *
                    shellWidth(along) *
                    (necks === 0 ? 1 : neckWidth + (1 - neckWidth) * band),
                along * length,
            );
        });
        const geometry = new LatheGeometry(profile, shellSides);
        tint.copy(own)
            .lerp(readHotWhite(own), heat)
            .lerp(coolWhite, paler)
            .multiplyScalar(brightness * light);
        const position = geometry.getAttribute("position");
        const colour = new Float32Array(position.count * 3);
        for (let index = 0; index < position.count; index++) {
            //  Float32 rounding can put the tip a hair past its length.
            const y = Math.min(Math.max(position.getY(index), 0), length);
            const along = y / length;
            const glow =
                (1 - along) ** 1.6 *
                (necks === 0 ? 1 : 0.75 + bandGlow * readBand(along) ** 3);
            colour.set(
                [tint.r * glow, tint.g * glow, tint.b * glow],
                index * 3,
            );
        }
        geometry.setAttribute("color", new BufferAttribute(colour, 3));
        return geometry.toNonIndexed();
    };
    const merged = mergeGeometries(cones.map(cone));
    if (!merged) throw new Error("the plume's cones did not merge");
    return merged;
}

const white = new Color(1, 1, 1);
/** The white of the hottest burning gas, which has yellow in it: a bright
 *  orange lifted toward plain white passes through pink under the frame's
 *  tone curve, where fire's core reads yellow-white. */
const warmWhite = new Color(1, 0.85, 0.35);
/** The pale blue-white the lift's jet and its wash are paled toward. */
const coolWhite = new Color(0.72, 0.86, 1);

/** The white `side`'s glow heats toward: a warm one's, the warmer it is,
 *  and plain white for a cool one, whose jet burns blue-white. */
export function readHotWhite(side: Color): Color {
    return white
        .clone()
        .lerp(warmWhite, MathUtils.clamp(side.r - side.b, 0, 1));
}

/** How a skin's plume moves its pattern: the turns of the atlas's flow
 *  round the shell and along it, how fast it runs out, a unit a second,
 *  and how deep it cuts the light. */
export interface PlumeFlow {
    around: number;
    along: number;
    speed: number;
    depth: number;
}

/** Predator's flame: noise licked out along the sheath. */
export const flameFlow: PlumeFlow = {
    around: 3,
    along: 1.2,
    speed: 3.2,
    depth: 0.55,
};
/** Night Tide's water: fine streaks running fast down the stream. */
export const waterFlow: PlumeFlow = {
    around: 5,
    along: 0.5,
    speed: 5.5,
    depth: 0.7,
};

/** The plumes' additive material, its colour in the shells' vertex
 *  colours, faded where a shell turns from the eye, and held through the
 *  frame's exposure; a skin's runs `flow`'s pattern along it. */
export function createPlumeMaterial(flow?: PlumeFlow): MeshBasicNodeMaterial {
    const made = new MeshBasicNodeMaterial({
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
        toneMapped: false,
        //  Both sides in one submission, as the engine's particles draw.
        forceSinglePass: true,
        name: "Plume",
    });
    made.colorNode = readPlumeColour(flow);
    return made;
}

//  One colour node for each kind of plume serves every car, as
//  carPaint.ts explains.
const plumeColours = new Map<PlumeFlow | undefined, Node<"vec4">>();

function readPlumeColour(flow?: PlumeFlow): Node<"vec4"> {
    const made = plumeColours.get(flow);
    if (made) return made;
    const facing = abs(dot(normalView, positionViewDirection));
    const light = vertexColor()
        .rgb.mul(pow(facing, plumeEdge.power).mul(readPlumeFacing(1)))
        .mul(inverseExposure);
    let colour = vec4(light, 1);
    if (flow) {
        const grey = sampleSkinAtlas(
            uv()
                .mul(vec2(flow.around, flow.along))
                .sub(vec2(0, gameTime.mul(flow.speed))),
            float(atlasTiles.flow),
        ).r;
        colour = vec4(
            light.mul(grey.mul(2 * flow.depth).add(1 - flow.depth)),
            1,
        );
    }
    plumeColours.set(flow, colour);
    return colour;
}

/** Sets each plume's length from its thrust, and hides a plume whose
 *  thrust is under the least that shows. */
export function setPlumes(
    plumes: PlumeMeshes,
    {
        boost,
        lift,
        flash = 0,
        seconds,
        isLiftAlongRoof = false,
        pop = 0,
    }: PlumeThrust,
) {
    aimLiftMount(plumes.liftMount, isLiftAlongRoof);
    const flicker = (phase: number, rate: number) =>
        seconds === undefined
            ? 1
            : 1 +
              0.1 * Math.sin(seconds * 47 * rate + phase) +
              0.06 * Math.sin(seconds * 83 * rate + phase * 2);
    const set = (mesh: Mesh, thrust: number, length: number, phase: number) => {
        const amount = Math.min(Math.max(thrust, 0), 1);
        mesh.visible = amount >= hiddenUnder;
        mesh.scale.y =
            length *
            (leastLength + (1 - leastLength) * amount) *
            flicker(phase, 1);
        //  The width breathes slower than the length, and each way across on
        //  its own, so a flame seen from behind is never the same rings.
        const width = 0.85 + 0.15 * amount * flicker(phase + 0.9, 0.6);
        mesh.scale.x = width * flicker(phase + 2.1, 1.3);
        mesh.scale.z = width * flicker(phase + 4.2, 1.1);
        return amount;
    };
    set(
        plumes.boost,
        Math.max(boost, flash * flashThrust),
        boostSize.length * (1 + popLength * pop),
        0,
    );
    plumes.boost.scale.x *= 1 + popWidth * pop;
    plumes.boost.scale.z *= 1 + popWidth * pop;
    if (seconds !== undefined) {
        plumes.boost.rotation.x =
            Math.PI / 2 + plumeSway * Math.sin(seconds * 61);
        plumes.boost.rotation.z = plumeSway * Math.sin(seconds * 43 + 1.3);
    }
    plumes.thrust.boost = MathUtils.clamp(boost, 0, 1);
    plumes.thrust.lift = set(plumes.lift, lift, liftSize.length, 1.7);
}

/** A backfire's swell at its most: how much wider and longer the boost
 *  draws. */
const popWidth = 0.25;
const popLength = 0.45;

//  Scratch, written in place.
const exitAt = new Vector3();
const exitAlong = new Vector3();

/** Lays `pool` on the sand under the exit `from` points out of along its
 *  `along` axis, as bright as the thrust and the exit's height allow. */
function layPool(
    mesh: Mesh,
    exit: Mesh["parent"],
    pool: typeof boostPool,
    thrust: number,
    axis: "z" | "-y",
) {
    if (!exit || thrust < hiddenUnder) {
        mesh.visible = false;
        return;
    }
    exit.getWorldPosition(exitAt);
    if (axis === "z") exit.getWorldDirection(exitAlong);
    else exitAlong.setFromMatrixColumn(exit.matrixWorld, 1).negate();
    const nearness = 1 - Math.max(exitAt.y, 0) / pool.reach;
    mesh.visible = nearness > 0;
    if (!mesh.visible) return;
    //  The pool lies behind the exit, along the plume as the sand sees it.
    const flat = Math.hypot(exitAlong.x, exitAlong.z);
    const dx = flat > 1e-3 ? exitAlong.x / flat : 0;
    const dz = flat > 1e-3 ? exitAlong.z / flat : 1;
    mesh.position.set(
        exitAt.x + dx * pool.behind * flat,
        0.025,
        exitAt.z + dz * pool.behind * flat,
    );
    mesh.rotation.set(-Math.PI / 2, 0, Math.atan2(-dx, -dz));
    mesh.scale.set(pool.across, pool.along, 1);
    (mesh.material as MeshBasicMaterial).opacity = thrust * nearness * nearness;
}

/** The booster's and the lift's flames in `color`, mounted under the car's
 *  exits. Drive them each frame with `setPlumes`. */
export function Plumes({
    parts,
    color,
    ref,
    kind = "flame",
    isTrailFaded = false,
    core,
}: PlumesProps) {
    const isOwn = kind === "flame";
    const camera = useThree((state) => state.camera);
    const scene = useThree((state) => state.scene);
    const level = useActiveQualityLevel();
    const isLow = isLowQuality(level);
    const rate = !isOwn ? 0 : isLow ? streamRates.low : streamRates.full;
    const beadRate = !isOwn ? 0 : isLow ? beadRates.low : beadRates.full;
    const liftFlameRate = isLow ? liftFlameRates.low : liftFlameRates.full;
    const material = useMemo(
        () =>
            createPlumeMaterial(
                kind === "afterburner"
                    ? flameFlow
                    : kind === "stream"
                      ? waterFlow
                      : undefined,
            ),
        [kind],
    );
    const meshes = useMemo(() => {
        const boost = new Mesh(undefined, material);
        //  The booster's plume leaves along +z, the lift's down.
        boost.rotation.x = Math.PI / 2;
        const lift = new Mesh(undefined, material);
        lift.rotation.x = Math.PI;
        for (const mesh of [boost, lift]) {
            mesh.name = "plume";
            mesh.renderOrder = 1;
            mesh.frustumCulled = false;
            mesh.visible = false;
        }
        const liftMount = new Group();
        liftMount.add(lift);
        return {
            boost,
            lift,
            liftMount,
            thrust: { boost: 0, lift: 0 },
        } satisfies PlumeMeshes;
    }, [material]);
    useImperativeHandle(ref, () => meshes, [meshes]);

    // The cones carry the side's colour, so a new side replaces them.
    useLayoutEffect(() => {
        if (core === undefined || kind === "flame") {
            const stock = createStockPlumes(color);
            meshes.boost.geometry = stock.boost;
            meshes.lift.geometry = stock.lift;
        } else {
            meshes.boost.geometry =
                kind === "stream"
                    ? streamGeometry(boostSize.radius, color, core)
                    : afterburnerGeometry(
                          boostSize.radius,
                          color,
                          core,
                          isLow ? 1 : afterburnerBloomedLight,
                      );
            meshes.lift.geometry = liftPlumeGeometry(liftSize.radius, color);
        }
        return () => {
            meshes.boost.geometry.dispose();
            meshes.lift.geometry.dispose();
        };
    }, [meshes, color, core, kind, isLow]);

    useLayoutEffect(() => {
        parts.booster.add(meshes.boost);
        parts.thruster.add(meshes.liftMount);
        return () => {
            meshes.boost.removeFromParent();
            meshes.liftMount.removeFromParent();
        };
    }, [parts, meshes]);

    const pools = useMemo(() => {
        const make = () => createGlowCard(readGlow(), { renderOrder: 1 });
        return { boost: make(), lift: make() };
    }, []);
    useLayoutEffect(() => {
        pools.boost.material.color
            .copy(readGlowHue(color))
            .multiplyScalar(boostPool.glow);
        pools.lift.material.color
            .copy(readGlowHue(color))
            .lerp(coolWhite, liftShape.paler)
            .multiplyScalar(liftPool.glow);
    }, [pools, color]);

    useEffect(
        () => () => {
            material.dispose();
            for (const mesh of [pools.boost, pools.lift]) {
                mesh.geometry.dispose();
                mesh.material.dispose();
            }
        },
        [material, pools],
    );

    //  Whether each stream runs: a change re-renders the emitters' rate.
    const [isBoosting, setBoosting] = useState(false);
    const [isLifting, setLifting] = useState(false);
    useFrame(() => {
        const { boost, lift } = meshes.thrust;
        if (boost >= hiddenUnder !== isBoosting)
            setBoosting(boost >= hiddenUnder);
        if (lift >= hiddenUnder !== isLifting) setLifting(lift >= hiddenUnder);
        layPool(pools.boost, parts.booster, boostPool, isOwn ? boost : 0, "z");
        layPool(pools.lift, meshes.liftMount, liftPool, lift, "-y");
    });

    const colors = useMemo(() => {
        const side = readGlowHue(color);
        const lift = (glow: typeof flameGlow) =>
            side
                .clone()
                .lerp(readHotWhite(side), glow.heat)
                .multiplyScalar(glow.brightness);
        return {
            flame: lift(flameGlow),
            bead: lift(beadGlow),
            liftFlame: lift(flameGlow).lerp(coolWhite, liftShape.paler),
        };
    }, [color]);

    //  The beads by their own handle, its rates written in the frame that
    //  reads the nozzle, so a set-down mutes its stretch before the
    //  particles lay it, with no render between.
    const particles = useParticles();
    const beadsRef = useRef<ParticleHandle | null>(null);
    const beads = useMemo(
        () => ({
            mount: new Group(),
            at: new Vector3(),
            before: new Vector3(),
            boostBefore: 0,
            isPlaced: false,
            shown: Number.NaN,
        }),
        [],
    );
    //  The handle shares the mount's life: muted and stopped while the
    //  mount still stands under the booster, so its last stretch is laid
    //  where it was, and begun again on the next boost from the new mount.
    useLayoutEffect(() => {
        beads.mount.position.set(0, 0, boostSize.length * beadsFrom);
        parts.booster.add(beads.mount);
        return () => {
            const handle = beadsRef.current;
            handle?.setRateMultiplier(0);
            handle?.setRateOverDistanceMultiplier(0);
            handle?.stop();
            beadsRef.current = null;
            beads.shown = Number.NaN;
            beads.isPlaced = false;
            beads.mount.removeFromParent();
        };
    }, [parts, beads, camera, isTrailFaded]);
    useEffect(() => {
        beadsRef.current?.setColor(colors.bead);
    }, [colors]);
    useFrame(() => {
        const { boost } = meshes.thrust;
        beads.mount.updateWorldMatrix(true, false);
        beads.at.setFromMatrixPosition(beads.mount.matrixWorld);
        const moved = beads.isPlaced ? beads.at.distanceTo(beads.before) : 0;
        beads.before.copy(beads.at);
        beads.isPlaced = true;
        const isLaying = isBeadLaying(boost, beads.boostBefore, moved);
        beads.boostBefore = boost;
        //  Begun with the first boost, when the scene holds its effects.
        if (!beadsRef.current) {
            if (!isLaying) return;
            beadsRef.current = particles.follow(
                readBoostBeads(camera, isTrailFaded),
                beads.mount,
                {
                    color: colors.bead,
                    rateMultiplier: 0,
                },
            );
        }
        const multiplier = isLaying ? beadRate : 0;
        if (multiplier === beads.shown) return;
        beads.shown = multiplier;
        beadsRef.current.setRateMultiplier(multiplier);
        beadsRef.current.setRateOverDistanceMultiplier(multiplier);
    }, beadPriority);

    return (
        <>
            {createPortal(
                <>
                    <Emitter
                        effect={readBoostFlame()}
                        color={colors.flame}
                        rateMultiplier={isBoosting ? rate : 0}
                    />
                </>,
                parts.booster,
            )}
            {createPortal(
                //  The emitters stream along their mount's +z: turned down
                //  the lift's -y.
                <group rotation={[Math.PI / 2, 0, 0]}>
                    <Emitter
                        effect={readLiftFlame()}
                        color={colors.liftFlame}
                        rateMultiplier={isLifting ? liftFlameRate : 0}
                    />
                </group>,
                meshes.liftMount,
            )}
            {createPortal(
                <>
                    <primitive object={pools.boost} />
                    <primitive object={pools.lift} />
                </>,
                scene,
            )}
        </>
    );
}

/** Whether the boost's beads are laid at a plume of `boost`, 0 to 1, that
 *  stood at `before` the frame before, its nozzle `moved` metres since
 *  then: while it grows or holds, and not as it dies after the boost is
 *  let go, so the chain ends where the boost did. None across a set-down,
 *  a stretch no car drives in a frame, as the car's motion reads one. */
//  ponytail: the trail reads thrust from the previous frame and accepts
//  moves under 3 m. A release can add one frame of beads, and a short
//  set-down can leave beads across the gap. Engine support for skipping
//  trail segments across discontinuities would lift both limits.
export function isBeadLaying(boost: number, before: number, moved: number) {
    return boost >= hiddenUnder && boost >= before && moved < setDownMetres;
}

/** A nozzle's move in one frame past which it was set down, metres, as the
 *  car's motion reads a set-down. */
const setDownMetres = 3;

//  After the engine's emitters at -0.5 and before the particles' update at
//  0, so the beads' rate for this frame's stretch is in place when it lays.
const beadPriority = -0.25;

/** How a plume's shell fades toward its outline: its light times how
 *  squarely it faces the eye to this power, so a shell's edge thins to
 *  nothing and no shell draws a ribbon edge. */
const plumeEdge = { power: 2 };

/** A shell's light where it faces the eye by `facing`, 0 at its outline
 *  and 1 square to it: raised so that over the disc it covers on the
 *  screen its mean light is what an even shell draws. */
export function readPlumeFacing(facing: number) {
    return facing ** plumeEdge.power * ((plumeEdge.power + 2) / 2);
}
