import { Triangle, Vector3 } from "three";

/** The kind of fixture a soft glow and its streak on the sea come from. */
export enum Fixture {
    /** A ride's bulbs, such as the wheel's rim. */
    Bulb = "bulb",
    /** A lamp head on a post, a string or the road. */
    Lamp = "lamp",
    /** A lit window or a lit board. */
    Window = "window",
    /** A lamp set in the sand that lights what stands over it. */
    Uplight = "uplight",
    /** A lamp on a boat. */
    ShipLamp = "ship-lamp",
    /** A boat's lit cabin. */
    ShipWindow = "ship-window",
    /** A breakwater's lamp head, as large as a window. */
    HarbourLamp = "harbour-lamp",
    /** A room lit for the evening in the hill town's houses. */
    Room = "room",
    /** A light far up the hills, a few pixels across. */
    Far = "far",
    /** A ride's lit trim between its marks, whose glow is the marks'. */
    Trim = "trim",
}

/** Of the screens a fixture's piece is drawn on, where its halo or its
 *  streak shows: on all of them, only on those the rides light, or none. */
export enum GlowOn {
    Shown = "shown",
    Lit = "lit",
    None = "none",
}

/** One kind's glow and streak. The glow's half width is `spread` times its
 *  lit face's half width, between `least` and `most` metres. Its streak on
 *  the sea takes `streakShare` of its light and reaches at most
 *  `streakReach` metres along the water. `halo` and `streak` say where
 *  each shows. */
interface GlowRule {
    spread: number;
    least: number;
    most: number;
    streakShare: number;
    streakReach: number;
    halo: GlowOn;
    streak: GlowOn;
}

const lampSize = { spread: 2.2, least: 0.6, most: 2.0 };
const windowSize = { spread: 1.2, least: 0.4, most: 1.3 };
//  A boat far out keeps a short streak, so a row of cabins throws no column
//  up the sea.
const shipSize = {
    spread: 1.8,
    least: 0.3,
    most: 1.0,
    streakShare: 0.35,
    streakReach: 7,
};

export const glowRules: Readonly<Record<Fixture, GlowRule>> = {
    //  Close enough round a ride's rim that their glows run into one ring.
    [Fixture.Bulb]: {
        spread: 3.2,
        least: 0.3,
        most: 2.2,
        streakShare: 0.5,
        streakReach: 20,
        halo: GlowOn.Lit,
        streak: GlowOn.Lit,
    },
    [Fixture.Lamp]: {
        ...lampSize,
        streakShare: 0.6,
        streakReach: 50,
        halo: GlowOn.Shown,
        streak: GlowOn.Shown,
    },
    [Fixture.Window]: {
        ...windowSize,
        streakShare: 0.4,
        streakReach: 12,
        halo: GlowOn.None,
        streak: GlowOn.Shown,
    },
    //  Tight to its housing, so the lamp reads as a fixture in the sand.
    [Fixture.Uplight]: {
        spread: 1.5,
        least: 0.2,
        most: 0.4,
        streakShare: 0,
        streakReach: 0,
        halo: GlowOn.Shown,
        streak: GlowOn.None,
    },
    [Fixture.ShipLamp]: {
        ...shipSize,
        halo: GlowOn.Shown,
        streak: GlowOn.Shown,
    },
    [Fixture.ShipWindow]: {
        ...shipSize,
        halo: GlowOn.None,
        streak: GlowOn.Shown,
    },
    //  Its halo is a lit place's, so a ball in play never has it behind.
    [Fixture.HarbourLamp]: {
        ...lampSize,
        streakShare: 0.6,
        streakReach: 50,
        halo: GlowOn.Lit,
        streak: GlowOn.Shown,
    },
    [Fixture.Room]: {
        ...windowSize,
        streakShare: 0.4,
        streakReach: 12,
        halo: GlowOn.Shown,
        streak: GlowOn.Shown,
    },
    //  Its least keeps a light 300 to 770 m off a few pixels across at Low,
    //  which has no bloom.
    [Fixture.Far]: {
        spread: 1.2,
        least: 0.6,
        most: 1.3,
        streakShare: 0,
        streakReach: 0,
        halo: GlowOn.Shown,
        streak: GlowOn.None,
    },
    //  A ride's bulbs glow only by the marks laid on them, so a lit part of
    //  one that turns never leaves a glow standing still.
    [Fixture.Trim]: {
        ...windowSize,
        streakShare: 0,
        streakReach: 0,
        halo: GlowOn.None,
        streak: GlowOn.None,
    },
};

/** Metres between two streaks' lamps, across the sea, under which only the
 *  brighter casts one. */
export const streakGap = 2.5;

/** The half width of the glow of a `kind` of fixture whose lit face is
 *  `faceHalf` metres from its middle to its edge. */
export function measureGlow(kind: Fixture, faceHalf: number) {
    const { spread, least, most } = glowRules[kind];
    return Math.min(Math.max(spread * faceHalf, least), most);
}

/** The half width of a lit face of `area` square metres, taken as square. */
export function readFaceHalf(area: number) {
    return Math.sqrt(Math.max(area, 0)) / 2;
}

/** A lamp's streak on the sea: its half width, never wider than its glow,
 *  its colour, never brighter than its lamp's, and the metres it reaches. */
export function readStreak(
    kind: Fixture,
    glow: number,
    color: readonly number[],
) {
    const { streakShare, streakReach } = glowRules[kind];
    return {
        size: glow,
        color: color.map((value) => value * streakShare),
        reach: streakReach,
    };
}

/** How bright a light reads, to choose between two close streaks. */
function readBrightness({ color }: { color: readonly number[] }) {
    return color.reduce((sum, value) => sum + value, 0);
}

/** The streaks the sea draws, each its own and never summed. Of two
 *  within `gap` metres across the sea, the brighter casts its streak on
 *  every screen it shows on, the first by `id` on a tie, and the other only
 *  on its screens the brighter is not drawn on: none where that leaves no
 *  screen. Each kept streak comes back with the screens it is left. */
export function spaceStreaks<
    Screen,
    Streak extends {
        id: string;
        x: number;
        z: number;
        color: readonly number[];
        screens: readonly Screen[];
    },
>(streaks: readonly Streak[], gap = streakGap): Streak[] {
    const isClose = (
        a: { x: number; z: number },
        b: { x: number; z: number },
    ) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2 < gap * gap;
    const order = streaks
        .map((streak, index) => ({ streak, index }))
        .sort(
            (a, b) =>
                readBrightness(b.streak) - readBrightness(a.streak) ||
                (a.streak.id < b.streak.id
                    ? -1
                    : a.streak.id > b.streak.id
                      ? 1
                      : 0),
        );
    const kept: { streak: Streak; index: number }[] = [];
    for (const { streak, index } of order) {
        const screens = streak.screens.filter(
            (screen) =>
                !kept.some(
                    (other) =>
                        isClose(other.streak, streak) &&
                        other.streak.screens.includes(screen),
                ),
        );
        if (screens.length > 0)
            kept.push({ streak: { ...streak, screens }, index });
    }
    return kept.sort((a, b) => a.index - b.index).map(({ streak }) => streak);
}

/** A lit face of a glow mesh: its corners as nine numbers, its area in
 *  square metres and its light, the mean of its corners'. */
export interface LitFace {
    corners: readonly number[];
    area: number;
    tint: readonly number[];
}

/** The largest face of a lamp, square metres: a lit window's is larger. */
export const lampFace = 0.09;

/** Metres between two faces' nearest corners within which they are one
 *  fixture: the kit draws a fixture's faces corner to corner, and two
 *  fixtures apart. */
export const fixtureGap = 0.05;

/** One fixture read from its faces: its middle and light weighted by area,
 *  its lit area, whether its faces are a lamp's, and which of the faces it
 *  was read from are its own. */
export interface FixtureLight {
    x: number;
    y: number;
    z: number;
    color: readonly [number, number, number];
    area: number;
    isLamp: boolean;
    faces: readonly number[];
}

/** Cells along one axis, either side of zero, that a corner cell's number
 *  key tells apart. */
const cellSpan = 2 ** 16;

/** A corner cell's key: one number inside `cellSpan`, and its three indices
 *  as text past it. */
function readCornerCell(cx: number, cy: number, cz: number): number | string {
    if (
        Math.abs(cx) < cellSpan &&
        Math.abs(cy) < cellSpan &&
        Math.abs(cz) < cellSpan
    )
        return (
            ((cx + cellSpan) * cellSpan * 2 + (cy + cellSpan)) * cellSpan * 2 +
            (cz + cellSpan)
        );
    return `${cx},${cy},${cz}`;
}

/** Whether `Math.hypot(dx, dy, dz)` is at most `gap`, from the sum of the
 *  squares where that sum leaves no doubt, and from `Math.hypot` only at the
 *  boundary, where rounding could tell the two apart. */
function isWithinGap(dx: number, dy: number, dz: number, gap: number) {
    if (gap > 0) {
        const square = dx * dx + dy * dy + dz * dz;
        const limit = gap * gap;
        if (square < limit * (1 - 1e-9)) return true;
        if (square > limit * (1 + 1e-9)) return false;
    }
    return Math.hypot(dx, dy, dz) <= gap;
}

/** The fixtures among `faces`, in the order of their first faces. Faces of
 *  one size class join corner to corner within `gap` metres, and faces that
 *  share an edge join whatever their size, so a pane cut into small and
 *  large triangles stays one window. A fixture is a lamp only where every
 *  face of it is. Where the fixture stands in the world never splits it, and
 *  two fixtures never merge, however close, unless their faces touch: a lamp
 *  that meets a window at one corner stays its own. */
export function gatherFixtures(
    faces: readonly LitFace[],
    gap = fixtureGap,
): FixtureLight[] {
    const parent = faces.map((_, i) => i);
    const find = (i: number): number => {
        let root = i;
        while (parent[root] !== root) root = parent[root] ?? root;
        parent[i] = root;
        return root;
    };
    //  Each corner by its cell `gap` wide, so a corner within `gap` lies in
    //  its own cell or a neighbour.
    const cells = new Map<number | string, number[]>();
    const isSmall = faces.map(({ area }) => area < lampFace);
    faces.forEach((face, i) => {
        if (face.area <= 0) return;
        //  Which corners of this face lie on which of each earlier face's.
        const meets = new Map<number, [number, number][]>();
        const keys: (number | string)[] = [];
        for (let k = 0; k < 9; k += 3) {
            const x = face.corners[k] ?? 0;
            const y = face.corners[k + 1] ?? 0;
            const z = face.corners[k + 2] ?? 0;
            const cx = Math.floor(x / gap);
            const cy = Math.floor(y / gap);
            const cz = Math.floor(z / gap);
            keys.push(readCornerCell(cx, cy, cz));
            for (let dx = -1; dx <= 1; dx++)
                for (let dy = -1; dy <= 1; dy++)
                    for (let dz = -1; dz <= 1; dz++) {
                        const near = cells.get(
                            readCornerCell(cx + dx, cy + dy, cz + dz),
                        );
                        if (!near) continue;
                        for (const j of near) {
                            const other = faces[j]?.corners ?? [];
                            for (let m = 0; m < 9; m += 3) {
                                if (
                                    !isWithinGap(
                                        x - (other[m] ?? 0),
                                        y - (other[m + 1] ?? 0),
                                        z - (other[m + 2] ?? 0),
                                        gap,
                                    )
                                )
                                    continue;
                                const pairs = meets.get(j);
                                if (pairs) pairs.push([k, m]);
                                else meets.set(j, [[k, m]]);
                            }
                        }
                    }
        }
        //  An edge is two corners of each face, each on one of the other's.
        const isEdge = (pairs: readonly [number, number][]) =>
            pairs.some(([k, m]) => pairs.some(([l, n]) => l !== k && n !== m));
        for (const [j, pairs] of meets)
            if (isSmall[j] === isSmall[i] || isEdge(pairs))
                parent[find(i)] = find(j);
        for (const key of keys) {
            const list = cells.get(key);
            if (list) list.push(i);
            else cells.set(key, [i]);
        }
    });
    const sums = new Map<
        number,
        { sum: number[]; area: number; faces: number[] }
    >();
    faces.forEach((face, i) => {
        if (face.area <= 0) return;
        const root = find(i);
        const found = sums.get(root) ?? {
            sum: [0, 0, 0, 0, 0, 0],
            area: 0,
            faces: [],
        };
        sums.set(root, found);
        found.area += face.area;
        found.faces.push(i);
        for (let k = 0; k < 3; k++) {
            const middle =
                ((face.corners[k] ?? 0) +
                    (face.corners[k + 3] ?? 0) +
                    (face.corners[k + 6] ?? 0)) /
                3;
            found.sum[k] = (found.sum[k] ?? 0) + middle * face.area;
            found.sum[k + 3] =
                (found.sum[k + 3] ?? 0) + (face.tint[k] ?? 0) * face.area;
        }
    });
    return [...sums.values()]
        .sort((a, b) => (a.faces[0] ?? 0) - (b.faces[0] ?? 0))
        .map(({ sum, area, faces: own }) => {
            const [x = 0, y = 0, z = 0, r = 0, g = 0, b = 0] = sum.map(
                (value) => value / area,
            );
            return {
                x,
                y,
                z,
                color: [r, g, b],
                area,
                isLamp: own.every((i) => isSmall[i]),
                faces: own,
            };
        });
}

/** How a glow follows a boat or a swaying palm. */
export interface GlowSway {
    wind?: number;
    bob: number;
    sail: number;
    phase: number;
}

/** One place a glow is drawn: its light, the half width of the lit face it
 *  comes from, how it moves, and the hub it turns round on a ride. */
export interface GlowSpot {
    x: number;
    y: number;
    z: number;
    color: readonly number[];
    faceHalf: number;
    drift: GlowSway;
    orbit?: readonly [number, number, number, number];
}

/** How a piece's marks own its lit faces: one mark naming one fixture, or
 *  many spread along a ride's lit band. */
export enum MarkShape {
    /** A mark at the middle of the one fixture it restyles, such as a
     *  lantern's: one to a fixture. */
    Lone = "lone",
    /** Marks along a ride's lit band, each on a face of it. */
    Band = "band",
}

/** The kind of a ride's band marks: only bulbs lay a band. */
export function readBandKind(piece: string, kind: Fixture): Fixture.Bulb {
    if (kind !== Fixture.Bulb)
        throw new Error(
            `${piece}'s band marks are ${kind}, and only bulbs lay a band`,
        );
    return kind;
}

/** A piece's marks: the halos the kit lays as places on its lit faces,
 *  because the faces cannot size them, as `ownMarks` binds them. */
export type GlowMarks =
    | { shape: MarkShape.Lone; kind: Fixture; spots: readonly GlowSpot[] }
    | {
          shape: MarkShape.Band;
          kind: Fixture.Bulb;
          spots: readonly GlowSpot[];
      };

/** One drawn source of glows: the faces lit in its mesh, placed in the
 *  world, the kind of a fixture of lamp-sized faces and of a larger one, the
 *  screens its mesh is drawn on, how it moves, and its marks. */
export interface GlowPiece<Screen> {
    id: string;
    faces: readonly LitFace[];
    kinds: { lamp: Fixture; window: Fixture };
    screens: readonly Screen[];
    drift: GlowSway;
    marks?: GlowMarks;
}

/** A halo as drawn: its place and light, and its half width. */
export type HaloSpot = GlowSpot & { size: number };

/** A streak as drawn: its lamp's place, its own light, its half width and
 *  the metres it reaches. */
export type StreakSpot = GlowSpot & { size: number; reach: number };

/** One fixture's glows: its halos and streaks, and the screens each shows
 *  on. `id` names the piece and the fixture in it. */
export interface GlowRecord<Screen> {
    id: string;
    kind: Fixture;
    halos: HaloSpot[];
    streaks: StreakSpot[];
    haloScreens: Screen[];
    streakScreens: Screen[];
}

/** The shared pier's four markers cast long reflections at home and
 *  on the course. */
export function pickShoreLamps<Screen>(
    records: readonly GlowRecord<Screen>[],
    screen: Screen,
): StreakSpot[] {
    return records
        .filter(({ streakScreens }) => streakScreens.includes(screen))
        .flatMap(({ streaks }) => streaks);
}

/** The screens of `screens` a kind's halo or streak shows on, in `order`. */
function readOn<Screen>(
    on: GlowOn,
    screens: readonly Screen[],
    litOn: readonly Screen[],
    order: readonly Screen[],
): Screen[] {
    if (on === GlowOn.None) return [];
    return order.filter(
        (screen) =>
            screens.includes(screen) &&
            (on === GlowOn.Shown || litOn.includes(screen)),
    );
}

function sizeHalo(kind: Fixture, spot: GlowSpot): HaloSpot {
    return { ...spot, size: measureGlow(kind, spot.faceHalf) };
}

function sizeStreak(kind: Fixture, spot: GlowSpot): StreakSpot {
    return {
        ...spot,
        ...readStreak(kind, measureGlow(kind, spot.faceHalf), spot.color),
    };
}

const scratch = {
    face: new Triangle(),
    point: new Vector3(),
    near: new Vector3(),
};

/** Metres to the nearest point of the face, including its edges. */
export function measureToFace(
    point: { x: number; y: number; z: number },
    corners: readonly number[],
): number {
    const { face, near } = scratch;
    face.a.fromArray(corners, 0);
    face.b.fromArray(corners, 3);
    face.c.fromArray(corners, 6);
    face.closestPointToPoint(
        scratch.point.set(point.x, point.y, point.z),
        near,
    );
    return near.distanceTo(scratch.point);
}

/** Where `spot` stands with its ride at rest: a turning mark's place is its
 *  hub, and its orbit's start puts it on the ring. */
function readRest({ x, y, z, orbit }: GlowSpot) {
    if (!orbit) return { x, y, z };
    const [radius, angle, yaw] = orbit;
    const out = radius * Math.cos(angle);
    return {
        x: x + out * Math.cos(yaw),
        y: y + radius * Math.sin(angle),
        z: z - out * Math.sin(yaw),
    };
}

/** The nearest fixture and the distance to its closest face. */
function readNearest(
    fixtures: readonly FixtureLight[],
    faces: readonly LitFace[],
    point: { x: number; y: number; z: number },
) {
    let nearest: {
        fixture?: FixtureLight;
        metres: number;
    } = { metres: Infinity };
    for (const fixture of fixtures)
        for (const face of fixture.faces) {
            const metres = measureToFace(point, faces[face]?.corners ?? []);
            if (metres < nearest.metres) nearest = { fixture, metres };
        }
    return nearest;
}

/** What a piece's marks own of its fixtures: the marks that glow and the
 *  fixtures they claim. Lone marks come back one to a fixture,
 *  `halos[i]` drawn at the middle of `claimed[i]`. Each fault names the mark
 *  and why it cannot glow:
 *  - a lone mark that stands at no fixture's middle, within `fixtureGap`,
 *    or at one a nearer mark names;
 *  - a band's mark that stands on no face of it within its own half width,
 *    or within another's half width on the same fixture. */
export function ownMarks(
    marks: GlowMarks,
    fixtures: readonly FixtureLight[],
    faces: readonly LitFace[],
): {
    halos: GlowSpot[];
    claimed: FixtureLight[];
    faults: string[];
} {
    const faults: string[] = [];
    if (marks.shape === MarkShape.Lone) {
        //  Each fixture takes the mark nearest its middle.
        const named = new Map<
            FixtureLight,
            { spot: GlowSpot; index: number; metres: number }
        >();
        const middleOf = marks.spots.map((spot, index) => {
            const rest = readRest(spot);
            let found: { fixture: FixtureLight; metres: number } | undefined;
            for (const fixture of fixtures) {
                const metres = Math.hypot(
                    fixture.x - rest.x,
                    fixture.y - rest.y,
                    fixture.z - rest.z,
                );
                if (
                    metres <= fixtureGap &&
                    metres < (found?.metres ?? Infinity)
                )
                    found = { fixture, metres };
            }
            if (!found) {
                faults.push(`marks#${index} stands at no fixture's middle`);
                return undefined;
            }
            const held = named.get(found.fixture);
            if (!held || found.metres < held.metres)
                named.set(found.fixture, {
                    spot,
                    index,
                    metres: found.metres,
                });
            return found.fixture;
        });
        middleOf.forEach((fixture, index) => {
            if (fixture && named.get(fixture)?.index !== index)
                faults.push(`marks#${index} names a fixture already marked`);
        });
        const claimed = [...named.keys()];
        const halos = [...named].map(([{ x, y, z }, { spot }]) => ({
            ...spot,
            x,
            y,
            z,
        }));
        return { halos, claimed, faults };
    }
    const owned = new Map<FixtureLight, GlowSpot[]>();
    const halos = marks.spots.filter((spot, index) => {
        const rest = readRest(spot);
        const nearest = readNearest(fixtures, faces, rest);
        const owner = nearest.fixture;
        if (!owner || nearest.metres > spot.faceHalf) {
            faults.push(`marks#${index} stands on no lit face`);
            return false;
        }
        const isSame = (owned.get(owner) ?? []).some((other) => {
            const { x, y, z } = readRest(other);
            return (
                Math.hypot(x - rest.x, y - rest.y, z - rest.z) <
                Math.max(other.faceHalf, spot.faceHalf)
            );
        });
        if (isSame) {
            faults.push(`marks#${index} repeats a mark beside it`);
            return false;
        }
        owned.set(owner, [...(owned.get(owner) ?? []), spot]);
        return true;
    });
    return { halos, claimed: [...owned.keys()], faults };
}

/** Every fixture's glows among `pieces`, and the only way one is made: a
 *  fixture is the faces its piece draws lit, and a piece's marks glow only
 *  over the fixtures they claim, so no glow stands where nothing is lit.
 *  Each halo and streak shows only on the screens its piece is drawn on,
 *  and of those, where its kind's row says, `litOn` being where the rides
 *  light. A streak falls only where `isOverSea`. Returns the records, and
 *  each fault `ownMarks` finds as `faults`. Throws for a mark whose kind
 *  draws no halo. */
export function collectGlows<Screen>(
    pieces: readonly GlowPiece<Screen>[],
    {
        litOn,
        order,
        isOverSea,
    }: {
        litOn: readonly Screen[];
        order: readonly Screen[];
        isOverSea: (x: number, z: number) => boolean;
    },
): { records: GlowRecord<Screen>[]; faults: string[] } {
    const records: GlowRecord<Screen>[] = [];
    const faults: string[] = [];
    const add = (
        id: string,
        kind: Fixture,
        screens: readonly Screen[],
        halos: readonly GlowSpot[],
        streaks: readonly StreakSpot[],
    ) => {
        const rule = glowRules[kind];
        const haloScreens = readOn(rule.halo, screens, litOn, order);
        const kept = streaks.filter(
            ({ x, z, reach }) => reach > 0 && isOverSea(x, z),
        );
        const streakScreens =
            kept.length > 0 ? readOn(rule.streak, screens, litOn, order) : [];
        records.push({
            id,
            kind,
            halos:
                haloScreens.length > 0
                    ? halos.map((spot) => sizeHalo(kind, spot))
                    : [],
            streaks: streakScreens.length > 0 ? kept : [],
            haloScreens,
            streakScreens,
        });
    };
    for (const piece of pieces) {
        const fixtures = gatherFixtures(piece.faces);
        const spotOf = ({ x, y, z, color, area }: FixtureLight): GlowSpot => ({
            x,
            y,
            z,
            color,
            faceHalf: readFaceHalf(area),
            drift: piece.drift,
        });
        const kindOf = ({ isLamp }: FixtureLight) =>
            isLamp ? piece.kinds.lamp : piece.kinds.window;
        const claimed = new Set<FixtureLight>();
        const { marks } = piece;
        if (marks) {
            if (
                marks.spots.length > 0 &&
                glowRules[marks.kind].halo === GlowOn.None
            )
                throw new Error(
                    `${piece.id}'s marks are ${marks.kind}, which draws no halo`,
                );
            const owned = ownMarks(marks, fixtures, piece.faces);
            for (const fault of owned.faults)
                faults.push(`${piece.id}/${fault}`);
            for (const fixture of owned.claimed) claimed.add(fixture);
            //  A claimed fixture's streak is sized by its own faces' kind.
            if (marks.shape === MarkShape.Lone)
                owned.claimed.forEach((fixture, i) =>
                    add(
                        `${piece.id}/marks/${fixtures.indexOf(fixture)}`,
                        marks.kind,
                        piece.screens,
                        owned.halos.slice(i, i + 1),
                        [sizeStreak(kindOf(fixture), spotOf(fixture))],
                    ),
                );
            else if (owned.halos.length > 0)
                add(
                    `${piece.id}/marks`,
                    marks.kind,
                    piece.screens,
                    owned.halos,
                    [],
                );
        }
        fixtures.forEach((fixture, index) => {
            if (claimed.has(fixture)) return;
            const kind = kindOf(fixture);
            const spot = spotOf(fixture);
            add(
                `${piece.id}/${index}`,
                kind,
                piece.screens,
                [spot],
                [sizeStreak(kind, spot)],
            );
        });
    }
    return { records, faults };
}

/** The glows one set of screens draws: its halos and its streaks. */
export interface GlowSet<Screen> {
    screens: Screen[];
    halos: HaloSpot[];
    streaks: StreakSpot[];
}

/** The glows of `records` by the screens each shows on, a set to each
 *  distinct set of screens in `order`, so each is drawn exactly where its
 *  fixture is lit. Streaks are spaced once over every record. */
export function placeGlows<Screen>(
    records: readonly GlowRecord<Screen>[],
    order: readonly Screen[],
    gap = streakGap,
): GlowSet<Screen>[] {
    const sets = new Map<string, GlowSet<Screen>>();
    const setOf = (screens: readonly Screen[]) => {
        const sorted = order.filter((screen) => screens.includes(screen));
        const key = sorted.map((screen) => order.indexOf(screen)).join();
        const found = sets.get(key) ?? {
            screens: sorted,
            halos: [],
            streaks: [],
        };
        sets.set(key, found);
        return found;
    };
    for (const { haloScreens, halos } of records)
        if (haloScreens.length > 0 && halos.length > 0)
            setOf(haloScreens).halos.push(...halos);
    const streaks = spaceStreaks(
        records.flatMap(({ id, streaks: spots, streakScreens }) =>
            spots.map((spot, index) => ({
                ...spot,
                id: `${id}#${index}`,
                screens: streakScreens,
            })),
        ),
        gap,
    );
    for (const { id: _, screens, ...spot } of streaks)
        setOf(screens).streaks.push(spot);
    return [...sets.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([, set]) => set);
}
