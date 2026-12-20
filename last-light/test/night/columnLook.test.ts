// @vitest-environment node
import {
    DoubleSide,
    FrontSide,
    MathUtils,
    Mesh,
    MeshBasicMaterial,
    Raycaster,
    Vector2,
    Vector3,
    type BufferGeometry,
} from "three";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { float, uniform, vec3 } from "three/tsl";
import {
    AttributeNode,
    ConditionalNode,
    ConstNode,
    JoinNode,
    MathNode,
    Node,
    NodeBuilder,
    OperatorNode,
    SplitNode,
    VarNode,
    VaryingNode,
} from "three/webgpu";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
    ColumnPart,
    createColumnGeometry,
    createColumnMaterial,
    createColumnSize,
    createPuffGeometry,
    createPuffMaterial,
    createSkirtGeometry,
    createSkirtMaterial,
    readGroundKey,
    readGroundSample,
    readPuffContactFade,
    puffClearance,
    wallPuffStart,
    type ReadGround,
    climbLight,
    columnGlowCeiling,
    columnGlowRgb,
    laneLight,
    pocketLight,
    seamLight,
} from "../../src/night/columnLook";
import { columnShape } from "../../src/night/columnShape";
import {
    deepNight,
    paintedDawn,
    paintedDusk,
    paintedNight,
} from "../../src/scenes/forestLooks";

const radius = 32;
//  A claim on a slope: the ground falls 15 m across the column toward +x,
//  with a bump to the north.
const slope: ReadGround = (x, z) => -x * (15 / (2 * radius)) + (z > 0 ? 2 : 0);

/** Each vertex of `part`'s triangles in `geometry`, once. */
function readPart(geometry: BufferGeometry, part: number) {
    const group = geometry.groups.find(
        ({ materialIndex }) => materialIndex === part,
    );
    if (!group) throw new Error(`No group ${part}.`);
    const index = geometry.getIndex();
    if (!index) throw new Error("No index.");
    const seen = new Set<number>();
    for (let at = group.start; at < group.start + group.count; at++)
        seen.add(index.getX(at));
    return [...seen];
}

describe("the column's wall and cap", () => {
    const geometry = createColumnGeometry(readGroundSample(slope, radius));
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    const ground = geometry.getAttribute("ground");

    it("stands at the column's reach all round where a character stands, from under the lowest ground at its rim, swelling only over their heads up to its lid", () => {
        const wall = readPart(geometry, ColumnPart.Wall);
        let lowest = Infinity;
        let highest = -Infinity;
        for (const vertex of wall) {
            const y = position.getY(vertex);
            lowest = Math.min(lowest, y);
            highest = Math.max(highest, y);
            if (y > columnShape.lidHeight - 1e-4) continue;
            const across = Math.hypot(
                position.getX(vertex),
                position.getZ(vertex),
            );
            expect(across).toBeGreaterThanOrEqual(radius - 1e-4);
            //  To 6 m over the ground under it, a character's height and
            //  more: never wider, so it hides no one standing beside it.
            if (y <= ground.getX(vertex) + 6)
                expect(across).toBeCloseTo(radius, 4);
        }
        const lowestGround = -15 / 2;
        expect(lowest).toBeLessThanOrEqual(lowestGround - 5);
        expect(lowest).toBeLessThanOrEqual(-columnShape.footDepth);
        expect(highest).toBeGreaterThanOrEqual(columnShape.lidHeight);
    });

    it("closes its top: a ray down from above anywhere over its footprint meets its head from outside, over the lid", () => {
        const mesh = new Mesh(
            geometry,
            new MeshBasicMaterial({ side: FrontSide }),
        );
        const ray = new Raycaster();
        const points: [number, number][] = [];
        for (let x = -radius + 1; x <= radius - 1; x += 2.5)
            for (let z = -radius + 1; z <= radius - 1; z += 2.5)
                if (Math.hypot(x, z) <= radius - 1) points.push([x, z]);
        //  Finer round the top, where its last triangles meet.
        for (let turn = 0; turn < 384; turn++)
            for (const across of [1, 3.5]) {
                const angle = ((turn + 0.5) / 384) * Math.PI * 2;
                points.push([
                    Math.cos(angle) * across,
                    Math.sin(angle) * across,
                ]);
            }
        for (const [x, z] of points) {
            ray.set(new Vector3(x, 500, z), new Vector3(0, -1, 0));
            const [hit] = ray.intersectObject(mesh);
            expect(hit?.point.y).toBeGreaterThanOrEqual(
                columnShape.lidHeight - 1e-3,
            );
        }
    }, 30_000);

    it("leaves no gap round its side: a ray toward its axis meets it at its reach or wider up to the lid, the seam with its head among them, and meets its head over it", () => {
        const mesh = new Mesh(
            geometry,
            new MeshBasicMaterial({ side: DoubleSide }),
        );
        const ray = new Raycaster();
        const { lidHeight, capHeight } = columnShape;
        const heights = [-7, 0, 5, 20, 40, lidHeight - 0.5, lidHeight];
        for (
            let y = lidHeight + 0.25;
            y < lidHeight + capHeight * 0.9;
            y += 0.5
        )
            heights.push(y);
        for (let turn = 0; turn < 64; turn++) {
            const angle = ((turn + 0.37) / 64) * Math.PI * 2;
            const out = new Vector3(Math.cos(angle), 0, Math.sin(angle));
            for (const y of heights) {
                ray.set(
                    out
                        .clone()
                        .multiplyScalar(radius + 60)
                        .setY(y),
                    out.clone().negate(),
                );
                const [hit] = ray.intersectObject(mesh);
                if (!hit) throw new Error(`No wall at ${y} m, ${angle} rad.`);
                //  On the near side of the axis: a ray through a hole that
                //  meets the far wall has not been stopped.
                expect(
                    hit.point.x * out.x + hit.point.z * out.z,
                ).toBeGreaterThan(0);
                if (y <= lidHeight)
                    expect(
                        Math.hypot(hit.point.x, hit.point.z),
                    ).toBeGreaterThanOrEqual(radius - 0.05);
            }
        }
    }, 30_000);

    it("pushes every vertex out of the surface, away from the axis, and over the lid up too, so a billow never thins it", () => {
        const cap = new Set(readPart(geometry, ColumnPart.Cap));
        for (let vertex = 0; vertex < position.count; vertex++) {
            const x = position.getX(vertex);
            const z = position.getZ(vertex);
            const out = x * normal.getX(vertex) + z * normal.getZ(vertex);
            expect(out).toBeGreaterThanOrEqual(-1e-4);
            //  The wall's swell tilts it a little down; the cap faces up.
            expect(normal.getY(vertex)).toBeGreaterThanOrEqual(
                cap.has(vertex) && position.getY(vertex) > columnShape.lidHeight
                    ? -1e-4
                    : -0.45,
            );
            expect(
                Math.hypot(
                    normal.getX(vertex),
                    normal.getY(vertex),
                    normal.getZ(vertex),
                ),
            ).toBeCloseTo(1, 4);
        }
    });

    it("carries the ground's height under its rim at each vertex's angle", () => {
        const wall = readPart(geometry, ColumnPart.Wall);
        for (const vertex of wall) {
            const angle = Math.atan2(
                position.getZ(vertex),
                position.getX(vertex),
            );
            expect(ground.getX(vertex)).toBeCloseTo(
                slope(Math.cos(angle) * radius, Math.sin(angle) * radius),
                3,
            );
        }
    });
});

describe("the wall's glow", () => {
    //  Rec. 709 luminance, as the bloom's threshold reads a pixel.
    const [r, g, b] = columnGlowRgb;
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;

    it("stays at the night's lowest bloom threshold where its lights meet, so Low shows the cue as High does", () => {
        //  The looks a night's column stands under, from dusk to dawn.
        const thresholds = [paintedDusk, paintedNight, deepNight, paintedDawn]
            .map(({ bloom }) =>
                bloom ? (bloom.threshold ?? Infinity) : Infinity,
            )
            .filter(Number.isFinite);
        expect(thresholds.length).toBeGreaterThan(0);
        expect(luminance * columnGlowCeiling).toBeLessThanOrEqual(
            Math.min(...thresholds) + 1e-9,
        );
        //  A lane's foot, with a pocket and the seam, sums past it.
        expect(laneLight + pocketLight + seamLight).toBeGreaterThan(
            columnGlowCeiling,
        );
    });

    it("keeps the climb's own glow under its ceiling, so the rise's light is never flattened", () => {
        expect(climbLight + pocketLight + seamLight).toBeLessThan(
            columnGlowCeiling,
        );
    });
});

describe("the column's materials", () => {
    it("draw the wall and the cap opaque, writing their depth, with no alpha, mask or dither", () => {
        for (const part of [ColumnPart.Wall, ColumnPart.Cap]) {
            const material = createColumnMaterial(
                part,
                createColumnSize(radius),
                uniform(0),
            );
            expect(material.transparent).toBe(false);
            expect(material.depthWrite).toBe(true);
            expect(material.alphaTest).toBe(0);
            expect(material.opacity).toBe(1);
            expect(material.opacityNode).toBeNull();
            expect(material.maskNode).toBeNull();
            expect(material.alphaToCoverage).toBe(false);
            material.dispose();
        }
    });

    it("draw the wall from both sides and the cap from outside alone, so one inside still sees the sky", () => {
        const wall = createColumnMaterial(
            ColumnPart.Wall,
            createColumnSize(radius),
            uniform(0),
        );
        const cap = createColumnMaterial(
            ColumnPart.Cap,
            createColumnSize(radius),
            uniform(0),
        );
        expect(wall.side).toBe(DoubleSide);
        expect(cap.side).toBe(FrontSide);
        wall.dispose();
        cap.dispose();
    });
});

describe("the column's skirt of mist", () => {
    const geometry = createSkirtGeometry(readGroundSample(slope, radius));
    const position = geometry.getAttribute("position");
    const reach = geometry.getAttribute("reach");

    it("lies under a crouching character's 0.8 m over the ground, out to its reach past the wall", () => {
        let farthest = 0;
        for (let vertex = 0; vertex < position.count; vertex++) {
            const x = position.getX(vertex);
            const z = position.getZ(vertex);
            const over = position.getY(vertex) - slope(x, z);
            expect(over).toBeGreaterThan(0);
            expect(over).toBeLessThanOrEqual(columnShape.skirtTop + 1e-4);
            farthest = Math.max(farthest, Math.hypot(x, z));
            expect(reach.getX(vertex)).toBeGreaterThanOrEqual(0);
            expect(reach.getX(vertex)).toBeLessThanOrEqual(1 + 1e-4);
        }
        expect(columnShape.skirtTop).toBeLessThan(0.8);
        expect(farthest).toBeCloseTo(radius + columnShape.skirtReach, 3);
    });

    it("starts at the wall, so none of it stands inside the column, where it would cross the wall seen from inside", () => {
        let nearest = Infinity;
        for (let vertex = 0; vertex < position.count; vertex++)
            nearest = Math.min(
                nearest,
                Math.hypot(position.getX(vertex), position.getZ(vertex)),
            );
        expect(nearest).toBeCloseTo(radius, 3);
    });

    it("draws translucent and writes no depth, so it hides no one behind it", () => {
        const material = createSkirtMaterial(uniform(0));
        expect(material.transparent).toBe(true);
        expect(material.depthWrite).toBe(false);
        material.dispose();
    });
});

/** Evaluates the contact fade's TSL graph on the CPU at constant inputs. */
function evaluateFade(node: Node | null): readonly number[] {
    if (node instanceof ConstNode) {
        const value: unknown = node.value;
        if (typeof value === "number") return [value];
        if (value instanceof Vector2 || value instanceof Vector3)
            return value.toArray();
    }
    if (node instanceof VarNode && node.node instanceof Node)
        return evaluateFade(node.node);
    if (node instanceof JoinNode) return node.nodes.flatMap(evaluateFade);
    if (node instanceof SplitNode) {
        const vector = evaluateFade(node.node);
        return Array.from(
            node.components,
            (axis) => vector["xyzw".indexOf(axis)],
        );
    }
    if (node instanceof ConditionalNode) {
        return evaluateFade(
            evaluateFade(node.condNode)[0] ? node.ifNode : node.elseNode,
        );
    }
    if (node instanceof OperatorNode) {
        const [left] = evaluateFade(node.aNode);
        const [right] = evaluateFade(node.bNode);
        if (node.op === "+") return [left + right];
        if (node.op === "-") return [left - right];
        if (node.op === "*") return [left * right];
        if (node.op === "/") return [left / right];
        if (node.op === ">") return [Number(left > right)];
    }
    if (node instanceof MathNode) {
        const first = evaluateFade(node.aNode);
        const second = node.bNode && evaluateFade(node.bNode)[0];
        const third = node.cNode && evaluateFade(node.cNode)[0];
        if (node.method === "length") return [Math.hypot(...first)];
        if (second !== null) {
            if (node.method === "min") return [Math.min(first[0], second)];
            if (node.method === "max") return [Math.max(first[0], second)];
            if (third !== null) {
                if (node.method === "clamp")
                    return [MathUtils.clamp(first[0], second, third)];
                if (node.method === "mix")
                    return [MathUtils.lerp(first[0], second, third)];
                if (node.method === "smoothstep")
                    return [MathUtils.smoothstep(third, first[0], second)];
            }
        }
    }
    throw new Error(
        `Unsupported node in the puff contact fade: ${node?.type}.`,
    );
}

describe("the column's puffs", () => {
    it.each([
        [33, 0.1875],
        [35.25, 0.75],
    ])(
        "keeps the contact fade continuous across the lid at %s m",
        (across, expected) => {
            const { lidHeight } = columnShape;
            for (const height of [
                lidHeight - 0.001,
                lidHeight,
                lidHeight + 0.001,
            ]) {
                const [fade] = evaluateFade(
                    readPuffContactFade({
                        point: vec3(across, height, 0),
                        radius: float(radius),
                        ground: float(0),
                    }),
                );
                expect(fade, `fade at height ${height} m`).toBeCloseTo(
                    expected,
                    5,
                );
            }
        },
    );

    it("are translucent decoration that writes no depth, so the opaque wall alone hides what stands inside", () => {
        const material = createPuffMaterial(
            createColumnSize(radius),
            uniform(0),
        );
        expect(material.transparent).toBe(true);
        expect(material.depthWrite).toBe(false);
    });

    it("keeps the puff data flat in the cluster, colour and opacity graphs", () => {
        const material = createPuffMaterial(
            createColumnSize(radius),
            uniform(0),
        );
        const normal = material.normalNode;
        if (
            !(normal instanceof SplitNode) ||
            !("getOutputNode" in normal.node) ||
            typeof normal.node.getOutputNode !== "function"
        )
            throw new Error("Expected a shader call for the puff cluster.");
        // The cluster call captures the seed in its body. Expand it as
        // Three would before reading which values reach the fragment.
        class GraphBuilder extends NodeBuilder {}
        const builder = new GraphBuilder();
        const cluster = normal.node.getOutputNode(builder) as Node;
        const readFlatInputs = (fragment: Node | null) => {
            const flatInputs = new Set<Node>();
            const rawPuffInputs = new Set<Node>();
            const visit = (node: Node) => {
                if (
                    node instanceof VaryingNode &&
                    node.interpolationType === "flat"
                ) {
                    flatInputs.add(node);
                    return;
                }
                if (
                    node instanceof AttributeNode &&
                    node.getAttributeName(builder) === "puff"
                )
                    rawPuffInputs.add(node);
                for (const child of node.getChildren()) visit(child);
            };
            if (fragment) visit(fragment);
            expect(rawPuffInputs.size, "interpolated puff inputs").toBe(0);
            return [...flatInputs];
        };
        const colour = readFlatInputs(material.colorNode);
        expect(colour).toHaveLength(1);
        expect(readFlatInputs(material.opacityNode)).toEqual(colour);
        expect(readFlatInputs(cluster)).toEqual(colour);
    });

    it("read the ground only at the wall's own angles, which the ground key reads, so a ground that moves anywhere else stands no stale puffs", () => {
        //  Ground 2 m up everywhere but at the wall's 192 angles round the
        //  rim: a key that reads only those angles sees flat ground.
        const step = (Math.PI * 2) / 192;
        const offGrid: ReadGround = (x, z) => {
            const angle = Math.atan2(z, x);
            const fromGrid = Math.abs(angle / step - Math.round(angle / step));
            return fromGrid < 1e-6 ? 0 : 2;
        };
        expect(readGroundKey(readGroundSample(offGrid, radius))).toBe(
            readGroundKey(readGroundSample(() => 0, radius)),
        );
        const ground = createPuffGeometry(
            readGroundSample(offGrid, radius),
        ).getAttribute("ground");
        for (let vertex = 0; vertex < ground.count; vertex += 4)
            expect(ground.getX(vertex)).toBe(0);
    });

    it("read the ground at the wall's nearest angle round the rim, never the skirt's, across the table's wrap too", () => {
        //  Each of the rim's 192 angles stands at its own height, and the
        //  skirt's rings far apart from it, so a puff that read the wrong
        //  angle or a ring reads a height no rim angle holds.
        const step = (Math.PI * 2) / 192;
        const bearing: ReadGround = (x, z) => {
            const across = Math.hypot(x, z);
            const segment = (Math.round(Math.atan2(z, x) / step) + 192) % 192;
            return Math.abs(across - radius) < 1e-6 ? segment : 1000 + across;
        };
        const geometry = createPuffGeometry(readGroundSample(bearing, radius));
        const puff = geometry.getAttribute("puff");
        const ground = geometry.getAttribute("ground");
        let wrapped = 0;
        for (let vertex = 0; vertex < ground.count; vertex += 4) {
            const turn = puff.getY(vertex);
            const nearest = Math.round((turn - Math.floor(turn)) * 192) % 192;
            if (nearest === 0 && turn - Math.floor(turn) > 0.5) wrapped += 1;
            for (let corner = 0; corner < 4; corner++)
                expect(ground.getX(vertex + corner)).toBe(nearest);
        }
        expect(wrapped).toBeGreaterThan(0);
    });

    it("are laid alike on every build", () => {
        const puff = createPuffGeometry(
            readGroundSample(slope, radius),
        ).getAttribute("puff");
        const again = createPuffGeometry(
            readGroundSample(slope, radius),
        ).getAttribute("puff");
        expect(Array.from(puff.array)).toEqual(Array.from(again.array));
    });

    it("hold every wall puff's corner over three times a character's height above the ground under its rim", () => {
        expect(puffClearance).toBeGreaterThan(6 - 1e-9);
        expect(wallPuffStart.floor - wallPuffStart.halfSize).toBeGreaterThan(
            puffClearance,
        );
    });
});

describe("the column's ground sample", () => {
    it("reads the ground once for the key and all three shapes, a point at each of 192 segments round the wall's rim, which is the skirt's first ring, and the skirt's 10 rings past it", () => {
        let reads = 0;
        const counted: ReadGround = (x, z) => {
            reads += 1;
            return slope(x, z);
        };
        const sample = readGroundSample(counted, radius);
        readGroundKey(sample);
        createColumnGeometry(sample);
        createSkirtGeometry(sample);
        createPuffGeometry(sample);
        expect(reads).toBe(11 * 192);
    });
});

describe("the wall's quads, kept between columns", () => {
    it("join each ring of each column to the next once round, as a deeper column than any before adds rings and a shallower one reuses them", () => {
        const segments = 192;
        for (const depth of [0, 45, 10, 90]) {
            const geometry = createColumnGeometry(
                readGroundSample(() => -depth, radius),
            );
            const index = geometry.getIndex();
            if (!index) throw new Error("No index.");
            const pole = geometry.getAttribute("position").count - 1;
            const rings = pole / segments;
            //  The triangles between each ring and the next: two a segment.
            const bands = new Array<number>(rings - 1).fill(0);
            for (let at = 0; at < index.count; at += 3) {
                const corners = [
                    index.getX(at),
                    index.getX(at + 1),
                    index.getX(at + 2),
                ];
                if (corners.includes(pole)) continue;
                const low = Math.floor(Math.min(...corners) / segments);
                const high = Math.floor(Math.max(...corners) / segments);
                expect(high - low, `triangle ${at / 3}`).toBe(1);
                bands[low] += 1;
            }
            expect(bands).toEqual(
                new Array<number>(rings - 1).fill(segments * 2),
            );
        }
    });
});

describe("the column's bounds", () => {
    it("hold every vertex of its wall and its skirt, read from their rings, and the wall's billow past them", () => {
        const bumpy: ReadGround = (x, z) =>
            Math.sin(x * 0.11) * 4 + Math.cos(z * 0.07) * 6 - x * 0.2;
        const sample = readGroundSample(bumpy, radius + 16.37);
        //  The wall's shader billows it out by up to `capBillow`, so its
        //  bound reaches that past its vertices, and the skirt's only the
        //  millimetre the vertices' rounding takes.
        for (const [geometry, billow] of [
            [createColumnGeometry(sample), columnShape.capBillow],
            [createSkirtGeometry(sample), 0],
        ] as const) {
            const sphere = geometry.boundingSphere;
            if (!sphere) throw new Error("No bound.");
            const position = geometry.getAttribute("position");
            const point = new Vector3();
            let farthest = 0;
            for (let vertex = 0; vertex < position.count; vertex++)
                farthest = Math.max(
                    farthest,
                    point
                        .fromBufferAttribute(position, vertex)
                        .distanceTo(sphere.center),
                );
            expect(sphere.radius - farthest).toBeGreaterThanOrEqual(billow);
            expect(sphere.radius - farthest).toBeLessThan(billow + 0.002);
        }
    });
});

describe("the column's ground key", () => {
    it("is the same for a ground written again unmoved, and differs for any ground the wall or the skirt reads that moved", () => {
        const key = readGroundKey(readGroundSample(slope, radius));
        expect(
            readGroundKey(readGroundSample((x, z) => slope(x, z), radius)),
        ).toBe(key);
        expect(
            readGroundKey(readGroundSample((x, z) => slope(x, z) - 2, radius)),
        ).not.toBe(key);
        //  A cut inside the skirt, between its rim and its edge, and a
        //  notch at one of the wall's 192 vertices round, an odd one.
        const band: ReadGround = (x, z) =>
            slope(x, z) -
            (Math.hypot(x, z) > radius + 3 && Math.hypot(x, z) < radius + 5
                ? 2
                : 0);
        expect(readGroundKey(readGroundSample(band, radius))).not.toBe(key);
        const notch: ReadGround = (x, z) => {
            const angle = Math.atan2(z, x);
            return (
                slope(x, z) -
                (Math.abs(angle - (Math.PI * 2) / 192) < 0.004 ? 1 : 0)
            );
        };
        expect(readGroundKey(readGroundSample(notch, radius))).not.toBe(key);
    });
});

describe("the column's clock", () => {
    it("imports none of TSL's frame clocks, which differ from page to page, so its billows move only by the clock it is given", () => {
        //  An import restriction: a node test draws no shader, and three's
        //  node graph hides a shader function's body. The view test reads
        //  the clock a page gives it.
        const path = fileURLToPath(
            new URL("../../src/night/columnLook.ts", import.meta.url),
        );
        const file = ts.createSourceFile(
            path,
            readFileSync(path, "utf8"),
            ts.ScriptTarget.Latest,
        );
        const imported: string[] = [];
        for (const statement of file.statements) {
            if (
                !ts.isImportDeclaration(statement) ||
                !ts.isStringLiteral(statement.moduleSpecifier) ||
                !statement.moduleSpecifier.text.startsWith("three")
            )
                continue;
            const bindings = statement.importClause?.namedBindings;
            //  A namespace import reaches every name, so none is allowed.
            expect(bindings && ts.isNamespaceImport(bindings)).toBeFalsy();
            if (bindings && ts.isNamedImports(bindings))
                for (const element of bindings.elements)
                    imported.push((element.propertyName ?? element.name).text);
        }
        //  Something was read, so the check cannot pass on a parse that
        //  found no import at all.
        expect(imported.length).toBeGreaterThan(0);
        for (const clock of ["time", "deltaTime", "frameId"])
            expect(imported).not.toContain(clock);
    });
});
