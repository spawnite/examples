import { convexHull, Entity, type Position } from "@spawnite/engine";

/** A mouth wedge's metres: from the rail out to its tip, the tip's rise
 *  off the post's face, back down to the shore's edge, and the post's
 *  reach past the rail's end, which the wedge starts from so the player
 *  passes clear of the post. */
export type MouthWedge = {
    reach: number;
    rise: number;
    back: number;
    post: number;
};

/** The wedge every corner takes unless the bridge names its own. */
export const mouthWedge: MouthWedge = {
    reach: 0.45,
    rise: 0.1,
    back: 0.2,
    post: 0.1,
};

/** A point on the ground, [x, z]. */
export type GroundPoint = readonly [x: number, z: number];

/** A map's line end as [x, z], from either of its position forms: [x, z]
 *  on the ground, or [x, y, z] at its own height. */
export const readGroundPoint = ([
    x = 0,
    second = 0,
    z,
]: readonly number[]): GroundPoint => (z === undefined ? [x, second] : [x, z]);

/** One corner's own wedge: the line's end it stands at, 0 at its start,
 *  and its side across, 1 to the east of a line that runs south. */
export type MouthCorner = {
    end: 0 | 1;
    side: -1 | 1;
    wedge: MouthWedge;
};

export type BridgeMouthsProps = {
    /** Each wedge entity's name. */
    name: string;
    /** The bridge's line on the ground, where the kit ends its rails. */
    line: readonly [GroundPoint, GroundPoint];
    /** The deck's width as the map draws it. */
    width: number;
    /** The height the wedges stand on. */
    floor: number;
    corners?: readonly MouthCorner[];
};

/** Each corner's wedge: its place and its hull's points. */
export function readBridgeMouths({
    line: [[x0, z0], [x1, z1]],
    width,
    floor,
    corners = [],
}: Omit<BridgeMouthsProps, "name">) {
    const length = Math.hypot(x1 - x0, z1 - z0);
    const alongX = (x1 - x0) / length;
    const alongZ = (z1 - z0) / length;
    //  The kit's rail colliders reach 0.1 m in from the deck's edge.
    const clearHalf = width / 2 - 0.1;
    return (
        [
            { end: 0, x: x0, z: z0, out: -1 },
            { end: 1, x: x1, z: z1, out: 1 },
        ] as const
    ).flatMap(({ end, x, z, out }) =>
        ([-1, 1] as const).map((side) => {
            const { reach, rise, back, post } =
                corners.find(
                    (corner) => corner.end === end && corner.side === side,
                )?.wedge ?? mouthWedge;
            //  Across, then out of the bridge along its line.
            const plan = [
                [0, 0],
                [0, post],
                [reach, post + rise],
                [reach + back, 0],
            ];
            const acrossX = side * alongZ;
            const acrossZ = -side * alongX;
            const position: Position = [
                x + acrossX * clearHalf,
                floor,
                z + acrossZ * clearHalf,
            ];
            const points = [0, 2].flatMap((height) =>
                plan.flatMap(([across, outward]) => [
                    across * acrossX + outward * out * alongX,
                    height,
                    across * acrossZ + outward * out * alongZ,
                ]),
            );
            return { key: `${end} ${side}`, position, points };
        }),
    );
}

//  The kit's rails end flush with a blocked bank, so a player walking at
//  a narrow bridge off its middle meets one flat face and stops dead. A
//  low, unseen wedge at each corner turns the walk onto the deck: its tip
//  stands past the walk's line, or the player meets the tip head on, and
//  it rises little, so a narrow shore still walks past it.
/** The wedges at each corner of a bridge's two ends. */
export function BridgeMouths({ name, ...options }: BridgeMouthsProps) {
    return readBridgeMouths(options).map(({ key, position, points }) => (
        <Entity
            key={key}
            name={name}
            position={position}
            collider={{ shape: convexHull({ points }) }}
        />
    ));
}
