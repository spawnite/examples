import {
    cosine,
    measureLength,
    sine,
    createSeededRandom,
} from "@spawnite/engine/core";

//  Where the register test's pieces stand, in map metres: the lantern at
//  the origin with its pool, the woodsman in the pool looking out, the
//  stand of sixty spruces north of it (toward -z), and the cameras each
//  shot of the sheet is taken from.

/** The lantern's foot on the map. */
export const lanternAt = { x: 0, z: 0 };

/** The pool's radius, 12 m: the register's frames are composed round it,
 *  the resin tree at its edge and the stand outside it, so a change to the
 *  game's level-1 light leaves them as drawn. */
export const poolRadius = 12;

/** The pool's edge at `angle` radians round the lantern: its radius
 *  swung a few per cent by three slow waves, so the light ends in a clean
 *  line that reads as natural rather than drawn with a compass. */
export function readPoolEdge(angle: number): number {
    return (
        poolRadius *
        (1 +
            0.035 * sine(3 * angle + 0.7) +
            0.02 * sine(7 * angle + 2.1) +
            0.012 * sine(13 * angle + 0.3))
    );
}

/** The woodsman's foot, in the pool and facing the dark. */
export const woodsmanAt = { x: 0.9, z: -6.2 };

/** One tree of the stand: its kind, its foot, its turn and its scale. */
export interface StandTree {
    kind: "old" | "valley" | "sapling";
    x: number;
    z: number;
    turn: number;
    scale: number;
}

/** The old spruce whose trunk weeps glowing resin, near the pool's edge
 *  where the night shot sees it. */
export const resinTree = { x: -6.5, z: -13.5, turn: 2.2 };

/** The stand: sixty spruces in an oval north of the pool, the old growth
 *  in its heart, saplings at its rim, each kept its own spacing by kind. */
export function placeStand(): StandTree[] {
    const draw = createSeededRandom(29);
    const trees: StandTree[] = [];
    const spacingByKind = { old: 5.5, valley: 3.4, sapling: 2.2 };
    const centre = { x: 0, z: -34 };
    const target = { old: 7, valley: 37, sapling: 15 };
    for (const kind of ["old", "valley", "sapling"] as const) {
        let placed = 0;
        for (let tries = 0; placed < target[kind] && tries < 5000; tries++) {
            const angle = draw() * Math.PI * 2;
            //  The old growth in the heart, the saplings toward the rim.
            const reach =
                kind === "old"
                    ? Math.sqrt(draw()) * 0.6
                    : kind === "sapling"
                      ? 0.7 + draw() * 0.4
                      : Math.sqrt(draw());
            const x = centre.x + cosine(angle) * reach * 28;
            const z = centre.z + sine(angle) * reach * 22;
            //  The pool and a margin past its edge stay open ground.
            if (
                measureLength(x - lanternAt.x, z - lanternAt.z) <
                poolRadius + 3.5
            )
                continue;
            if (
                measureLength(x - resinTree.x, z - resinTree.z) <
                spacingByKind.old
            )
                continue;
            if (
                trees.some(
                    (tree) =>
                        measureLength(tree.x - x, tree.z - z) <
                        Math.max(spacingByKind[tree.kind], spacingByKind[kind]),
                )
            )
                continue;
            trees.push({
                kind,
                x,
                z,
                turn: draw() * Math.PI * 2,
                scale:
                    kind === "old"
                        ? 0.85 + draw() * 0.3
                        : kind === "valley"
                          ? 0.7 + draw() * 0.55
                          : 0.7 + draw() * 0.6,
            });
            placed++;
        }
    }
    return trees;
}

/** A treeline past the stand, far-level spruces only, round the map's
 *  edge north and to the sides, so the air has rows to lay back and the
 *  flat ground does not meet the sky in a line. */
export function placeBackdrop() {
    const draw = createSeededRandom(113);
    const trees: { x: number; z: number; turn: number; scale: number }[] = [];
    for (let index = 0; index < 150; index++) {
        //  An arc from west through north to east, 70 to 95 m out.
        const angle =
            Math.PI * (1.05 + 0.9 * (index / 149)) + (draw() - 0.5) * 0.03;
        const reach = 70 + draw() * 25;
        trees.push({
            x: cosine(angle) * reach,
            z: sine(angle) * reach,
            turn: draw() * Math.PI * 2,
            scale: 0.8 + draw() * 0.6,
        });
    }
    return trees;
}

/** The six rocks: two at the pool's edge, four in the stand. */
export const rocks = [
    { model: "register-rock-a", x: 5.5, z: -7.2, turn: 0.4, scale: 1.3 },
    { model: "register-rock-b", x: -4.6, z: -8.6, turn: 1.9, scale: 1.6 },
    { model: "register-rock-a", x: 9, z: -19, turn: 2.6, scale: 1.9 },
    { model: "register-rock-b", x: -13, z: -24, turn: 0.8, scale: 2.2 },
    { model: "register-rock-a", x: -3, z: -41, turn: 4.1, scale: 2.4 },
    { model: "register-rock-b", x: 15, z: -33, turn: 3.3, scale: 1.8 },
] as const;

/** The ferns: in drifts at the stand's rim and under its trees. */
export function placeFerns(trees: readonly StandTree[]) {
    const draw = createSeededRandom(71);
    const ferns: { x: number; z: number; turn: number; scale: number }[] = [];
    for (let tries = 0; ferns.length < 70 && tries < 4000; tries++) {
        const around = trees[Math.floor(draw() * trees.length)];
        const angle = draw() * Math.PI * 2;
        const reach = 1.2 + draw() * 2.8;
        const x = around.x + cosine(angle) * reach;
        const z = around.z + sine(angle) * reach;
        if (measureLength(x - lanternAt.x, z - lanternAt.z) < poolRadius + 0.5)
            continue;
        ferns.push({
            x,
            z,
            turn: draw() * Math.PI * 2,
            scale: 0.8 + draw() * 0.7,
        });
    }
    return ferns;
}

/** The three shades: one astride the pool's line, fraying where the
 *  light touches it, and two in the dark past it. */
export const shades = [
    { x: -3.2, z: -7.3, height: 3.0, phase: 0 },
    { x: -0.6, z: -11.5, height: 3.4, phase: 2.1 },
    { x: -6.5, z: -10.8, height: 3.2, phase: 4.2 },
] as const;
