// @vitest-environment node
import type { DataTexture } from "three";
import { DataUtils } from "three";
import { afterEach, expect, it, vi } from "vitest";
import { createSeededRandom, type CanopyOptions } from "@spawnite/engine";
import { createCanopy } from "../../src/forest/floorLight";
import type { CanopySource } from "../../src/forest/forestCanopy";
import { handCrowns } from "../../src/maps/forestEdgeBiome";

//  The page's canopy spans the map the rules read, so the floor under every
//  crown takes the canopy's shade, on the 2.4 km valley as on the forest
//  edge.

/** A cold import of the page's canopy reads the forest's biome, about 5 s
 *  on the desktop. */
const loadTimeout = 30_000;

afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
});

/** The page's canopy as a load on this map fills it, and the slot's
 *  writer. */
async function loadCanopy(map?: string) {
    if (map) vi.stubEnv("SCENE_GAME_MAP", map);
    vi.resetModules();
    await import("../../src/app/forestCanopy");
    const slot = await import("../../src/forest/forestCanopy");
    const canopy = slot.findForestCanopy();
    if (!canopy) throw new Error("the page's canopy filled no slot");
    return {
        options: canopy.options,
        write: slot.writeForestCanopy,
        setFelled: slot.setFelledCanopy,
        bake: slot.bakeFelledCanopy,
    };
}

/** A spruce for the canopy to read: its map point, height and crown
 *  radius. */
interface FixtureTree {
    x: number;
    z: number;
    height: number;
    radius: number;
}

/** A planting of these spruces over flat ground, the floor closed within
 *  each crown's radius. */
const createTreesCanopySource = (trees: FixtureTree[]): CanopySource => ({
    ground: { readHeight: () => 0 },
    isDry: () => false,
    trees: trees.map(({ x, z, height }) => ({ x, z, height })),
    crowns: trees.map(({ x, z, radius }) => ({ x, z, radius })),
    youngFrom: trees.length,
    youngTo: trees.length,
    half: 0,
    readFloorCanopy: (pointX, pointZ) =>
        trees.some(
            ({ x, z, radius }) => Math.hypot(pointX - x, pointZ - z) < radius,
        )
            ? 1
            : 0,
});

/** The texture's cover and its top times the cover, each summed over the
 *  square metres of every texel: what a coarser texel must keep of the
 *  crowns a texel a metre holds. */
function sumCanopy(texture: DataTexture, size: readonly [number, number]) {
    const { width, height, data } = texture.image as {
        width: number;
        height: number;
        data: Uint16Array;
    };
    const area = (size[0] / width) * (size[1] / height);
    let cover = 0;
    let top = 0;
    for (let at = 0; at < width * height; at++) {
        cover += DataUtils.fromHalfFloat(data[at * 2]) * area;
        top += DataUtils.fromHalfFloat(data[at * 2 + 1]) * area;
    }
    return { cover, top };
}

/** The texture's cover and top over a map point. */
function readTexel(
    texture: DataTexture,
    size: readonly [number, number],
    x: number,
    z: number,
) {
    const { width, height, data } = texture.image as {
        width: number;
        height: number;
        data: Uint16Array;
    };
    const column = Math.floor(((x + size[0] / 2) / size[0]) * width);
    const row = Math.floor(((z + size[1] / 2) / size[1]) * height);
    const at = (row * width + column) * 2;
    const cover = DataUtils.fromHalfFloat(data[at]);
    return { cover, top: DataUtils.fromHalfFloat(data[at + 1]) / cover };
}

it(
    "spans the forest edge's 600 m at a texel a metre",
    async () => {
        const { options } = await loadCanopy();
        const { width, height } = options.texture.image as {
            width: number;
            height: number;
        };
        expect(options.size).toEqual([600, 600]);
        expect([width, height]).toEqual([600, 600]);
    },
    loadTimeout,
);

it(
    "spans the valley's whole 2.4 km, so a crown 500 m from the middle shades the floor under it",
    async () => {
        const { options, write } = await loadCanopy("valley");
        expect(options.size).toEqual([2400, 2400]);
        write(
            createTreesCanopySource([
                { x: 500, z: -500, height: 20, radius: 6 },
            ]),
        );
        const texel = readTexel(options.texture, options.size, 500, -500);
        expect(texel.cover).toBeGreaterThan(0.9);
        //  Under the crown's cone, above its base 3 m up.
        expect(texel.top).toBeGreaterThan(5);
    },
    loadTimeout,
);

it(
    "keeps the cover and the height of two narrow crowns on the valley as a texel a metre holds them",
    async () => {
        //  Two crowns of unequal heights, each narrower than a few metres,
        //  off the texels' edges: the forest edge's texture holds them a
        //  texel a metre, and the valley's, shifted a whole 600 m, must keep
        //  the same cover and cover-weighted height over its coarser texels.
        const createTreePair = (x: number, z: number): FixtureTree[] => [
            { x: x + 0.3, z: z - 0.4, height: 10, radius: 1.2 },
            { x: x + 2.1, z: z - 0.4, height: 24, radius: 1.6 },
        ];
        const edge = await loadCanopy();
        edge.write(createTreesCanopySource(createTreePair(100, -100)));
        const fine = sumCanopy(edge.options.texture, edge.options.size);
        const valley = await loadCanopy("valley");
        valley.write(createTreesCanopySource(createTreePair(700, -700)));
        const coarse = sumCanopy(valley.options.texture, valley.options.size);

        expect(fine.cover).toBeGreaterThan(5);
        expect(coarse.cover).toBeCloseTo(fine.cover, 2);
        expect(coarse.top / coarse.cover).toBeCloseTo(fine.top / fine.cover, 1);
    },
    loadTimeout,
);

/** FNV-1a over a texture's half floats, as hex: equal only where every
 *  texel is equal bit for bit. */
function hashTexels(texture: DataTexture) {
    return hashHalfFloats((texture.image as { data: Uint16Array }).data);
}

/** FNV-1a over half floats, as hex. */
function hashHalfFloats(data: Uint16Array) {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    let hash = 0x811c9dc5;
    for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
    return hash.toString(16).padStart(8, "0");
}

/** A planting of `count` spruces scattered over the whole map and past its
 *  edges, on rolling ground and a lake, each crown a few metres across: the
 *  crowns cross the texels' and their rows' edges at every offset. */
function createScatteredCanopySource(half: number, count: number) {
    let seed = 1;
    const draw = () => {
        seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
        return seed / 2 ** 32;
    };
    const trees: FixtureTree[] = Array.from({ length: count }, () => ({
        x: (draw() * 2 - 1) * (half + 8),
        z: (draw() * 2 - 1) * (half + 8),
        height: 3 + draw() * 30,
        radius: 0.4 + draw() * 6,
    }));
    return {
        ...createTreesCanopySource(trees),
        ground: {
            readHeight: (x: number, z: number) => Math.sin(x / 40) * 6 + z / 90,
        },
        isDry: (x: number, z: number) => Math.hypot(x - 40, z + 30) > 60,
        //  A cover that varies by the metre, read cheaply over the map.
        readFloorCanopy: (x: number, z: number) =>
            Math.max(0, Math.sin(x * 0.37) * Math.cos(z * 0.23)),
    };
}

it(
    "writes the same texels bit for bit on the forest edge and the valley",
    async () => {
        //  The hashes the write gave before its scratch shrank to one row
        //  of texels, with the Pine's crown among the hand cones, at
        //  `pineCrown`'s radius, and, on the valley, the hand trees its plaza
        //  cuts left out.
        const edge = await loadCanopy();
        edge.write(createScatteredCanopySource(300, 4000));
        const valley = await loadCanopy("valley");
        valley.write(createScatteredCanopySource(1200, 20000));

        expect({
            edge: hashTexels(edge.options.texture),
            valley: hashTexels(valley.options.texture),
        }).toEqual({ edge: "7a4b95e4", valley: "5ccf4c2e" });
    },
    loadTimeout,
);

/** The scattered spruces of `createScatteredCanopySource` within `reach`
 *  metres of a map point, on its ground and lake, the floor's cover summed
 *  from their crowns and the clearing's over a floor `half` metres either
 *  side of the middle, as the dressing plants it. */
function createCrownCanopySource({
    half,
    count,
    at,
    reach,
}: {
    half: number;
    count: number;
    at: readonly [x: number, z: number];
    reach: number;
}): CanopySource & { fixture: FixtureTree[] } {
    const draw = createSeededRandom(7);
    const fixture: FixtureTree[] = Array.from({ length: count }, () => ({
        x: at[0] + (draw() * 2 - 1) * reach,
        z: at[1] + (draw() * 2 - 1) * reach,
        height: 3 + draw() * 30,
        radius: 0.4 + draw() * 6,
    }));
    const crowns = fixture.map(({ x, z, radius }) => ({ x, z, radius }));
    return {
        fixture,
        ground: {
            readHeight: (x: number, z: number) => Math.sin(x / 40) * 6 + z / 90,
        },
        isDry: (x: number, z: number) => Math.hypot(x - 40, z + 30) > 60,
        trees: fixture.map(({ x, z, height }) => ({ x, z, height })),
        crowns,
        youngFrom: fixture.length,
        youngTo: fixture.length,
        half,
        readFloorCanopy: createCanopy([...crowns, ...handCrowns], half),
    };
}

/** The same planting with the trees at `felled` left out. */
function leaveOut(
    source: CanopySource & { fixture: FixtureTree[] },
    felled: readonly number[],
): CanopySource {
    const fixture = source.fixture.filter(
        (_, index) => !felled.includes(index),
    );
    const crowns = fixture.map(({ x, z, radius }) => ({ x, z, radius }));
    return {
        ...source,
        trees: fixture.map(({ x, z, height }) => ({ x, z, height })),
        crowns,
        youngFrom: fixture.length,
        youngTo: fixture.length,
        readFloorCanopy: createCanopy([...crowns, ...handCrowns], source.half),
    };
}

/** A rectangle of the canopy's texels the game handed the engine, counted
 *  from the texture's first texel. */
interface UpdatedRectangle {
    fromColumn: number;
    fromRow: number;
    width: number;
    height: number;
}

/** The rectangles the texture's update ranges name, as the engine reads
 *  them: two half floats a texel, and a range a row, so each run of ranges
 *  over the same columns of the rows that follow is one rectangle. A range
 *  past its row's end fails, as one row's run never crosses it. */
function readUpdatedRectangles(texture: DataTexture) {
    const { width: texels } = texture.image as { width: number };
    const rectangles: UpdatedRectangle[] = [];
    for (const { start, count } of texture.updateRanges) {
        expect(start % 2).toBe(0);
        expect(count % 2).toBe(0);
        const fromColumn = (start / 2) % texels;
        const row = Math.floor(start / 2 / texels);
        const width = count / 2;
        expect(fromColumn + width).toBeLessThanOrEqual(texels);
        const last = rectangles.at(-1);
        if (
            last &&
            last.fromColumn === fromColumn &&
            last.width === width &&
            last.fromRow + last.height === row
        )
            last.height++;
        else rectangles.push({ fromColumn, fromRow: row, width, height: 1 });
    }
    return rectangles;
}

/** The crowns the canopy hands the lake's mirror, which its options carry
 *  beside the engine's own until its crown mirror reads these settings. */
const readCrowns = (
    options: CanopyOptions,
): readonly { center: readonly [number, number] }[] =>
    "crowns" in options && Array.isArray(options.crowns) ? options.crowns : [];

/** The texture's half floats, copied. */
const copyTexels = (texture: DataTexture) =>
    Uint16Array.from((texture.image as { data: Uint16Array }).data);

/** What three's renderer does to `texture` at the upload its `needsUpdate`
 *  asks for: it clears the update ranges, then calls `onUpdate`. */
function uploadTexture(texture: DataTexture) {
    texture.clearUpdateRanges();
    texture.onUpdate?.(texture);
}

it(
    "takes a felled crown out of the texels over it alone, as a planting without the tree writes them, hands the engine those texels alone as a range a row, and puts it back bit for bit when it stands again",
    async () => {
        const { options, write, setFelled, bake } = await loadCanopy("valley");
        const texture = options.texture;
        const { width } = texture.image as { width: number };
        //  A dense stand, so the felled crown's drip line meets others'.
        const source = createCrownCanopySource({
            half: 1200,
            count: 3000,
            at: [310.3, -220.7],
            reach: 150,
        });
        const felled = source.fixture.findIndex(
            ({ x, z, radius }) =>
                radius > 4 &&
                Math.hypot(x - 310.3, z + 220.7) < 100 &&
                source.fixture.some(
                    (other) =>
                        other.x !== x &&
                        Math.hypot(other.x - x, other.z - z) < radius,
                ),
        );
        const tree = source.fixture[felled];
        write(source);
        uploadTexture(texture);
        const standing = copyTexels(texture);
        const standingCrowns = readCrowns(options).length;
        const standingVersion = texture.version;
        expect(texture.updateRanges).toHaveLength(0);

        setFelled([{ x: tree.x, z: tree.z }]);
        //  The mirrored crown at once, and its texels in a later frame's
        //  bake.
        expect(readCrowns(options)).toHaveLength(standingCrowns - 1);
        expect(hashTexels(texture)).toBe(hashHalfFloats(standing));
        expect(texture.updateRanges).toHaveLength(0);
        bake(Infinity);
        const cut = copyTexels(texture);
        expect(readCrowns(options)).toHaveLength(standingCrowns - 1);
        expect(
            readCrowns(options).some(
                ({ center }) => center[0] === tree.x && center[1] === tree.z,
            ),
        ).toBe(false);

        //  One rectangle, of the texels the crown's drip line reaches, a
        //  range a row, for the engine to copy to the GPU and the sea to
        //  bake again.
        const rectangles = readUpdatedRectangles(texture);
        expect(rectangles).toHaveLength(1);
        const [rectangle] = rectangles;
        expect(texture.updateRanges).toHaveLength(rectangle.height);
        //  With `needsUpdate`, so the renderer uploads those ranges alone.
        expect(texture.version).toBe(standingVersion + 1);
        const metresPerTexel = 2;
        const drip = tree.radius * 1.3;
        const toTexel = (metres: number) =>
            Math.floor((metres + 1200) / metresPerTexel);
        expect(rectangle.fromColumn).toBeLessThanOrEqual(
            toTexel(tree.x - drip),
        );
        expect(rectangle.fromRow).toBeLessThanOrEqual(toTexel(tree.z - drip));
        expect(rectangle.fromColumn + rectangle.width).toBeGreaterThan(
            toTexel(tree.x + drip),
        );
        expect(rectangle.fromRow + rectangle.height).toBeGreaterThan(
            toTexel(tree.z + drip),
        );
        expect(rectangle.width).toBeLessThan(drip + 4);

        //  Every texel past the ranges stands as it stood, bit for bit, and
        //  the ones in them hold less cover than they did.
        let changedOutside = 0;
        let coverBefore = 0;
        let coverAfter = 0;
        for (let row = 0; row < width; row++)
            for (let column = 0; column < width; column++) {
                const isUpdated =
                    column >= rectangle.fromColumn &&
                    column < rectangle.fromColumn + rectangle.width &&
                    row >= rectangle.fromRow &&
                    row < rectangle.fromRow + rectangle.height;
                const at = (row * width + column) * 2;
                if (isUpdated) {
                    coverBefore += DataUtils.fromHalfFloat(standing[at]);
                    coverAfter += DataUtils.fromHalfFloat(cut[at]);
                } else if (
                    cut[at] !== standing[at] ||
                    cut[at + 1] !== standing[at + 1]
                )
                    changedOutside++;
            }
        expect(changedOutside).toBe(0);
        expect(coverAfter).toBeLessThan(coverBefore);

        uploadTexture(texture);

        //  Standing again, the canopy is the planting's to the bit, and the
        //  same texels follow as ranges, with an upload of their own.
        setFelled([]);
        bake(Infinity);
        expect(hashTexels(texture)).toBe(hashHalfFloats(standing));
        expect(readCrowns(options)).toHaveLength(standingCrowns);
        expect(readUpdatedRectangles(texture)).toEqual([rectangle]);
        expect(texture.version).toBe(standingVersion + 2);

        //  Felled, the canopy is a planting's without the tree, to the bit,
        //  and the stand-again's ranges, not yet uploaded, give way to the
        //  whole upload, which carries them.
        const cutHash = hashHalfFloats(cut);
        write(leaveOut(source, [felled]));
        expect(hashTexels(texture)).toBe(cutHash);
        expect(texture.updateRanges).toHaveLength(0);
    },
    loadTimeout,
);

it(
    "adds no range for a fell before a whole write's upload, which carries the felled texels, and ranges again once it uploads",
    async () => {
        const { options, write, setFelled, bake } = await loadCanopy("valley");
        const texture = options.texture;
        const source = createCrownCanopySource({
            half: 1200,
            count: 400,
            at: [310.3, -220.7],
            reach: 150,
        });
        const felled = source.fixture.findIndex(({ radius }) => radius > 3);
        const tree = source.fixture[felled];
        write(source);
        const written = texture.version;

        //  A range now would upload alone and leave the rest of the whole
        //  write off the GPU. A new version tells the texture's readers of
        //  the felled texels.
        setFelled([{ x: tree.x, z: tree.z }]);
        expect(texture.updateRanges).toHaveLength(0);
        expect(texture.version).toBe(written + 1);
        const cut = copyTexels(texture);

        uploadTexture(texture);
        const uploaded = texture.version;
        setFelled([]);
        bake(Infinity);
        expect(readUpdatedRectangles(texture)).toHaveLength(1);
        expect(texture.version).toBe(uploaded + 1);

        //  The texels the whole upload carried are a planting's without the
        //  tree.
        write(leaveOut(source, [felled]));
        expect(hashTexels(texture)).toBe(hashHalfFloats(cut));
    },
    loadTimeout,
);

it(
    "writes a planting whose tree fell before it, as a save loaded with a spent tree, as a planting without the tree",
    async () => {
        const source = createCrownCanopySource({
            half: 300,
            count: 800,
            at: [-60.2, 41.9],
            reach: 60,
        });
        const felled = source.fixture.findIndex(({ radius }) => radius > 3);
        const tree = source.fixture[felled];
        const without = await loadCanopy();
        without.write(leaveOut(source, [felled]));
        const expected = hashTexels(without.options.texture);

        const loaded = await loadCanopy();
        const texture = loaded.options.texture;
        loaded.setFelled([{ x: tree.x, z: tree.z }]);
        loaded.write(source);

        //  The whole texture uploads, so no range follows it.
        expect(texture.updateRanges).toHaveLength(0);
        expect(texture.version).toBeGreaterThan(0);
        expect(hashTexels(texture)).toBe(expected);
    },
    loadTimeout,
);

it(
    "leaves the young spruces on a home's land out of the canopy, as a planting without them",
    async () => {
        const source = createCrownCanopySource({
            half: 300,
            count: 800,
            at: [-60.2, 41.9],
            reach: 60,
        });
        const count = source.fixture.length;
        const cleared = source.fixture.findIndex(({ radius }) => radius > 3);
        const tree = source.fixture[cleared];
        const without = await loadCanopy();
        without.write({
            ...leaveOut(source, [cleared]),
            youngFrom: 0,
            youngTo: count - 1,
        });
        const expected = hashTexels(without.options.texture);

        const loaded = await loadCanopy();
        const slot = await import("../../src/forest/forestCanopy");
        loaded.write({ ...source, youngFrom: 0, youngTo: count });
        slot.setCanopyClearings([{ x: tree.x, z: tree.z, radius: 0.01 }]);
        expect(hashTexels(loaded.options.texture)).toBe(expected);
    },
    loadTimeout,
);

it.each([
    ["a land over several young crowns", 12],
    ["a land over many cells of them", 40],
])(
    "writes the texels of a home's cleared young crowns two crowns a bake after the whole write's upload, ending as a planting without them: %s",
    async (_name, radius) => {
        const source = createCrownCanopySource({
            half: 300,
            count: 800,
            at: [-60.2, 41.9],
            reach: 60,
        });
        const count = source.fixture.length;
        const young = { ...source, youngFrom: 0, youngTo: count };
        const land = { x: -60.2, z: 41.9, radius };
        const cleared = source.fixture.flatMap(({ x, z }, index) =>
            Math.hypot(x - land.x, z - land.z) <= land.radius ? [index] : [],
        );
        expect(cleared.length).toBeGreaterThan(4);
        const without = await loadCanopy();
        without.write({
            ...leaveOut(source, cleared),
            youngFrom: 0,
            youngTo: count - cleared.length,
        });
        const expected = hashTexels(without.options.texture);

        const loaded = await loadCanopy();
        const slot = await import("../../src/forest/forestCanopy");
        const texture = loaded.options.texture;
        loaded.write(young);
        uploadTexture(texture);
        const standing = hashTexels(texture);
        slot.setCanopyClearings([land]);
        expect(hashTexels(texture)).toBe(standing);
        //  Each bake writes the texels over two crowns at most, a
        //  rectangle each.
        let bakes = 0;
        for (;;) {
            texture.clearUpdateRanges();
            loaded.bake(2);
            const written = readUpdatedRectangles(texture).length;
            if (written === 0) break;
            expect(written).toBeLessThanOrEqual(2);
            bakes++;
        }
        expect(bakes).toBe(Math.ceil(cleared.length / 2));
        expect(hashTexels(texture)).toBe(expected);
    },
    loadTimeout,
);

it.each([
    ["along x", { x: 16, z: -16 }, { x: -4.000000000000002, z: -16 }],
    ["along z", { x: -16, z: 16 }, { x: -16, z: -4.000000000000002 }],
])(
    "leaves out a young crown a land's edge reaches to the last rounding, at its cell's edge: %s",
    async (_name, crown, at) => {
        const { isInClearing } = await import("../../src/gathering/clearing");
        const land = { ...at, radius: 20 };
        expect(isInClearing(crown.x, crown.z, [land])).toBe(true);
        const source = createCrownCanopySource({
            half: 300,
            count: 40,
            at: [150, 150],
            reach: 30,
        });
        const edge = { ...crown, height: 12, radius: 3 };
        const withEdge = { ...source, fixture: [...source.fixture, edge] };
        const count = withEdge.fixture.length;
        const without = await loadCanopy();
        without.write(leaveOut(withEdge, [count - 1]));
        const expected = hashTexels(without.options.texture);

        const loaded = await loadCanopy();
        const slot = await import("../../src/forest/forestCanopy");
        loaded.write({
            ...leaveOut(withEdge, []),
            youngFrom: count - 1,
            youngTo: count,
        });
        slot.setCanopyClearings([land]);
        expect(hashTexels(loaded.options.texture)).toBe(expected);
    },
    loadTimeout,
);

it(
    "files the young crowns when the canopy is written, so a first home's land reads only the crowns near it",
    async () => {
        const source = createCrownCanopySource({
            half: 300,
            count: 800,
            at: [0, 0],
            reach: 250,
        });
        const count = source.fixture.length;
        //  Each read of a tree out of the planting, counted.
        let reads = 0;
        const trees = new Proxy(source.trees, {
            get(target, key, receiver) {
                if (typeof key === "string" && /^\d+$/.test(key)) reads++;
                return Reflect.get(target, key, receiver) as unknown;
            },
        });
        const loaded = await loadCanopy();
        const slot = await import("../../src/forest/forestCanopy");
        loaded.write({ ...source, trees, youngFrom: 0, youngTo: count });
        expect(reads).toBeGreaterThanOrEqual(count);
        reads = 0;
        slot.setCanopyClearings([{ x: 10, z: -20, radius: 12 }]);
        //  A 12 m land meets a few 16 m cells of the 500 m square, where
        //  filing the crowns then would read every one.
        expect(reads).toBeLessThan(count / 5);
    },
    loadTimeout,
);
