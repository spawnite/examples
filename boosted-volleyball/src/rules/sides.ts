import { defineTrait, Reach, type TraitRecord } from "@spawnite/engine/core";

/** The two sides of the court: orange on the -x half, blue on the +x half. */
export enum Side {
    Orange = "orange",
    Blue = "blue",
}

/** The sign of `side`'s half along x: -1 for orange, 1 for blue. */
export function readSideSign(side: Side): -1 | 1 {
    return side === Side.Orange ? -1 : 1;
}

/** The side whose half holds `x`, orange for x below 0. */
export function findSideAt(x: number): Side {
    return x < 0 ? Side.Orange : Side.Blue;
}

/** The side across the net from `side`. */
export function readOtherSide(side: Side): Side {
    return side === Side.Orange ? Side.Blue : Side.Orange;
}

/** A car's place in the match: its side and its seat on that side, 0 or 1.
 *  The match puts it on each car it seats, a player's or an idle one, and
 *  takes it off when the match ends, so a car with none plays no part in
 *  the match. Every page reads it, so the hit's guess refuses the same
 *  cars the room refuses. */
export const SideTrait = defineTrait(
    "courtSide",
    {
        side: Side.Orange,
        seat: 0,
        /** Whether the match spawned the car to fill an empty seat: an
         *  idle car, which a joining player takes over, and which goes when
         *  the match ends. */
        isFiller: false,
    },
    { reach: Reach.Everyone },
);

/** The side whose colour a car outside a match takes: practice spawns on its
 *  half. */
export const practiceSide = Side.Orange;

/** A bot's car's colour outside a match, so a person tells the two teams
 *  apart: its team's side, where the person's own is `practiceSide`. The
 *  bots put it on, and a car with none takes `practiceSide`'s. */
export const TeamColorTrait = defineTrait(
    "courtTeamColor",
    { side: Side.Orange },
    { reach: Reach.Everyone },
);

/** A record that names a side: a seat's or a team's. */
type SidedRecord = Readonly<Pick<TraitRecord<typeof SideTrait>, "side">>;

/** The side whose colour a car takes: its seat's in a match, and outside one
 *  its team's. */
export function readColorSide(
    seat: SidedRecord | undefined,
    team: SidedRecord | undefined,
): Side {
    return (seat ?? team)?.side ?? practiceSide;
}
