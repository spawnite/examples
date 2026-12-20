import { useFrame } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import meleePuff from "@spawnite/assets/particles/melee-puff.json";
import leafBurst from "@spawnite/assets/particles/leaf-burst.json";
import { upgrade as upgradeSound } from "@spawnite/assets/sounds";
import { Sound, useParticles } from "@spawnite/engine";
import { MeshBasicMaterial, RingGeometry } from "three";
import { isPressOpen, type Juicery } from "../juice/upgrades";
import { plateau, presses } from "../land/layout";
import { useJuicery } from "./ChainViews";
import { useIsSquashShown } from "./tapSquash";

//  A press upgrade answers in the second it lands: every open press pops,
//  dust rings its foot and leaves burst off its thatch, and the upgrade's
//  chime plays, as an idle tycoon's station jumps and sparkles as it
//  levels. A press upgrade applies to every press, so every press
//  answers. While motion is reduced, a gold ring stands round each press
//  instead and the chime still plays.

/** The Juicery's flags of the upgrades a press wears, whose count rises
 *  with each one bought. */
const pressUpgradeFields = [
    "fasterHandle",
    "betterGearing",
    "limeLabels",
    "orangeLabels",
    "mangoLabels",
    "premiumBottles",
] as const satisfies readonly (keyof Juicery)[];

/** How many press upgrades the island owns. */
export function countPressUpgrades(juicery: Juicery) {
    return pressUpgradeFields.filter((field) => juicery[field]).length;
}

/** The island's press upgrades, or undefined before its record arrives. */
export function usePressUpgradeCount() {
    const juicery = useJuicery();
    return juicery && countPressUpgrades(juicery);
}

/** Where the dust rises round a press's foot, as shares of its size, and
 *  their size, and the leaves' height over its roof and their size. */
const puffCorners: [x: number, z: number][] = [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0.5, 0.5],
    [-0.5, 0.5],
];
const puffScale = 2.2;
const burstHeight = 4.5;
const burstScale = 1.6;
/** Seconds the still version's ring stands, and its radius as a share of
 *  the press's size. */
const ringSeconds = 1.5;
const ringShare = 0.55;

const ringGeometry = new RingGeometry(0.8, 1, 40).rotateX(-Math.PI / 2);
//  Transparent, so it draws after the ground it lies on, as the press
//  marks' rings do.
const ringMaterial = new MeshBasicMaterial({
    color: "#ffc63a",
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
});

/** The open presses' indexes. */
function listOpenPresses(juicery: Juicery) {
    return presses.flatMap((_, press) =>
        isPressOpen(juicery, press) ? [press] : [],
    );
}

/** Each open press's answer to a press upgrade the page watched land. */
export function PressUpgradeMoment() {
    const juicery = useJuicery();
    const count = juicery && countPressUpgrades(juicery);
    const particles = useParticles();
    const isMotionShown = useIsSquashShown();
    const seen = useRef<number | undefined>(undefined);
    const [chimes, setChimes] = useState(0);
    const [ringed, setRinged] = useState<number[]>([]);
    //  Counted on the frame's clock, so a held or stepped world holds it.
    const ringLeftSeconds = useRef(0);
    useFrame((_, deltaSeconds) => {
        if (ringLeftSeconds.current <= 0) return;
        ringLeftSeconds.current -= deltaSeconds;
        if (ringLeftSeconds.current <= 0) setRinged([]);
    });
    useEffect(() => {
        const was = seen.current;
        seen.current = count;
        //  A page that opens on the island's upgrades answers none.
        if (!juicery || was === undefined || count === undefined) return;
        if (count <= was) return;
        const open = listOpenPresses(juicery);
        setChimes((chime) => chime + 1);
        if (!isMotionShown) {
            setRinged(open);
            ringLeftSeconds.current = ringSeconds;
            return;
        }
        for (const press of open) {
            const {
                centre: [x, z],
                size: [width, depth],
            } = presses[press];
            for (const [shareX, shareZ] of puffCorners)
                particles.spawn(meleePuff, {
                    at: {
                        x: x + shareX * width,
                        y: plateau + 0.3,
                        z: z + shareZ * depth,
                    },
                    scale: puffScale,
                });
            particles.spawn(leafBurst, {
                at: { x, y: plateau + burstHeight, z },
                scale: burstScale,
            });
        }
    }, [count, juicery, particles, isMotionShown]);
    return (
        <>
            {ringed.map((press) => {
                const {
                    centre: [x, z],
                    size: [width],
                } = presses[press];
                const radius = width * ringShare;
                return (
                    <mesh
                        key={press}
                        geometry={ringGeometry}
                        material={ringMaterial}
                        position={[x, plateau + 0.06, z]}
                        scale={[radius, 1, radius]}
                        renderOrder={1}
                    />
                );
            })}
            {/*  Heard wherever the view stands, as the shop that bought
                 it may stand over another part of the island. */}
            {chimes > 0 && <Sound key={chimes} url={upgradeSound} />}
        </>
    );
}
