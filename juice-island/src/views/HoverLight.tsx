import {
    useCanvasHover,
    useCharacter,
    usePlayer,
    useWorld,
} from "@spawnite/engine";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { useActiveTutorial } from "@spawnite/engine/tutorials";
import {
    type Material,
    type Mesh,
    MeshBasicMaterial,
    RingGeometry,
} from "three";
import {
    isSameTarget,
    Placing,
    readLitTarget,
    type TapFlash,
    useHud,
} from "../hud/hudStore";
import { readTapSquash, useIsSquashShown } from "./tapSquash";
import { plateau, presses, type Spot } from "../land/layout";
import { saleSites } from "../land/forSale";
import {
    findTapTarget,
    isRingShownTo,
    readTapSpot,
    socketRingLift,
    socketRingReach,
    TapKind,
    type TapTarget,
} from "../controls/tap";
import { tapTravelPixels } from "../controls/tutorials";
import { findSeated } from "../hud/crew";
import { findStepTap } from "./TapTargets";
import { readSaleRingSpot } from "./PressMarks";

//  What the pointer is on lights before the tap, through the finder the
//  tap uses, so the lit thing is always the thing a tap would pick: Hay
//  Day and Township light the building under the finger. A tutorial
//  step's hole lights the step's own thing, as its tap sends that order,
//  and the walk step's spot lights nothing, as its tap walks. A phone has
//  no pointer between taps, so the thing tapped stays lit while its
//  bubble stands, as the engine's hover page asks.

/** The lit yellow, `PressMarks`' own. */
const lightColour = "#ffd84a";
/** The colours a tapped thing's ring flashes, which need no motion, so
 *  they stay the tap's answer while motion is reduced: white, and orange
 *  for a repeat tap while the white runs, so every tap changes the look. */
const flashColours = ["#ffffff", "#ff9f43"] as const;

/** The colour `flash` shows. */
export function readFlashColour({ sequence }: TapFlash) {
    return flashColours[(sequence + 1) % flashColours.length];
}

/** Metres the ring sits over the ground, a centimetre over the dashed
 *  ring's, as the chosen ring sits, so a tap meets the plane it is drawn on. */
const ringLift = socketRingLift + 0.01;
/** The ring's band, as a share of its radius. */
const ringBand = 0.25;
/** Metres round a thing its ring stands at: a tree's or a socket's as the
 *  socket's dashed ring, a sale's as its sign's ring, the boat's round its
 *  hull's load spot, a station's round its stall, and a press's just
 *  inside its hut's walls, a share of its width. */
const ringRadii: Partial<Record<TapKind, number>> = {
    //  Its outer edge on the dashes', where a tap stops taking it.
    [TapKind.Socket]: socketRingReach / (1 + ringBand / 2),
    [TapKind.Sale]: 1,
    [TapKind.Boat]: 3,
};
const stationRingRadius = 1.3;
const pressRingShare = 0.45;

function readRingRadius({ kind, index }: TapTarget) {
    if (kind === TapKind.Press) return presses[index].size[0] * pressRingShare;
    return ringRadii[kind] ?? stationRingRadius;
}

const ringGeometry = new RingGeometry(
    1 - ringBand / 2,
    1 + ringBand / 2,
    40,
).rotateX(-Math.PI / 2);
//  Unlit, so it reads the same in shade, at dusk and in the rain.
const ringMaterialOptions = {
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
};
const lightMaterial = new MeshBasicMaterial({
    ...ringMaterialOptions,
    color: lightColour,
});
const flashMaterials = new Map<string, MeshBasicMaterial>();

/** The ring's material in `flash`'s colour, made once a colour. */
function readFlashMaterial(flash: TapFlash) {
    const colour = readFlashColour(flash);
    let material = flashMaterials.get(colour);
    if (!material) {
        material = new MeshBasicMaterial({
            ...ringMaterialOptions,
            color: colour,
        });
        flashMaterials.set(colour, material);
    }
    return material;
}

/** The kinds whose spot already stands on their own ground: the trail's
 *  finds on the boardwalk and the sandbar, below the plateau, and the
 *  berth on the dock's deck, above it. */
const groundedKinds: ReadonlySet<TapKind> = new Set([
    TapKind.Trail,
    TapKind.Boat,
]);

/** Where `target`'s light stands on the ground. */
function readLightSpot(target: TapTarget): Spot {
    if (target.kind === TapKind.Sale) {
        const [x, z] = readSaleRingSpot(saleSites[target.index]);
        return [x, plateau, z];
    }
    const [x, y, z] = readTapSpot(target);
    return [x, groundedKinds.has(target.kind) ? y : plateau, z];
}

interface LightRingProps {
    target: TapTarget;
    material: Material;
}

/** A ring on the ground round `target`. */
function LightRing({ target, material }: LightRingProps) {
    const [x, y, z] = readLightSpot(target);
    const radius = readRingRadius(target);
    return (
        <mesh
            geometry={ringGeometry}
            material={material}
            position={[x, y + ringLift, z]}
            scale={[radius, 1, radius]}
            renderOrder={3}
        />
    );
}

interface FlashRingProps {
    /** The latest tap's flash, a new object each tap. */
    flash: TapFlash;
}

/** The white ring round the thing a tap just landed on, which springs
 *  out once while motion is not reduced. */
function FlashRing({ flash }: FlashRingProps) {
    const ring = useRef<Mesh>(null);
    const isPulseShown = useIsSquashShown();
    const clock = useRef<number | null>(null);
    useEffect(() => {
        clock.current = isPulseShown ? 0 : null;
    }, [flash, isPulseShown]);
    useFrame((_state, deltaSeconds) => {
        const mesh = ring.current;
        if (clock.current === null || !mesh) return;
        clock.current += deltaSeconds;
        const pulse = readTapSquash(clock.current);
        if (!pulse) clock.current = null;
        const radius = readRingRadius(flash) * (pulse?.width ?? 1);
        mesh.scale.set(radius, 1, radius);
    });
    const [x, y, z] = readLightSpot(flash);
    const radius = readRingRadius(flash);
    return (
        <mesh
            ref={ring}
            geometry={ringGeometry}
            material={readFlashMaterial(flash)}
            position={[x, y + ringLift, z]}
            scale={[radius, 1, radius]}
            renderOrder={4}
        />
    );
}

/** Hears what the pointer is on, as the tap would take it, and rings the
 *  lit thing, as every station's own ring would. The thing a tap lands on
 *  flashes whatever is lit, so the answer is the tap's own, and stays
 *  while motion is reduced. */
export function HoverLight() {
    const world = useWorld();
    const self = usePlayer();
    const islander = useCharacter();
    const activeTutorial = useActiveTutorial();
    const readView = useThree((state) => state.get);
    const hovered = useCanvasHover({
        findTarget: (ray) => {
            //  A palm being placed owns the pointer.
            if (useHud.getState().placing !== Placing.None) return null;
            const player = findSeated(world, self);
            const { camera, size } = readView();
            const stepTap = findStepTap(world, ray, {
                tutorial: activeTutorial,
                player,
                canWalk: !!islander,
                camera,
                size,
            });
            if (stepTap) return "walkSpot" in stepTap ? null : stepTap.target;
            return findTapTarget(world, ray, {
                isRingShown: isRingShownTo(world, player),
            });
        },
        maxTravelPixels: tapTravelPixels,
        cursor: "pointer",
    });
    const setHovered = useHud((state) => state.setHovered);
    useEffect(() => {
        setHovered(hovered);
        return () => setHovered(null);
    }, [hovered, setHovered]);
    const lit = useHud(readLitTarget);
    const flash = useHud((state) => state.flash);
    return (
        <>
            {lit && !isSameTarget(flash, lit) && (
                <LightRing target={lit} material={lightMaterial} />
            )}
            {flash && <FlashRing flash={flash} />}
        </>
    );
}
