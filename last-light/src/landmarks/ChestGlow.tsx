import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import {
    AdditiveBlending,
    BufferAttribute,
    BufferGeometry,
    Color,
    MeshBasicMaterial,
} from "three";
import { holdNightGlow } from "../effects/heldGlow";
import { chestMoment, readChestGlow } from "./chestMoment";

//  The warm light in a chest's hollow as its lid clears the rim: one disc
//  on the hollow's floor, its colour falling to black at its rim, added
//  over what is under it, so it reads as embers lit inside. It brightens
//  at the spill and dies away over `chestMoment.glowMs`, then says it is
//  done so its owner unmounts it. No light is added: it is one unlit draw
//  of 24 triangles while it lives, and none after.

/** The disc's radius in metres, inside the hollow's walls. */
const glowRadius = 0.34;
/** Half strength: at full, the middle passes 1 and the bloom draws it
 *  white, a bulb rather than embers. */
const glowMiddle = new Color("#ff7a26").multiplyScalar(0.5);
const glowSections = 24;

/** A disc of `glowSections` triangles round its middle, bright there and
 *  black at its rim, lying flat. */
function buildGlowDisc(): BufferGeometry {
    const positions: number[] = [];
    const colors: number[] = [];
    for (let section = 0; section < glowSections; section++) {
        const from = (section / glowSections) * Math.PI * 2;
        const to = ((section + 1) / glowSections) * Math.PI * 2;
        positions.push(
            0,
            0,
            0,
            glowRadius * Math.cos(to),
            0,
            glowRadius * Math.sin(to),
            glowRadius * Math.cos(from),
            0,
            glowRadius * Math.sin(from),
        );
        colors.push(glowMiddle.r, glowMiddle.g, glowMiddle.b, 0, 0, 0, 0, 0, 0);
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

/** What `ChestGlow` takes. */
export interface ChestGlowProps {
    /** `performance.now()` of the answer the moment counts from. */
    answeredAt: number;
    /** Height of the hollow's floor over the chest's foot, in metres. */
    floor: number;
    /** Called once, the frame the glow has died away. */
    onEnd: () => void;
}

export function ChestGlow({ answeredAt, floor, onEnd }: ChestGlowProps) {
    const geometry = useMemo(() => buildGlowDisc(), []);
    const material = useMemo(
        () =>
            holdNightGlow(
                new MeshBasicMaterial({
                    name: "chest-hollow-glow",
                    vertexColors: true,
                    blending: AdditiveBlending,
                    transparent: true,
                    depthWrite: false,
                    opacity: 0,
                    //  Fog would light the disc's black rim and draw its edge.
                    fog: false,
                }),
            ),
        [],
    );
    useEffect(
        () => () => {
            geometry.dispose();
            material.dispose();
        },
        [geometry, material],
    );
    useFrame(() => {
        const sinceSpill =
            performance.now() - answeredAt - chestMoment.spillAtMs;
        material.opacity = readChestGlow(sinceSpill);
        if (sinceSpill >= chestMoment.glowMs) onEnd();
    });
    return (
        <mesh
            geometry={geometry}
            material={material}
            position={[0, floor, 0]}
            renderOrder={1}
        />
    );
}
