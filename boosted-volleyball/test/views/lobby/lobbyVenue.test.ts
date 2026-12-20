// @vitest-environment node
import { Group } from "three";
import { pickShoreLamps } from "../../../src/views/light/glowRule";
import {
    pickBeachScreen,
    VenueScreen,
} from "../../../src/views/venue/venueScreens";
import { expect, it } from "vitest";
import models from "../../../src/models.json";
import { readArenaNumbers } from "../../../src/arena/dimensions";
import { tuningDefaults } from "../../../src/tuning/defaults";
import { measureWaterline, seaSide } from "../../../src/arena/coast";
import {
    findLobbyModel,
    keepLobbyPiece,
    keepCourtPiece,
    readPierLamps,
} from "../../../src/views/lobby/lobbyVenue";
import { venueLayout } from "../../../src/views/venue/venueLayout";

it("places one swaying coconut palm above the stands and retires both old crowns", () => {
    const near = venueLayout.filter(
        ({ piece, isFull }) => piece.startsWith("palm-") && isFull,
    );
    expect(near.filter(keepLobbyPiece)).toEqual([]);
    expect(near.flatMap((p) => findLobbyModel(p) ?? [])).toEqual([
        expect.objectContaining({
            path: models["sunset-lean"].path,
            motion: "wind",
        }),
    ]);
});

it("clears the old lookout, duplicate boards and uplights off the home beach", () => {
    const pieces = venueLayout.filter(keepLobbyPiece).map(({ piece }) => piece);
    expect(pieces).not.toContain("lookout");
    const racks = venueLayout
        .filter(keepLobbyPiece)
        .filter(({ piece }) => piece === "boardrack");
    expect(racks.map(({ x }) => x)).toEqual([51]);
    expect(pieces).not.toContain("uplight");
});

it("replaces the old fleet with one sloop and one launch", () => {
    const boats = venueLayout.filter(
        ({ sail, piece }) => sail !== undefined && piece !== "buoy",
    );
    expect(boats.filter(keepLobbyPiece)).toEqual([]);
    expect(
        boats
            .map(findLobbyModel)
            .map((model) => model?.path)
            .filter(Boolean),
    ).toEqual([models["sunset-sloop"].path, models["sunset-launch"].path]);
});

it("puts the lobby pier at the beach ramp and leaves one turning wheel", () => {
    const piers = venueLayout.filter(({ piece }) => piece === "pier");
    expect(piers.filter(keepLobbyPiece)).toEqual([]);
    const wheels = piers
        .map(findLobbyModel)
        .filter((model) => model?.motion === "wheel");
    expect(wheels).toHaveLength(1);
    const pier = wheels[0];
    if (!pier) throw new Error("Missing lobby pier");
    const numbers = readArenaNumbers(tuningDefaults);
    const shore = measureWaterline(numbers, pier.x);
    expect(pier.z * seaSide).toBeLessThan(shore);
    const end = models["sunset-pier"].bounds.min[2] ?? 0;
    expect((pier.z + end) * seaSide).toBeGreaterThan(shore);
    expect(pier.bounds.max[1]).toBeGreaterThanOrEqual(63);
});

it("clears the headland and the royal palm behind the glass in the wide home", () => {
    const far = venueLayout.filter(
        ({ piece, x, round }) =>
            (piece === "promenade-b" && Math.abs(x) === 62) ||
            piece === "palm-royal" ||
            round?.piece === "palm-royal" ||
            (piece === "palm-tall-low" && x === 57) ||
            (piece === "palm-clump-low" && x === 57) ||
            (piece === "net-court" && x === 14),
    );
    expect(far.filter(keepLobbyPiece)).toEqual(far.filter(({ x }) => x < 0));
});

it("reflects the four marked posts at home and on a flight, never behind the ball", () => {
    const root = new Group();
    for (let i = 0; i < 4; i++) {
        const post = new Group();
        post.position.set(i, 6.23, -2 * i);
        post.name = `shore-lamp-${i}`;
        root.add(post);
    }
    const records = readPierLamps(root, { x: 55, y: 0, z: -46 });
    expect(pickShoreLamps(records, VenueScreen.Match)).toEqual([]);
    expect(pickShoreLamps(records, VenueScreen.Practice)).toEqual([]);
    const streaks = pickShoreLamps(records, VenueScreen.Home);
    expect(pickShoreLamps(records, VenueScreen.Course)).toEqual(streaks);
    expect(streaks.map(({ x, z }) => [x, z])).toEqual([
        [55, -46],
        [56, -48],
        [57, -50],
        [58, -52],
    ]);
    expect(streaks[0]?.color).toEqual([2.4, 1.45, 0.55]);
});

it("replaces the lookout at its original station", () => {
    const tower = venueLayout.find(({ piece }) => piece === "lookout");
    expect(tower && findLobbyModel(tower)?.path).toBe(
        models["sunset-lookout"].path,
    );
});

it("leaves a clear line along the beach from the wheel to the stands", () => {
    const rim = venueLayout.filter(
        ({ piece }) =>
            piece.startsWith("rim-banner-") || piece === "corner-screen",
    );
    expect(rim).toHaveLength(8);
    expect(rim.filter(keepLobbyPiece)).toEqual(rim.filter(({ z }) => z > 0));
});

it("carries beach seating and the fair into practice and play", () => {
    for (const screen of Object.values(VenueScreen)) {
        const pieces = venueLayout.filter((row) => keepCourtPiece(row, screen));
        for (const piece of [
            "coaster",
            "swing-ride",
            "grand",
            "palace",
            "umbrella",
            "stalls",
            "bench-lamp",
        ])
            expect(
                pieces.some((row) => row.piece === piece),
                piece,
            ).toBe(true);
        for (const side of [-1, 1])
            expect(
                pieces.some(
                    ({ piece, x, z }) =>
                        piece === "umbrella" && x * side > 24 && z < -30,
                ),
            ).toBe(true);
    }
});

it("keeps all four corner banners on both sides of the glass", () => {
    for (const screen of [
        VenueScreen.Course,
        VenueScreen.Match,
        VenueScreen.Practice,
    ])
        expect(
            venueLayout.filter(
                (row) =>
                    row.piece.startsWith("rim-banner-") &&
                    keepCourtPiece(row, screen),
            ),
        ).toHaveLength(4);
});

it("keeps the private setup on the match's screen and leavers on the home's", () => {
    expect(pickBeachScreen(VenueScreen.Match, false)).toBe(VenueScreen.Match);
    expect(pickBeachScreen(VenueScreen.Match, true)).toBe(VenueScreen.Home);
    expect(pickBeachScreen(VenueScreen.Home, false)).toBe(VenueScreen.Home);
});

it("keeps the near parasol out of the ultrawide menu but in play", () => {
    const parasol = venueLayout.find(
        ({ piece, x }) => piece === "umbrella" && x === -47,
    );
    if (!parasol) throw new Error("Missing parasol by the parking spots");
    expect(keepLobbyPiece(parasol)).toBe(false);
    expect(keepCourtPiece(parasol, VenueScreen.Match)).toBe(true);
    expect(keepCourtPiece(parasol, VenueScreen.Practice)).toBe(true);
});
