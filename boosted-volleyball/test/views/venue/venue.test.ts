// @vitest-environment node
import { coursePlatforms } from "../../../src/practice/courseGround";
import { measureEndStands } from "../../../src/views/court/standLayout";
import { Box3, Vector3 } from "three";
import { expect, it } from "vitest";
import { readArenaNumbers } from "../../../src/arena/dimensions";
import models from "../../../src/models.json";
import { tuningDefaults } from "../../../src/tuning/defaults";
import { measureRoad, pierDeck, road } from "../../../src/arena/coast";
import {
    isClearOfCourt,
    isKept,
    readLobbyPlacements,
    readStanding,
} from "../../../src/views/venue/seasideAssembly";
import { readPlacementMatrix } from "../../../src/views/venue/venueGeometry";
import {
    beamSweep,
    moon,
    rides,
    uplights,
    venueLayout,
} from "../../../src/views/venue/venueLayout";
import {
    everyScreen,
    isBallScreen,
    VenueScreen,
} from "../../../src/views/venue/venueScreens";

function readBounds(piece: string) {
    const { bounds } = (
        models as unknown as Record<
            string,
            { bounds: { min: number[]; max: number[] } }
        >
    )[piece];
    return new Box3(new Vector3(...bounds.min), new Vector3(...bounds.max));
}

// The fair and its walkways were laid out around a 76 by 50 m court.
const fairCourt = { ...tuningDefaults, arenaLength: 76, arenaWidth: 50 };

function readKept(width: number, length = fairCourt.arenaLength) {
    const numbers = readArenaNumbers({
        ...tuningDefaults,
        arenaWidth: width,
        arenaLength: length,
    });
    return venueLayout.filter((placement) =>
        isKept(placement, 0, readBounds, numbers),
    );
}

it("separates the moored mast from the beach deck seen down the pier", () => {
    const sloop = venueLayout.find(
        ({ piece, x }) => piece === "boat-sail" && x === 82,
    );
    if (!sloop) throw new Error("Missing boat beside the pier");
    const bearing = (x: number, z: number) =>
        Math.atan2(z - pierDeck.z, pierDeck.x - x);
    const [x, , z] = coursePlatforms.beach.center;
    expect(Math.abs(bearing(sloop.x, sloop.z) - bearing(x, z))).toBeGreaterThan(
        0.1,
    );
});

it("keeps every piece of the fair on the 76 by 50 m court", () => {
    const kept = readKept(fairCourt.arenaWidth);
    expect(
        venueLayout.filter((placement) => !kept.includes(placement)),
    ).toEqual([]);
});

it("leaves out a piece a wider court's end stand would stand in", () => {
    const kept = readKept(68);
    const screen = { piece: "corner-screen", x: 47.7, z: -30.3 };
    expect(venueLayout).toContainEqual(expect.objectContaining(screen));
    expect(kept).not.toContainEqual(expect.objectContaining(screen));
});

it("keeps the four corner banners clear of a short court", () => {
    expect(
        readKept(51, 60).filter(({ piece }) => piece.startsWith("rim-banner")),
    ).toHaveLength(4);
});

it("keeps every piece off the walkways and stands of a short, wide court", () => {
    const numbers = readArenaNumbers({
        ...tuningDefaults,
        arenaWidth: 66,
        arenaLength: 32,
    });
    const { front, outer, total } = measureEndStands(numbers);
    const behind = [numbers.length / 2, outer] as const;
    const kept = readKept(66, 32);
    expect(kept.length).toBeGreaterThan(0);
    for (const placement of kept) {
        const placed = readBounds(placement.piece).applyMatrix4(
            readPlacementMatrix(placement),
        );
        for (const sx of [-1, 1]) {
            const end = new Box3(
                new Vector3(
                    Math.min(sx * behind[0], sx * behind[1]),
                    -1,
                    -total / 2,
                ),
                new Vector3(
                    Math.max(sx * behind[0], sx * behind[1]),
                    20,
                    total / 2,
                ),
            );
            expect(placed.intersectsBox(end), placement.piece).toBe(false);
        }
    }
    expect(front).toBeGreaterThan(numbers.length / 2);
});

it("leaves out a small piece standing on a walkway between the wall and its stand", () => {
    const numbers = readArenaNumbers(fairCourt);
    const { front } = measureEndStands(numbers);
    const middle = (numbers.length / 2 + front) / 2;
    const crate = new Box3(
        new Vector3(-0.4, 0, -0.4),
        new Vector3(0.4, 0.8, 0.4),
    );
    for (const x of [middle, -middle])
        expect(
            isClearOfCourt(
                crate,
                readPlacementMatrix({ x, z: 0, turn: 0 }),
                numbers,
            ),
        ).toBe(false);
    expect(
        isClearOfCourt(
            crate,
            readPlacementMatrix({ x: 0, z: -40, turn: 0 }),
            numbers,
        ),
    ).toBe(true);
});

/** The pieces nothing else may stand in, and how far their eaves reach past
 *  their walls, metres. */
const solid = [
    "club",
    "beach-bar",
    "promenade-a",
    "promenade-b",
    "row-houses",
    "row-arcade",
    "park-gate",
    "grand",
    "palace",
    "stalls",
    "fountain",
    "planter",
    "beach-huts",
    "net-court",
    "corner-screen",
    "lookout",
    "hotel-slab",
    "villa-a",
    "villa-b",
];
const eaves = 0.7;

/** A placement's footprint as its corners along x and z, less its eaves. */
function readFootprint(placement: (typeof venueLayout)[number]) {
    const { min, max } = readBounds(placement.piece);
    const matrix = readPlacementMatrix(placement);
    return [
        [min.x + eaves, min.z + eaves],
        [max.x - eaves, min.z + eaves],
        [max.x - eaves, max.z - eaves],
        [min.x + eaves, max.z - eaves],
    ].map(([x, z]) => new Vector3(x, 0, z).applyMatrix4(matrix));
}

/** Whether two footprints overlap: no side of either parts them. */
function doOverlap(a: readonly Vector3[], b: readonly Vector3[]) {
    return [a, b].every((own) =>
        own.every((corner, index) => {
            const next = own[(index + 1) % own.length] ?? corner;
            const across = new Vector3(corner.z - next.z, 0, next.x - corner.x);
            const span = (corners: readonly Vector3[]) => {
                const along = corners.map((at) => at.dot(across));
                return [Math.min(...along), Math.max(...along)] as const;
            };
            const [a0, a1] = span(a);
            const [b0, b1] = span(b);
            return a0 < b1 && b0 < a1;
        }),
    );
}

it("groups road palms around the crossings and keeps a walk to the ride", () => {
    const palms = venueLayout.filter(
        ({ piece, z }) => piece.startsWith("palm-") && z > 55 && z < road.out,
    );
    const positions = palms.map(({ x }) => x).sort((a, b) => a - b);
    const gaps = positions.slice(1).map((x, index) => x - positions[index]);
    expect(Math.min(...gaps)).toBeLessThan(12);
    expect(Math.min(...positions.map((x) => Math.abs(x - 52)))).toBeGreaterThan(
        5,
    );
    expect(palms.filter((p) => !p.isDetail).length).toBeGreaterThanOrEqual(6);
});

it("stands no building in another, nor on the coast road", () => {
    const standing = venueLayout
        .filter(({ piece }) => solid.includes(piece))
        .map((placement) => ({
            name: `${placement.piece} at ${placement.x}, ${placement.z}`,
            corners: readFootprint(placement),
            screens: placement.screens ?? everyScreen,
        }));
    //  Two forms of one piece for different screens never stand together.
    const isSeenTogether = (
        one: (typeof standing)[number],
        other: (typeof standing)[number],
    ) => one.screens.some((screen) => other.screens.includes(screen));
    const clashes = standing.flatMap((one, index) =>
        standing
            .slice(index + 1)
            .filter(
                (other) =>
                    isSeenTogether(one, other) &&
                    doOverlap(one.corners, other.corners),
            )
            .map((other) => `${one.name} and ${other.name}`),
    );
    expect(clashes).toEqual([]);
    const onRoad = standing.filter(({ corners }) => {
        const past = corners.map(({ x, z }) => z - measureRoad(x));
        return (
            Math.min(...past) < road.halfWidth &&
            Math.max(...past) > -road.halfWidth
        );
    });
    expect(onRoad.map(({ name }) => name)).toEqual([]);
});

it("stands each near palm that is off the beach in a ring of stone", () => {
    const at = ({ x, z }: (typeof venueLayout)[number]) => `${x}, ${z}`;
    const rings = venueLayout.filter(({ piece }) => piece === "palm-ring");
    //  Past the paving's land side they stand in the ground.
    const onPaving = venueLayout.filter(
        ({ piece, x, z }) =>
            /^palm-(tall|lean|royal|clump)/.test(piece) &&
            Math.abs(x) < 70 &&
            z > 0 &&
            z < 56,
    );
    expect(onPaving.length).toBeGreaterThan(0);
    expect(rings.map(at).sort()).toEqual(onPaving.map(at).sort());
});

it("leaves out a palm's ring with its palm on a wider court", () => {
    const countAt = (width: number) => {
        const kept = readKept(width).filter(
            ({ x, z }) => x === -6.5 && z === 33.5,
        );
        return kept.map(({ piece }) => piece).sort();
    };
    expect(countAt(fairCourt.arenaWidth)).toEqual(["palm-ring", "palm-tall"]);
    //  The palm's crown reaches over the wall, and its ring does not.
    expect(countAt(59)).toEqual([]);
});

it("keeps the match quiet: what lights or moves by screen stays off in it", () => {
    const byScreen = [
        rides.litOn,
        moon.shownOn,
        beamSweep.shownOn,
        uplights.shownOn,
    ];
    expect(byScreen.filter((screens) => screens.some(isBallScreen))).toEqual(
        [],
    );
    //  What a screen with a ball in play draws, selected as the venue
    //  selects its groups: every piece with no screens, or with that screen
    //  among them. A lit or moving piece that loses its screens shows here.
    const promenades = venueLayout.filter(({ piece }) =>
        piece.startsWith("promenade"),
    );
    const spots = new Set(promenades.map(({ x, z }) => `${x},${z}`));
    for (const screen of [VenueScreen.Match, VenueScreen.Practice]) {
        const shown = venueLayout.filter(
            ({ screens }) => !screens || screens.includes(screen),
        );
        expect(
            shown.filter(({ piece }) => ["liner", "uplight"].includes(piece)),
        ).toEqual([]);
        //  Each promenade stands once, unlit.
        const shownPromenades = shown.filter(({ piece }) =>
            piece.startsWith("promenade"),
        );
        expect(shownPromenades.map(({ x, z }) => `${x},${z}`).sort()).toEqual(
            [...spots].sort(),
        );
        expect(shownPromenades.filter(({ isUnlit }) => !isUnlit)).toEqual([]);
    }
});

it("keeps the home lookout clear of a wider court", () => {
    const readBeach = (arenaWidth: number) => {
        const numbers = readArenaNumbers({ ...fairCourt, arenaWidth });
        return readLobbyPlacements(readStanding(numbers, true), numbers);
    };
    const hasLookout = (width: number) =>
        readBeach(width).some(
            ({ path }) => path === models["sunset-lookout"].path,
        );
    expect(hasLookout(fairCourt.arenaWidth)).toBe(true);
    expect(hasLookout(82)).toBe(false);
});
