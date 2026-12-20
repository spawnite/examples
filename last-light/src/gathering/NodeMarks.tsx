//  The gathering nodes' marks: where a marked tree's blaze stands round
//  its trunk, which `GatherTrees` draws on the tree. The ore and sulfur
//  rocks carry no mark: each is its own rock (`MineralRocks`).

/** Radians round a trunk at `at`, from +z toward +x, of its mark's `side`
 *  of `sides`: the first a hash of its place picks, the rest evenly round,
 *  the same on every page. */
export function readTrunkMarkAngle(
    at: { x: number; z: number },
    side: number,
    sides: number,
) {
    const first = (((at.x * 12.9898 + at.z * 78.233) % 1) + 1) * Math.PI;
    return first + (side * Math.PI * 2) / sides;
}
