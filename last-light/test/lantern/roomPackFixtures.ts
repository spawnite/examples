import {
    requireAuthority,
    setTrait,
    spawn,
    type Entity,
} from "@spawnite/engine/core";
import { PieceTrait } from "@spawnite/engine/building";
import { runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import { copyRoster, GroupRosterTrait } from "../../src/group/group";
import { readPieceCentre } from "../../src/home/layout";
import { HomePiece } from "../../src/home/pieces";
import { type GroundSpot } from "../../src/lantern/packOrder";
import { type LanternLevel } from "../../src/lantern/lantern";
import { listFreeSpots, packForRoom } from "../../src/lantern/roomPack";
import { LanternPieceTrait } from "../../src/lantern/save";
import { readTestGroup, spawnTestLantern } from "../group/fixtures";
import { groundY, start, type Site } from "../home/site";

//  The homes the pack for room's tests stand on the valley's surveyed
//  spots, and the room's pass a planting runs.

/** How a home a test stands is kept. */
export interface AbsentHome {
    /** Seconds since its last member left: none for a home with no exit
     *  stamp, which counts from the room's opening. */
    awaySeconds?: number;
    /** Seconds since its tank ran dry, or undefined while it burns. */
    dryForSeconds?: number;
    level?: LanternLevel;
    /** Torches standing on its land. */
    pieces?: number;
}

/** Stands an absent home of one on `spot`, as `home` says. */
export function standHome(
    made: Pick<Site, "world">,
    spot: GroundSpot,
    index: number,
    { awaySeconds, dryForSeconds, level = 1, pieces = 0 }: AbsentHome = {},
): Entity {
    const lantern = spawnTestLantern(made.world, {
        position: [spot.x, groundY, spot.z],
        level,
        planter: `p${index}`,
        emptyAtSeconds:
            dryForSeconds === undefined
                ? start + 86_400
                : start - dryForSeconds,
    });
    if (awaySeconds !== undefined) leaveAt(made, lantern, awaySeconds);
    standTorches(made, lantern, spot, pieces);
    return lantern;
}

/** Stamps the members of `lantern`'s group out of the world `secondsAgo`
 *  by a clean exit, and last seen then. */
export function leaveAt(
    made: Pick<Site, "world">,
    lantern: Entity,
    secondsAgo: number,
) {
    const group = readTestGroup(lantern);
    const roster = copyRoster(group.get(GroupRosterTrait)!);
    setTrait(requireAuthority(made.world), group, GroupRosterTrait, {
        ...roster,
        cleanExitAtSeconds: start - secondsAgo,
        stamps: roster.stamps.map((stamp) => ({
            ...stamp,
            activeAtSeconds: Math.min(
                stamp.activeAtSeconds,
                start - secondsAgo,
            ),
        })),
    });
}

/** Stands `count` torches of `lantern`'s home in a row beside `spot`. */
export function standTorches(
    made: Pick<Site, "world">,
    lantern: Entity,
    spot: GroundSpot,
    count: number,
) {
    const writer = requireAuthority(made.world);
    for (let piece = 0; piece < count; piece++) {
        const cell = [
            Math.round(spot.x / 2) + piece - 10,
            Math.round(groundY / 0.5),
            Math.round(spot.z / 2) + 3,
        ] as const;
        spawn(writer, {
            position: readPieceCentre({
                piece: HomePiece.Torch,
                cell,
                quarterTurns: 0,
            }),
            traits: [
                PieceTrait({
                    piece: HomePiece.Torch,
                    x: cell[0],
                    y: cell[1],
                    z: cell[2],
                    quarterTurns: 0,
                    variant: "",
                    placedBy: "",
                    isStored: false,
                    storedBy: "",
                }),
                LanternPieceTrait({ lantern }),
            ],
        });
    }
}

/** A spot's key, to compare spots read twice. */
export const keyOf = ({ x, z }: GroundSpot) => `${x}:${z}`;

/** Fills the free spots of `made`, past those of `keep`, with homes the
 *  rules keep, lit homes whose members left with no exit stamp, until
 *  `left` stay free. Answers the homes it stood. */
export function fillKept(
    made: Pick<Site, "world">,
    left: number,
    keep = new Set<string>(),
) {
    const spots = listFreeSpots(made.world);
    const fill = spots.filter((spot) => !keep.has(keyOf(spot)));
    return fill
        .slice(0, spots.length - left)
        .map((spot, index) => standHome(made, spot, 1_000 + index));
}

/** Runs the room's pass for room once, as a planting does. */
export function passForRoom(made: Site) {
    return runAuthoritativeSystemForTest(made, (step) => packForRoom(step));
}
