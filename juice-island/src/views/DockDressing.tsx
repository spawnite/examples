import { Color, type BufferGeometry } from "three";
import { useEffect, useMemo, useRef, useState } from "react";
import meleePuff from "@spawnite/assets/particles/melee-puff.json";
import { upgrade as stepSound } from "@spawnite/assets/sounds";
import {
    Sound,
    useEvent,
    useParticles,
    useWorldRead,
    type GroundSurface,
    type InstancePlacement,
} from "@spawnite/engine";
import { DockStepEarnedEvent, readDockBoard } from "../dock/dockBoard";
import { type IslandGround, readIslandGround } from "./islandGround";
import {
    calculateDockPoint,
    deckEnd,
    deckStart,
    deckTop,
    dockTurn,
    type DockSpot,
} from "../land/layout";
import {
    dockStringSpans,
    pileAcross,
    pileSpacing,
    pileTop,
} from "./IslandBuildings";
import { addCord } from "./Plaza";
import {
    addBox,
    addPost,
    addQuad,
    finishGeometry,
    type Builder,
    type Point,
    woodworkMaterial,
} from "./woodwork";

//  The dock's track: what each step the crew earns stands at the dock, in
//  the island's woodwork, from the tycoon camera. Bunting along the
//  rails, flowering planters at the foot, a light string over the deck,
//  the harbour flag at the end, and the welcome arch in coral and gold.
//  Each earned step lands with the pavilion's puff of dust and chime.

const bunting = ["#f2c14e", "#e4572e", "#8cc63f", "#3fa7d6"].map(
    (hex) => new Color(hex),
);
const planterWood = new Color("#8a5a34");
const soil = new Color("#5a3b22");
const coral = new Color("#ef6f5a");
const gold = new Color("#f2b84b");
const signCream = new Color("#f3e3b8");

/** A point on the dock, `along` and `across` it, `height` up. */
function dockPoint(along: number, across: number, height: number): Point {
    return calculateDockPoint({ along, across, height });
}

/** A pennant's half width, its drop, how far its tip leans out from the
 *  dock, and the metres between two along a cord: wide, and tilted toward
 *  the camera above, to read as flags from the tycoon camera. */
const pennantHalfWidth = 0.26;
const pennantDrop = 0.4;
const pennantLean = 0.4;
const pennantSpacing = 0.6;

/** Pennants on a cord from pile top to pile top along each edge, sagging
 *  between, each leaning out from the dock so the camera above reads it,
 *  as a tycoon's bunting faces its camera. */
function addBunting(builder: Builder) {
    for (const edge of [-1, 1]) {
        let pennant = 0;
        for (
            let along = deckStart;
            along + pileSpacing <= deckEnd + 0.01;
            along += pileSpacing
        ) {
            const count = Math.round(pileSpacing / pennantSpacing);
            for (let index = 0; index < count; index++) {
                const share = (index + 0.5) / count;
                const at = along + share * pileSpacing;
                const top = pileTop - 0.05 - 0.3 * Math.sin(share * Math.PI);
                const across = edge * pileAcross;
                addQuad(builder, {
                    corners: [
                        dockPoint(at - pennantHalfWidth, across, top),
                        dockPoint(
                            at,
                            across + edge * pennantLean,
                            top - pennantDrop,
                        ),
                        dockPoint(at + pennantHalfWidth, across, top),
                        dockPoint(at + pennantHalfWidth, across, top),
                    ],
                    colour: bunting[pennant++ % bunting.length],
                });
            }
        }
    }
}

/** The planters: a box of soil at each foot of the welcome arch, a flowering
 *  bush in each. */
const planters: Omit<DockSpot, "height">[] = [
    { along: 2.4, across: 2.45 },
    { along: 2.4, across: -2.45 },
];
const planterSize: [x: number, y: number, z: number] = [1.1, 0.55, 1.1];

function addPlanters(builder: Builder, ground: GroundSurface) {
    for (const { along, across } of planters) {
        const [x, , z] = dockPoint(along, across, 0);
        const foot = ground.readHeightAt({ x, z });
        addBox(builder, {
            foot: [x, foot, z],
            size: planterSize,
            turn: dockTurn,
            colour: planterWood,
        });
        addBox(builder, {
            foot: [x, foot + planterSize[1] - 0.05, z],
            size: [planterSize[0] - 0.16, 0.06, planterSize[2] - 0.16],
            turn: dockTurn,
            colour: soil,
        });
    }
}

/** The planters' flowering bushes, which the island's flower bushes draw
 *  in their batch once the planters are earned. */
export function placeDockBushes(): InstancePlacement[] {
    const ground = readDockGround();
    return planters.map(({ along, across }, index) => {
        const [x, , z] = dockPoint(along, across, 0);
        return {
            position: [x, ground.readHeightAt({ x, z }) + planterSize[1], z],
            yawRadians: index * 1.7,
            scale: 0.75,
        };
    });
}

/** The welcome arch over the dock's foot: two posts clear of the deck's
 *  walk, a beam across, and a sign plate in coral and gold the camera
 *  above reads, leant back toward it. */
const archAlong = 2.4;
const archAcross = 1.75;
const archHeight = 3.3;

function addArch(builder: Builder, ground: GroundSurface) {
    for (const edge of [-1, 1]) {
        const [x, , z] = dockPoint(archAlong, edge * archAcross, 0);
        const foot = Math.min(ground.readHeightAt({ x, z }), deckTop) - 0.3;
        addPost(builder, {
            foot: [x, foot, z],
            height: deckTop + archHeight - foot,
            radius: 0.17,
        });
    }
    const beam = deckTop + archHeight - 0.15;
    addBox(builder, {
        foot: dockPoint(archAlong, 0, beam),
        size: [archAcross * 2 + 0.5, 0.26, 0.3],
        turn: dockTurn,
        colour: coral,
    });
    //  The sign plate under the beam, leant 30° back so the camera above
    //  sees its face, a gold band round a cream middle.
    const plate = (inset: number, colour: Color, lift: number) => {
        const half = 1.25 - inset;
        const top = beam - 0.05 - inset;
        const bottom = beam - 0.85 + inset;
        const lean = 0.8;
        addQuad(builder, {
            corners: [
                dockPoint(archAlong - lift, -half, bottom),
                dockPoint(archAlong - lift, half, bottom),
                dockPoint(archAlong - lift - lean, half, top),
                dockPoint(archAlong - lift - lean, -half, top),
            ],
            colour,
        });
    };
    plate(0, gold, 0);
    plate(0.12, signCream, 0.02);
    //  Three fruit-coloured rounds on the sign, lime, orange and coral.
    [-0.6, 0, 0.6].forEach((across, index) => {
        const colour = [bunting[2], bunting[0], coral][index];
        const middle = beam - 0.45;
        const size = 0.2;
        addQuad(builder, {
            corners: [
                dockPoint(archAlong - 0.27, across - size, middle - size),
                dockPoint(archAlong - 0.27, across + size, middle - size),
                dockPoint(archAlong - 0.37, across + size, middle + size),
                dockPoint(archAlong - 0.37, across - size, middle + size),
            ],
            colour,
        });
    });
}

/** The light string's cords, which the plaza's bulbs batch hangs its
 *  bulbs on. */
function addLightCords(builder: Builder) {
    for (const [from, to] of dockStringSpans) addCord(builder, { from, to });
}

/** Each step's woodwork, by the steps earned, built at its first draw
 *  from the registered map: a room draws nothing and builds none. */
const built = new Map<string, BufferGeometry>();
let ground: IslandGround | undefined;

/** The ground the dock's woodwork and the planters' bushes stand on,
 *  read once, so the bushes always sit on the planters built under them. */
function readDockGround() {
    ground ??= readIslandGround();
    return ground;
}

function buildDressing(earned: readonly string[]) {
    const key = [...earned].sort().join(",");
    const cached = built.get(key);
    if (cached) return cached;
    const builder: Builder = { positions: [], colours: [] };
    if (earned.includes("bunting")) addBunting(builder);
    if (earned.includes("planters")) addPlanters(builder, readDockGround());
    if (earned.includes("lights")) addLightCords(builder);
    if (earned.includes("arch")) addArch(builder, readDockGround());
    const geometry = finishGeometry(builder);
    built.set(key, geometry);
    return geometry;
}

/** The steps the island has earned. */
function readEarned(world: Parameters<typeof readDockBoard>[0]) {
    return [...(readDockBoard(world)?.earned ?? [])];
}

export function DockDressing() {
    const earned = useWorldRead(readEarned);
    const particles = useParticles();
    const shownRef = useRef<number | null>(null);
    const [chimes, setChimes] = useState(0);
    useEvent(DockStepEarnedEvent, () => setChimes((count) => count + 1));
    useEffect(() => {
        //  The steps the page found earned land with no puff.
        if (shownRef.current !== null && earned.length > shownRef.current) {
            for (const along of [0, 4, 8, 12]) {
                const [x, y, z] = dockPoint(along, 0, deckTop + 0.4);
                particles.spawn(meleePuff, { at: { x, y, z } });
            }
        }
        shownRef.current = earned.length;
    }, [earned, particles]);
    const geometry = useMemo(() => buildDressing(earned), [earned]);
    const [footX, , footZ] = dockPoint(0, 0, 0);
    return (
        <>
            <mesh
                geometry={geometry}
                material={woodworkMaterial}
                castShadow
                receiveShadow
            />
            {chimes > 0 && (
                <Sound
                    key={chimes}
                    url={stepSound}
                    position={[footX, 1.5, footZ]}
                />
            )}
        </>
    );
}
