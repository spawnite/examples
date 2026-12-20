import { gameTime } from "@spawnite/engine/nodes";
import {
    abs,
    attribute,
    cameraPosition,
    clamp,
    dot,
    float,
    Fn,
    fract,
    fwidth,
    If,
    length,
    max,
    min,
    mix,
    normalize,
    normalWorld,
    positionWorld,
    pow,
    reflect,
    sin,
    smoothstep,
    texture,
    uniform,
    vec2,
    vec3,
} from "three/tsl";
import { MeshBasicNodeMaterial, type Node } from "three/webgpu";
import type { ArenaNumbers } from "../../arena/dimensions";
import {
    beachRun,
    beachSlope,
    maxDampReach,
    road,
    seaSide,
    waterline,
} from "../../arena/coast";
import { fadeOut } from "../court/courtMaterials";
import {
    groundMapGain,
    groundMapMiddle,
    groundMapSize,
    readGroundMap,
} from "./groundMap";
import { readBeachShade } from "./beachShade";
import { blankGrain, readGrains } from "../court/sandGrain";
import { lobbyLight } from "../light/lobbyLight";
import { bendRadius, frontAxle, tireTrack } from "../car/wheelPath";
import { homeStage } from "../lobby/lobbyStage";
import { readSandRay } from "./sandRay";
import { printLength, printWidth, readTreadPrint } from "../car/treadPrint";
import { readBeachSand } from "./beachSand";
import type { SandMaps } from "../court/sandLook";
import {
    gradedGround,
    hazed,
    readLight,
    readFoamLight,
    readNoiseTile,
    readSky,
    readSunPath,
    tone,
} from "../light/seasideLight";
import {
    lobbyDetail,
    readRagged,
    readShallows,
    readBeachPhase,
    readWashHeight,
} from "./shoreSurf";
import { readFarHills } from "./farHills";

//  The ground's one unlit program: the fair's flat sand and paving, the road,
//  the hills and the peaks, with the wet sand and the wash at the water's
//  edge. It reads the light the rest of the world outside the court reads.

/** The paving round the court: how far it runs along x and out to the sea
 *  and to the land, and the timber deck on the land side. */
const paved = { along: 103, sea: 31, land: 56 };
const deck = { along: 46, from: 26.5 };
/** The paths past the road: from a crossing to the rides' gate, and along the
 *  front of the fair's stalls. Each by its middle and half its size. */
const paths = [
    { x: 52, across: 81, halfX: 4.2, halfAcross: 18 },
    { x: 65, across: 100, halfX: 17, halfAcross: 4 },
    { x: 79, across: 106, halfX: 4.8, halfAcross: 10 },
    { x: -21, across: 86, halfX: 81, halfAcross: 3.6 },
    { x: -97, across: 78, halfX: 11, halfAcross: 8 },
] as const;

const varyingVec3 = (name: string) =>
    attribute(name, "vec3") as unknown as Node<"vec3">;
const varyingFloat = (name: string) =>
    attribute(name, "float") as unknown as Node<"float">;

/** The reach of the foam in metres inland and the sea's height
 * above still water at the foot of the slope. */
export function readWash(at: Node<"vec2">, still: boolean) {
    const seconds = still ? float(0) : gameTime;
    const ragged = readRagged(at, seconds).level(float(0));
    const phase = readBeachPhase(at, ragged, seconds);
    const run = fract(phase.sub(0.1));
    const up = float(1).sub(pow(float(1).sub(clamp(run.div(0.2), 0, 1)), 2));
    const back = pow(clamp(float(1).sub(run.sub(0.2).div(0.36)), 0, 1), 1.6);
    //  Each roller reaches its own height along the shore.
    const reach = ragged.g.mul(0.58).add(1.88);
    return {
        shoreNoise: ragged,
        front: reach.mul(min(up, back)),
        height: readWashHeight(phase, ragged.g),
    };
}

/** Metres inland of the waterline at `at`, as `measureWaterline` reads
 *  it, worked out for each pixel: the land's grid carries the same number
 *  per corner, and the wash's line drawn from it steps along the grid's
 *  triangles. */
function readInland(at: Node<"vec3">, { width }: ArenaNumbers) {
    let out: Node<"float"> = float(Math.max(waterline.out, width / 2 + 15));
    for (const { size, rate, phase } of waterline.swings)
        out = out.add(sin(at.x.mul(rate).add(phase)).mul(size));
    for (const { side, reach, from, to } of waterline.headlands)
        out = out.add(smoothstep(from, to, at.x.mul(side)).mul(reach));
    return out.sub(at.z.mul(seaSide));
}

// The rolling distance is different for the inner and outer wheels.
// Carry the stamp through the join between the bank and the approach.
function readTread(grit: Node<"vec2">, fade: Node<"float">) {
    const track = attribute("track", "vec2") as unknown as Node<"vec2">;
    const side = abs(track.x).sub(frontAxle.halfSpan).add(grit.x.mul(0.002));
    const along = track.y
        .sub(frontAxle.ahead)
        .mul(float(1).add(track.x.sign().mul(frontAxle.halfSpan / bendRadius)))
        .add(grit.y.mul(0.0015));
    const path = fade
        .mul(smoothstep(0.47, 0.58, track.y))
        .mul(fadeOut(tireTrack.fadeStart, tireTrack.end, track.y));
    const coverage = path.mul(
        fadeOut(frontAxle.tire - 0.011, frontAxle.tire, abs(side)),
    );
    const stamp = texture(
        readTreadPrint(),
        vec2(side.div(printWidth).add(0.5), along.div(printLength)),
    ).r;
    // Compacted sand stays dark even when the blocks have filtered
    // away. The low, broken lip is brightest on its sun-facing slope.
    const bank = path.mul(fadeOut(0.008, 0.026, abs(abs(side).sub(0.052))));
    // Sand pushed out of the groove buries the ripples beyond the
    // rubber. Start clearing it before the first block leaves a print.
    const pressed = fadeOut(0.06, 0.14, abs(side)).mul(
        smoothstep(0, 0.55, path),
    );
    return { coverage, bank, stamp, pressed };
}

// Sky fill in the open car shadow. The tires
// and enclosed chassis keep their own occlusion.
const openCastGain = 1.32;

/** The land's material, with the switches the scene's detail turns. */
export function createLandMaterial(
    numbers: ArenaNumbers,
    sand: SandMaps,
    { isStage = false, still }: { isStage?: boolean; still: boolean },
) {
    const at = positionWorld;
    const xz = vec2(at.x, at.z);
    const tile = readNoiseTile();
    const coarse = texture(tile, xz.div(52));
    const fine = texture(tile, xz.div(7));
    const eye = length(at.sub(cameraPosition));
    // A parked car turns its patch with it. Its world normal and distance
    // from the sea keep the grain, wet edge and light continuous.
    const normal = isStage ? normalWorld : normalize(varyingVec3("normal"));
    //  The land's own colour, broken up at two sizes.
    const inlandAtPixel = readInland(at, numbers);
    const inland = isStage ? inlandAtPixel : varyingFloat("inland");
    const isPeak = smoothstep(3000, 3100, inland);
    //  Beds of rock run level round the peaks, where the ground's grain would
    //  be drawn out down their sides.
    const beds = texture(tile, vec2(at.x.add(at.z).div(260), at.y.div(58)));
    //  And cracks run down them.
    const cracks = texture(
        tile,
        vec2(at.x.mul(0.6).add(at.z).div(120), at.y.div(430)),
    );
    const mottle = mix(
        coarse.r.mul(0.6).add(fine.g.mul(0.4)).add(0.5),
        beds.r
            .mul(0.75)
            .add(beds.g.mul(0.35))
            .add(0.45)
            .mul(smoothstep(0.34, 0.5, cracks.g).mul(0.5).add(0.5)),
        isPeak,
    );
    const cover = isStage
        ? float(0)
        : smoothstep(
              0.46,
              0.54,
              varyingFloat("cover")
                  .add(coarse.g.sub(0.5).mul(0.3))
                  .add(fine.g.sub(0.5).mul(0.1)),
          );
    //  Up the hills the grass goes over to woods, drawn as their crowns.
    const crowns = texture(tile, xz.div(38));
    const wooded = smoothstep(
        0.4,
        0.56,
        coarse.r.mul(0.5).add(smoothstep(10, 60, at.y).mul(0.42)),
    ).mul(float(1).sub(isPeak));
    const grass = mix(
        mix(
            tone("#3c5944"),
            tone("#85904f"),
            smoothstep(0.28, 0.71, coarse.r.mul(0.74).add(fine.g.mul(0.26))),
        ),
        mix(
            tone("#1d3836"),
            tone("#3d5847"),
            mix(
                smoothstep(0.36, 0.64, crowns.g),
                smoothstep(0.3, 0.7, coarse.r).mul(0.7),
                smoothstep(240, 480, eye),
            ),
        ),
        wooded,
    );
    const across = at.z.mul(-seaSide);
    const along = abs(at.x);
    //  The paving, in two-metre slabs, and the timber deck, in planks. The
    //  joints go where they would be thinner than a pixel.
    const isPaved = fadeOut(paved.along, paved.along + 0.3, along)
        .mul(fadeOut(paved.land, paved.land + 0.3, across))
        .mul(smoothstep(-paved.sea - 0.3, -paved.sea, across));
    const onPath = paths
        .map(({ x, across: middle, halfX, halfAcross }) =>
            fadeOut(halfX - 0.3, halfX, abs(at.x.sub(x))).mul(
                fadeOut(halfAcross - 0.3, halfAcross, abs(across.sub(middle))),
            ),
        )
        .reduce((all, one) => max(all, one));
    //  On the home, the bare beach near the eye takes the court's
    //  photographed sand, its grain on the colour and its relief in the
    //  light, picked between two of its samples by the tile's own coarse
    //  noise. Every other screen keeps the land's own tile.
    const beachShown = uniform(0);
    const exposed = float(1)
        .sub(max(cover, wooded))
        .mul(float(1).sub(isPeak))
        .mul(float(1).sub(max(isPaved, onPath)));
    // Sand blown up against the boards covers the edge of the paving.
    const bareBeach = isStage
        ? exposed
        : max(exposed, varyingFloat("cover").negate());
    const { ray, shore, shoreUv, parked } = readSandRay();
    // Near the sea the parked patch loses its relief. Carry the same
    // grain onto the exposed strip without touching the tread.
    const seaward = fadeOut(-0.22, -0.1, shore);
    // A page that only plays binds a blank texel here. It never makes
    // the tile, which takes 5.6 MB on the card.
    const looseTile = texture(blankGrain, shoreUv);
    const beach = readBeachSand(
        sand,
        tile,
        xz,
        eye,
        ray,
        bareBeach.mul(beachShown),
    );
    let color: Node<"vec3"> = mix(
        isStage ? tone("#b89672") : varyingVec3("color"),
        grass,
        max(cover, wooded),
    )
        .mul(mottle)
        .mul(beach.x);
    const bare = color;
    const isDeck = fadeOut(deck.along, deck.along + 0.2, along).mul(
        smoothstep(deck.from - 0.2, deck.from, across),
    );
    const joint = (value: Node<"float">, size: number, width: number) => {
        const wide = fwidth(value).mul(1.2);
        const fromEdge = float(0.5)
            .sub(abs(fract(value.div(size)).sub(0.5)))
            .mul(size);
        return fadeOut(0, 1, fromEdge.sub(width).div(max(wide, 0.02))).mul(
            fadeOut(size * 0.25, size * 0.6, wide),
        );
    };
    //  Small slabs, no two alike, in fields 16 m wide with a paler border of
    //  long ones between.
    const border = float(1).sub(
        smoothstep(
            0.06,
            0.075,
            float(0.5).sub(
                max(
                    abs(fract(at.x.div(16)).sub(0.5)),
                    abs(fract(at.z.div(16).add(0.25)).sub(0.5)),
                ),
            ),
        ),
    );
    const own = fract(
        sin(dot(xz.div(1).floor(), vec2(12.9898, 78.233))).mul(43758.5453),
    );
    const slabs = mix(
        mix(tone("#75675f"), tone("#83746a"), own.mul(fadeOut(40, 110, eye))),
        tone("#96867c"),
        border.mul(0.22),
    )
        .mul(mix(float(0.88), float(1.08), smoothstep(0.36, 0.64, coarse.g)))
        .mul(
            float(1).sub(
                max(joint(at.x, 1, 0.015), joint(at.z, 1, 0.015)).mul(0.14),
            ),
        );
    //  The deck's boards, bleached where the sun and feet wore them and dark
    //  where they stay damp.
    const planks = mix(
        tone("#74645a"),
        tone("#928378"),
        smoothstep(0.4, 0.62, coarse.r).mul(0.6),
    )
        .mul(
            fract(sin(at.z.div(0.8).floor().mul(12.9)).mul(4375.5))
                .mul(0.16)
                .add(0.86),
        )
        .mul(float(1).sub(joint(at.z, 0.8, 0.02).mul(0.26)));
    color = mix(color, mix(slabs, planks, isDeck), max(isPaved, onPath));
    //  Sand blown off the beach over the paving's sea edge, in one drift whose
    //  lip shades the stone beside it.
    const fromLip = across
        .add(paved.sea - 2.4)
        .add(coarse.r.sub(0.5).mul(11))
        .add(fine.r.sub(0.5).mul(1.6));
    color = mix(
        color.mul(
            float(1).sub(fadeOut(0, 1.5, fromLip).mul(isPaved).mul(0.26)),
        ),
        bare,
        fadeOut(-0.7, 0.9, fromLip).mul(isPaved),
    );
    //  The coast road: dark, a pale line along each edge and dashes down
    //  its middle, and a pavement each side.
    const bend = smoothstep(road.from, road.to, along).mul(road.bend);
    const fromRoad = abs(across.sub(float(road.out).sub(bend)));
    const onGround = float(1).sub(isPeak);
    const soft = max(fwidth(fromRoad), 0.03);
    const within = (edge: number) =>
        fadeOut(0, 1, fromRoad.sub(edge).div(soft).add(0.5)).mul(onGround);
    const dash = fadeOut(0.45, 0.5, abs(fract(at.x.div(9)).sub(0.5)).mul(2));
    //  The crossing's broad stripes lead to the gate.
    const crossing = fadeOut(2.4, 2.5, abs(at.x.sub(paths[0].x)))
        .mul(within(road.halfWidth - 0.5))
        .mul(fadeOut(0.5, 0.56, abs(fract(across.div(1.2)).sub(0.5)).mul(2)));
    const lines = max(
        max(
            within(road.halfWidth - 0.25).sub(within(road.halfWidth - 0.45)),
            within(0.12).mul(dash),
        ),
        crossing,
    );
    const kerb = within(road.halfWidth + 0.48);
    const verge = mix(slabs, tone("#b29e83"), kerb);
    color = mix(color, verge, within(road.halfWidth + 6.1));
    //  Patched and worn, with dust along its gutters and what is left of its
    //  paint.
    const dusty = smoothstep(road.halfWidth - 2.2, road.halfWidth, fromRoad)
        .mul(smoothstep(0.3, 0.7, fine.g.add(coarse.r).mul(0.5)))
        .mul(0.36);
    color = mix(
        color,
        mix(
            mix(
                tone("#383a4b"),
                tone("#414354"),
                smoothstep(0.3, 0.7, coarse.r),
            ),
            tone("#625d68"),
            dusty,
            //  Matte: its patches stay close in tone, or it reads as wet.
        ).mul(mix(float(0.94), mottle, 0.3)),
        within(road.halfWidth),
    );
    color = mix(
        color,
        tone("#8f8794"),
        lines.mul(smoothstep(0.3, 0.6, fine.g).mul(0.26).add(0.48)),
    );
    // The wash runs from the sea up the 1:5 slope. Let neighbouring
    // waves leave different high-water marks, short of the parked cars.
    // The coarse match grid carries its own distance up the slope.
    // The merged trees and bare rock carry a large inland value
    // even when they stand on an island. Keep that mask intact.
    const exact = mix(
        inland,
        inlandAtPixel,
        lobbyDetail.mul(fadeOut(3, 4, inland)),
    );
    const onWaterline = vec2(at.x, at.z.add(exact.mul(seaSide)));
    const wash = readWash(onWaterline, still);
    const grain = fine.r.sub(0.5);
    const scallop = coarse.g.sub(0.5);
    const highWater = clamp(
        scallop
            .mul(1.3)
            .add(sin(at.x.mul(0.37)).mul(0.32))
            .add(2.08),
        1.43,
        maxDampReach,
    );
    // The tower sees the slope edge-on. Carry the damp mark over the
    // lip onto the empty match beach. At Home the bank holds parked
    // cars, so the wet sand stops on the slope.
    const reach = highWater.mul(mix(float(2.18), float(1), lobbyDetail));
    const depth = exact.add(grain.mul(0.46));
    const stain = fadeOut(reach.mul(0.77), reach.add(0.09), depth);
    const wet = stain.mul(
        mix(
            float(1),
            fadeOut(maxDampReach - 0.17, maxDampReach, exact),
            lobbyDetail,
        ),
    );
    // On Home the moving sea mesh itself runs up the slope.
    // Elsewhere the flat sea meets land 2 cm below its nominal height.
    const contact = wash.height.mul(lobbyDetail).add(0.02).div(beachSlope);
    const run = wash.front.mul(reach.sub(0.33).div(maxDampReach));
    // Small pockets of water stay between waves. Use the beach's
    // fixed noise so the resting edge breaks around the same sand.
    const pocket = sin(at.x.mul(1.16).add(coarse.r.mul(7)).add(grain.mul(1.6)));
    const rest = smoothstep(-0.8, 1, pocket).mul(0.88).add(0.12);
    const distance = exact
        .sub(max(contact.add(rest), run))
        .add(grain.mul(0.22))
        .add(fine.g.sub(0.5).mul(0.28));
    const film = fadeOut(-0.05, 0.09, distance).mul(wet);
    const lace = fadeOut(0.02, 0.22, abs(distance))
        .mul(smoothstep(0.33, 0.69, fine.b.add(grain.mul(0.7))))
        .mul(smoothstep(0, 0.55, run).mul(0.56).add(0.28))
        .mul(wet);
    // Wet grains retain the warm sand hue below the sky reflection.
    const absorption = vec3(0.59, 0.5, 0.41);
    color = mix(color, color.mul(absorption), wet);
    //  Lit as the world outside the court is, with the fair's pools and the
    //  shade at its feet.
    const spot = xz.sub(vec2(0, groundMapMiddle)).div(groundMapSize).add(0.5);
    const inMap = fadeOut(
        0.46,
        0.5,
        max(abs(spot.x.sub(0.5)), abs(spot.y.sub(0.5))),
    );
    const laid = texture(readGroundMap(), spot);
    const shut = laid.a.mul(inMap);
    //  The relief lies on bare sand alone, off the road too.
    const relief = float(1).sub(within(road.halfWidth + 2.2));
    const sandNormal = normalize(
        normal.add(vec3(beach.y.negate(), 0, beach.z.negate()).mul(relief)),
    );
    const light = readLight(sandNormal, at, numbers)
        .mul(float(1).sub(shut.mul(0.62)))
        .add(laid.rgb.mul(groundMapGain).mul(inMap));
    let shown: Node<"vec3"> = color.mul(light);
    // At a raised point, trace the sun ray back to the plane used
    // by the bake. Keep the local foot on the actual post.
    const [sx, sy, sz] = lobbyLight.sun.direction;
    const rise = clamp(at.y.add(0.02), 0, 0.35);
    const projected = xz.sub(vec2(sx / sy, sz / sy).mul(rise));
    // The upper third of the map belongs to contacts. Reading the
    // whole range twice would leave a second cast on each raised bank.
    const foot = readBeachShade(xz);
    const shade = max(
        min(readBeachShade(projected), 0.65),
        foot.mul(smoothstep(0.65, 0.72, foot)),
    );
    const open = fadeOut(0, 0.59, shade);
    const cast = isStage
        ? (attribute("sunlight", "vec3") as unknown as Node<"vec3">)
        : vec3(1);
    const sunlight = cast.x.mul(open);
    // Both sides of the join take the same beach slope. The land's
    // coarse interpolated normal would draw a line through the wet film.
    const slope = fadeOut(beachRun - 0.15, beachRun + 0.25, inlandAtPixel).mul(
        -beachSlope,
    );
    const land = mix(
        vec3(0, 1, slope),
        normal,
        smoothstep(4, 6, inlandAtPixel).mul(smoothstep(5.6, 7.9, eye)),
    );
    // The loose grains carry their own slopes where the raised foreground
    // ends. Flatten them in the wash and fade before the first tread.
    const shoreDetail = parked
        .mul(seaward)
        .mul(fadeOut(beachRun, 3.65, inlandAtPixel))
        .mul(fadeOut(8, 14, eye))
        .mul(float(1).sub(wet.mul(0.5)));
    const looseGrain = looseTile.rgb.sub(0.5);
    // The camera sees the beach edge-on beyond the front axle. Fade
    // the broad slopes where the finer grains start to carry the light.
    const middle = parked
        .mul(smoothstep(3.1, 4.15, inlandAtPixel))
        .mul(smoothstep(3.25, 6.5, eye))
        .mul(fadeOut(13, 42, eye));
    const shoreTilt = looseGrain.yx.mul(
        shoreDetail.mul(0.16).add(middle.mul(0.084)),
    );
    const sandFace = normalize(
        (isStage ? normal.add(vec3(0, 0, slope)) : land)
            .sub(vec3(beach.y, 0, beach.z).mul(float(1).sub(middle.mul(0.63))))
            .add(vec3(shoreTilt.x, 0, shoreTilt.y)),
    );
    let face = sandFace;
    let surface = beach.x.mul(mix(float(1), mottle, 0.23));
    let glint: Node<"float"> = float(0);
    let tread: Node<"float"> = float(0);
    let rim: Node<"float"> = float(0);
    let grainStrength = middle.mul(0.62);
    if (isStage) {
        const detail = attribute(
            "sandDetail",
            "vec2",
        ) as unknown as Node<"vec2">;
        const grit = texture(readGrains(), xz.div(2.65));
        const { coverage, bank, stamp, pressed } = readTread(
            grit.xy.sub(0.5),
            detail.x,
        );
        const disturbed = max(detail.y, bank.mul(0.45));
        const near = fadeOut(3.25, 6.5, eye).mul(detail.x);
        const loose = float(1).sub(coverage.mul(0.8));
        const untracked = near.mul(pressed.oneMinus()).mul(cast.y);
        // Keep the larger chips in sand turned up by the tires.
        // The loose surface gets its fine relief from the fixed eye.
        const chip = grit.a.mul(disturbed.mul(0.58).add(0.1));
        // The larger gusts bend the crests and change their spacing.
        // Small patches of still sand break up the long rows.
        const gust = texture(tile, xz.mul(vec2(0.67, 0.44)));
        const phase = at.x
            .sub(at.z.mul(0.68))
            .mul(32)
            .add(gust.r.mul(8))
            .add(fine.g.mul(9))
            .add(gust.g);
        const comb = sin(phase).add(sin(phase.mul(2)).mul(0.3));
        const ripple = comb
            .mul(smoothstep(0.12, 0.73, gust.g))
            .mul(fadeOut(0.65, 2.8, fwidth(phase)))
            .mul(untracked)
            .mul(fadeOut(1.35, 3.4, eye).mul(0.015).add(0.032));
        const tilt = looseGrain.yx
            .mul(near.mul(0.115))
            .add(vec2(1, -0.68).mul(ripple))
            .add(grit.xy.sub(0.5).mul(chip.add(0.076)).mul(detail.x))
            .mul(loose);
        const raked = mix(sandFace, normal, near.mul(0.88));
        face = normalize(raked.add(vec3(tilt.x, 0, tilt.y)));
        const edge = smoothstep(
            0,
            0.21,
            dot(normal, vec3(...lobbyLight.sun.direction)).sub(
                lobbyLight.sun.direction[1],
            ),
        );
        surface = mix(surface, float(1), near.mul(0.38))
            .mul(looseGrain.z.mul(near).mul(0.51).mul(loose).add(1))
            .mul(
                grit.z
                    .sub(0.5)
                    .mul(chip.add(0.16))
                    .mul(detail.x)
                    .mul(loose)
                    .add(1),
            )
            .mul(mix(float(1), stamp.mul(0.39).add(0.34), coverage))
            .mul(bank.mul(edge.mul(0.9).sub(0.29)).add(1))
            .mul(float(1).sub(varyingFloat("shade")))
            .mul(gust.r.sub(0.7).mul(untracked).mul(0.43).add(1));
        grainStrength = grainStrength.add(near.mul(loose).mul(0.4));
        rim = bank
            .mul(edge)
            .mul(sunlight)
            .mul(smoothstep(0.28, 0.72, grit.z));
        glint = smoothstep(0.1, 0.23, looseGrain.z)
            .mul(near)
            .mul(loose)
            .mul(smoothstep(0.07, 0.24, looseGrain.y))
            .add(
                chip
                    .mul(smoothstep(0.47, 0.78, grit.g))
                    .mul(near)
                    .mul(loose)
                    .mul(0.75),
            )
            .add(bank.mul(edge).mul(grit.z).mul(1.65));
        // A low sun leaves the whole floor behind the mesh lip. The
        // fine ridges between blocks still catch warm light bounced
        // off the bank. Keep that fill out of contact and prop shadows.
        tread = stamp
            .mul(1.7)
            .add(0.08)
            .mul(coverage)
            .add(bank.mul(edge.mul(1.35).add(0.12)).mul(grit.z))
            .mul(cast.y.mul(open));
    }
    // Rough sand presents many small faces to a grazing sun. Integrate
    // their cosine response over the spread on either side of level.
    // Let the wider slopes shape the light even when the grains
    // within one pixel face in several directions.
    const broadSlope = isStage
        ? float(0)
        : smoothstep(6, 9, eye).mul(smoothstep(4, 5, inlandAtPixel));
    // Start at the foot of the dry bank, below the first crest.
    // Keep the normal's own light on the folds in front of the kiosk.
    const ahead = at.x.sub(homeStage.eye.x);
    const baked = isStage
        ? float(0)
        : smoothstep(maxDampReach, beachRun + 0.25, inlandAtPixel)
              .mul(smoothstep(7.5, 8.6, ahead))
              .mul(fadeOut(14, 20, inlandAtPixel))
              .mul(smoothstep(-1, 0, varyingFloat("cover")));
    const bankTilt = dot(normal.xz, vec2(sx, sz));
    const toward = dot(face, vec3(sx, sy, sz)).add(
        clamp(bankTilt.mul(2.6), -0.075, 0.14).sub(bankTilt).mul(broadSlope),
    );
    const grazing = smoothstep(
        -0.23,
        0.22,
        toward.sub(lobbyLight.sun.direction[1]),
    ).mul(sunlight);
    const sun = vec3(...lobbyLight.sun.linear);
    const sky = vec3(...lobbyLight.sky.linear);
    const bounce = vec3(...lobbyLight.sand.linear);
    // A slope sees sand on the low side. On level ground tiny cavities
    // between the grains occlude some of the sky, even in open shade.
    const indirect = mix(bounce, sky, face.y.mul(0.5).add(0.5)).mul(
        mix(tone(lobbyLight.shade), vec3(1), float(0.56)),
    );
    // A single diffuse response across the two meshes. Only the car
    // screens the warm horizon without also blocking the overhead sky.
    const castFill = isStage
        ? mix(
              float(1),
              float(openCastGain),
              float(1)
                  .sub(cast.y)
                  .mul(smoothstep(0.95, 1, cast.z)),
          )
        : float(1);
    const fill = indirect
        .mul(mix(vec3(0.52, 0.55, 1.21), vec3(0.68, 0.64, 0.99), parked))
        .mul(cast.z)
        .mul(castFill);
    const direct = sun.mul(vec3(1.29, 1.13, 0.84));
    // Apply the metre-scale colour baked into the bank only in open
    // sunlight. The static kit and the cars keep their own cool casts.
    const bankLight = isStage
        ? vec3(1)
        : mix(
              vec3(1),
              varyingVec3("color").div(tone("#b89672")),
              baked.mul(sunlight),
          );
    // Leave the orange to the setting sun. In open shade keep the
    // warmer bounce from the surrounding beach.
    const quartz = mix(
        tone("#ffb975"),
        tone("#f5dbac"),
        smoothstep(0.07, 0.49, grazing),
    );
    const litGrains = mix(tone("#ffb771"), quartz, parked)
        .mul(bankLight)
        .mul(fill.add(direct.mul(grazing)))
        .add(
            sun
                .div(lobbyLight.sun.gain)
                .mul(glint.mul(sunlight).mul(1.35).add(tread)),
        )
        .mul(surface);
    // The live court keeps its sky reflection and slow wash.
    const toEye = normalize(cameraPosition.sub(at));
    const mirrored = reflect(toEye.negate(), vec3(0, 1, 0));
    const grazingEye = float(1).sub(max(toEye.y, 0));
    const gloss = pow(grazingEye, 3).mul(wet);
    const reflection = readSky(mirrored);
    shown = mix(shown, reflection, gloss.mul(0.06).add(film.mul(0.21)));
    const shallow = readShallows(wash.shoreNoise);
    // Keep the join submerged at low water. Farther up the slope,
    // let the teal reflection drain with the foam front.
    const depthBlend = fadeOut(0.12, 2.6, exact).mul(
        max(fadeOut(0.12, 0.4, exact), film),
    );
    const pooling = film.mul(fine.g.mul(0.5).add(0.2));
    shown = mix(
        shown,
        shallow,
        max(depthBlend, pooling)
            .mul(lobbyDetail.oneMinus())
            .mul(fadeOut(60, 110, eye)),
    );
    shown = mix(shown, vec3(1.22, 1.34, 1.38), lace.mul(fadeOut(90, 220, eye)));
    const material = new MeshBasicNodeMaterial({ fog: false });
    //  Mist lies at the hills' feet, and higher up they keep more of their
    //  own colour, so each stands out against the next and the sky.
    shown = shown.mul(mix(float(1), float(0.46), isPeak));
    const aired = hazed(
        shown,
        at,
        mix(
            mix(float(0.9), float(0.6), smoothstep(6, 110, at.y)),
            float(0.9),
            isPeak,
        ),
    );
    // The night grade limits the court surroundings. Daylit sand
    // needs the full range up to the engine's own tone curve.
    const ground = gradedGround(readFarHills(aired, at, eye)).mul(
        float(1).sub(shut.mul(0.4).mul(fadeOut(65, 160, eye))),
    );
    material.colorNode = Fn(() => {
        const out = ground.toVar();
        If(beachShown.greaterThan(0.5), () => {
            // The fair's coarse occlusion supplies distant shade. Nearby,
            // keep the sky fill in cast shadows and lose it only at a foot.
            const occlusion = max(
                shut.mul(0.3),
                smoothstep(0.43, 1, shade).mul(0.5),
            );
            // A square meter of beach can be only a pixel high but
            // hundreds wide. Lay the smallest marks on rays from the
            // fixed home eye, so they break up the wind rows and stay
            // pinned as the live camera drifts.
            const along = ray.x.add(ray.y.mul(0.16));
            const depth = ray.y.sub(ray.x.mul(0.16));
            const scatter = mix(
                texture(tile, vec2(along.mul(4.1), depth.mul(5.4))).level(
                    float(0),
                ),
                texture(tile, vec2(along.mul(7.9), depth.mul(8.6))).level(
                    float(0),
                ),
                smoothstep(3.9, 6, eye).mul(0.65),
            ).toVar();
            const speck = scatter.ba.sub(0.5);
            const coastDetail = max(
                smoothstep(2.75, 4.6, eye).mul(0.74).add(0.26),
                fadeOut(3.9, 4.55, inlandAtPixel),
            );
            const flecks = speck.y.mul(0.98).add(scatter.g.sub(0.5).mul(0.84));
            const shoreTone = looseGrain.z.mul(shoreDetail.mul(0.42).add(0.72));
            // Past the tires, keep the crests wide enough to resolve at
            // the low Home eye. Vary their spacing with the grain.
            const wind = ray.y.sub(ray.x.mul(0.084));
            const drift = sin(
                wind.mul(810).add(scatter.r.mul(7)).add(fine.r.mul(5)),
            );
            const banks = drift
                .mul(0.083)
                .add(scatter.r.sub(0.58).mul(0.34))
                .add(speck.y.mul(0.27));
            const grains = litGrains.mul(banks.mul(middle).add(1)).mul(
                mix(flecks, shoreTone, seaward)
                    .mul(coastDetail)
                    .mul(0.46)
                    .mul(float(1).sub(broadSlope.mul(0.22)))
                    .add(1),
            );
            // Roll off the brightest grains, well below the lobby's bloom.
            // A hard clip loses the texture on every sunlit bank.
            const luma = dot(grains, vec3(0.2126, 0.7152, 0.0722));
            const excess = max(luma.sub(0.85), 0);
            const loss = excess.mul(excess).div(excess.add(0.38));
            // Keep the small differences between grains on a bright crest.
            // Rolling these off with the broad slopes smooths the sand flat.
            const mineral = looseGrain.z.add(looseGrain.y.mul(0.48));
            const dry = grains
                .mul(float(1).sub(loss.div(max(luma, 0.001))))
                .add(sun.mul(rim.mul(0.58)))
                .mul(mineral.mul(grainStrength).add(1))
                .mul(float(1).sub(occlusion))
                .toVar();
            const beachColor = dry.toVar();
            // Only the empty bank beyond the last parking spot can
            // carry the cooler color of the slope over its top.
            const lip = smoothstep(12.5, 18, ahead);
            const dampBank = fadeOut(
                1.35,
                beachRun,
                exact.sub(lip.mul(grain.add(1.62))),
            ).mul(parked);
            const damp = max(wet, dampBank);
            If(damp.greaterThan(0).and(beach.w.greaterThan(0)), () => {
                // The ebb leaves a thin, broken film behind the front.
                // Keep it on the slope and let the sand show between runs.
                const swash = distance
                    .sub(scatter.r.sub(0.5).mul(0.94))
                    .sub(scatter.g.sub(0.5).mul(0.35))
                    .sub(pocket.mul(0.17));
                const pool = fadeOut(-0.34, 0.35, swash).mul(parked).mul(wet);
                const water = mix(film, pool, parked);
                const wetGrains = dry
                    .mul(absorption)
                    .mul(mix(vec3(1), vec3(0.76, 0.93, 1.08), parked));
                const sheen = dampBank
                    .mul(grazingEye)
                    .mul(scatter.g.mul(0.46).add(0.32).add(pool.mul(0.16)));
                const sparkle = readSunPath(toEye.negate(), scatter.g)
                    .mul(water)
                    .mul(dampBank)
                    .mul(0.37);
                const foam = readFoamLight(at).mul(1.62);
                const bubbles = smoothstep(
                    0.24,
                    0.72,
                    scatter.g.add(flecks.mul(0.38)),
                );
                const fringe = fadeOut(0.035, 0.21, abs(swash))
                    .mul(smoothstep(0.18, 0.64, scatter.g.add(speck.x)))
                    .mul(wet)
                    .mul(parked);
                const froth = max(lace, fringe)
                    .mul(bubbles.mul(0.71).add(0.29))
                    .mul(fadeOut(90, 220, eye));
                // The film only carries a sharp sun reflection where
                // the water reaches. Damp grains keep the sky tint.
                const sheet = mix(
                    mix(wetGrains, tone("#238e94"), water.mul(0.44)),
                    mix(reflection, shallow, pool.mul(0.43)),
                    sheen,
                ).add(sparkle);
                beachColor.assign(mix(dry, mix(sheet, foam, froth), damp));
            });
            // Keep the bar's shadow and the wet slope's sky tint
            // as the sand scan gives way to the coarser beach.
            const far = mix(
                out.mul(float(1).sub(shade.mul(bareBeach).mul(0.68))),
                reflection,
                dampBank.mul(0.68).mul(fadeOut(60, 78, eye)),
            );
            out.assign(mix(far, beachColor, beach.w.mul(relief)));
        });
        return out;
    })();
    material.name = "Land";
    const showBeach = (shown: boolean) => {
        beachShown.value = shown ? 1 : 0;
        if (shown) looseTile.value = readGrains();
    };
    return { material, looseTile, showBeach };
}
