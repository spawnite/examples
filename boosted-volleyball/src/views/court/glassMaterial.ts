import { DoubleSide } from "three";
import {
    abs,
    attribute,
    cameraPosition,
    dFdx,
    dFdy,
    clamp,
    dot,
    float,
    Fn,
    frontFacing,
    fwidth,
    If,
    length,
    max,
    min,
    mix,
    mod,
    normalize,
    normalView,
    positionViewDirection,
    positionWorld,
    pow,
    select,
    smoothstep,
    step,
    vec2,
    vec3,
    vec4,
} from "three/tsl";
import { MeshBasicNodeMaterial, type Node } from "three/webgpu";
import type { ArenaNumbers } from "../../arena/dimensions";
import {
    readGlassCue,
    readWallPattern,
    readLowRows,
    readInsideGlass,
    readInsideLines,
    readEdgeStroke,
    readInsideStroke,
    readOutsideGlass,
    type GlassMath,
} from "./glassFloor";
import { createGlassChart, latticeCell } from "./glassChart";
import {
    readCurveRadius,
    readFlatWallTop,
    readKeptCuts,
    readTopEdgeLines,
} from "../../arena/surface";
import {
    ballAt,
    cageFrame,
    carAt,
    endTint,
    endTintTeam,
    latticeStrength,
} from "./courtTuning";
import { readBoardRunShape } from "./boardRun";
import { tone, fadeOut, readHalfColor, measureLattice } from "./courtMaterials";
import {
    measureBoardRunNode,
    measureFromJointNode,
    band,
} from "./boardMaterial";

/** The veil's colour, mixed into each panel's tint by its share, so the
 *  floor reads at night as a faint surface rather than a dark one. */
const glassVeilHex = "#c8d6ec";
const glassVeilShare = 0.5;
/** The lattice's lines on a face the eye stands outside of. */
const outsideLineHex = "#1c2230";

/** What the glass draws beyond its lattice. */
export interface GlassOptions {
    /** A trial: the cage's frame as thin lit lines, compiled in only when
     *  set, so the glass is the same program as without it when off. */
    frame: boolean;
    /** The hole the player's chase cuts round its car and the ball, 1 at
     *  its middle, which clears the glass the eye stands outside of. None
     *  where left out. */
    hole?: Node<"float">;
}

/** The cage's lit frame line: metres wide, metres between two joints up
 *  the side walls, its colour and its glow, which keeps the line at full
 *  strength past the look's bloom threshold once the glass blends it. */
const frameWidth = 0.06;
const frameSpacing = 8;
const frameColor = "#fff1d8";
const frameGlow = 2.1;

/** 1 on the cage's frame line, 0 off it: a line along the top of the
 *  flat walls, where the uprights end, and joints up the side walls and
 *  the corners every `frameSpacing` metres, which the board's own joints
 *  meet. Round each end only the top line, so nothing frames a low ball
 *  at the far end. Thinner than a pixel, a line fades by its share. */
function drawCageFrame(
    numbers: ArenaNumbers,
    normal: Node<"vec3">,
    isSlanted: Node<"bool">,
) {
    const top = measureFlatWallTopNode(numbers, normal);
    const y = positionWorld.y;
    const thin = (pixel: Node<"float">) =>
        clamp(float(frameWidth).div(max(pixel, 1e-4)), 0.3, 1);
    //  Filtered on the distance to the local top, which slopes across a
    //  top edge, so the line keeps its softness as it rises.
    const fromTop = y.sub(top);
    const topPixel = fwidth(fromTop);
    const topLine = band(
        fromTop,
        -frameWidth / 2,
        frameWidth / 2,
        max(topPixel, 1e-4),
    ).mul(thin(topPixel));
    const runShape = readBoardRunShape(
        {
            length: numbers.length,
            width: numbers.width,
            cornerCut: numbers.cornerCut,
        },
        readCurveRadius(numbers),
        frameSpacing,
    );
    const run = measureBoardRunNode(positionWorld.x, positionWorld.z, runShape);
    const runPixel = fwidth(run);
    const halfLength = numbers.length / 2;
    const atEnd = smoothstep(
        halfLength - numbers.cornerCut - 1.5,
        halfLength - numbers.cornerCut * 0.3,
        abs(positionWorld.x),
    );
    const joint = fadeOut(
        frameWidth / 2,
        float(frameWidth / 2).add(runPixel),
        measureFromJointNode(run, runShape),
    )
        .mul(thin(runPixel))
        .mul(float(1).sub(atEnd))
        .mul(fadeOut(top.sub(0.1), top, y));
    return select(isSlanted, float(0), max(topLine, joint)).mul(0.75);
}

/** `measureFlatWallTop` on the GPU, the same steps, at the drawn point
 *  with the face's own level normal. */
function measureFlatWallTopNode(numbers: ArenaNumbers, normal: Node<"vec3">) {
    const radius = readCurveRadius(numbers);
    const roof = float(numbers.roofHeight - radius);
    if (!readKeptCuts(numbers).keepsBevel) return roof;
    const { sideLine, endLine } = readTopEdgeLines(numbers);
    const level = normalize(vec3(normal.x, 0, normal.z).add(vec3(1e-5, 0, 0)));
    return min(
        roof,
        min(
            float(sideLine)
                .sub(abs(positionWorld.z))
                .add(abs(level.z).mul(radius)),
            float(endLine)
                .sub(abs(positionWorld.x))
                .add(abs(level.x).mul(radius)),
        ),
    );
}

/** Metres from a lattice line's middle to its edge, before it widens to
 *  stay a pixel. */
const latticeLine = 0.012;
/** Metres up from the rim the strong lowest rows reach, and where the
 *  faint middle of a wall gives way to its top edge. */
const lowRowsHeight = 1.5;
/** Give the first rows above the rail more weight at driving height. */
const lowRowsShare = 1.3;
/** The roof cable and the four corner joints, as a share of
 *  the lattice's lines, and metres from its middle to its edge. */
const seamShare = 0.24;
const seamLine = latticeLine;

/** The seam `at` metres up the chart, where the walls' bends end and the
 *  roof starts: the share of the pixel it covers, drawn on the bends' side
 *  alone, since the roof's own chart runs on from there. It goes round the
 *  whole court, so it ends nowhere in the sky. */
function drawSeam(up: Node<"float">, at: number) {
    const pixel = max(length(vec2(dFdx(up), dFdy(up))), 1e-4);
    return readEdgeStroke(nodeMath, {
        gap: float(at).sub(up),
        pixel,
        line: seamLine,
    });
}

/** The lattice on a face the eye stands outside of: a third of the
 *  inside's cell, so the wall's run still meets itself after whole cells,
 *  with a fine line, as a cage seen from right by it shows many small
 *  cells rather than a few that cross the frame. */
const outsideLattice = { cell: latticeCell / 3, line: 0.008 } as const;

/** The glass's rule on the shader's nodes. */
const nodeMath: GlassMath<Node<"float">> = {
    of: (value) => float(value),
    max: (a, b) => max(a, b),
    plus: (a, b) => a.add(b),
    times: (a, b) => a.mul(b),
    minus: (a, b) => a.sub(b),
    over: (a, b) => a.div(b),
    oneMinus: (a) => float(1).sub(a),
    saturate: (a) => clamp(a, 0, 1),
    ease: (from, to, at) => smoothstep(from, to, at),
};

/** Where a pixel stands on the lattice at `chart`, its two distances along
 *  the glass: metres to the nearest line, and of the glass it spans across
 *  that line. The span is read off the chart's own gradient, because the
 *  gap folds at a line's middle, so two pixels either side of one would
 *  read no span at all. */
function readLatticeAt(chart: Node<"vec2">, cell: Node<"float">) {
    const { gap, toward } = measureLattice(chart, cell);
    const span = vec2(dot(toward, dFdx(chart)), dot(toward, dFdy(chart)));
    return { gap, span };
}

/** From outside, each dark line has a soft edge and spans at least a
 *  pixel. Hide cells under about ten pixels before their lines crowd into
 *  stripes. `footprint` is the pixel's size on the glass in metres. */
function drawOutsideLattice(
    gap: Node<"float">,
    span: Node<"vec2">,
    footprint: Node<"float">,
) {
    const { cell, line } = outsideLattice;
    const coverage = readInsideStroke(nodeMath, {
        gap,
        pixel: max(length(span), 1e-4),
        line,
    });
    return smoothstep(0, 1, coverage).mul(
        fadeOut(cell / 30, cell / 10, footprint),
    );
}

/** The glass every panel shares: unlit, with no
 *  refraction, a faint tint face on and a stronger one edge on, as glass
 *  shows its thickness at a glancing angle, and a lattice of fine pale
 *  hexagon lines from the base wall's rim, `boardHeight` metres up. The
 *  lattice is strongest in its lowest rows, faint up a wall's middle, so
 *  what stands outside reads through it, quieter still over the roof,
 *  and it shows more round the ball and the player's
 *  car. Each end face's lowest row takes a light tint, so the far end reads
 *  as a surface. Each vertex carries its panel's tint and how see-through
 *  it is face on, so the walls and the roof draw as one mesh. A face the
 *  eye stands outside of draws by the outside rule instead: finer dark
 *  lines over a veil, with a hole round the player's car and the ball. */
// ponytail: game-side glass. The engine has no see-through panel material
// (one draw, tint by angle, no refraction); move this there once it does.
export function createGlassMaterial(
    boardHeight: number,
    numbers: ArenaNumbers,
    { frame: isFrameEnabled, hole = float(0) }: GlassOptions = { frame: false },
) {
    const tint = attribute("glassTint", "vec4") as unknown as Node<"vec4">;
    const facing = abs(dot(normalView, positionViewDirection));
    const glancing = pow(float(1).sub(facing), 3);
    //  The lit sand lights the glass from below: a warm sheen at the
    //  foot of each panel that fades out a few metres up, which shows the
    //  walls are there without hiding what stands behind them.
    const sheen = fadeOut(0, 7, positionWorld.y);
    const normal = attribute("normal", "vec3") as unknown as Node<"vec3">;
    //  A top edge leans between a wall and the roof.
    const isTop = abs(normal.y).greaterThan(0.3);
    //  The lattice is drawn in the glass's own two distances, along the
    //  court's outline and up it, which each corner of the mesh carries,
    //  so its cells keep their shape round a corner and over the bend into
    //  the roof.
    const chart = attribute("glassChart", "vec2") as unknown as Node<"vec2">;
    //  One lattice a fragment: the outside's on a face the eye stands
    //  outside of, the inside's elsewhere, so the glass costs the same
    //  either side.
    //  Every triangle of the glass is wound to face into the court, so its
    //  back is what an eye outside it sees. The normal would be wrong at a
    //  rounded edge's silhouette, where it is blended across the triangle.
    const isOutside = frontFacing.not();
    const cell = select(
        isOutside,
        float(outsideLattice.cell),
        float(latticeCell),
    );
    const { gap: lineGap, span: lineSpan } = readLatticeAt(chart, cell);
    // Fold the run into one quarter, so an upright follows the middle
    // of each corner up to the roof cable. Take the pixel width before
    // folding. It stays continuous across the join in the chart.
    const outline = createGlassChart(numbers);
    const wallTop = readFlatWallTop(numbers);
    const { seam: roof, quarter, corner } = outline;
    const along = abs(mod(chart.x.add(quarter), 2 * quarter).sub(quarter));
    const jointGap = abs(along.sub(corner));
    const joint = readInsideStroke(nodeMath, {
        gap: jointGap,
        pixel: max(length(vec2(dFdx(chart.x), dFdy(chart.x))), 1e-4),
        line: seamLine,
    }).mul(step(chart.y, roof));
    const seam = max(drawSeam(chart.y, roof), joint);
    const eye = length(positionWorld.sub(cameraPosition));
    const glassColor = tint.xyz.add(vec3(0.35, 0.28, 0.2).mul(sheen));
    //  Each side's rule runs only on its own faces, so a face seen from
    //  outside pays for none of the inside's fades, tints and frame.
    const shade = Fn(() => {
        //  The gradients are taken ahead of the branch, where every pixel
        //  of a quad runs.
        const gap = lineGap.toVar();
        const span = lineSpan.toVar();
        const seamShown = seam.toVar();
        const footprint = max(length(fwidth(chart)), 1e-4).toVar();
        const frameLine = isFrameEnabled
            ? drawCageFrame(numbers, normal, isTop).mul(cageFrame).toVar()
            : undefined;
        const color = vec3(0).toVar();
        const opacity = float(0).toVar();
        If(isOutside, () => {
            const outside = readOutsideGlass(nodeMath, {
                lattice: drawOutsideLattice(gap, span, footprint),
                facing,
                eye,
                hole,
            });
            opacity.assign(outside.opacity);
            color.assign(
                mix(
                    mix(glassColor, tone(glassVeilHex), glassVeilShare),
                    tone(outsideLineHex),
                    outside.line.div(outside.veiled),
                ),
            );
        }).Else(() => {
            const inside = shadeInsideGlass({
                boardHeight,
                wallTop,
                gap,
                pixel: max(length(span), 1e-4),
                seam: seamShown,
                cellPixels: float(latticeCell).div(footprint),
                eye,
                facing,
                glancing,
                normal,
                sheen,
                glassColor,
                faceOpacity: tint.w,
                frame: frameLine,
            });
            opacity.assign(inside.opacity);
            color.assign(inside.color);
        });
        return vec4(color, opacity);
    })();
    const material = new MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        //  Both faces in one draw: the panels are flat, so no face of the
        //  mesh hides another of it.
        forceSinglePass: true,
    });
    material.colorNode = shade.xyz;
    material.opacityNode = shade.w;
    material.name = "Court glass";
    return material;
}

/** What the glass's inside rule reads of a fragment. */
interface InsideGlass {
    boardHeight: number;
    wallTop: number;
    /** Distance to the nearest line and the pixel's span across it. */
    gap: Node<"float">;
    pixel: Node<"float">;
    seam: Node<"float">;
    cellPixels: Node<"float">;
    /** Metres from the eye, and how face on and how edge on it looks. */
    eye: Node<"float">;
    facing: Node<"float">;
    glancing: Node<"float">;
    normal: Node<"vec3">;
    sheen: Node<"float">;
    /** The panel's own tint, and how see-through it is face on. */
    glassColor: Node<"vec3">;
    faceOpacity: Node<"float">;
    /** The cage's frame line where it is drawn. */
    frame?: Node<"float">;
}

/** The glass on a face the eye stands inside of: the lattice and the
 *  roof's seam by the inside's rule, the end faces' lowest row, the
 *  glass's own tint, and a veil under all of it so the glass is never
 *  clear. */
function shadeInsideGlass({
    boardHeight,
    wallTop,
    gap,
    pixel,
    seam,
    cellPixels,
    eye,
    facing,
    glancing,
    normal,
    sheen,
    glassColor,
    faceOpacity,
    frame,
}: InsideGlass) {
    const aboveRim = positionWorld.y.sub(boardHeight);
    const resting = readWallPattern(nodeMath, abs(normal.y));
    const lowRows = fadeOut(lowRowsHeight, lowRowsHeight + 1.5, aboveRim);
    const band = mix(
        float(1).add(abs(normal.z).mul(0.28)),
        float(lowRowsShare),
        lowRows,
    ).mul(resting);
    const { reveal, rise, minimumPixels } = readGlassCue(nodeMath, {
        lowRows: readLowRows(nodeMath, aboveRim, wallTop - boardHeight),
        ballDistance: length(positionWorld.sub(ballAt)),
        carDistance: length(positionWorld.sub(carAt)),
    });
    const lattice = readInsideStroke(nodeMath, {
        gap,
        pixel,
        line: latticeLine,
        minimumPixels,
    });
    const sight = { eye, facing, cellPixels, rise };
    const line = clamp(
        max(
            readInsideLines(nodeMath, {
                ...sight,
                lattice,
                band,
            }),
            readInsideLines(nodeMath, {
                ...sight,
                lattice: seam,
                band: resting.mul(seamShare),
            }),
        ).mul(latticeStrength),
        0,
        0.85,
    );
    //  The end faces' lowest row: the half's colour or a slate.
    const isEndFace = abs(normal.x).greaterThan(0.99);
    const lowestRow = fadeOut(3.2, 3.5, aboveRim);
    //  Only on a face seen from across the court: the near face's tint
    //  would veil the whole frame from a chase camera backed against it.
    const tintShare = select(isEndFace, lowestRow, float(0))
        .mul(smoothstep(14, 26, eye))
        .mul(endTint);
    const tintColor = mix(tone("#5b6478"), readHalfColor(), endTintTeam);
    const tinted = mix(glassColor, tintColor, clamp(tintShare.mul(10), 0, 1));
    const glassOpacity = clamp(
        faceOpacity
            .add(glancing.mul(0.05))
            .add(sheen.mul(0.06))
            .add(tintShare.mul(2.5)),
        0,
        0.5,
    );
    const today = max(glassOpacity, frame ? max(line, frame) : line);
    //  A veil under the lattice so the glass is never clear.
    const opacity = readInsideGlass(nodeMath, today);
    const veilColor = mix(tinted, tone(glassVeilHex), glassVeilShare);
    const color = mix(
        veilColor,
        vec3(1.08, 1.17, 1.26).mul(float(1).add(reveal.mul(0.13))),
        line.div(max(opacity, 1e-3)),
    );
    return {
        opacity,
        color: frame
            ? mix(color, tone(frameColor).mul(frameGlow), frame.div(opacity))
            : color,
    };
}
