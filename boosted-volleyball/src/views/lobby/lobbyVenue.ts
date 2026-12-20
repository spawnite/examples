import { arcCosine, cosine, measureLength, sine } from "@spawnite/engine/core";
import { MathUtils, type Object3D } from "three";
import {
    Fixture,
    glowRules,
    measureGlow,
    type GlowRecord,
    type HaloSpot,
} from "../light/glowRule";
import { moorings } from "../../arena/coast";
import { still } from "../venue/venueGeometry";
import { VenueScreen } from "../venue/venueScreens";
import { lobbyLight } from "../light/lobbyLight";
import models from "../../models.json";
import { type VenuePlacement, wheelTurnSeconds } from "../venue/venueLayout";

export interface LobbyPiece {
    path: string;
    bounds: { min: number[]; max: number[] };
    x: number;
    z: number;
    motion?: "wind" | "waves" | "wheel";
}

// The lighting is baked in world space. The launch sits in front of
// the pier and the lookout rises over the roof of the parked car.
export function findLobbyModel({
    piece,
    isFull,
    turn,
    x,
    z,
}: VenuePlacement): LobbyPiece | undefined {
    // Step the tall crown back from the eye, keeping its foot just
    // outside the line of flags and its tips below the frame.
    if (piece === "palm-lean" && isFull)
        return { ...models["sunset-lean"], x: -19, z: -31.95, motion: "wind" };
    if (piece === "pier") {
        // The court places the middle of the 150 m deck. This file
        // starts at the foot of the 26 m ramp.
        const bearing = (turn * Math.PI) / 180;
        return {
            ...models["sunset-pier"],
            x: x - 101 * cosine(bearing),
            z: z + 101 * sine(bearing),
            motion: "wheel",
        };
    }
    if (piece === "lookout") return { ...models["sunset-lookout"], x, z };
    if (piece === "umbrella" && x === 2)
        return { ...models["sunset-strand"], x: 10, z: -40, motion: "wind" };
    if (piece === "boat-sail" && x === 82)
        return {
            ...models["sunset-sloop"],
            ...moorings.sloop,
            motion: "waves",
        };
    if (piece === "boat-yacht")
        return {
            ...models["sunset-launch"],
            ...moorings.launch,
            motion: "waves",
        };
    return undefined;
}

// Keep the approach to the shared ramp clear of the old waterfront.
function keepShorePiece(placement: VenuePlacement) {
    const { piece, x } = placement;
    if (
        (piece === "boardrack" && x === -4) ||
        (piece === "beach-huts" && x > 0) ||
        (piece === "umbrella" && x === 2) ||
        (piece === "palm-tall" && placement.isFull)
    )
        return false;
    // Leave the headland visible behind the ramp. The far royal palm
    // also shows through the glass at the edge of a wide frame.
    if (
        (piece === "promenade-b" && x === 62) ||
        (x > 0 &&
            (piece === "palm-royal" ||
                placement.round?.piece === "palm-royal")) ||
        ((piece === "palm-tall-low" || piece === "palm-clump-low") &&
            x === 57) ||
        (piece === "net-court" && x === 14)
    )
        return false;
    return !findLobbyModel(placement);
}

export function keepLobbyPiece(placement: VenuePlacement) {
    // The near parasol clips the top right corner as the ultrawide
    // camera settles. The court still sees the whole canopy.
    if (placement.piece === "umbrella" && placement.x === -47) return false;
    return (
        !(
            (placement.piece === "corner-screen" ||
                placement.piece.startsWith("rim-banner-")) &&
            placement.z < 0
        ) && keepCourtPiece(placement, VenueScreen.Home)
    );
}

/** Both low corners need their screens. On a flight the player goes
 * past the stands, over the boats and around the back of the rides. */
export function keepCourtPiece(placement: VenuePlacement, screen: VenueScreen) {
    const { piece } = placement;
    const flight = screen === VenueScreen.Course;
    if (piece === "liner" || piece === "ferry" || piece.startsWith("boat-"))
        return flight;
    if (!flight && piece === "uplight") return false;
    if (
        !flight &&
        screen !== VenueScreen.Home &&
        piece === "palm-clump-low" &&
        placement.x === 57
    )
        return true;
    return keepShorePiece(placement);
}

/** Keep the roots and the gaps in the canopy. Beyond the close palms
 *  a single form of the same coconut tree joins the kit's leaf batch. */
export function dressNightPiece(row: VenuePlacement): VenuePlacement {
    if (row.round) return { ...row, round: dressNightPiece(row.round) };
    const { piece } = row;
    // Let the tower catch the cool light above its rock. The villas
    // beyond the road take the same fill as the rest of the headland.
    if (piece.startsWith("rim-banner-") && row.z < 0)
        return { ...row, tint: [1.65, 1.55, 1.56] };
    if (piece === "lighthouse") return { ...row, tint: [1.17, 1.37, 1.62] };
    if (piece === "villa-a" || piece === "villa-b")
        return { ...row, tint: [0.61, 0.71, 0.88] };
    if (!piece.startsWith("palm-") || piece === "palm-ring") return row;
    const size = piece.startsWith("palm-royal")
        ? 1.2
        : piece.startsWith("palm-lean")
          ? 0.78
          : piece.startsWith("palm-clump")
            ? 0.52
            : 1;
    return {
        ...row,
        piece: piece.endsWith("-low") ? "palm-coconut-low" : "palm-coconut",
        // Keep the grove's variations in the tips and bark. The
        // coverage of overlapping fronds is in the kit's corner paint.
        size: (row.size ?? 1) * size,
    };
}

/** One mark per lit globe. The final pair is the offset from the axle
 *  of the point to follow in the wheel's plane, zero for fixed bulbs. */
export function readBulbs(
    marks: readonly number[],
    x: number,
    y: number,
    z: number,
    yaw: number,
): HaloSpot[] {
    const spots: HaloSpot[] = [];
    for (let i = 0; i < marks.length; i += 6) {
        const [px, py, pz, faceHalf, dy, dz] = marks.slice(i, i + 6);
        if (
            px === undefined ||
            py === undefined ||
            pz === undefined ||
            faceHalf === undefined ||
            dy === undefined ||
            dz === undefined
        )
            throw new Error(
                "Export the bulb centers, radii and wheel offsets together",
            );
        const radius = measureLength(dy, dz);
        const spot: HaloSpot = {
            x: x + px - dz * sine(yaw),
            y: y + py - dy,
            z: z + pz - dz * cosine(yaw),
            faceHalf,
            // One bulb width on the 27 m rim. The cabin hangers orbit at 26.11 m.
            size: radius > 26.5 ? faceHalf : 2 * faceHalf,
            color: lobbyLight.lamp.linear,
            drift: still,
        };
        if (radius)
            spot.orbit = [
                radius,
                (dy < 0 ? -1 : 1) *
                    arcCosine(MathUtils.clamp(dz / radius, -1, 1)),
                yaw - Math.PI / 2,
                (-Math.PI * 2) / wheelTurnSeconds,
            ];
        spots.push(spot);
    }
    return spots;
}

/** The four lamp centers marked in sunset_pier.py, in pier space. */
export function readPierLamps(
    pier: Object3D,
    { x, y, z }: { x: number; y: number; z: number },
): GlowRecord<VenueScreen>[] {
    const kind = Fixture.Bulb;
    const faceHalf = 0.23;
    return Array.from({ length: 4 }, (_, i) => {
        const name = `shore-lamp-${i}`;
        const mark = pier.getObjectByName(name);
        if (!mark) throw new Error(`Export the pier with lamp marker ${name}`);
        const at = mark.position;
        return {
            id: `lobby:pier/${name}`,
            kind,
            halos: [],
            haloScreens: [],
            streakScreens: [VenueScreen.Home, VenueScreen.Course],
            streaks: [
                {
                    x: x + at.x,
                    y: y + at.y,
                    z: z + at.z,
                    faceHalf,
                    drift: still,
                    size: measureGlow(kind, faceHalf),
                    reach: glowRules[kind].streakReach,
                    color: [2.4, 1.45, 0.55],
                },
            ],
        };
    });
}
