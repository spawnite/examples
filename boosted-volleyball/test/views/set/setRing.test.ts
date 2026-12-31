// @vitest-environment node
import { Vector3, type BufferAttribute, type Mesh } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { SetTier } from "../../../src/ball/set";
import {
    createSetRingMesh,
    isRingDrawn,
    readOutOfReachTier,
    readRingOutlines,
    writeRingBands,
} from "../../../src/views/set/SetRing";
import { setPress } from "../../../src/views/set/setCues";
import { tuningDefaults } from "../../../src/tuning/defaults";

//  Standing bands trace the circular bases under both domes.
const outlines = [
    { reach: 3.65, color: [0.5, 0.9, 0.6, 0.8] },
    { reach: 6.15, color: [1, 0.8, 0.4, 0.18] },
] as const;
const rows = 3;

const made: Mesh[] = [];
afterEach(() => {
    for (const mesh of made.splice(0)) mesh.geometry.dispose();
});

function write() {
    const mesh = createSetRingMesh();
    made.push(mesh);
    const positions = mesh.geometry.getAttribute("position") as BufferAttribute;
    const colors = mesh.geometry.getAttribute("color") as BufferAttribute;
    writeRingBands(positions, colors, outlines);
    return {
        mesh,
        positions,
        colors,
        perBand: positions.count / outlines.length,
    };
}

describe("the set's reach rings", () => {
    it("lays each band's middle on the sand at its radius from the dome axis", () => {
        const { positions, perBand } = write();
        for (const [band, { reach }] of outlines.entries())
            for (let point = 1; point < perBand; point += rows) {
                const index = band * perBand + point;
                expect(positions.getY(index)).toBe(0);
                expect(
                    Math.hypot(positions.getX(index), positions.getZ(index)),
                ).toBeCloseTo(reach, 4);
            }
    });

    it("colours each band by its outline and fades its edges", () => {
        const { colors, perBand } = write();
        for (const [band, { color }] of outlines.entries())
            for (let point = 0; point < perBand; point++) {
                const index = band * perBand + point;
                expect(colors.getX(index)).toBeCloseTo(color[0], 6);
                expect(colors.getY(index)).toBeCloseTo(color[1], 6);
                expect(colors.getZ(index)).toBeCloseTo(color[2], 6);
                expect(colors.getW(index)).toBeCloseTo(
                    point % rows === 1 ? color[3] : 0,
                    6,
                );
            }
    });

    it("closes each band in triangles that face up and stay in it", () => {
        const { mesh, positions, perBand } = write();
        const index = mesh.geometry.getIndex();
        if (!index) throw new Error("No index.");
        const used = new Set<number>();
        const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
        for (let at = 0; at < index.count; at += 3) {
            const corners = [
                index.getX(at),
                index.getX(at + 1),
                index.getX(at + 2),
            ];
            const bands = new Set(
                corners.map((one) => Math.floor(one / perBand)),
            );
            expect(bands.size).toBe(1);
            for (const one of corners) used.add(one);
            a.fromBufferAttribute(positions, corners[0] ?? 0);
            b.fromBufferAttribute(positions, corners[1] ?? 0);
            c.fromBufferAttribute(positions, corners[2] ?? 0);
            const normal = b.sub(a).cross(c.sub(a));
            expect(normal.y).toBeGreaterThan(0);
        }
        expect(used.size).toBe(positions.count);
        //  Closed with no hole: each edge inside a band is two triangles',
        //  and only its inner and outer rims are one's, round the wrap
        //  from its last step to its first too.
        const edges = new Map<string, number>();
        for (let at = 0; at < index.count; at += 3)
            for (const [from, to] of [
                [0, 1],
                [1, 2],
                [2, 0],
            ] as const) {
                const one = index.getX(at + from);
                const two = index.getX(at + to);
                const key = `${Math.min(one, two)} ${Math.max(one, two)}`;
                edges.set(key, (edges.get(key) ?? 0) + 1);
            }
        for (const [key, count] of edges) {
            const [one = 0, two = 0] = key.split(" ").map(Number);
            const isRim =
                one % rows === two % rows &&
                (one % rows === 0 || one % rows === rows - 1);
            expect(count, key).toBe(isRim ? 1 : 2);
        }
        //  Each step round each band, closing back on its first, is two
        //  triangles a gap between rows.
        expect(index.count).toBe(
            outlines.length * (perBand / rows) * (rows - 1) * 2 * 3,
        );
    });
});

describe("the set's reach rings through a press", () => {
    const reaches = { clean: 3.65, full: 6.15 };
    const opacities = (outlines: ReturnType<typeof readRingOutlines>) =>
        outlines.map(({ color }) => color[3]);

    it("brightens the tier a press would make, and dims the other", () => {
        const outlines = readRingOutlines(reaches, SetTier.Loose, null);
        const [clean = 0, loose = 0] = opacities(outlines);
        expect(loose).toBeGreaterThan(clean);
        expect(outlines.map(({ reach }) => reach)).toEqual([3.65, 6.15]);
    });

    it("draws the pressed band in toward the ball's shadow by the pulse's share, bright, and the other band as it was", () => {
        for (const pulse of [1, 0.5]) {
            const outlines = readRingOutlines(reaches, null, {
                tier: SetTier.Clean,
                pulse,
            });
            const [clean, loose] = outlines;
            expect(clean?.reach).toBeCloseTo(3.65 - setPress.pullIn * pulse);
            expect(loose?.reach).toBe(6.15);
            const [bright = 0, dim = 0] = opacities(outlines);
            expect(bright).toBeGreaterThan(dim);
        }
    });

    it("draws the bands as they stand once the pulse has ended", () => {
        expect(
            readRingOutlines(reaches, null, { tier: SetTier.Clean, pulse: 0 }),
        ).toEqual(readRingOutlines(reaches, null, null));
    });
});

describe("the reach rings around a press out of reach", () => {
    const tuning = tuningDefaults;
    const edge = tuning.ballRadius + tuning.setReach;
    const top = tuning.ballRadius + tuning.setReach * tuning.setHeightFactor;
    it.each([
        [1, 0, undefined],
        [edge, 0, undefined],
        [edge + 0.01, 0, null],
        [edge + tuning.setRingNear, 0, null],
        [edge + tuning.setRingNear + 0.01, 0, undefined],
        [0, top + 0.005, null],
        [0, -0.1, undefined],
    ])(
        "checks the near band at %f across and %f above the roof",
        (across, height, tier) => {
            expect(
                readOutOfReachTier(across, height, tuning, tuning.ballRadius),
            ).toBe(tier);
        },
    );
});

describe("when the set's reach rings draw", () => {
    const pulse = { tier: SetTier.Clean, pulse: 0.5 };
    it.each([
        //  A player's press draws the press look's one edge alone, so one
        //  press teaches one distance.
        [
            "a press's pulse, the standing bands off",
            undefined,
            pulse,
            false,
            false,
        ],
        [
            "a press's pulse in reach, the standing bands off",
            SetTier.Clean,
            pulse,
            false,
            false,
        ],
        [
            "a press's pulse with no tier, the bands on",
            undefined,
            pulse,
            true,
            true,
        ],
        [
            "a set in reach, the standing bands off",
            SetTier.Clean,
            null,
            false,
            false,
        ],
        [
            "a set in reach, the standing bands on",
            SetTier.Loose,
            null,
            true,
            true,
        ],
        ["only the reach in the way, the bands on", null, null, true, true],
        ["only the reach in the way, the bands off", null, null, false, false],
        ["nothing in reach, the bands on", undefined, null, true, false],
    ] as const)("%s", (_, tier, press, isStandingShown, drawn) => {
        expect(isRingDrawn(tier, press, isStandingShown)).toBe(drawn);
    });
});
