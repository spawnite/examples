// @vitest-environment node
import { expect, it } from "vitest";
import {
    createDetailField,
    createRootField,
    createRootLevels,
    groundLooks,
    groundLightSlots,
    pickGroundLights,
} from "../../src/night/groundLook";

const size = 256;

/** The field's root strength and its path along the roots at a texel. */
function readTexel(field: Uint8Array, x: number, y: number) {
    const at = (y * size + x) * 4;
    return { root: field[at] / 255, path: field[at + 1] / 255 };
}

it("draws the same roots for the same seed, so every page grows the same ground", () => {
    const look = groundLooks.roots;
    expect(createRootField(size, look.field)).toEqual(
        createRootField(size, look.field),
    );
});

it("runs its roots out from a bright foot at the lantern and stops them short of the rim", () => {
    const field = createRootField(size, groundLooks.roots.field);
    const centre = readTexel(field, size / 2, size / 2);
    expect(centre.root).toBeGreaterThan(0.9);
    let covered = 0;
    for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
            const { root, path } = readTexel(field, x, y);
            const radius = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2);
            //  Nothing past the disc's rim, where the wall stands.
            if (radius > size / 2) expect(root).toBe(0);
            if (root < 0.5) continue;
            covered++;
            //  A root's path from the lantern is never shorter than the
            //  straight line to it, so a pulse along the roots travels out.
            expect(path + 2 / 255).toBeGreaterThanOrEqual(
                Math.min(radius / (size / 2), 1) * 0.95,
            );
        }
    //  Roots, not a fill: a few percent of the disc.
    const disc = (Math.PI * size * size) / 4;
    expect(covered / disc).toBeGreaterThan(0.01);
    expect(covered / disc).toBeLessThan(0.2);
});

it.each([
    ["at the field's own size", 0],
    ["a level down, where a far root is read", 1],
    ["two levels down", 2],
])(
    "keeps a root whole along its line between the texels %s, with no beads where its steps meet",
    (_, down) => {
        //  One straight root out along x, so its line runs between two rows
        //  of texels, the worst place for a line thinner than two texels.
        const fine = 1024;
        const field = createRootField(fine, {
            ...groundLooks.roots.field,
            mains: 1,
            spread: 0,
            forks: 0,
            wander: 0,
        });
        const { data, width } = createRootLevels(field, fine)[down];
        const half = width / 2;
        /** The level's red read between texels, as the material's filter
         *  reads it, at a point of the disc. */
        const sample = (x: number, y: number) => {
            const column = (x + 1) * half - 0.5;
            const row = (y + 1) * half - 0.5;
            const left = Math.floor(column);
            const top = Math.floor(row);
            const across = column - left;
            const downward = row - top;
            const read = (c: number, r: number) =>
                data[(r * width + c) * 4] / 255;
            return (
                (read(left, top) * (1 - across) +
                    read(left + 1, top) * across) *
                    (1 - downward) +
                (read(left, top + 1) * (1 - across) +
                    read(left + 1, top + 1) * across) *
                    downward
            );
        };
        const texel = 1 / half;
        //  Every quarter texel from near the foot to short of the fade, on
        //  the line and half a texel off it either side, the root is whole:
        //  its edge, at a red of a half, lies outside all three.
        for (let x = 0.1; x < 0.8; x += texel / 4)
            for (const y of [0, texel / 2, -texel / 2])
                expect(sample(x, y), `${x}, ${y}`).toBeGreaterThan(0.5);
    },
);

it("reaches past three quarters of the way to the rim on every side", () => {
    const field = createRootField(size, groundLooks.roots.field);
    const sides = 8;
    for (let side = 0; side < sides; side++) {
        const from = (side / sides) * Math.PI * 2;
        let reach = 0;
        for (let y = 0; y < size; y++)
            for (let x = 0; x < size; x++) {
                const dx = x + 0.5 - size / 2;
                const dy = y + 0.5 - size / 2;
                let angle = Math.atan2(dy, dx) - from;
                angle = ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
                if (angle > (Math.PI * 2) / sides) continue;
                if (readTexel(field, x, y).root < 0.5) continue;
                reach = Math.max(reach, Math.hypot(dx, dy) / (size / 2));
            }
        expect(reach).toBeGreaterThan(0.75);
    }
});

/** The detail's texels a side as the ground draws it, and its seed. */
const detailSize = 512;
const detailSeed = groundLooks.roots.field.seed;

it.each([
    ["the slope across", 0],
    ["the slope along", 1],
    ["the height", 2],
    ["the marks", 3],
])(
    "tiles its detail's %s seamlessly both ways, so the ground shows no seam every few metres",
    (_, channel) => {
        const detail = createDetailField(detailSize, detailSeed);
        const last = detailSize - 1;
        const read = (x: number, y: number) =>
            detail[(y * detailSize + x) * 4 + channel];
        //  The mean step across the seam against the mean step between
        //  neighbours inside the tile: a stripe or a cut mark at the edge
        //  raises the first.
        let seam = 0;
        let inner = 0;
        for (let at = 0; at < detailSize; at++) {
            seam +=
                Math.abs(read(last, at) - read(0, at)) +
                Math.abs(read(at, last) - read(at, 0));
            for (let step = 0; step < last; step++)
                inner +=
                    Math.abs(read(step, at) - read(step + 1, at)) +
                    Math.abs(read(at, step) - read(at, step + 1));
        }
        seam /= detailSize * 2;
        inner /= detailSize * last * 2;
        expect(seam).toBeLessThan(inner * 1.5 + 0.5);
    },
);

it("keeps the soil's relief in metres whatever the detail's texel count", () => {
    //  The slope's spread at each size, over the same share of the tile.
    const spread = (texels: number) => {
        const detail = createDetailField(texels, detailSeed);
        let sum = 0;
        for (let at = 0; at < texels * texels; at++)
            sum += (detail[at * 4] / 255 - 0.5) ** 2;
        return Math.sqrt(sum / (texels * texels));
    };
    expect(spread(512) / spread(256)).toBeGreaterThan(0.85);
    expect(spread(512) / spread(256)).toBeLessThan(1.15);
});

/** The detail's marks at each texel, -1 to 1 about none. */
function readMarks(detail: Uint8Array) {
    const marks = new Float32Array(detail.length / 4);
    for (let at = 0; at < marks.length; at++)
        marks[at] = detail[at * 4 + 3] / 127.5 - 1;
    return marks;
}

/** A texel the eye reads as a mark: a needle, a speck of grit or a chip. */
const markLine = 0.3;

it("bakes the same detail for the same seed, so every page draws the same marks", () => {
    expect(createDetailField(64, 7)).toEqual(createDetailField(64, 7));
});

it("paints light and dark marks into the detail's fourth channel that average out to none, so a far level of the ground keeps the soil's colour", () => {
    const marks = readMarks(createDetailField(detailSize, detailSeed));
    let sum = 0;
    let light = 0;
    let dark = 0;
    for (const mark of marks) {
        sum += mark;
        if (mark > markLine) light++;
        if (mark < -markLine) dark++;
    }
    expect(Math.abs(sum / marks.length)).toBeLessThan(0.02);
    expect(light / marks.length).toBeGreaterThan(0.01);
    expect(dark / marks.length).toBeGreaterThan(0.01);
    //  Bare earth carries the ground: marks are accents, not a carpet.
    expect((light + dark) / marks.length).toBeLessThan(0.2);
});

it("gathers its marks in groups with bare earth between, rather than an even grit", () => {
    const marks = readMarks(createDetailField(detailSize, detailSeed));
    //  Blocks of 32 texels, about 19 cm of the 3 m tile: a boot's span.
    const block = 32;
    const blocks = detailSize / block;
    let bare = 0;
    let dense = 0;
    for (let by = 0; by < blocks; by++)
        for (let bx = 0; bx < blocks; bx++) {
            let marked = 0;
            for (let y = 0; y < block; y++)
                for (let x = 0; x < block; x++)
                    if (
                        Math.abs(
                            marks[
                                (by * block + y) * detailSize + bx * block + x
                            ],
                        ) > markLine
                    )
                        marked++;
            const share = marked / (block * block);
            if (share < 0.01) bare++;
            if (share > 0.1) dense++;
        }
    expect(bare / (blocks * blocks)).toBeGreaterThan(0.25);
    expect(dense / (blocks * blocks)).toBeGreaterThan(0.05);
});

it("falls from every lit lantern that reaches its own ground, rung or not, and from none that is dark or out of reach", () => {
    const ground = { x: 0, z: 0, radius: 40 };
    const lantern = (x: number, z = 0, isLit = true) => ({
        x,
        z,
        radius: 20,
        isLit,
    });
    expect(pickGroundLights([], ground)).toEqual([]);
    //  A lit neighbour whose bell has not rung still lights the ground its
    //  light reaches; a dark one, its sweep still drawing back, lights none.
    const own = lantern(0);
    const neighbour = lantern(50);
    const dark = lantern(-50, 0, false);
    const far = lantern(200);
    expect(pickGroundLights([far, dark, neighbour, own], ground)).toEqual([
        own,
        neighbour,
    ]);
    //  Homes far apart never displace each other's light, however many
    //  ring: a ground holds only the lights that reach it.
    const distant = Array.from({ length: groundLightSlots + 3 }, (_, index) =>
        lantern(300 + index * 65, 300),
    );
    expect(pickGroundLights([...distant, own], ground)).toEqual([own]);
    //  Two grounds over one spot both hold every light that reaches it.
    const other = { x: 60, z: 0, radius: 40 };
    const between = lantern(30);
    expect(pickGroundLights([between], ground)).toEqual([between]);
    expect(pickGroundLights([between], other)).toEqual([between]);
    //  Past the slots the lights deepest into the ground stay, whatever
    //  the order they came in.
    const many = Array.from({ length: groundLightSlots + 3 }, (_, index) =>
        lantern(index * 5),
    );
    const kept = pickGroundLights([...many].reverse(), ground);
    expect(kept.map((light) => light.x)).toEqual(
        many.slice(0, groundLightSlots).map((light) => light.x),
    );
});
