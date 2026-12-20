import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
    AdditiveBlending,
    BufferAttribute,
    BufferGeometry,
    Color,
    DoubleSide,
    Mesh,
    MeshBasicMaterial,
} from "three";
import {
    GroundTrait,
    isMotionReduced,
    playSound,
    preloadSound,
    useParticles,
    useQueryFirst,
    useSettings,
    useTrait,
    useWorld,
} from "@spawnite/engine";
import { holdNightGlow } from "../effects/heldGlow";
import { shadeWoundEmbers } from "../effects/effectFiles";
import { reservationRadius } from "./lantern";
import {
    plantSweep,
    readSweepGlow,
    readSweepRadius,
    startPlantingBeat,
    type PlantingBeat,
} from "./sweepBeat";

//  A lantern's planting as every page that sees it planted hears and sees
//  it: its iron foot struck into the earth and its flame catching, from
//  where it stands, then a ring of embers running out over the land to its
//  edge, embers lifting off its front, while the land's saplings burn away
//  under it (`ClearingShrink`), both on the planting's one beat. The
//  lantern's view takes the planting (`LanternView.tsx`) and plays it here.
//  The ring is drawn, not lit: one unlit ribbon laid on the ground, one
//  draw, no light and no shadow, and the night's wound embers, which the
//  scene already holds. A player who asked for less motion hears the
//  planting and sees no ring.

/** The planting's sound, `scripts/sounds/plant_sounds.py`'s. */
export const plantSound = "/assets/sounds/lantern-plant.mp3";
preloadSound(plantSound);

/** Its level, and metres within which it plays whole and past which it
 *  is silent: a neighbour hears a home planted across the clearing. */
const soundVolume = 0.85;
const soundReach = { minDistance: 4, maxDistance: 45 } as const;

/** Points round the ring. */
const segments = 128;
/** Metres the ring's bright crest reaches past its front, and the
 *  ribbon's height over the ground, so the grass's feet never hide it. */
const crestMetres = 0.18;
const lift = 0.07;
/** The ring's ember colour, linear, past the bloom's threshold at its
 *  crest as a creature's hit embers are, so it reads at noon as at night. */
const emberColor = new Color(2.6, 0.95, 0.22);
/** How far the ring's glow is held through the frame's exposure, as a
 *  lamp's halo is: half, so it reads by day and is no flare at night. */
const exposureWeight = 0.5;
/** Seconds between the front's ember lifts, and how many points of the
 *  front lift each time. */
const liftEverySeconds = 0.09;
const liftPoints = 7;

type PageWorld = ReturnType<typeof useWorld>;

/** Plays a planting `world`'s page just took, of a lantern standing at
 *  `at`: its sound from the lantern's foot, then its beat, which the ring
 *  and the land's burn read, handed back. None where the player asked for
 *  less motion, so the land draws cleared. */
export function playPlanting(
    world: PageWorld,
    at: { x: number; y: number; z: number },
) {
    playSound(plantSound, {
        position: [at.x, at.y + 0.3, at.z],
        volume: soundVolume,
        pitch: [0.97, 1.03],
        ...soundReach,
    });
    if (isMotionReduced(useSettings.getState())) return null;
    return startPlantingBeat(world, at.x, at.z);
}

/** The ribbon's vertices: three a point round the ring, its outer rim,
 *  its crest and its inner trail's end, each with its glow. */
function createRibbon() {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(segments * 3 * 3), 3),
    );
    const glow = new Float32Array(segments * 3 * 3);
    for (let point = 0; point < segments; point++)
        //  The crest whole, the rim and the trail's end none: the trail
        //  fades in toward the lantern as the burnt ground cools.
        glow.set([0, 0, 0, 1, 1, 1, 0, 0, 0], point * 9);
    geometry.setAttribute("color", new BufferAttribute(glow, 3));
    const index: number[] = [];
    for (let point = 0; point < segments; point++) {
        const next = (point + 1) % segments;
        for (const band of [0, 1]) {
            const a = point * 3 + band;
            const b = next * 3 + band;
            index.push(a, b, a + 1, a + 1, b, b + 1);
        }
    }
    geometry.setIndex(index);
    return geometry;
}

/** The ring of embers on its run, at its planting's `beat`. */
/** The ring of embers of the planting `beat`, standing at `at`, drawn on
 *  the beat's seconds: the lantern's view that took the planting moves and
 *  ends the beat. Drawn in the parent's space, the lantern's foot at its
 *  origin. */
export function PlantSweep({
    at,
    beat,
}: {
    at: { x: number; y: number; z: number };
    beat: PlantingBeat;
}) {
    const readHeightAt = useTrait(useQueryFirst(GroundTrait), GroundTrait)
        ?.surface?.readHeightAt;
    const particles = useParticles();
    const mesh = useMemo(() => {
        const material = holdNightGlow(
            new MeshBasicMaterial({
                vertexColors: true,
                transparent: true,
                blending: AdditiveBlending,
                depthWrite: false,
                side: DoubleSide,
                fog: false,
            }),
            exposureWeight,
        );
        const made = new Mesh(createRibbon(), material);
        made.name = "plant-ember-ring";
        made.frustumCulled = false;
        made.renderOrder = 2;
        made.castShadow = false;
        made.raycast = () => undefined;
        return made;
    }, []);
    const tint = useMemo(() => mesh.material.color.clone(), [mesh]);
    useEffect(
        () => () => {
            mesh.geometry.dispose();
            mesh.material.dispose();
        },
        [mesh],
    );
    //  The beat's seconds at the front's last ember lift.
    const liftedRef = useRef(0);
    useFrame(() => {
        const { seconds } = beat;
        const glow = readSweepGlow(seconds);
        const radius = readSweepRadius(seconds, reservationRadius);
        mesh.visible = glow > 0 && radius > 0;
        if (!mesh.visible) return;
        mesh.material.color
            .copy(tint)
            .multiply(emberColor)
            .multiplyScalar(glow);
        const positions = mesh.geometry.getAttribute(
            "position",
        ) as BufferAttribute;
        const reaches = [
            radius + crestMetres,
            radius,
            Math.max(radius - plantSweep.trailMetres, 0),
        ];
        for (let point = 0; point < segments; point++) {
            const angle = (point / segments) * Math.PI * 2;
            const cos = Math.cos(angle);
            const sin = Math.sin(angle);
            reaches.forEach((reach, band) => {
                const x = cos * reach;
                const z = sin * reach;
                const ground = readHeightAt
                    ? readHeightAt({ x: at.x + x, z: at.z + z })
                    : at.y;
                positions.setXYZ(point * 3 + band, x, ground - at.y + lift, z);
            });
        }
        positions.needsUpdate = true;
        //  Embers lift off the front while it runs.
        if (
            seconds < plantSweep.delaySeconds + plantSweep.seconds &&
            seconds - liftedRef.current >= liftEverySeconds
        ) {
            liftedRef.current = seconds;
            for (let index = 0; index < liftPoints; index++) {
                const angle = Math.random() * Math.PI * 2;
                const x = at.x + Math.cos(angle) * radius;
                const z = at.z + Math.sin(angle) * radius;
                const y = readHeightAt ? readHeightAt({ x, z }) : at.y;
                particles.spawn(shadeWoundEmbers, {
                    at: [x, y + 0.15, z],
                    count: 2,
                });
            }
        }
    });
    // eslint-disable-next-line react/no-unknown-property
    return <primitive object={mesh} />;
}
