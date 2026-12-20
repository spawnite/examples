import { measureLength } from "@spawnite/engine/core";
import { create } from "zustand";
import { PingKind } from "./pings.plugin";

//  The page's own marks on the map and in the world: the player's waypoint,
//  which stays until it is cleared or reached, and the group's pings, each
//  for ten seconds, as Rust's reconnaissance pings last (Facepunch's "Make
//  your mark", read 2026-11-08). Also the look each member of a group
//  keeps on every page: a number, a colour and a shape by their place in
//  the group, so "two is north" means the same to everyone.

/** Seconds a ping shows for. */
export const pingLifeSeconds = 10;
/** Metres from a waypoint at which it counts as reached and clears. */
export const waypointReach = 6;

/** A point in metres. */
export interface MapPoint {
    x: number;
    z: number;
}

/** A ping as the page shows it: who sent it, what it means, where, and
 *  the page's clock in seconds when it landed. */
export interface ShownPing extends MapPoint {
    sender: string;
    senderName: string;
    kind: PingKind;
    receivedSeconds: number;
}

/** The page's marks and what writes them. */
interface MapMarksState {
    waypoint: MapPoint | null;
    pings: readonly ShownPing[];
    setWaypoint(x: number, z: number): void;
    clearWaypoint(): void;
    /** Clears the waypoint where the player at `x`, `z` has reached it. */
    reachWaypoint(x: number, z: number): void;
    /** Shows a ping that landed at `receivedSeconds` on the page's clock,
     *  in place of its sender's last. */
    addPing(
        ping: Omit<ShownPing, "receivedSeconds">,
        receivedSeconds: number,
    ): void;
    /** Drops each ping older than its life at `nowSeconds`. */
    prunePings(nowSeconds: number): void;
}

/** The page's own waypoint and the group's pings. */
export const useMapMarks = create<MapMarksState>((set, get) => ({
    waypoint: null,
    pings: [],
    setWaypoint: (x, z) => set({ waypoint: { x, z } }),
    clearWaypoint: () => set({ waypoint: null }),
    reachWaypoint: (x, z) => {
        const { waypoint } = get();
        if (
            waypoint &&
            measureLength(waypoint.x - x, waypoint.z - z) < waypointReach
        )
            set({ waypoint: null });
    },
    addPing: (ping, receivedSeconds) =>
        set(({ pings }) => ({
            pings: [
                ...pings.filter((shown) => shown.sender !== ping.sender),
                { ...ping, receivedSeconds },
            ],
        })),
    prunePings: (nowSeconds) => {
        const { pings } = get();
        const kept = pings.filter(
            (ping) => nowSeconds - ping.receivedSeconds <= pingLifeSeconds,
        );
        if (kept.length !== pings.length) set({ pings: kept });
    },
}));

/** How a ping of each kind reads: its word, its colour and its glyph, a
 *  path in a 24 px box. The same glyph stands on the map and in the
 *  world, so a teammate reads one as the other. */
export const pingLooks: Readonly<
    Record<
        PingKind,
        { word: string; color: string; textClass: string; glyph: string }
    >
> = {
    [PingKind.Go]: {
        word: "Go",
        color: "#f2d16b",
        textClass: "text-[#f2d16b]",
        glyph: "M 12 3 L 20 13 L 15 13 L 15 21 L 9 21 L 9 13 L 4 13 Z",
    },
    [PingKind.Danger]: {
        word: "Danger",
        color: "#ff5a48",
        textClass: "text-[#ff5a48]",
        glyph: "M 12 2 L 22 20 L 2 20 Z M 11 8 L 13 8 L 13 14 L 11 14 Z M 11 16 L 13 16 L 13 18 L 11 18 Z",
    },
    [PingKind.Defend]: {
        word: "Defend",
        color: "#6fb8ff",
        textClass: "text-[#6fb8ff]",
        glyph: "M 12 2 L 20 5 L 20 11 C 20 16 16 20 12 22 C 8 20 4 16 4 11 L 4 5 Z",
    },
};

/** The waypoint's glyph, the map's pin, a path in a 24 px box, the same
 *  in the world and on the compass. */
export const waypointGlyph = "M 12 23 L 5 11 A 7.5 7.5 0 1 1 19 11 Z";

/** A group member's look: their number, colour and shape. */
export interface MemberLook {
    number: number;
    color: string;
    /** The member's marker: a circle, a diamond, a square or a triangle,
     *  as a path in a 16 px box. */
    shape: string;
}

/** Colours told apart by players with the commonest colour blindness
 *  too, from Okabe and Ito's set, in member order. */
const memberColors = [
    "#56b4e9",
    "#e69f00",
    "#cc79a7",
    "#009e73",
    "#f0e442",
    "#d55e00",
    "#0072b2",
    "#ffffff",
];
const memberShapes = [
    "M 8 1 A 7 7 0 1 1 7.99 1 Z",
    "M 8 0.5 L 15.5 8 L 8 15.5 L 0.5 8 Z",
    "M 2 2 L 14 2 L 14 14 L 2 14 Z",
    "M 8 1 L 15 14.5 L 1 14.5 Z",
];

/** The look of the member of id `id` in a group of `members`, in the
 *  order they joined: the same on every member's page. Null for one not
 *  in it. */
export function readMemberLook(
    members: readonly string[],
    id: string,
): MemberLook | null {
    const index = members.indexOf(id);
    if (index < 0) return null;
    return {
        number: index + 1,
        color: memberColors[index % memberColors.length],
        shape: memberShapes[index % memberShapes.length],
    };
}
