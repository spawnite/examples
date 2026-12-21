import { DoubleSide } from "three";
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
    fwidth,
    If,
    max,
    min,
    mix,
    mx_noise_float,
    normalize,
    positionWorld,
    select,
    sin,
    smoothstep,
    step,
    uniform,
    vec2,
    vec3,
    vec4,
} from "three/tsl";
import { MeshStandardNodeMaterial, type Node } from "three/webgpu";
import type { ArenaNumbers } from "../../arena/dimensions";
import { belowCourtBloom } from "../light/courtBloom";
import {
    jointTieLean,
    readBoardRunShape,
    type BoardRunShape,
} from "./boardRun";
import {
    readSandMacroAt,
    readSandMacroPlace,
    readSandMacroShade,
} from "./sandMacro";
import {
    tone,
    type FloorShape,
    wallShade,
    openSand,
    sandWarmth,
    patchAirFrom,
    patchAirTo,
    readBroadFalloff,
    readNetShade,
    castBoardColor,
    fadeOut,
    readSandBase,
    wallDriftShare,
    sandShade,
    footStripShade,
    footEdgeShade,
    tintByEndPanel,
    readThinShare,
    readBallRing,
    paintBallRing,
} from "./courtMaterials";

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
export function measureBoardRunNode(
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
export function measureFromJointNode(run: Node<"float">, shape: BoardRunShape) {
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
export function band(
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
