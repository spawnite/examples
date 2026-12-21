import { Color } from "three";
import {
    abs,
    cameraPosition,
    dot,
    float,
    fwidth,
    length,
    max,
    min,
    mix,
    mod,
    normalize,
    positionWorld,
    select,
    sign,
    smoothstep,
    step,
    texture,
    uniform,
    vec2,
    vec3,
    vec4,
} from "three/tsl";
import {
    MeshStandardNodeMaterial,
    type Node,
    type UniformNode,
} from "three/webgpu";
import { readBallRingShape } from "../ball/ballRingShape";
import type { ArenaNumbers } from "../../arena/dimensions";
import { belowCourtBloom } from "../light/courtBloom";
import { courtGrainWidth, readCourtGrains } from "./sandGrain";
import {
    ballAt,
    ballRadius,
    ringRise,
    ballRing,
    matchView,
    sandTone,
} from "./courtTuning";
import { readRippleBand, readSandMacro, readSandMacroShade } from "./sandMacro";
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
export function tone(hex: string) {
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
export const wallShade = 0.62;
// Even light over the open sand. The board seam takes the same tint.
export const openSand = 0.93;
export const sandWarmth = [1.122, 0.942, 0.834] as const;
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
export const patchAirFrom = 5;
export const patchAirTo = 10;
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
export function readBroadFalloff(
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
export function readNetShade() {
    return float(1).sub(
        fadeOut(netShadeHold, netShadeReach, abs(positionWorld.x)).mul(
            netShade,
        ),
    );
}

/** The board's colour cast on the sand before it, `inset` metres from
 *  the wall, at the sand's own luminance, so it tints and neither lifts
 *  nor darkens. Gone under the net, where the halves' colours meet. */
export function castBoardColor(sand: Node<"vec3">, inset: Node<"float">) {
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
export function readSandBase() {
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
export const wallDriftShare = 0.06;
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
export const sandShade = 0.95;
export const footStripShade = 0.5;
export const footEdgeShade = 0.3;

/** The colour of the court's half the point is in: orange at negative x,
 *  blue at positive. */
export function readHalfColor() {
    return select(
        positionWorld.x.lessThan(0),
        tone(courtColors.orange),
        tone(courtColors.blue),
    );
}

/** The team's muted panel near each base, worked into the sand: a share
 *  of the side's colour within `panelReach` of the end wall, so the floor
 *  and the sand banked on the board share it. */
export function tintByEndPanel(sand: Node<"vec3">, halfLength: Node<"float">) {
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
export function readThinShare(width: number, pixel: Node<"float">) {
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
export function readBallRing(coverage: Node<"float">): BallRingMarks {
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
export function paintBallRing(color: Node<"vec3">, ring: BallRingMarks) {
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

/** Metres from a point to the nearest line of a hexagon lattice of
 *  `cell` metres, the point given in its panel's own plane, and the way
 *  across that line, without its sign. */
export function measureLattice(at: Node<"vec2">, cell: number | Node<"float">) {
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
