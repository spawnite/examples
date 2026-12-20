import { Color, DoubleSide } from "three";
import { matchLight } from "../light/matchLight";
import {
    abs,
    acos,
    atan,
    attribute,
    cameraPosition,
    cameraViewMatrix,
    dFdx,
    dFdy,
    ceil,
    clamp,
    dot,
    float,
    floor,
    Fn,
    fract,
    frontFacing,
    fwidth,
    If,
    length,
    max,
    min,
    mix,
    mod,
    mx_noise_float,
    normalize,
    normalView,
    positionViewDirection,
    positionWorld,
    pow,
    select,
    sign,
    sin,
    smoothstep,
    step,
    texture,
    uniform,
    vec2,
    vec3,
    vec4,
} from "three/tsl";
import {
    MeshBasicNodeMaterial,
    MeshStandardNodeMaterial,
    type Node,
    type UniformNode,
} from "three/webgpu";
import { readBallRingShape } from "../ball/ballRingShape";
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
import { belowCourtBloom } from "../light/courtBloom";
import { courtGrainWidth, readCourtGrains } from "./sandGrain";
import { createGlassChart, latticeCell } from "./glassChart";
import {
    readCurveRadius,
    readFlatWallTop,
    readKeptCuts,
    readTopEdgeLines,
} from "../../arena/surface";
import {
    ballAt,
    ballRadius,
    ringRise,
    ballRing,
    cageFrame,
    carAt,
    endTint,
    endTintTeam,
    latticeStrength,
    matchView,
    sandTone,
} from "./courtTuning";
import {
    jointTieLean,
    readBoardRunShape,
    type BoardRunShape,
} from "./boardRun";
import {
    readRippleBand,
    readSandMacro,
    readSandMacroAt,
    readSandMacroPlace,
    readSandMacroShade,
} from "./sandMacro";
import {
    createSandSurface,
    readSandNormal,
    type SandMaps,
    type SandSurfaceOptions,
} from "./sandLook";

//  The court's materials, each one program drawn once: the sand floor with
//  its stripes, the glass every panel shares, and the frame and boards.

/** The palette. Each side's colour is the one its boards, stripes and
 *  cars share, so a half reads at a glance from either end. */
export const courtColors = {
    sand: "#c8b192",
    sandShade: "#a48a6b",
    orange: "#ff7a1c",
    blue: "#2e8bff",
    frame: "#3b434e",
    glass: "#9ec3e6",
} as const;

/** Linear colour as a node. */
function tone(hex: string) {
    const c = new Color(hex);
    return vec3(c.r, c.g, c.b);
}

/** The court's shape, which the floor's stripes follow, as uniforms a
 *  rebuild writes. */
export interface FloorShape {
    /** Metres in from the walls the sand ends, where the foot's curve
     *  starts: the curve's radius. */
    edgeStart: UniformNode<"float", number>;
    halfLength: UniformNode<"float", number>;
    halfWidth: UniformNode<"float", number>;
    cornerCut: UniformNode<"float", number>;
}

/** Metres in from the walls the side line runs, and how wide it is: a
 *  fine line beside the 1.25 m car, as the car games paint theirs. */
const edgeInset = 0.7;
const edgeWidth = 0.2;
/** The darker sand either side of the side line: metres past its edge
 *  and how much it darkens, a step in value so the pale line reads on
 *  the pale sand. */
const edgeKeyline = 0.12;
const edgeKeylineShade = 0.35;
/** The centre circle's radius and line width, metres. */
const circleRadius = 5;
const circleWidth = 0.36;
/** How much wider the circle's stroke runs at range, and the metres
 *  over which it widens. */
const circleWiden = 1.13;
const widenFrom = 15;
const widenTo = 50;
/** The centre line's width under the net wall, metres: wide enough that
 *  its edges show either side of the net's foot from a chase camera. */
const centreWidth = 0.45;
/** Off by default. Compare the match floor with static wind ridges
 *  and a lit bank against the boards. */
const sandForm = false;

/** The trim along the walls' foot, out to the side line: metres wide, and
 *  its value as a share of the half's colour under the sand's light. */
const trimWidth = edgeInset - edgeWidth / 2;
const trimShade = 0.72;
/** Metres in from the wall the dark strip at its foot reaches. */
const footStrip = 0.35;
/** The team panel near each base: metres in from the end wall. */
const panelReach = 9;
/** The panel's share of the side's colour in the sand, orange's and
 *  blue's. Blue's leans teal and its sand warms under it, so over the
 *  pink sand it cools without turning lilac: the blue chase's near sand
 *  measured hue 12 and saturation 0.22, the orange chase's 11 and 0.25,
 *  where a plain blue share read 358 and 0.16. */
const endPanelShare = 0.12;
const bluePanelShare = 0.1;
const bluePanelTeal = [0.12, 0.55, 0.62] as const;
const bluePanelWarm = [1.06, 1, 0.92] as const;
/** The net's shade on the sand: metres either side of it held dark, the
 *  metres by which it is gone, and how much it darkens. */
const netShadeHold = 0.4;
const netShadeReach = 2;
const netShade = 0.25;
/** The boards' colour on the sand in front of them: its share at the
 *  wall's foot, orange's and blue's, half on blue's side so its boards
 *  cast no lilac, and the metres it fades over. Baked, no light added. */
const boardSpill = 0.3;
const blueBoardSpill = 0.15;
const boardSpillReach = 3;
/** Metres from the wall the soft dark edge at its foot reaches. */
const footShadeReach = 1.6;
/** The sand's light: in from the side walls over these metres, and the
 *  end walls over the shorter reach, it rises from the wall's shade to
 *  the open sand's, so the sand under the chase camera at each end keeps
 *  its value. */
const wallFallReach = 9;
const endFallReach = 4;
/** A pale line's value in the wall's shade, as a share of its own. */
const lineShade = 0.75;
const wallShade = 0.62;
// Even light over the open sand. The board seam takes the same tint.
const openSand = 0.93;
const sandWarmth = [1.122, 0.942, 0.834] as const;
/** Ease the reflected light into a shoulder at the drift crests. */
const crestKnee = 1;
const crestRoom = 0.12;
/** The fill's broad falloff over the whole court, as a share of the
 *  way from the middle to the sand's corner where it starts, and how much
 *  of the sand's light it takes there: none in the play's middle, about
 *  15% at the middle of each wall's foot, 25% into the corners, which the
 *  tone curve shows as about half that. */
const broadFrom = 0.3;
const broadShade = 0.25;
/** How far either side of where the ellipse and the cut's ramp cross the
 *  larger of them is rounded, as a share of the reach. */
const broadRound = 0.05;
/** Metres either side of each axis over which the cut's ramp is rounded. */
const broadAxis = 1;
/** Contrast of the scan's grain near the eye and past 35 m. */
const grainNear = 0.38;
const grainFar = 0.18;
/** How much the wind ripples lift and darken the sand, either way, before
 *  the swept bands of the macro map raise or lower them. The crest's knee
 *  below holds their lift under the bloom. They fade out as the eye rises
 *  over the sand, from 3 to 8 m, and as it looks down on it more steeply
 *  than about 27 to 53 degrees, so from the air the sand shows only its
 *  patches, streaks and drift, where even ripples read as water. */
const rippleShare = 0.08;
const rippleFadeFrom = 3;
const rippleFadeTo = 8;
/** The eye's metres over the sand over which the macro patches take
 *  their stronger share from the air, as the ripples fade, and the
 *  metres from a low eye between which the streaks take theirs, the
 *  middle of the court from a chase camera. */
const patchAirFrom = 5;
const patchAirTo = 10;
const streakNear = 10;
const streakFar = 35;
/** How much the broad patches, some 14 m across, lift and
 *  darken the sand, either way. */
const dappleShare = 0.04;
/** Damp sand: the hue the macro patches and the scan's darker grains
 *  take, warmer and deeper than the dry sand's, and how far each moves
 *  toward it. Both read values the sand's shade already samples, so the
 *  colour varies for no new texture or noise read. */
const dampTint = [1, 0.88, 0.72] as const;
const dampInPatch = 0.8;
const dampInGrain = 1.2;
/** Steady bounce across the whole floor, below the pale paint. */
const sandBounce = 0.176;
/** The ring's own glow, kept so its band stays under the ball's white in
 *  the chase frames. */
const ringGlow = 1.28;
/** The soft dark disc inside the ring: its radius with the ball on the
 *  sand and at its least, as shares of the ball's radius, the height it
 *  shrinks and fades over, metres, and its darkness from the sand up. */
const discLargest = 0.8;
const discSmallest = 0.25;
const discHeight = 14;
const discDarkness = 0.55;
const discFaintest = 0.25;
/** The pale paint of the lines, and the least share of its paint a far
 *  line keeps once a pixel spans more than its width. */
const lineColor = "#fffaf0";
const farPaint = 0.9;
/** The pale paint's albedo over its colour, and its glow. The sand's
 *  albedo is above 1, so paint at 1 reflects less than the sand round it.
 *  The white strokes take a final lift after the sand's light is
 *  limited, leaving the ring and unpainted floor unchanged. */
const paleAlbedo = 1.35;
const lineGlow = 0.64;
/** The least share of its glow a far line keeps once a pixel spans more
 *  than its width, under `farPaint`'s share of its paint. */
const farGlow = 0.5;

/** How far in from the edge of the sand a point stands from each kind of
 *  wall, the end walls, the side walls and the corner walls, less the
 *  foot's curve, where the sand ends. */
function measureFaceInsets({
    halfLength,
    halfWidth,
    cornerCut,
    edgeStart,
}: FloorShape) {
    const x = abs(positionWorld.x);
    const z = abs(positionWorld.z);
    const corner = halfLength
        .add(halfWidth)
        .sub(cornerCut)
        .sub(x)
        .sub(z)
        .mul(Math.SQRT1_2);
    return {
        end: halfLength.sub(x).sub(edgeStart),
        side: halfWidth.sub(z).sub(edgeStart),
        corner: corner.sub(edgeStart),
    };
}

/** How far in from the edge of the sand a point stands: the least of its
 *  distances to the walls. */
function measureInset(shape: FloorShape) {
    const faces = measureFaceInsets(shape);
    return min(min(faces.end, faces.side), faces.corner);
}

/** The fill's broad falloff at `xz`, 1 in the middle of the court and
 *  falling smoothly to the sand's corners with no edge, so the lit
 *  sand has depth toward the walls. An ellipse through the sand's own extent,
 *  inside the walls' foot curve, sets it, and near a corner cut a second
 *  ramp that reaches 1 on the cut's line takes over, scaled to meet the
 *  ellipse at the farther wall's middle, so a court of any size takes
 *  about the same share at its walls and its corners. Where a cut takes
 *  nearly a whole wall, that wall's middle stands by the cut and takes
 *  more. It only darkens, so
 *  it adds nothing the look's bloom could pick up, and it is baked in the
 *  sand's colour, the same at every level. The board's banked sand reads
 *  it too, so the two meet. */
function readBroadFalloff(
    xz: Node<"vec2">,
    { halfLength, halfWidth, cornerCut, edgeStart }: FloorShape,
) {
    const x = abs(xz.x);
    const z = abs(xz.y);
    const along = max(halfLength.sub(edgeStart), 1);
    const across = max(halfWidth.sub(edgeStart), 1);
    const round = length(vec2(x.div(along), z.div(across))).mul(Math.SQRT1_2);
    //  The corner cut's line on the sand, as |x| + |z|, and the share of
    //  it the farther wall's middle reaches, where the cut's ramp meets
    //  the ellipse's 0.71.
    const cutLine = max(
        halfLength.add(halfWidth).sub(cornerCut).sub(edgeStart.mul(Math.SQRT2)),
        1,
    );
    const atMiddle = max(along, across).add(broadAxis).div(cutLine);
    //  |x| + |z| rounded across each axis, so the ramp has no crease
    //  where a short wall's middle meets it.
    const axisSum = length(vec2(x, broadAxis)).add(length(vec2(z, broadAxis)));
    const toCut = float(1).sub(
        float(1)
            .sub(axisSum.div(cutLine))
            .mul(1 - Math.SQRT1_2)
            .div(max(float(1).sub(atMiddle), 0.05)),
    );
    //  The larger of the two, rounded where they cross so the falloff has
    //  no crease.
    const reach = round
        .add(toCut)
        .add(length(vec2(round.sub(toCut), broadRound)))
        .mul(0.5);
    return float(1).sub(smoothstep(broadFrom, 1, reach).mul(broadShade));
}

/** The sand's value in the net's shade, a share of its own. */
function readNetShade() {
    return float(1).sub(
        fadeOut(netShadeHold, netShadeReach, abs(positionWorld.x)).mul(
            netShade,
        ),
    );
}

/** The board's colour cast on the sand before it, `inset` metres from
 *  the wall, at the sand's own luminance, so it tints and neither lifts
 *  nor darkens. Gone under the net, where the halves' colours meet. */
function castBoardColor(sand: Node<"vec3">, inset: Node<"float">) {
    const sideColor = readHalfColor();
    const weights = vec3(0.2126, 0.7152, 0.0722);
    const hue = sideColor.mul(
        dot(sand, weights).div(max(dot(sideColor, weights), 0.02)),
    );
    const spill = fadeOut(0, boardSpillReach, inset)
        .mul(smoothstep(netShadeHold, netShadeReach, abs(positionWorld.x)))
        .mul(
            select(
                positionWorld.x.greaterThan(0),
                float(blueBoardSpill),
                float(boardSpill),
            ),
        );
    return mix(sand, hue, spill);
}

/** 1 below `low`, 0 above `high`, smooth between: a falling
 *  `smoothstep`, since GLSL leaves `smoothstep` with reversed edges
 *  undefined, and the renderer falls back to WebGL where WebGPU is
 *  missing. */
export function fadeOut(
    low: Node<"float"> | number,
    high: Node<"float"> | number,
    value: Node<"float">,
) {
    return float(1).sub(smoothstep(low, high, value));
}

/** In play, take the sand a third of the way to Home's gold at the
 * same linear luminance. The slider still scales both by 0.85 to 1.15. */
function readSandBase() {
    const base = mix(
        vec3(1.53, 1.09, 1.07),
        vec3(1.71964265, 1.0579695, 0.82886686),
        matchView,
    );
    return base.mul(mix(float(0.85), float(1.15), sandTone));
}

/** The darker sand drifted against the walls: the share of light it
 *  takes at the wall, and the metres in from the foot it holds to and
 *  fades out by, its edge wandering by the macro patches. */
const wallDriftShare = 0.06;
const wallDriftHold = 1.5;
const wallDriftReach = 4;
const wallDriftWander = 1.2;

/** The darker drift against the walls at `inset` metres from the foot,
 *  1 in the open, with `patches` from the macro map wandering its edge. */
function readWallDrift(inset: Node<"float">, patches: Node<"float">) {
    const wander = patches.sub(0.5).mul(wallDriftWander * 2);
    return float(1).sub(
        fadeOut(wallDriftHold, wallDriftReach, inset.add(wander)).mul(
            wallDriftShare,
        ),
    );
}

/** The sand's overall shade, and how much its dark strip and the soft
 *  edge past it take at the wall's foot. */
const sandShade = 0.95;
const footStripShade = 0.5;
const footEdgeShade = 0.3;

/** The colour of the court's half the point is in: orange at negative x,
 *  blue at positive. */
function readHalfColor() {
    return select(
        positionWorld.x.lessThan(0),
        tone(courtColors.orange),
        tone(courtColors.blue),
    );
}

/** The team's muted panel near each base, worked into the sand: a share
 *  of the side's colour within `panelReach` of the end wall, so the floor
 *  and the sand banked on the board share it. */
function tintByEndPanel(sand: Node<"vec3">, halfLength: Node<"float">) {
    const sideColor = readHalfColor();
    const panel = fadeOut(
        panelReach - 0.5,
        panelReach + 0.5,
        halfLength.sub(abs(positionWorld.x)),
    );
    const isBlue = positionWorld.x.greaterThan(0);
    const share = select(isBlue, float(bluePanelShare), float(endPanelShare));
    const tint = select(isBlue, vec3(...bluePanelTeal), sideColor).mul(0.8);
    const warmed = sand.mul(
        mix(
            vec3(1, 1, 1),
            select(isBlue, vec3(...bluePanelWarm), vec3(1, 1, 1)),
            panel,
        ),
    );
    return mix(warmed, tint, panel.mul(share));
}

/** The share of a pixel `pixel` metres across that a detail `width`
 *  metres across covers, at most 1, so a detail thinner than a pixel
 *  fades by its coverage rather than drawing a pixel wide. */
function readThinShare(width: number, pixel: Node<"float">) {
    return float(width).div(max(pixel, width));
}

/** A line's share at a surface point: its paint, and the share its glow
 *  takes. */
interface LineMarks {
    paint: Node<"float">;
    glow: Node<"float">;
}

/** 1 within `half` metres of a line, `distance` from it, soft-edged. */
/** A line's half width, metres, and the metres a pixel spans along the
 *  coordinate its distance is folded from, measured before the fold. */
interface LineFilter {
    halfWidth: number;
    pixelFootprint: Node<"float">;
}

function line(
    distance: Node<"float">,
    { halfWidth: half, pixelFootprint: pixel }: LineFilter,
): LineMarks {
    //  At least about 2 px wide, fainter by as much as it is widened, so
    //  a far line neither flickers nor thickens, but never under
    //  `farPaint`: the far lines keep more paint than their width alone
    //  gives, so the far centre line and circle read on the pale sand. The
    //  footprint is measured before the fold, so a pixel that straddles a
    //  line sees it. The glow keeps less than the paint, `farGlow`.
    const shown = max(float(half), pixel);
    const fade = fadeOut(
        shown.sub(pixel.mul(0.5)),
        shown.add(pixel.mul(0.5)),
        distance,
    );
    const width = float(half).div(shown);
    return {
        paint: fade.mul(max(width, farPaint)),
        glow: fade.mul(max(width, farGlow)),
    };
}

/** The ring's marks at a surface point: how much of its pale band, and
 *  of its dark keyline and disc, each 0 to 1. */
interface BallRingMarks {
    band: Node<"float">;
    dark: Node<"float">;
}

/** The ring's pale paint. */
const ringHex = "#fff8e8";

/** The ring under the ball, where the Look switch draws it, at the
 *  surface point being drawn: an off-white band just outside the ball's
 *  footprint, keylined dark inside and out so it holds on light and dark
 *  sand, at least three pixels thick, and a soft dark disc inside it that
 *  shrinks and fades as the ball rises, so its size tells the height.
 *  The band follows the surface around the point under the ball. */
function readBallRing(coverage: Node<"float">): BallRingMarks {
    const { fromBall, ringRadius, pixel, wanted, half, feather, keyline } =
        readBallRingShape(positionWorld.xz, positionWorld.y);
    const offBand = abs(fromBall.sub(ringRadius));
    //  None while no ball is in play, whose place sits far under the floor.
    const shown = ballRing.mul(step(-100, ballAt.y)).mul(coverage);
    const strength = max(half.div(max(wanted, 1e-5)), 0.5);
    const core = fadeOut(half, half.add(feather), offBand);
    const edge = fadeOut(keyline, keyline.add(feather), offBand).sub(core);
    const height = max(ballAt.y.sub(ballRadius), 0);
    const low = fadeOut(0, discHeight, height);
    const discRadius = ballRadius
        .mul(mix(float(discSmallest), float(discLargest), low))
        .max(pixel.mul(2))
        .min(ringRadius.sub(half));
    // The soft height cue belongs to flat sand. Lose it as the centre
    // leaves the floor, before it can stretch up the coloured wall.
    const disc = fadeOut(discRadius.mul(0.4), discRadius, fromBall)
        .mul(mix(float(discFaintest), float(discDarkness), low))
        .mul(fadeOut(0, 0.08, max(ringRise, positionWorld.y)));
    return {
        band: core.mul(strength).mul(shown),
        dark: min(edge.mul(strength).add(disc), 1).mul(shown),
    };
}

/** `color` with the ring's marks painted over it. */
function paintBallRing(color: Node<"vec3">, ring: BallRingMarks) {
    return mix(
        mix(color, vec3(0.04), ring.dark),
        tone(ringHex),
        ring.band.mul(0.92),
    );
}

/** The sand: a pale beige and matte, brighter than the board, the
 *  photographed set's grain and wind ripples at the car's scale over
 *  dunes. Distance reads from it: a darker apron along the walls, a dark
 *  strip at their foot and the boards' colour cast on the sand before
 *  them, the net's shade, and a muted panel in the side's colour near
 *  each base. Glowing pale side lines,
 *  the centre circle and the line
 *  under the net wall. The tuning's sand tone darkens or pales it. */
export function createFloorMaterial(
    numbers: ArenaNumbers,
    maps: SandMaps,
    curve: number,
    sandOptions: SandSurfaceOptions,
    afternoon: Node<"float">,
) {
    // Home and private setup share this floor. Keep their daylight paint
    // and the original drift even as a page enters or leaves a match.
    const lobby = afternoon.greaterThan(0.5);
    const shape: FloorShape = {
        edgeStart: uniform(curve),
        halfLength: uniform(numbers.length / 2),
        halfWidth: uniform(numbers.width / 2),
        cornerCut: uniform(numbers.cornerCut),
    };
    const xz = vec2(positionWorld.x, positionWorld.z);
    const surface = createSandSurface(maps, sandOptions);
    const base = readSandBase();
    const inset = measureInset(shape);
    const sideColor = readHalfColor();
    const foot = fadeOut(footStrip, footStrip + 0.1, inset);
    //  A soft dark edge a little wider than the strip, so the sand meets
    //  the wall in shade.
    const footShade = fadeOut(0, footShadeReach, inset);
    //  Light on the sand: in shade along the walls, brighter on the
    //  open sand. The lines take a share of the wall's
    //  shade, below, so they keep contrast where the sand darkens.
    //  Each wall's falloff over its own reach, the least of them taken, so
    //  the sand never darkens moving away from every wall.
    const faces = measureFaceInsets(shape);
    const open = min(
        min(
            smoothstep(0, endFallReach, faces.end),
            smoothstep(0, wallFallReach, faces.side),
        ),
        smoothstep(0, wallFallReach, faces.corner),
    );
    const light = mix(float(wallShade), float(1), open)
        .mul(openSand)
        .mul(float(1).add(surface.dapple.mul(dappleShare)));
    const grain = mix(
        float(grainNear),
        float(grainFar),
        smoothstep(15, 35, length(positionWorld.sub(cameraPosition))),
    );
    const macro = readSandMacro(xz);
    const damp = smoothstep(0.15, 0.85, macro.patches)
        .mul(dampInPatch)
        .add(float(1).sub(surface.grain).clamp(0, 1).mul(dampInGrain))
        .clamp(0, 1);
    const dampHue = mix(vec3(1), vec3(...dampTint), damp);
    const towardEye = cameraPosition.sub(positionWorld);
    const rippleSeen = float(1)
        .sub(smoothstep(rippleFadeFrom, rippleFadeTo, towardEye.y))
        .mul(float(1).sub(smoothstep(0.45, 0.8, normalize(towardEye).y)));
    const shade = mix(float(1), surface.grain, grain)
        .mul(surface.drifts)
        .mul(
            float(1).add(
                surface.ripple
                    .mul(rippleShare)
                    .mul(readRippleBand(macro.streaks))
                    .mul(rippleSeen),
            ),
        );
    const crest = max(light.mul(shade).sub(crestKnee), 0);
    const held = light
        .mul(shade)
        .sub(crest)
        .add(crest.div(crest.div(crestRoom).add(1)));
    const sandLight = vec3(...sandWarmth)
        .mul(held.mul(sandShade))
        .mul(float(1).sub(footShade.mul(footEdgeShade)))
        .mul(readNetShade());
    //  The broad falloff after the team's panel, so the panel keeps its
    //  share of the colour as the sand darkens, with the macro patches and
    //  streaks and the drift against the walls, all of which only darken.
    //  From the air, as the ripples fade, the patches take more, and from
    //  a low eye the streaks across the middle distance.
    const eyeDistance = length(towardEye);
    const broad = readBroadFalloff(xz, shape)
        .mul(
            readSandMacroShade(macro, {
                air: smoothstep(patchAirFrom, patchAirTo, towardEye.y),
                chase: smoothstep(streakNear, streakNear + 8, eyeDistance)
                    .mul(fadeOut(streakFar, streakFar + 15, eyeDistance))
                    .mul(fadeOut(rippleFadeFrom, rippleFadeTo, towardEye.y)),
            }),
        )
        .mul(readWallDrift(inset, macro.patches));
    // Pick out the bright faces of the same loose grains seen beside
    // the parked cars. Mips filter them with distance. Fade the last
    // flecks at grazing angles before they can streak across the court.
    const close = fadeOut(4, 9, eyeDistance)
        .mul(smoothstep(0.18, 0.44, normalize(towardEye).y))
        .mul(select(lobby, float(0), float(1)));
    const flecks = smoothstep(
        0.53,
        0.69,
        texture(readCourtGrains(), xz.div(courtGrainWidth)).b,
    );
    const sand = tintByEndPanel(
        castBoardColor(
            base
                .mul(sandLight)
                .mul(flecks.mul(close).mul(0.085).add(1))
                .mul(dampHue)
                .mul(float(1).sub(foot.mul(footStripShade))),
            inset,
        ),
        shape.halfLength,
    ).mul(broad);
    //  The trim in the half's colour along the walls' foot, out to the
    //  side line, as the car games finish a floor's edge: a clean curb,
    //  with a narrow drift of sand against the wall, where the board's
    //  bank carries on up from it. Each edge is filtered by the pixel's
    //  span across it, its own motion included, so a far wall keeps one
    //  even line at its foot and a near edge does not shimmer as the
    //  camera moves.
    //  The span is the widest of the walls' own, taken before their
    //  least, so it never cancels where two walls meet and their least
    //  folds. A wall counts only where its distance comes within its own
    //  span of the least, fading out over one more span, so a straight
    //  side is filtered by its own span and not by a far end's.
    const reach = (distance: Node<"float">) => {
        const span = max(fwidth(distance), 1e-3);
        return span.mul(
            float(1).sub(smoothstep(span, span.mul(2), distance.sub(inset))),
        );
    };
    const acrossInset = max(
        max(reach(faces.end), reach(faces.side)),
        max(reach(faces.corner), 1e-3),
    );
    const trimPixel = acrossInset;
    const alongX = fwidth(positionWorld.x);
    const washFrom = trimWidth * 0.62;
    const drifted = float(trimWidth * 0.15);
    //  The share of the pixel's span, cut at the wall, past the drift and
    //  short of the wash. Their sum less 1 is the band's share.
    const spanFrom = max(inset.sub(trimPixel.mul(0.5)), 0);
    const spanTo = inset.add(trimPixel.mul(0.5));
    const spanWidth = spanTo.sub(spanFrom);
    const pastDrift = spanTo
        .sub(max(drifted, spanFrom))
        .div(spanWidth)
        .clamp(0, 1);
    const shortOfWash = min(float(washFrom), spanTo)
        .sub(spanFrom)
        .div(spanWidth)
        .clamp(0, 1);
    const trim = pastDrift.add(shortOfWash).sub(1).clamp(0, 1);
    const paintedSand = mix(
        sand,
        sideColor.mul(trimShade).mul(sandLight).mul(broad),
        trim,
    );
    let ground = paintedSand;
    if (sandForm) {
        // A grazing eye sees alternating warm crests and cooler lee.
        // The shared macro map averages the relief away at distance.
        const relief = macro.relief.mul(2).sub(1).mul(rippleSeen);
        // The bank's light crosses the curb without moving its painted edges.
        const bankWidth = macro.patches.mul(0.2).add(0.2);
        const bank = fadeOut(0, bankWidth, inset).mul(
            smoothstep(0, 0.08, inset),
        );
        const ridgeLight = relief.mul(0.18).add(bank.mul(0.48)).add(1.012);
        const lee = max(relief.negate(), 0);
        const tint = vec3(
            ridgeLight.sub(lee.mul(0.045)),
            ridgeLight,
            ridgeLight.add(lee.mul(0.14)),
        );
        ground = select(lobby, paintedSand, paintedSand.mul(tint));
    }
    const edge = line(abs(inset.sub(edgeInset)), {
        halfWidth: edgeWidth / 2,
        pixelFootprint: acrossInset,
    });
    const range = smoothstep(
        widenFrom,
        widenTo,
        length(positionWorld.sub(cameraPosition)),
    );
    const circleScale = mix(float(1), float(circleWiden), range);
    const fromMiddle = length(xz);
    const fromCircle = abs(fromMiddle.sub(circleRadius));
    const circleFilter = {
        halfWidth: circleWidth / 2,
        pixelFootprint: fwidth(fromMiddle),
    };
    const circle = {
        paint: line(fromCircle.div(circleScale), circleFilter).paint,
        glow: line(fromCircle, circleFilter).glow,
    };
    //  The centre line under the net wall, pale, a little wider than it.
    const centre = line(abs(positionWorld.x), {
        halfWidth: centreWidth / 2,
        pixelFootprint: alongX,
    });
    const pale_ = max(max(edge.paint, circle.paint), centre.paint);
    const paleGlow = max(max(edge.glow, circle.glow), centre.glow);
    //  The darker sand either side of the side line: each band's share
    //  of the pixel's span, so a far band fades by its coverage. The bands
    //  stop at the line and short of the trim, though a pixel that spans
    //  them both takes some of each.
    const cover = (from: number, to: number) =>
        max(
            min(inset.add(acrossInset.mul(0.5)), to).sub(
                max(inset.sub(acrossInset.mul(0.5)), from),
            ),
            0,
        ).div(acrossInset);
    const lineIn = edgeInset - edgeWidth / 2;
    const lineOut = edgeInset + edgeWidth / 2;
    const keyline = min(
        cover(lineIn - edgeKeyline, lineIn).add(
            cover(lineOut, lineOut + edgeKeyline),
        ),
        1,
    );
    const paint = ground.mul(float(1).sub(keyline.mul(edgeKeylineShade)));
    // A square wall has no upward surface to carry the rest of the ring.
    const ring = readBallRing(curve > 0 ? float(1) : smoothstep(0, 0.3, inset));
    //  The pale lines take a share of the wall's shade, so a line by a
    //  wall sits in the same light as the sand round it.
    const lineLight = mix(float(lineShade), float(1), open);
    const color = paintBallRing(
        mix(
            paint,
            tone(lineColor).mul(paleAlbedo).mul(lineLight),
            pale_.mul(0.95),
        ),
        ring,
    );
    //  Fully rough, so the sand is matte with no sheen at a glance.
    const material = new MeshStandardNodeMaterial({ roughness: 1 });
    material.colorNode = color;
    material.normalNode = readSandNormal(surface.slope);
    //  The lines glow a little, so they read on the far half from the
    //  chase camera.
    material.emissiveNode = paint
        .mul(sandBounce)
        .mul(float(1).sub(pale_))
        .add(
            tone(lineColor).mul(
                paleGlow
                    .mul(select(lobby, float(0.25), float(lineGlow)))
                    .mul(lineLight),
            ),
        )
        // The dark edge must also cut through the paint's glow.
        .mul(float(1).sub(max(ring.band, ring.dark)))
        .add(tone(ringHex).mul(ring.band.mul(ringGlow)));
    // Let only white paint rise past the sand's highlight limit. The
    // ring masks both the reflected stripe and this last share of light.
    const floorLight = belowCourtBloom();
    const exposed = pale_.mul(float(1).sub(max(ring.band, ring.dark)));
    material.outputNode = vec4(
        floorLight.rgb.mul(
            exposed.mul(select(lobby, float(0), float(0.31))).add(1),
        ),
        floorLight.a,
    );
    material.name = "Sand floor";
    return { material, shape };
}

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

/** Metres from a point to the nearest line of a hexagon lattice of
 *  `cell` metres, the point given in its panel's own plane, and the way
 *  across that line, without its sign. */
function measureLattice(at: Node<"vec2">, cell: number | Node<"float">) {
    const p = at.div(cell);
    const span = vec2(1, Math.sqrt(3));
    const a = mod(p, span).sub(span.mul(0.5));
    const b = mod(p.sub(span.mul(0.5)), span).sub(span.mul(0.5));
    const near = select(dot(a, a).lessThan(dot(b, b)), a, b);
    const q = abs(near);
    const slant = dot(q, vec2(0.5, Math.sqrt(3) / 2));
    return {
        gap: float(0.5).sub(max(slant, q.x)).mul(cell),
        toward: select(
            slant.greaterThan(q.x),
            vec2(0.5, Math.sqrt(3) / 2).mul(sign(near)),
            vec2(1, 0),
        ),
    };
}

/** Metres from a point to the nearest line of a hexagon lattice of
 *  `cell` metres, the point given in its panel's own plane. */
export function measureLatticeGap(
    at: Node<"vec2">,
    cell: number | Node<"float">,
) {
    return measureLattice(at, cell).gap;
}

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

/** The cap along the board's top: metres tall, one height all round so
 *  it never pinches at a corner, and its colour, a warm grey that stands
 *  apart from the painted face and stays under the ball's white. */
const railHeight = 0.34;
const rimColor = "#b8aa92";
/** How far the rail's shading leans its normal up at its top and down
 *  at its foot, so it reads round under the key. */
const railRound = 0.9;
/** The lit strip along the rail: metres up from the rail's foot, its
 *  width, and its glow on the side walls. */
const stripAt = 0.065;
const stripWidth = 0.08;
const stripGlow = 1.15;
/** The clamps round the rail at each panel joint: metres wide, and
 *  their value as a share of the rail's. */
const clampWidth = 0.22;
const clampShade = 0.6;
/** The seat either side of each clamp, a dark line where it bites into
 *  the cap: metres wide and how much it darkens the cap. */
const clampSeatWidth = 0.025;
const clampSeatShade = 0.45;
/** The shadow line under the rail, metres. */
const grooveWidth = 0.03;
/** The flat header band under the rail that carries the numbers, metres
 *  tall at most, its shade of the wall's colour, and the pale pinstripe
 *  under it. */
const headerHeight = 0.95;
const headerShade = 0.78;
const pinstripeWidth = 0.035;
/** The header is lit from its top: its value just under the lip, as a
 *  share of the side's colour, and the share of the header that lights. */
const headerTop = 0.96;
const headerLit = 0.4;
/** The lit lip along the header's top, under the shadow line, where the
 *  light catches the panel's bevel: metres tall, and its paint over the
 *  face, quieter round the ends. */
const lipWidth = 0.05;
const lipPaint = 0.9;
/** Metres between two panel joints along a base wall, and a joint's
 *  width. */
const jointSpacing = 4;
const jointWidth = 0.04;
/** The bevel beside each panel joint: metres from the joint's middle,
 *  its width, how much it lightens the panel on the edge that faces the
 *  nearest corner, and how much it darkens the other. */
const jointEdgeAt = 0.036;
const jointEdgeWidth = 0.024;
const jointEdgeLight = 0.34;
const jointEdgeShade = 0.18;
/** Each panel is its own sheet: its value and its roughness, about the
 *  board's, from one panel to the next. */
const panelToneSpread = 0.048;
/** The metres a pixel spans along the run over which the panels' own
 *  value and roughness even out to the board's. */
const panelEvenFrom = 0.4;
const panelEvenTo = 1.6;
const panelRoughnessSpread = 0.14;
/** The satin's breakup within a panel: how far the roughness wanders
 *  over the face, and the faint roller streaks down it, as a share of
 *  the value, gone once a pixel spans them. */
const satinRoughness = 0.18;
const streakShare = 0.028;
/** The sand dusted up the face over the foot: metres up from the foot
 *  its ragged top reaches, low and high, how much it covers at the foot,
 *  and its colour. */
const dustLow = 0.09;
const dustHigh = 0.3;
const dustCover = 0.55;
const dustHex = "#a08a76";
/** The face's finish: the panels in satin paint, the
 *  header and the recess matte. */
const panelRoughness = 0.74;
const matteRoughness = 0.88;
const railRoughness = 0.45;
/** The highlight along the rail's crown: where it runs across the rail,
 *  from its foot to its top, its width as a share of the rail, and how
 *  much it lifts the rail's shade. */
const crownAt = 0.66;
const crownWidth = 0.1;
const crownLight = 0.45;
/** The recessed foot below the panels: metres up the board's face from
 *  the sand it reaches, its share of a low board at most, its darkness as
 *  a share of the side's colour, and the sand worked into its seam with
 *  the floor, metres up the face. */
const footReach = 0.4;
const footShare = 0.2;
const footDark = 0.24;
const footSand = 0.13;
/** The sand in the seam's ragged value about the floor's own at the
 *  wall, from darker to lighter. */
const seamLow = 0.85;
const seamHigh = 1.15;
/** The face darkens down toward the sand: its value at the foot, as a
 *  share of its value at the top, and the share of the board's height
 *  it darkens over. */
const faceLow = 0.7;
const faceFall = 0.85;
/** The light a strip under the rail washes down the header: metres
 *  down from the lip it fades over and how much it lifts the paint. */
const railWashReach = 0.3;
const railWashLift = 0.3;
/** The panels' contact shade just over the recess, where the sand and
 *  the foot block the light, as a share, and metres up the face it
 *  eases out over. */
const contactLow = 0.4;
const contactReach = 1.26;

/** The angle of `y` over `x`, as `atan`, and 0 where both are 0, where
 *  `atan` is undefined on some drivers: a point over a corner's centre,
 *  such as the roof's. */
function readAngle(y: Node<"float">, x: Node<"float">) {
    const isCentre = abs(y).add(abs(x)).equal(0);
    return atan(y, select(isCentre, float(1), x));
}

/** `measureBoardRun` on the GPU, the same steps on `x`, `z`. */
function measureBoardRunNode(
    x: Node<"float">,
    z: Node<"float">,
    { sideEnd, endStart, cornerLength, radius }: BoardRunShape,
) {
    const ax = abs(x);
    const az = abs(z);
    const side = clamp(ax, 0, sideEnd[0]);
    const corner = clamp(
        ax.sub(sideEnd[0]).sub(az.sub(sideEnd[1])).mul(Math.SQRT1_2),
        0,
        cornerLength,
    );
    const end = clamp(float(endStart[1]).sub(az), 0, endStart[1]);
    const straight = side.add(corner).add(end);
    if (radius <= 0) return straight;
    const first = clamp(
        readAngle(ax.sub(sideEnd[0]), az.sub(sideEnd[1])),
        0,
        Math.PI / 4,
    );
    const second = clamp(
        readAngle(ax.sub(endStart[0]), az.sub(endStart[1])),
        Math.PI / 4,
        Math.PI / 2,
    );
    return straight.add(
        first
            .add(second)
            .sub(Math.PI / 4)
            .mul(radius),
    );
}

/** `measureFromJoint` on the GPU, the same steps. */
function measureFromJointNode(run: Node<"float">, shape: BoardRunShape) {
    return abs(measureJointOffsetNode(run, shape));
}

/** `measureJointOffset` on the GPU, the same steps. */
function measureJointOffsetNode(
    run: Node<"float">,
    { spacing, quarter, meeting, sideJoints, endJoints }: BoardRunShape,
) {
    const toNearest = (
        value: Node<"float">,
        count: number,
        tieDown: boolean,
    ) => {
        const scaled = value.div(spacing);
        const nearest = tieDown
            ? ceil(scaled.sub(0.5))
            : floor(scaled.add(0.5));
        return value.sub(clamp(nearest, 0, count).mul(spacing));
    };
    const nearness = (offset: Node<"float">) =>
        abs(offset).sub(offset.mul(jointTieLean));
    const nearer = (a: Node<"float">, b: Node<"float">) =>
        select(nearness(b).lessThan(nearness(a)), b, a);
    return nearer(
        nearer(
            toNearest(run, sideJoints, true),
            toNearest(float(quarter).sub(run), endJoints, false).negate(),
        ),
        run.sub(meeting),
    );
}

/** `readPanelIndex` on the GPU, the same steps. */
function readPanelIndexNode(
    run: Node<"float">,
    { spacing, quarter, meeting, sideJoints, endJoints }: BoardRunShape,
) {
    const side = min(floor(run.div(spacing)), sideJoints).add(1);
    const corner = step(meeting, run);
    const end = max(
        float(endJoints + 1).sub(ceil(float(quarter).sub(run).div(spacing))),
        0,
    );
    return side.add(corner).add(end);
}

/** 1 within `half` metres of `centre` along `value`, soft over `pixel`. */
function band(
    value: Node<"float">,
    centre: Node<"float"> | number,
    half: number,
    pixel: Node<"float">,
) {
    return fadeOut(
        float(half).sub(pixel.mul(0.5)),
        float(half).add(pixel.mul(0.5)),
        abs(value.sub(centre)),
    );
}

/** A side's base wall, the board, in its colour, lit, with a little of
 *  its own glow so a wall reads in the dark half of a frame and stays a
 *  clean band at the far end. From the sand up: sand worked into the
 *  seam, a recessed dark foot, satin panels with narrow bevels and a
 *  soft reflection of the sky. The panels darken
 *  down toward the sand and most just over the foot, a pinstripe, a
 *  deeper header lit toward its top, a pale lip, a shadow line, and a
 *  warm grey cap with a lit strip and a highlight, brighter along
 *  the side walls and quiet round the ends. The ball's ring runs on
 *  where a curved foot faces up. `height` is
 *  the board's top and `curve` the radius of its foot's bend, metres. */
export function createBoardMaterial(
    hex: string,
    height: number,
    curve: number,
    { length: courtLength, width, cornerCut }: ArenaNumbers,
) {
    const material = new MeshStandardNodeMaterial({
        color: hex,
        //  A painted, weathered board rather than moulded plastic: the
        //  finish by band is set below.
        roughness: 0.8,
        metalness: 0,
        //  Both faces, since a face's winding does not follow its normal;
        //  the mask below hides it from outside.
        side: DoubleSide,
    });
    //  Drawn from inside the court alone: an eye that passes outside a
    //  wall sees through it to the car. The geometry's normal points into
    //  the court.
    const inward = attribute("normal", "vec3") as unknown as Node<"vec3">;
    material.maskNode = dot(
        cameraPosition.sub(positionWorld),
        inward,
    ).greaterThan(0);
    const y = positionWorld.y;
    //  Metres up the board's face from the sand: round the foot's bend,
    //  then straight up the wall.
    const up =
        curve > 0
            ? select(
                  y.lessThan(curve),
                  acos(clamp(float(1).sub(y.div(curve)), -1, 1)).mul(curve),
                  y.sub(curve).add((curve * Math.PI) / 2),
              )
            : y;
    const yPixel = fwidth(y);
    const upPixel = fwidth(up);
    //  The horizontal part of the inward normal, including the curved foot.
    const facing = normalize(vec2(inward.x, inward.z).add(vec2(1e-5, 0)));
    //  The run along the top line, from the nearest side's middle, the
    //  point nudged out from the core so the angles never meet 0 by 0 at
    //  the sand.
    const runShape = readBoardRunShape(
        { length: courtLength, width, cornerCut },
        curve,
        jointSpacing,
    );
    const run = measureBoardRunNode(
        positionWorld.x.sub(facing.x.mul(1e-4)),
        positionWorld.z.sub(facing.y.mul(1e-4)),
        runShape,
    );
    const runPixel = fwidth(run);
    //  The bands from the top down, in metres of height.
    const railFoot = height - railHeight;
    const footTop = Math.min(footReach, height * footShare);
    const header = Math.min(
        headerHeight,
        (height - railHeight - grooveWidth - footTop) * 0.75,
    );
    const headerFoot = railFoot - grooveWidth - header;
    const rail = smoothstep(float(railFoot).sub(yPixel), railFoot, y);
    const groove = band(y, railFoot - grooveWidth / 2, grooveWidth / 2, yPixel);
    const inHeader = smoothstep(float(headerFoot).sub(yPixel), headerFoot, y);
    const pinstripe = band(
        y,
        headerFoot - pinstripeWidth / 2,
        pinstripeWidth / 2,
        yPixel,
    );
    const foot = fadeOut(footTop, float(footTop).add(upPixel), up);
    const lip = band(
        y,
        railFoot - grooveWidth - lipWidth / 2,
        lipWidth / 2,
        yPixel,
    ).mul(readThinShare(lipWidth, yPixel));
    const headerLight = mix(
        float(1),
        mix(
            float(headerShade),
            float(headerTop),
            smoothstep(
                headerFoot + header * (1 - headerLit),
                railFoot - grooveWidth,
                y,
            ),
        ),
        inHeader,
    );
    const contact = mix(
        float(contactLow),
        float(1),
        smoothstep(footTop, footTop + contactReach, up),
    );
    //  The face's wear, a noise on the run round the top line, which
    //  carries on through the corners. The sand drifted into the seam is
    //  made ragged by the same noise, evened out once a pixel spans its
    //  ripples, so the seam adds no noise of its own.
    const wear = mx_noise_float(vec2(run.mul(0.9), y.mul(2.5)))
        .mul(0.5)
        .add(0.5);
    const drift = mix(wear, float(0.5), smoothstep(0.3, 0.9, runPixel));
    //  Banked against the board, its top soft over a few centimetres.
    const seamTop = float(footSand).mul(drift.mul(0.8).add(0.4));
    const seamSand = fadeOut(
        seamTop.sub(0.03),
        seamTop.add(upPixel).add(0.02),
        up,
    );
    //  The panel's lower edge over the recess catches the light.
    const overhang = band(up, footTop + 0.012, 0.012, upPixel).mul(
        readThinShare(0.024, upPixel),
    );
    //  Round each end, its corner walls included, the rail is quiet, so
    //  nothing blooms behind a low ball at the far end. It fades over the
    //  corner, never as a step.
    const halfLength = courtLength / 2;
    const atEnd = smoothstep(
        halfLength - cornerCut - 1.5,
        halfLength - cornerCut * 0.3,
        abs(positionWorld.x),
    );
    const panels = float(1).sub(max(inHeader, foot)).sub(pinstripe).clamp(0, 1);
    const jointOffset = measureJointOffsetNode(run, runShape);
    const fromJoint = abs(jointOffset);
    //  The offset toward the nearest corner is negative on the panel
    //  whose edge at the joint faces that corner.
    const towardCorner = jointOffset.mul(
        select(run.lessThan(runShape.meeting), float(1), float(-1)),
    );
    //  Each panel's own sheet, numbered round the quarter and by the
    //  quarter it stands in.
    const quarterOf = step(0, positionWorld.x)
        .mul(2)
        .add(step(0, positionWorld.z));
    const panelSeed = fract(
        sin(
            readPanelIndexNode(run, runShape)
                .mul(12.9898)
                .add(quarterOf.mul(78.233)),
        ).mul(43758.5453),
    )
        .sub(0.5)
        //  Evened out where a pixel spans panels, so a grazing wall does
        //  not flicker between sheets.
        .mul(fadeOut(panelEvenFrom, panelEvenTo, runPixel));
    const panelTone = float(1).add(panelSeed.mul(panelToneSpread));
    const joint = fadeOut(
        jointWidth / 2,
        float(jointWidth / 2).add(runPixel),
        fromJoint,
    )
        .mul(readThinShare(jointWidth, runPixel))
        .mul(float(1).sub(max(rail, groove)))
        .mul(smoothstep(footTop, footTop + 0.05, up));
    const xz = vec2(positionWorld.x, positionWorld.z);
    const courtHalf: FloorShape = {
        halfLength: uniform(halfLength),
        halfWidth: uniform(width / 2),
        cornerCut: uniform(cornerCut),
        edgeStart: uniform(curve),
    };
    // A little grey in the boards leaves the strongest team colour
    // for a car crossing its own wall.
    const side = mix(tone(hex), vec3(0.22), 0.24);
    const cream = tone(rimColor);
    //  The sand in the seam: the floor's own value where it meets the
    //  wall, with the same shade at the foot and the team's panel
    //  near each base, made ragged by the drift.
    //  Worked out only where the seam shows, low on the board's face, so
    //  the rest of the board pays for none of the floor's light.
    const sandSeam = Fn(() => {
        const value = vec3(0).toVar();
        //  The macro map's gradients are taken ahead of the branch, where
        //  every pixel of a quad runs.
        const macroPlace = readSandMacroPlace(xz);
        const macroAcross = {
            x: dFdx(macroPlace).toVar(),
            y: dFdy(macroPlace).toVar(),
        };
        If(seamSand.greaterThan(0), () => {
            value.assign(
                tintByEndPanel(
                    castBoardColor(
                        readSandBase()
                            .mul(vec3(...sandWarmth))
                            .mul(openSand)
                            .mul(readNetShade())
                            .mul(
                                wallShade *
                                    sandShade *
                                    (1 - footStripShade) *
                                    (1 - footEdgeShade),
                            ),
                        float(0),
                    ),
                    float(halfLength),
                )
                    .mul(readBroadFalloff(xz, courtHalf))
                    .mul(
                        readSandMacroShade(
                            readSandMacroAt(macroPlace, macroAcross),
                            {
                                air: smoothstep(
                                    patchAirFrom,
                                    patchAirTo,
                                    cameraPosition.y.sub(positionWorld.y),
                                ),
                            },
                        ),
                    )
                    .mul(1 - wallDriftShare),
            );
        });
        return value;
    })().mul(mix(float(seamLow), float(seamHigh), drift));
    //  The face darkens down toward the sand, where the light skims it.
    const bend = mix(
        float(faceLow),
        float(1),
        smoothstep(0, (height + curve * (Math.PI / 2 - 1)) * faceFall, up),
    );
    //  A strip under the rail's lip washes light down the header's top,
    //  quieter round the ends, where a low ball flies.
    const lipFoot = railFoot - grooveWidth - lipWidth;
    const railWash = smoothstep(lipFoot - railWashReach, lipFoot, y)
        .mul(fadeOut(lipFoot, float(lipFoot).add(yPixel), y))
        .mul(mix(float(1), float(0.35), atEnd));
    //  Faint roller streaks down each panel: three waves across the run at
    //  unrelated lengths, each drifting slowly up the face, in place of a
    //  noise read. Each fades from 0.15 of its cycle across a pixel to
    //  none at 0.5, so none aliases into bands.
    //  `along` and `drift` are radians a metre across the run and up the
    //  face, `phase` its offset in radians and `share` its weight.
    const streakWave = ({
        along,
        drift,
        phase,
        share,
    }: {
        along: number;
        drift: number;
        phase: number;
        share: number;
    }) => {
        const cycles = runPixel
            .mul(along)
            .add(upPixel.mul(Math.abs(drift)))
            .div(Math.PI * 2);
        return sin(run.mul(along).add(up.mul(drift)).add(phase))
            .mul(float(1).sub(smoothstep(0.15, 0.5, cycles)))
            .mul(share);
    };
    const streakWaves = streakWave({
        along: 37.7,
        drift: 1.3,
        phase: 0,
        share: 0.35,
    })
        .add(streakWave({ along: 57.1, drift: -0.9, phase: 1.7, share: 0.21 }))
        .add(streakWave({ along: 83.3, drift: 2.1, phase: 4.2, share: 0.14 }));
    //  The wear evened out once a pixel spans its ripples either way, for
    //  the dust's top and the satin's breakup.
    const wearEven = mix(
        wear,
        float(0.5),
        smoothstep(0.3, 0.9, max(runPixel, yPixel.mul(2.5 / 0.9))),
    );
    const streak = streakWaves.mul(streakShare);
    //  Sand dusted up the face over the foot, to a ragged top.
    const dustTop = float(footTop + dustLow).add(
        wearEven.mul(dustHigh - dustLow),
    );
    const dust = fadeOut(float(footTop), dustTop, up)
        .mul(step(footTop, up))
        .mul(streakWaves.mul(0.3).add(1))
        .mul(dustCover);
    let color = side
        .mul(panelTone)
        .mul(float(1).add(streak))
        .mul(float(0.92).add(wear.mul(0.12)))
        .mul(bend)
        .mul(contact)
        .mul(headerLight)
        .mul(float(1).add(railWash.mul(railWashLift)));
    const edgeThin = readThinShare(jointEdgeWidth, runPixel).mul(panels);
    const jointEdge = band(
        towardCorner,
        -jointEdgeAt,
        jointEdgeWidth / 2,
        runPixel,
    ).mul(edgeThin);
    const jointShade = band(
        towardCorner,
        jointEdgeAt,
        jointEdgeWidth / 2,
        runPixel,
    ).mul(edgeThin);
    // The sky reflected in the satin face follows the foot around a
    // corner. Vary the light in the paint's own hue so both teams get
    // the same lift and neither sees a sharp image of the sun.
    const eye = normalize(cameraPosition.sub(positionWorld));
    const reflectedUp = dot(eye, inward).mul(inward.y).mul(2).sub(eye.y);
    const sky = smoothstep(0, 0.38, reflectedUp)
        .mul(fadeOut(0.4, 1.05, reflectedUp).mul(0.65).add(0.35))
        .mul(panels)
        .mul(0.09);
    // At a serve the eye skims the panel. Carry a broad highlight
    // around the shoulder even where the reflected sky is edge-on.
    const slope = clamp(inward.y, 0, 1);
    const roll = slope.mul(slope.oneMinus()).mul(4);
    const shoulder =
        curve > 0 ? mix(float(1), roll.mul(0.31).add(0.84), panels) : float(1);
    color = color
        .mul(shoulder.add(sky))
        .mul(float(1).add(jointEdge.mul(jointEdgeLight)))
        .mul(float(1).sub(jointShade.mul(jointEdgeShade)));
    //  The dust takes the face's light, not its paint.
    color = mix(color, tone(dustHex).mul(bend).mul(contact), dust.mul(panels));
    color = mix(color, color.mul(0.44), joint);
    //  The recess is darkest at its top, under the panel's edge.
    color = mix(
        color,
        side.mul(mix(float(footDark), float(footDark * 0.55), up.div(footTop))),
        foot,
    );
    color = mix(color, side.mul(1.25), overhang.mul(0.6));
    const lipColor = mix(side.mul(1.7), cream, 0.35);
    const lipShare = lip.mul(mix(float(lipPaint), float(lipPaint / 2), atEnd));
    color = mix(color, lipColor, lipShare);
    color = mix(color, sandSeam, seamSand);
    color = mix(color, side.mul(0.25), groove);
    color = mix(color, cream.mul(0.9), pinstripe);
    //  The rail is shaded round in its colour too, so it reads as a tube
    //  under any light: pale along its upper half, darker toward its foot
    //  and a little past its crown. A clamp rings it at each joint, faded
    //  by its share of a pixel.
    const railAcross = y.sub(railFoot).div(railHeight).clamp(0, 1);
    const crown = band(
        railAcross,
        crownAt,
        crownWidth / 2,
        yPixel.div(railHeight),
    ).mul(readThinShare(crownWidth * railHeight, yPixel));
    const railShade = float(0.62)
        .add(smoothstep(0.05, 0.55, railAcross).mul(0.5))
        .sub(smoothstep(0.8, 1, railAcross).mul(0.16))
        .add(crown.mul(crownLight));
    const clampBand = fadeOut(
        clampWidth / 2,
        float(clampWidth / 2).add(runPixel),
        fromJoint,
    )
        .mul(readThinShare(clampWidth, runPixel))
        .mul(rail);
    const clampSeat = band(
        fromJoint,
        clampWidth / 2 + clampSeatWidth / 2,
        clampSeatWidth / 2,
        runPixel,
    )
        .mul(readThinShare(clampSeatWidth, runPixel))
        .mul(rail);
    const clampDim = mix(float(1), float(clampShade), clampBand).mul(
        float(1).sub(clampSeat.mul(clampSeatShade)),
    );
    color = mix(color, cream.mul(railShade).mul(clampDim), rail);
    // Keep the sand at the seam in the floor's light.
    const face = color.mul(float(1).sub(seamSand));
    material.colorNode = color.sub(face.mul(0.52));
    //  Satin that varies from sheet to sheet and wanders over each, and
    //  the dust matte.
    const satin = float(panelRoughness)
        .add(panelSeed.mul(panelRoughnessSpread))
        .add(wearEven.sub(0.5).mul(satinRoughness));
    material.roughnessNode = mix(
        mix(
            mix(satin, float(matteRoughness), dust.mul(panels)),
            float(matteRoughness),
            max(inHeader, foot),
        ),
        float(railRoughness),
        rail,
    );
    //  The rail reads round: its top leans up to the key and its foot
    //  away.
    const bent = normalize(
        inward.add(
            vec3(0, 1, 0).mul(
                railAcross.mul(2).sub(1).mul(railRound).mul(rail),
            ),
        ),
    );
    material.normalNode = normalize(cameraViewMatrix.mul(vec4(bent, 0)).xyz);
    //  The strip burns in the side's own colour, quieter round the ends.
    const strip = band(y, railFoot + stripAt, stripWidth / 2, yPixel)
        .mul(readThinShare(stripWidth, yPixel))
        .mul(mix(float(stripGlow), float(stripGlow * 0.25), atEnd));
    const stripColor = mix(side, vec3(1), 0.12);
    const highlight = crown.mul(rail).mul(clampDim);
    material.emissiveNode = face
        .mul(0.42)
        .add(stripColor.mul(strip.mul(float(1).sub(clampBand))))
        .add(vec3(0.62, 0.36, 0.15).mul(highlight));
    // The low sun reflects into one driver's eye along the wall.
    // Share the wash after the satin highlight, leaving the metal cap
    // and the sand seam in the direct light.
    const lit = belowCourtBloom();
    const paint = max(rail, seamSand).oneMinus().mul(0.92);
    const finish = matchLight.sunlit
        ? mix(lit.rgb, color.mul(0.84), paint)
        : lit.rgb;
    // Ease out over the upper arc, clear of the lip even where the
    // board continues above a short bend.
    const ringTop = Math.min(curve, lipFoot);
    const marked =
        curve > 0
            ? paintBallRing(
                  finish,
                  readBallRing(fadeOut(ringTop * 0.54, ringTop, y)),
              )
            : finish;
    material.outputNode = vec4(marked, lit.a);
    material.name = "Court base wall";
    return material;
}
