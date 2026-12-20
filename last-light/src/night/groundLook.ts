import { createSeededRandom, measureLength } from "@spawnite/engine/core";

//  The night's ground as two baked fields: roots of light running out from
//  the lantern's foot over one disc, and a small tiling detail of the
//  soil's height and marks under them. A look is its field's numbers and its
//  colours, so another look is a new entry in `groundLooks`, not a new
//  shader. The fields are baked once a page, so the ground costs four
//  texture reads a pixel all night: the roots, the soil, its broad read
//  and its marks.

/** How a look's root field grows: every number in units of the disc's
 *  radius, so the same roots grow at any texture size and any level. */
export interface RootField {
    seed: number;
    /** Roots out from the foot, evenly spread round it, and the share of
     *  their spacing each one's start strays by. */
    mains: number;
    spread: number;
    /** Half-widths at a main root's foot and at a tip. A root thins
     *  fastest near its foot, by the square root of its share walked. */
    footWidth: number;
    tipWidth: number;
    /** The chance a step forks, and how far a fork turns, in radians. */
    forks: number;
    forkTurn: readonly [number, number];
    /** A fork's length, as a range. */
    forkLength: readonly [number, number];
    /** How much a root wanders, and how hard it is pulled back outward. */
    wander: number;
    outward: number;
    /** The radius of the glowing foot round the lantern. */
    foot: number;
}

/** A night ground's look: its root field and the numbers its material
 *  reads. Colours are linear. */
export interface GroundLook {
    field: RootField;
    /** The soil's albedo, dark to light by the detail's height. */
    soil: readonly [readonly number[], readonly number[]];
    /** How far a root's channel darkens the soil under its glow. */
    channel: number;
    /** Metres across one tile of the detail, and its normal's strength. */
    detailMetres: number;
    /** Metres across the detail's second, broader read, turned against
     *  the first so neither's tiles line up into a grid. */
    broadMetres: number;
    relief: number;
    /** The marks' share of the soil's albedo: a mark at its full lightens
     *  or darkens the soil by this share. */
    marks: number;
    /** The soil's heights over which the marks gather, from none to all
     *  of them: under the first lies bare earth between the groups. */
    marksGather: readonly [number, number];
    /** The share of the marks kept on the bare earth between the
     *  gathered heights, so lone needles and stones read there too. */
    marksFloor: number;
    /** Metres across the tile of the marks' read. */
    marksMetres: number;
    /** How far the broad read's height shifts the marks' read, in tiles
     *  across and along for a step of 1 in height: each copy of the tile
     *  lands apart from its neighbours, the shift varying slowly enough
     *  that a mark keeps its shape. */
    marksDrift: readonly [number, number];
    /** The soil's albedo by distance from the lantern's foot, in units of
     *  its light's radius: whole inside `from`, falling to `far`'s share of
     *  each channel by `to`, so the earth reads brightest at the post and
     *  darkens and cools toward the line under the same light. */
    falloff: {
        from: number;
        to: number;
        far: readonly number[];
        /** The share of the roots' glow left past `to`. */
        roots: number;
    };
    /** Patches of leaner soil where the mixed height sinks below `below`,
     *  each channel scaled by `tint`: darker and less orange than the soil
     *  round them, a stride or two across. */
    lean: { below: readonly [number, number]; tint: readonly number[] };
    /** Damp hollows where the broad read's height sinks below `below`:
     *  the soil darker by `shade`, still matte, as dry earth's breakup. */
    damp: { below: readonly [number, number]; shade: number };
    /** The roots' glow: its colour and its light at the spread's full. */
    rootColour: readonly number[];
    rootLight: number;
    /** The share of a root's glow left at its tip, its glow falling
     *  along its path from the lantern, so a root reads as fed from it. */
    tipGlow: number;
    /** A slow pulse that runs out along the roots at rest: its share of
     *  the glow, its seconds a cycle and its waves along a root. */
    pulse: number;
    pulseSeconds: number;
    pulseWaves: number;
    /** The front of embers just inside the spreading edge: metres deep,
     *  its colour and its light. */
    front: number;
    frontColour: readonly number[];
    frontLight: number;
    /** Metres the detail roughens the edge by, either way. */
    roughness: number;
}

/** The night's ground looks, each a field and its numbers: another look
 *  is a new entry here, drawn by the same material. */
export const groundLooks = {
    /** Warm roots shine as they spread and fade for the fight so ember
     *  drops are visible. */
    roots: {
        field: {
            seed: 0x5eed17,
            mains: 13,
            spread: 0.35,
            footWidth: 0.002,
            tipWidth: 0.0005,
            forks: 0.011,
            forkTurn: [0.45, 0.95],
            forkLength: [0.15, 0.45],
            wander: 0.05,
            outward: 0.04,
            foot: 0.03,
        },
        soil: [
            [0.012, 0.011, 0.01],
            [0.05, 0.042, 0.035],
        ],
        channel: 0.4,
        detailMetres: 3,
        broadMetres: 11,
        relief: 0.9,
        marks: 0.9,
        marksGather: [0.42, 0.56],
        marksFloor: 0.45,
        marksMetres: 3.3,
        marksDrift: [0.15, 0.1],
        falloff: { from: 0.05, to: 0.9, far: [0.3, 0.32, 0.4], roots: 0.45 },
        lean: { below: [0.36, 0.46], tint: [0.5, 0.55, 0.66] },
        damp: { below: [0.36, 0.44], shade: 0.3 },
        rootColour: [1, 0.3, 0.05],
        rootLight: 0.35,
        tipGlow: 0.35,
        pulse: 0.5,
        pulseSeconds: 3.5,
        pulseWaves: 5,
        front: 0.8,
        frontColour: [1, 0.3, 0.05],
        frontLight: 0.5,
        roughness: 0.6,
    },
} as const satisfies Record<string, GroundLook>;

/** A lit lantern as the night's ground falls from it: its foot and its
 *  light's radius, in metres. */
export interface GroundLight {
    x: number;
    z: number;
    radius: number;
    isLit: boolean;
}

/** A home's sweep as the ground's fall reads it: its lantern's foot and
 *  the metres its ground reaches. */
export interface GroundSweep {
    x: number;
    z: number;
    radius: number;
}

/** The lanterns the ground's fall reads at once. */
export const groundLightSlots = 8;

/** The lanterns `sweep`'s ground falls from: the lit ones whose light
 *  reaches its disc, whether or not their own bell has rung, deepest into
 *  it first and at most `groundLightSlots`. A light that reaches a spot
 *  reaches every disc over that spot, so two overlapping grounds both
 *  hold it and paint the same soil, and a home far off never displaces
 *  one. The pick follows the world alone, never the camera.
 *  ponytail: past 8 lights reaching one disc the shallowest drop out;
 *  claim spacing keeps it to a few, and more slots lift it. */
export function pickGroundLights(
    lights: readonly GroundLight[],
    sweep: GroundSweep,
): GroundLight[] {
    const reaching: { light: GroundLight; depth: number }[] = [];
    for (const light of lights) {
        if (!light.isLit) continue;
        const depth =
            measureLength(light.x - sweep.x, light.z - sweep.z) -
            sweep.radius -
            light.radius;
        if (depth < 0) reaching.push({ light, depth });
    }
    reaching.sort((a, b) => a.depth - b.depth);
    return reaching.slice(0, groundLightSlots).map(({ light }) => light);
}

/** Steps along a root, in units of the disc's radius: each a straight
 *  piece, so a root bends smoothly. */
const stepLength = 0.003;
/** A root fades out between these radii, short of the wall's foot, as
 *  the material reads them. */
export const rootFade = { from: 0.84, to: 0.95 } as const;
/** Texels either side of a root's edge the field keeps its distance
 *  over: enough that the material's filtered read finds the edge between
 *  texels, and the next mip still holds it. */
export const rootBandTexels = 3;

interface Root {
    x: number;
    y: number;
    angle: number;
    /** The bearing it is pulled back toward: its own at its start. */
    bearing: number;
    turn: number;
    /** Its path from the lantern's foot to its start. */
    path: number;
    width: number;
    length: number;
    depth: number;
}

/** The root field of `field` at `size` texels a side, as RGBA bytes over
 *  the disc of the arena. Red is the nearest root's edge as a signed
 *  distance, a half on the edge, rising inside it and falling outside,
 *  over `rootBandTexels` either side, so a filtered read finds the edge
 *  between texels however thin the root. Green is its path from the
 *  lantern's foot, 0 there to 1 a radius along. */
export function createRootField(size: number, field: RootField): Uint8Array {
    const bytes = new Uint8Array(size * size * 4);
    for (let at = 3; at < bytes.length; at += 4) bytes[at] = 255;
    const next = createSeededRandom(field.seed);
    const between = (low: number, high: number) => low + (high - low) * next();
    const half = size / 2;
    const texel = 1 / half;
    const band = rootBandTexels * texel;
    /** A root's half-width as drawn: its own width and a soft texel and a
     *  bit more, so a tip stays wider than the filter's reach. */
    const drawn = (width: number) => (width + 1.2 * texel) / 2;
    /** Writes the piece of root from `ax`, `ay` to `bx`, `by`, `width`
     *  either side of its line, `path` along at its start: each texel
     *  within `band` of its edge keeps the nearest root's distance. */
    const stamp = (
        ax: number,
        ay: number,
        bx: number,
        by: number,
        width: number,
        path: number,
    ) => {
        if (Math.hypot(ax, ay) > rootFade.to) return;
        const reach = width + band;
        const low = Math.floor((Math.min(ax, bx) - reach) * half + half);
        const high = Math.ceil((Math.max(ax, bx) + reach) * half + half);
        const top = Math.floor((Math.min(ay, by) - reach) * half + half);
        const bottom = Math.ceil((Math.max(ay, by) + reach) * half + half);
        const dx = bx - ax;
        const dy = by - ay;
        const lengthSquared = dx * dx + dy * dy;
        for (let row = Math.max(top, 0); row < Math.min(bottom, size); row++)
            for (
                let column = Math.max(low, 0);
                column < Math.min(high, size);
                column++
            ) {
                const px = (column + 0.5) / half - 1;
                const py = (row + 0.5) / half - 1;
                if (px * px + py * py > 1) continue;
                const share =
                    lengthSquared > 0
                        ? clamp(
                              ((px - ax) * dx + (py - ay) * dy) / lengthSquared,
                              0,
                              1,
                          )
                        : 0;
                const distance = Math.hypot(
                    px - ax - dx * share,
                    py - ay - dy * share,
                );
                const inside = clamp(
                    0.5 + (width - distance) / (2 * band),
                    0,
                    1,
                );
                const index = (row * size + column) * 4;
                const value = Math.round(inside * 255);
                if (value <= bytes[index]) continue;
                bytes[index] = value;
                //  Never shorter than the straight line out to the texel.
                const along = Math.max(
                    path + share * Math.sqrt(lengthSquared),
                    Math.hypot(px, py),
                );
                bytes[index + 1] = Math.round(Math.min(along, 1) * 255);
            }
    };
    //  The foot: a glowing pool round the lantern's post.
    stamp(0, 0, 0, 0, field.foot + texel, 0);
    const roots: Root[] = [];
    for (let main = 0; main < field.mains; main++) {
        const angle =
            ((main + (next() - 0.5) * field.spread) / field.mains) *
            Math.PI *
            2;
        roots.push({
            x: Math.cos(angle) * field.foot * 0.5,
            y: Math.sin(angle) * field.foot * 0.5,
            angle,
            bearing: angle,
            turn: 0,
            path: field.foot * 0.5,
            width: field.footWidth,
            length: 1.2,
            depth: 0,
        });
    }
    while (roots.length > 0) {
        const root = roots.pop()!;
        let { x, y, angle, turn, path } = root;
        const { bearing } = root;
        for (let walked = 0; walked < root.length; walked += stepLength) {
            const share = walked / root.length;
            const width =
                root.width +
                (field.tipWidth - root.width) * Math.sqrt(Math.min(share, 1));
            //  Wander, eased so a root bends rather than jitters, and
            //  pulled back toward its own bearing, so roots fan out over
            //  the disc rather than gather.
            turn = (turn + (next() - 0.5) * field.wander) * 0.94;
            angle += turn + wrapAngle(bearing - angle) * field.outward;
            const fromX = x;
            const fromY = y;
            x += Math.cos(angle) * stepLength;
            y += Math.sin(angle) * stepLength;
            stamp(fromX, fromY, x, y, drawn(width), path);
            path += stepLength;
            if (Math.hypot(x, y) > rootFade.to) break;
            //  Forks come more often farther out, so the roots fan out
            //  toward the wall.
            const radius = Math.hypot(x, y);
            if (root.depth < 2 && next() < field.forks * (0.3 + radius)) {
                const side = next() < 0.5 ? -1 : 1;
                const forked = angle + side * between(...field.forkTurn);
                roots.push({
                    x,
                    y,
                    angle: forked,
                    bearing: forked,
                    turn: 0,
                    path,
                    width: width * 0.55,
                    length: between(...field.forkLength) / (root.depth + 1),
                    depth: root.depth + 1,
                });
            }
        }
    }
    return bytes;
}

/** A level of a field's mip chain, as three takes a texture's own mips. */
export interface FieldLevel {
    data: Uint8Array;
    width: number;
    height: number;
}

/** The root field `bytes`, `size` texels a side, with each smaller level
 *  under it down to one texel. Each texel of a level is the one of the
 *  four beneath it whose root edge reaches furthest, so a root thinner
 *  than a level's texel keeps its middle there, where an average of the
 *  four distances falls below the edge and loses the root. */
export function createRootLevels(bytes: Uint8Array, size: number) {
    const levels: FieldLevel[] = [{ data: bytes, width: size, height: size }];
    let above = levels[0];
    while (above.width > 1) {
        const width = above.width >> 1;
        const data = new Uint8Array(width * width * 4);
        for (let row = 0; row < width; row++)
            for (let column = 0; column < width; column++) {
                let kept = (row * 2 * above.width + column * 2) * 4;
                for (const [down, right] of quarters) {
                    const index =
                        ((row * 2 + down) * above.width + column * 2 + right) *
                        4;
                    if (above.data[index] > above.data[kept]) kept = index;
                }
                const at = (row * width + column) * 4;
                for (let channel = 0; channel < 4; channel++)
                    data[at + channel] = above.data[kept + channel];
            }
        above = { data, width, height: width };
        levels.push(above);
    }
    return levels;
}

/** The three texels beside a level's first of four. */
const quarters = [
    [0, 1],
    [1, 0],
    [1, 1],
] as const;

/** A tiling detail of the soil at `size` texels a side, as RGBA bytes:
 *  red and green the slope across and along, about 128 where flat, blue
 *  the height, and alpha the soil's marks, 128 for none. Three octaves of
 *  value noise that wrap at the tile's edge, so the tiles meet with no
 *  seam, and marks drawn round the tile's edge the same way. */
export function createDetailField(size: number, seed: number): Uint8Array {
    const heights = new Float32Array(size * size);
    const octaves = [
        { cells: 4, weight: 0.55 },
        { cells: 9, weight: 0.3 },
        { cells: 23, weight: 0.15 },
    ];
    for (const { cells, weight } of octaves) {
        const next = createSeededRandom(seed + cells);
        const lattice = Array.from({ length: cells * cells }, () => next());
        const at = (x: number, y: number) =>
            lattice[((y + cells) % cells) * cells + ((x + cells) % cells)];
        for (let row = 0; row < size; row++)
            for (let column = 0; column < size; column++) {
                const u = (column / size) * cells;
                const v = (row / size) * cells;
                const x = Math.floor(u);
                const y = Math.floor(v);
                const fx = ease(u - x);
                const fy = ease(v - y);
                const top = at(x, y) + (at(x + 1, y) - at(x, y)) * fx;
                const bottom =
                    at(x, y + 1) + (at(x + 1, y + 1) - at(x, y + 1)) * fx;
                heights[row * size + column] +=
                    (top + (bottom - top) * fy) * weight;
            }
    }
    const marks = paintMarks(size, seed);
    //  The slope across two texels, scaled to the tile's texel count, so
    //  the relief keeps its strength in metres at any size.
    const slopeGain = 4 * (size / slopeTexels);
    const bytes = new Uint8Array(size * size * 4);
    const read = (x: number, y: number) =>
        heights[((y + size) % size) * size + ((x + size) % size)];
    for (let row = 0; row < size; row++)
        for (let column = 0; column < size; column++) {
            const index = (row * size + column) * 4;
            const across =
                (read(column + 1, row) - read(column - 1, row)) * slopeGain;
            const along =
                (read(column, row + 1) - read(column, row - 1)) * slopeGain;
            bytes[index] = Math.round(clamp(across * 0.5 + 0.5, 0, 1) * 255);
            bytes[index + 1] = Math.round(clamp(along * 0.5 + 0.5, 0, 1) * 255);
            bytes[index + 2] = Math.round(clamp(read(column, row), 0, 1) * 255);
            bytes[index + 3] = Math.round(
                clamp(marks[row * size + column] * 0.5 + 0.5, 0, 1) * 255,
            );
        }
    return bytes;
}

//  The soil's marks at a boot's scale, as Darkwood paints its forest
//  floor: groups of dry needles and grit with bare earth between them, a
//  few chips with a dark lip, and soft patches of packed and dry earth.
//  Every length is a share of the tile, so the marks keep their size in
//  metres at any texel count. In the 3 m tile a needle is 6 to 13 cm and a
//  group 20 to 50 cm across. The material reads them on its own tile and
//  multiplies the soil by them.

/** Soft patches of packed, darker earth and of paler, dry earth. */
const patches = { count: 14, radius: [0.04, 0.125], dark: -0.22, light: 0.16 };
/** Groups of needles and grit: how many in the tile, their radius over a
 *  span of three, and the share that lie darker than the soil, older
 *  litter gone to mould. */
const groups = { count: 24, radius: [0.02, 0.085], darkShare: 0.3 };
/** The radius at which a group holds `needles.count`; a smaller or larger
 *  group holds fewer or more, so groups differ in spread, not density. */
const groupRadius = 0.05;
/** A dark group's needles: how far under the soil they lie. */
const darkNeedles = [-0.75, -0.5];
/** Lone needles strewn between the groups, and the share lying dark. */
const singles = { count: 40, light: [0.45, 0.85], darkShare: 0.35 };
/** A few small stones, pale on one side with a shadow under them. */
const stones = { count: 6, radius: [0.009, 0.016] };
/** A group's needles: how many, their length, and their pale face over
 *  the dark side a lamp leaves under them. */
const needles = {
    count: [4, 14],
    length: [0.02, 0.047],
    width: 0.0035,
    light: [0.8, 1.1],
};
const needleShadow = -0.45;
/** How far down the tile a needle's shadow side lies. */
const needleShadowOffset = 0.0018;
/** A group's grit: how many specks, and their radius. */
const grit = { count: [10, 35], radius: [0.001, 0.0035], darkShare: 0.7 };
/** Chips on their own, pale with a dark lip under them. */
const chips = { count: 10, radius: [0.004, 0.009] };
/** Lone specks between the groups. */
const specks = { count: 650, radius: 0.0023, darkShare: 0.65 };
/** How far the marks' sum is drawn toward the channel's full range. */
const markGain = 0.9;

/** The marks of a `size` texel tile, about 0 where none lies: pale
 *  above 0, dark below, their mean 0 so a far level reads as bare soil. */
export function paintMarks(size: number, seed: number): Float32Array {
    const next = createSeededRandom(seed ^ 0x6d61726b);
    const between = (range: readonly number[]) =>
        range[0] + (range[1] - range[0]) * next();
    const marks = new Float32Array(size * size);
    const add = (x: number, y: number, amount: number) => {
        const column = (((Math.round(x) % size) + size) % size) | 0;
        const row = (((Math.round(y) % size) + size) % size) | 0;
        marks[row * size + column] += amount;
    };
    const disc = (x: number, y: number, radius: number, amount: number) => {
        const reach = Math.ceil(radius + 0.5);
        for (let dy = -reach; dy <= reach; dy++)
            for (let dx = -reach; dx <= reach; dx++) {
                const cover = radius + 0.5 - Math.hypot(dx, dy);
                if (cover > 0) add(x + dx, y + dy, amount * Math.min(1, cover));
            }
    };
    const soft = (x: number, y: number, radius: number, amount: number) => {
        const reach = Math.ceil(radius);
        for (let dy = -reach; dy <= reach; dy++)
            for (let dx = -reach; dx <= reach; dx++) {
                const share = Math.hypot(dx, dy) / radius;
                if (share < 1)
                    add(x + dx, y + dy, amount * (1 - share * share));
            }
    };
    //  A needle: a capsule that tapers to its ends, its coverage filtered
    //  over a texel so a linear read finds no stairs, with its shadow side
    //  a little down the tile.
    const stroke = (
        x: number,
        y: number,
        angle: number,
        length: number,
        amount: number,
    ) => {
        const halfWidth = (needles.width * size) / 2;
        const shadow = needleShadowOffset * size;
        const dx = Math.cos(angle);
        const dy = Math.sin(angle);
        const toX = x + dx * length;
        const toY = y + dy * length;
        const pad = halfWidth + shadow + 1;
        for (
            let py = Math.floor(Math.min(y, toY) - pad);
            py <= Math.ceil(Math.max(y, toY) + pad);
            py++
        )
            for (
                let px = Math.floor(Math.min(x, toX) - pad);
                px <= Math.ceil(Math.max(x, toX) + pad);
                px++
            ) {
                const cover = (ox: number, oy: number) => {
                    const along = clamp(
                        ((px - ox - x) * dx + (py - oy - y) * dy) / length,
                        0,
                        1,
                    );
                    const apart = Math.hypot(
                        px - ox - (x + dx * along * length),
                        py - oy - (y + dy * along * length),
                    );
                    const width =
                        halfWidth * Math.sqrt(Math.sin(Math.PI * along));
                    return clamp(width + 0.5 - apart, 0, 1);
                };
                const lit = cover(0, 0);
                const dark = cover(shadow * 0.6, shadow);
                add(px, py, amount * lit + needleShadow * dark * (1 - lit));
            }
    };
    for (let index = 0; index < patches.count; index++) {
        const amount = next() < 0.55 ? patches.dark : patches.light;
        soft(
            next() * size,
            next() * size,
            between(patches.radius) * size,
            amount,
        );
    }
    for (let index = 0; index < groups.count; index++) {
        const x = next() * size;
        const y = next() * size;
        const share = between(groups.radius);
        const radius = share * size;
        const isDark = next() < groups.darkShare;
        //  A group's needles lie roughly one way, as litter settles.
        const lay = next() * Math.PI;
        const needleCount = Math.max(
            2,
            Math.round(
                between(needles.count) * (share / groupRadius) ** 2 * 0.8,
            ),
        );
        for (let needle = 0; needle < needleCount; needle++) {
            const turn = next() * Math.PI * 2;
            const out = Math.sqrt(next()) * radius;
            stroke(
                x + Math.cos(turn) * out,
                y + Math.sin(turn) * out,
                lay + (next() - 0.5) * 1.4,
                between(needles.length) * size,
                isDark ? between(darkNeedles) : between(needles.light),
            );
        }
        const gritCount = Math.floor(between(grit.count));
        for (let speck = 0; speck < gritCount; speck++) {
            const turn = next() * Math.PI * 2;
            const out = Math.sqrt(next()) * radius * 1.3;
            disc(
                x + Math.cos(turn) * out,
                y + Math.sin(turn) * out,
                between(grit.radius) * size,
                next() < grit.darkShare ? -0.55 : 0.4,
            );
        }
    }
    for (let index = 0; index < singles.count; index++)
        stroke(
            next() * size,
            next() * size,
            next() * Math.PI * 2,
            between(needles.length) * size,
            next() < singles.darkShare
                ? between(darkNeedles)
                : between(singles.light),
        );
    for (let index = 0; index < stones.count; index++) {
        const x = next() * size;
        const y = next() * size;
        const radius = between(stones.radius) * size;
        soft(x + radius * 0.3, y + radius * 0.6, radius * 1.6, -0.75);
        disc(x, y, radius, 0.55);
        soft(x - radius * 0.25, y - radius * 0.3, radius * 0.7, 0.45);
    }
    for (let index = 0; index < chips.count; index++) {
        const x = next() * size;
        const y = next() * size;
        const radius = between(chips.radius) * size;
        soft(x, y + radius * 0.5, radius * 1.5, -0.7);
        disc(x, y, radius, 0.9);
    }
    for (let index = 0; index < specks.count; index++)
        disc(
            next() * size,
            next() * size,
            next() * specks.radius * size,
            next() < specks.darkShare ? -0.35 : 0.25,
        );
    let mean = 0;
    for (const mark of marks) mean += mark;
    mean /= marks.length;
    for (let index = 0; index < marks.length; index++)
        marks[index] = clamp((marks[index] - mean) * markGain, -1, 1);
    return marks;
}

/** The texel count the slopes' gain of 4 was tuned at. */
const slopeTexels = 256;

function clamp(value: number, low: number, high: number) {
    return Math.min(Math.max(value, low), high);
}

function ease(share: number) {
    return share * share * (3 - 2 * share);
}

/** `angle` into -π to π. */
function wrapAngle(angle: number) {
    return Math.atan2(Math.sin(angle), Math.cos(angle));
}
