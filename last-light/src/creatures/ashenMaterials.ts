import {
    type DataTexture,
    type Texture,
    Vector2,
    Vector3,
    Vector4,
} from "three";
import {
    atan,
    attribute,
    cameraViewMatrix,
    float,
    floor,
    Fn,
    hash,
    If,
    length,
    max,
    min,
    fract,
    fwidth,
    mix,
    normalGeometry,
    sin,
    normalView,
    positionViewDirection,
    positionGeometry,
    positionView,
    positionWorld,
    select,
    smoothstep,
    vec2,
    step,
    texture,
    uniform,
    uv,
    vec3,
    vec4,
} from "three/tsl";
import { MeshPhysicalNodeMaterial, type Node } from "three/webgpu";
import { readSmokeFractal } from "../register/noise";
import { gameTime, inverseExposure } from "@spawnite/engine/nodes";
import { nightScreenExposure } from "../scenes/forestLooks";
import {
    ashenBurn,
    ashenGlow,
    ashenGlowColours,
    ashenPaintedFire,
    lanternHue,
    readCoalFire,
    readGlowLife,
    readHuedFire,
    readMarkedFire,
    type Segment,
} from "./ashenGlow";
import { ashenCold, ashenColdColour, ashenWhiteHot } from "./ashenTell";
import { ShadeKind } from "../night/shades";
import type { CreatureFile } from "./kinds";
import {
    createSkinning,
    goldColour,
    readTears,
    readFlareGold,
    readUnravel,
    reachOfUpright,
    record,
    shadeRecords,
    tearBand,
    tearLight,
} from "./shadeMaterials";

//  The Ashen's solid body: its own painted colour map, char with its pale
//  ash plates dulled, whose painted embers give off light: the skull's
//  seams most, the chest's scar dimly. It rides the same baked bones and
//  records as every creature (`shadeMaterials.ts`).

/** Luminance of the painted embers at rest, at the spark's strength of 1,
 *  the same in every scheme so only the hue differs, and what the tell's
 *  heat adds at the release. The head's: the skull's seams, the weak
 *  spot. Then the rest of the body's. The chest's crack, its veins and
 *  the eyes' rings are `ashenGlow`'s, and the eyes' points its draw's. */
const emberLuminance = {
    head: { rest: 0.08, tell: 0.4 },
    body: { rest: 0.14, tell: 0.25 },
};
/** How far a weak spot's hit lifts the struck head, per unit of its
 *  flare's lift (2.8 at the hit): its embers by `embers` times their rest,
 *  so a head hit lights the head from 0.08 to about 0.75, and the eyes'
 *  rings by `eyes` of the tell's heat. */
const weakSpotHead = { embers: 3, eyes: 0.4 };
/** The white-hot candidate: its colour at the peak, and the light the
 *  heat adds there, over the bloom threshold. */
const whiteHotColour = vec3(1, 0.78, 0.58);
const whiteHotLuminance = 1.6;
/** The painted embers' light in the lip's colour for each unit of their
 *  luminance above, so the skull's crack at rest burns at about the
 *  lip's own light. */
const paintedLight = 1;

/** How much the painted colour map's light is lifted for the albedo: the
 *  map's char sits near black, which drops out at night and in the Deep,
 *  where the concept's is a dark warm brown with pale ash plates. */
const albedoLift = 1.35;
/** The soot from the feet up: the share of the albedo kept at the feet,
 *  and the bind-space heights over which it climbs to all of it, so the
 *  body's light value sits on the chest and the head, round the scar. */
const soot = { feet: 0.5, from: 0.15, to: 1.15 };

/** The redness over which the skull's painted crack gives off light, none
 *  to all: its reddest middle, so it draws as a seam, not a band, and the
 *  redness from which its rim chars. */
const skullSeam = { rim: 0.18, from: 0.3, to: 0.5 };
/** The map's pale plates: the light value past which they dull, none to
 *  the most, the most share taken, and the burnt grey they dull to. */
const ashPlates = {
    from: 0.07,
    to: 0.3,
    share: 1,
    colour: [0.09, 0.072, 0.06] as const,
    /** The share of its light the skull keeps. */
    skull: 0.45,
};

/** The warden's wood: its own map's grey-brown bark, its contrast
 *  stretched about the map's middle value so the plates' edges and grain
 *  read, lifted a little and barely warmed, so it reads as weathered wood
 *  by day and under the lantern rather than as char or as orange. */
const wardenWood = {
    middle: 0.3,
    contrast: 1.15,
    lift: 1.25,
    tint: [1, 0.96, 0.92] as const,
    /** The map's red-brown plates turned toward a charred grey-brown by
     *  `share` of their colour, so at night the bark reads as weathered
     *  wood and not as red shards: the grey-brown's tint over the plate's
     *  light value. */
    grey: { share: 0.5, tint: [1.35, 0.93, 0.62] as const },
    /** The bark's light kept, so under a lantern it reads a step darker
     *  than the keeper's coat, as the concept holds the two. */
    dim: 0.55,
    /** The bark's brightest light value, so under the plaza's lanterns a
     *  pale plate reads as mid-brown worn wood, as the concept's trunk,
     *  and not as bleached bone. */
    most: 0.16,
    /** Char under the ash on the face and antlers. The share of the
     *  head paint it takes, its tint over the wood and how far the
     *  light value lifts, between `least` and `most`. */
    skull: {
        share: 0.9,
        tint: [1.3, 0.62, 0.42] as const,
        lift: 0.9,
        most: 0.13,
        least: 0.035,
        /** The skull's darkest grain, its cracks and sockets, glows from
         *  inside as the chest does: where the map's light value runs
         *  below `light`, full by `dark`, at `rest` of the lip's light,
         *  and `tell` more with the head's heat. */
        embers: { dark: 0.06, light: 0.085, rest: 0.6, tell: 1.6 },
        /** Round each socket the cracks keep `share` of their glow out to
         *  `near` metres, all of it by `far`, so the eyes stand out of
         *  them as the face's two hot points: `far` takes in the cracks
         *  running down the cheeks, which outshone the eyes at 12 m. */
        sockets: { near: 0.06, far: 0.16, share: 0.25 },
        /** By day the glow fades as the frame's exposure rises past the
         *  night's: full at `night` of the night's inverse exposure, none
         *  at `day`, so the cracks read as char in the sun and not as
         *  pale marks (noon's is about 0.5). */
        daylight: { day: 0.6, night: 0.95 },
    },
    /** The antlers grow out of the wood: from `from` metres up, where they
     *  leave the skull, to `to`, the skull's char gives way to the bark's
     *  colour by `share`, and from `pale` they take the skull's char again
     *  at their tips by `tip`, the baked antlers' top at 1.9 m. Only
     *  `aside` metres off the middle and on, so the skull's crown, which
     *  rises to 1.82 m between them, keeps the skull's char. */
    antlers: {
        from: 1.7,
        to: 1.73,
        pale: 1.84,
        tip: 1.9,
        share: 0.85,
        aside: [0.06, 0.1] as const,
    },
    /** The robe's faces turned up to the night sky, most in a kneel or a
     *  stride, sit in their own shadow, which the bark's paint, made in
     *  one pose, cannot hold: below `low` metres up, fading out by
     *  `high`, a face turned up past `from` keeps `light` of its colour
     *  by `to`. The root feet, painted below `root[0]` in the colour's
     *  alpha, stay lit. */
    fold: {
        from: 0.2,
        to: 0.7,
        low: 1.0,
        high: 1.25,
        root: [0.85, 0.95] as const,
        light: 0.3,
        /** The robe's lining, its faces turned in toward the body's
         *  middle, shows where a raised knee or a stride lifts the hem,
         *  and sits in the robe's own dark: a face turned in past
         *  `inward[0]` keeps `lining` of its light by `inward[1]`. */
        inward: [0.15, 0.6] as const,
        lining: 0.25,
        /** The least length product the turn's cosine divides by: a
         *  side face 5 cm off the axis keeps its full angle. */
        floor: 0.05,
    },
    /** A cool edge where the bark turns from the camera, as moonlight
     *  catches it, so the legs and the back hold against the night: its
     *  colour and light, and how fast it falls off the edge. */
    rim: { colour: [0.42, 0.52, 0.7] as const, light: 0.07, falloff: 4 },
    /** A dim cool light the bark keeps of its own colour at night, so the
     *  trunk reads mid-brown against the dark, as the concept holds it,
     *  rather than as a black cut-out past 12 m: its share and its tint. */
    fill: { share: 0.08, tint: [0.85, 0.92, 1.1] as const },
};

/** The warden's hollow: the light its ember bed throws on the cavity's
 *  walls at their paint's full green, in the lip's orange, its core's
 *  heat kept to the bed so the middle stays under white, and the walls
 *  charred to `soot` where the paint's green runs from `from` to `to`, so
 *  the cavity reads deep and dark over its bed. */
const wardenHollow = {
    light: 0.55,
    core: 0.6,
    soot: [0.03, 0.022, 0.018] as const,
    from: 0.03,
    to: 0.25,
    /** The share of the light the cavity's walls take beside the coals,
     *  so the bed burns and the cavity over it stays dark. */
    walls: 0.3,
};

/** The warden's fire on its own body, so its shape and its bark read
 *  against the night with no lantern near, where the moonlit edge alone
 *  left a black cut-out past 12 m. Both burn in its fire's colour, so
 *  they cool to its ash with its kneel, and fade by day as its skull's
 *  embers do. */
export const wardenBodyLight = {
    /** An edge where the bark and the antlers turn from the camera: `x`
     *  its light per unit of the lip's colour, `y` the share of it and of
     *  the bed's light a settled kneel keeps, in its ash, and `z` how fast
     *  it falls off the edge. The kneel lets both go nearly out, so a lit
     *  standing body beside a dark kneeling one marks the rest: kept at
     *  0.7, a fresh read took the grey kneel for a prowl. */
    rim: uniform(new Vector4(0.6, 0.1, 2, 0)),
    /** The ember bed's light on what faces it, the arms, the hands and
     *  the face, from a point `z` metres out of the bed's middle: `x` its
     *  light per unit of the bark's colour and the core's, `y` the
     *  metres over which it falls to none. */
    spill: uniform(new Vector3(5, 1.1, 0.12)),
    /** The share of the edge, `x`, and of the bed's light, `y`, the skull
     *  keeps, off its antlers, so at 7 m the face reads as charred bone
     *  round its two eyes rather than as the bark's lit orange. */
    skull: uniform(new Vector2(0.15, 0.08)),
    /** The bark's darkest grain, the seams between its plates, burning
     *  from inside: where the map's light value runs below `z`, full by
     *  `y`, at `x` of the lip's light, off the skull and the hollow. `w`
     *  is the share a slow pulse climbing the body takes off it, so the
     *  seams breathe as coals do. They go out once the kneel settles,
     *  and fade by day as the skull's cracks do. */
    seams: uniform(new Vector4(2.6, 0.04, 0.075, 0.35)),
    /** The share of the edge light the bark's plates keep between their
     *  seams, so the body reads as char with its seams burning rather
     *  than as lit brown bark. */
    plates: uniform(0.2),
};

/** The skull's markings in bind metres, mirrored across the snout. */
export const wardenFace = {
    /** Each socket's hollow: a tilted ellipse `x` half-wide and `y`
     *  half-tall round its eye, `z` its edge's softness as a share of its size, and
     *  `w` the light the soot inside keeps. */
    socket: uniform(new Vector4(0.041, 0.026, 0.16, 0)),
    /** Metres the brow rises per metre out from the bridge of the nose. */
    slope: 0.46,
    /** The brow's burning crack over each socket, on the ellipse grown
     *  by `x`, from `y` of the socket's half-height over its middle up. */
    brow: uniform(new Vector2(1.2, 0.2)),
    /** Each cheekbone's crack, from `x, y` under the socket out to `z, w`
     *  (the right side's, mirrored). */
    cheek: uniform(new Vector4(0.038, 1.603, 0.092, 1.625)),
    /** The nasal cavity, a soot wedge between and under the sockets: from
     *  `x` metres up, `z` half-wide, down to `y`, `w` half-wide. */
    nose: uniform(new Vector4(1.625, 1.568, 0.006, 0.024)),
    /** The jaw's tooth line: `x` metres up, `y` half-wide, a tooth every
     *  `z`, each `w` deep. */
    jaw: uniform(new Vector4(1.56, 0.038, 0.012, 0.01)),
    /** The pale ash round the black sockets: `x`
     *  the share of its char it takes, `y, z, w` the ash's
     *  colour at the paint's palest grain. */
    bone: uniform(new Vector4(0.85, 0.82, 0.69, 0.49)),
    /** The cracks' light per unit of the lip's colour `x`, their
     *  half-width `y`, the share `z` of its grain's embers the whole
     *  skull keeps, and the bind depth `w` the face's front starts at. */
    lines: uniform(new Vector4(1.5, 0.002, 0.25, 0.05)),
};

/** A triangle wave, -0.5 to 0.5, for a seam's zigzag. */
const zigzag = (t: Node<"float">) => fract(t).sub(0.5).abs().mul(2).sub(0.5);

/** Metres from `point` to the segment from `a` to `b`, in the bind
 *  space's x and y. */
function readSegment(
    point: Node<"vec2">,
    a: readonly number[],
    b: readonly number[],
) {
    const start = vec2(a[0], a[1]);
    const along = vec2(b[0] - a[0], b[1] - a[1]);
    const share = point
        .sub(start)
        .dot(along)
        .div((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1]))
        .clamp(0, 1);
    return point.sub(start.add(along.mul(share))).length();
}

/** How much of a thin glowing line at `away` metres from its middle a
 *  fragment takes, `width` its half-width there, held to a pixel's width,
 *  `pixel` metres, so a far line keeps its light rather than sparkling. */
function readLine(
    away: Node<"float">,
    width: Node<"float">,
    pixel: Node<"float">,
) {
    const drawn = max(width, pixel.mul(1.2));
    return float(1)
        .sub(smoothstep(drawn.mul(0.5), drawn, away))
        .mul(width.div(drawn));
}

/** Metres from `point` to the segment from `a` to `b`, all nodes. */
function readSegmentNode(
    point: Node<"vec2">,
    a: Node<"vec2">,
    b: Node<"vec2">,
) {
    const along = b.sub(a);
    const share = point.sub(a).dot(along).div(along.dot(along)).clamp(0, 1);
    return point.sub(a.add(along.mul(share))).length();
}

/** The warden's painted skull at `bind`, from the eye points `eyes`: x
 *  the soot of its sockets and nasal cavity and y its burning cracks,
 *  both on the face's front only. */
function readWardenFace(
    bind: Node<"vec3">,
    eyes: readonly (readonly [number, number, number])[],
    pixel: Node<"float">,
) {
    const { socket, brow, cheek, nose, jaw, lines } = wardenFace;
    const side = vec2(bind.x.abs(), bind.y);
    //  The sockets stand mirrored, so the right one's x serves both.
    const eye = eyes.reduce((most, e) => Math.max(most, Math.abs(e[0])), 0);
    const eyeY = eyes[0]?.[1] ?? 0;
    const across = side.x.sub(eye);
    const above = side.y
        .sub(eyeY)
        .sub(across.mul(wardenFace.slope))
        .div(socket.y);
    const round = vec2(across.div(socket.x), above).length();
    const hollow = float(1).sub(
        smoothstep(float(1).sub(socket.z), float(1).add(socket.z), round),
    );
    //  The nasal wedge, narrow under the sockets and widening down.
    const down = side.y.sub(nose.x).div(nose.y.sub(nose.x)).clamp(0, 1).toVar();
    const noseHalf = mix(nose.z, nose.w, down);
    const inNose = float(1)
        .sub(smoothstep(noseHalf.mul(0.7), noseHalf, side.x))
        .mul(step(nose.y, side.y))
        .mul(step(side.y, nose.x));
    const width = lines.y;
    const browAway = round.sub(brow.x).abs().mul(socket.x);
    const browLine = readLine(browAway, width, pixel).mul(
        smoothstep(brow.y.sub(0.1), brow.y.add(0.1), above),
    );
    const cheekLine = readLine(
        readSegmentNode(side, cheek.xy, cheek.zw),
        width,
        pixel,
    );
    //  The nasal wedge's two edges burn round its soot.
    const noseEdge = readLine(side.x.sub(noseHalf).abs(), width.mul(0.8), pixel)
        .mul(step(nose.y, side.y))
        .mul(step(side.y, nose.x));
    const toothLine = jaw.x.add(zigzag(bind.x.div(jaw.z)).mul(jaw.w));
    const jawLine = readLine(side.y.sub(toothLine).abs(), width, pixel).mul(
        float(1).sub(smoothstep(jaw.y.mul(0.8), jaw.y, side.x)),
    );
    //  The hollows turn inward. Paint through those folds as far as
    //  the bridge of the nose, even on a facet facing down or back.
    const front = smoothstep(lines.w, lines.w.add(0.03), bind.z);
    const soot = max(hollow, inNose).mul(front);
    const cracks = max(max(browLine, cheekLine), max(noseEdge, jawLine))
        .mul(front)
        .mul(float(1).sub(soot));
    return vec2(soot, cracks);
}

/** Where `point` stands to the nearest of `segments`: x the half-width
 *  there, `width` times its taper, and y the metres to it. Each segment's
 *  taper is the share of `width` it keeps at its root and at its tip. */
function readCrack(
    point: Node<"vec2">,
    segments: readonly Segment[],
    width: Node<"float">,
    tapers: readonly (readonly [number, number])[],
) {
    return segments
        .map(([from, to], index): Node<"vec2"> => {
            const start = vec2(from[0], from[1]);
            const along = vec2(to[0] - from[0], to[1] - from[1]);
            const share = point
                .sub(start)
                .dot(along)
                .div(
                    (to[0] - from[0]) * (to[0] - from[0]) +
                        (to[1] - from[1]) * (to[1] - from[1]),
                )
                .clamp(0, 1);
            const [root, tip] = tapers[index];
            return vec2(
                mix(float(root), float(tip), share).mul(width),
                point.sub(start.add(along.mul(share))).length(),
            );
        })
        .reduce((a, b) => select(a.y.lessThan(b.y), a, b));
}

/** Metres from `point` to the nearest of `segments`. */
function readNearest(point: Node<"vec2">, segments: readonly Segment[]) {
    return segments
        .map(([from, to]) => readSegment(point, from, to))
        .reduce((a, b) => min(a, b));
}

/** A soft falloff, 1 at `away` 0 to none at `reach`, gathered to the
 *  middle as a glow's light is. */
function readFalloff(away: Node<"float">, reach: number | Node<"float">) {
    const fall = float(1).sub(smoothstep(0, reach, away));
    return fall.mul(fall);
}

/** A pixel's metres in the bind space at `bind`, read before a branch:
 *  a derivative where fragments branch apart is undefined. */
const readPixelMetres = (bind: Node<"vec3">) =>
    max(length(fwidth(bind.xy)), 0.0001).toVar();

/** Metres from the crack's heart, the sternum, along the crack: the side
 *  arms count further than the main line, the left more than the right,
 *  since they cool faster, so the crack reads as a split and not a star.
 *  Built afresh at each call, so no branch shares its nodes. */
function readHeartAway(bind: Node<"vec3">) {
    const { heart } = ashenGlow.crack;
    const away = bind.xy.sub(vec2(heart.at[0], heart.at[1]));
    const across = away.x.mul(
        select(away.x.lessThan(0), float(heart.left), float(heart.right)),
    );
    return vec2(across, away.y).length();
}

/** 1 at the crack's heart, falling to 0 from `from` to `to` metres along
 *  it: the crack is widest and hottest there, so the eye reads its depth. */
function readHeart(
    bind: Node<"vec3">,
    from: number = ashenGlow.crack.heart.from,
    to: number = ashenGlow.crack.heart.to,
) {
    return float(1).sub(smoothstep(from, to, readHeartAway(bind)));
}

/** 1 where a point lies close enough to the crack for its jag to show,
 *  `ashenGlow.bounds.crack`, 0 elsewhere. */
function readInCrack(bind: Node<"vec3">) {
    const { crack } = ashenGlow.bounds;
    return step(bind.x.abs(), float(crack.x))
        .mul(step(crack.from, bind.y))
        .mul(step(bind.y, float(crack.to)))
        .mul(step(crack.z, bind.z));
}

/** 1 where a point lies on a part of the body the glow works on,
 *  `ashenGlow.bounds`, 0 elsewhere. */
function readInGlow(bind: Node<"vec3">) {
    const { front, arms, hands } = ashenGlow.bounds;
    const onFront = step(bind.x.abs(), float(front.x))
        .mul(step(front.from, bind.y))
        .mul(step(bind.y, float(front.to)))
        .mul(step(front.z, bind.z));
    const onArm = step(arms.from, bind.x)
        .mul(step(bind.x, float(arms.to)))
        .mul(step(arms.low, bind.y))
        .mul(step(bind.y, float(arms.high)));
    const onHands = step(hands, bind.x.abs());
    return max(max(onFront, onArm), onHands);
}

/** How many strips the torn hem hangs in round the coat, and the bind
 *  space's z of the coat's middle, about which they hang. */
const hemStrips = 13;
const coatMiddleZ = -0.01;

/** Metres a fragment of the coat stands from its torn hem's edge, square
 *  to the edge, under 0 where the tear takes it: the hem hangs in strips
 *  with pointed tips, each its own length and each tear between two its
 *  own depth, the creature of `seed`'s own pattern. The vertex colour's
 *  green marks the coat alone, even where a shin touches its lining. */
function readHemTear(
    bind: Node<"vec3">,
    seed: Node<"float">,
    coat: Node<"float">,
) {
    const { hem } = ashenPaintedFire;
    const out = vec2(bind.x, bind.z.sub(coatMiddleZ));
    //  Turned and pulled uneven by each creature's seed, so no two
    //  hems hang alike and no strip is as wide as the next: the pull
    //  runs three times round the coat, so the strips still meet.
    const turned = atan(out.x, out.y)
        .div(Math.PI * 2)
        .add(0.5)
        .add(seed);
    const around = turned
        .add(sin(turned.mul(Math.PI * 6).add(seed.mul(20))).mul(0.04))
        .mul(hemStrips);
    //  Counted round once, so the strip at the turn's seam keeps one key.
    const strip = floor(around).mod(hemStrips);
    const key = strip.add(floor(seed.mul(61)).mul(hemStrips));
    //  0 down a strip's middle, 1 at its sides, where the tears run up,
    //  some strips blunt and some pointed.
    const across = fract(around)
        .mul(2)
        .sub(1)
        .abs()
        .pow(mix(0.7, 1.6, hash(key.add(13))));
    //  Most strips a little shorter than the longest, one in four torn
    //  well short.
    const shorter = hash(key)
        .mul(hem.y)
        .mul(select(hash(key.add(29)).lessThan(0.25), float(1.8), float(1)));
    const tear = mix(hem.z, hem.w, hash(key.add(7)));
    //  An uneven edge, so no cut reads as drawn with a ruler: whole
    //  waves round the coat, so the edge meets itself at the seam.
    const jag = sin(turned.mul(Math.PI * 2 * 48).add(seed.mul(40)))
        .mul(0.01)
        .add(sin(turned.mul(Math.PI * 2 * 118)).mul(0.004));
    const edge = hem.x.add(shorter).add(tear.mul(across)).add(jag);
    //  The tear's sides rise steeply, so the height over the edge is
    //  divided by the side's slope: a smoulder of one width square to
    //  the edge then lines each side, not the tips alone.
    const width = length(out).mul((Math.PI * 2) / hemStrips);
    const slope = tear.mul(2).div(max(width, 0.01));
    const square = slope.mul(slope).add(1).sqrt();
    return select(
        coat.greaterThan(0.5),
        bind.y.sub(edge).div(square),
        float(1),
    );
}

/** A kind's chest crack's map (`CreatureFile.crack`), and 1 once its image
 *  has loaded: until then the chest keeps the segment crack. */
export interface AshenCrackMap {
    map: Texture;
    ready: Node<"float">;
}

/** The Ashen's core, one draw for every Ashen at one level of detail.
 *  `skinReady` is 1 once `map`'s image has loaded, for a map still
 *  loading; a map passed without it is taken as loaded. */
export function createAshenCoreMaterial(
    bones: DataTexture,
    map: Texture | null,
    spec: CreatureFile,
    crackMap: AshenCrackMap | null = null,
    skinReady: Node<"float"> | null = null,
) {
    //  Diffuse alone: ash and char have no shine.
    const material = new MeshPhysicalNodeMaterial({ specularIntensity: 0 });
    material.name = `${spec.kind} ashen core`;
    const { skin, shadowSkin, normal } = createSkinning(bones, {
        drawScale: spec.drawScale,
    });
    material.positionNode = skin();
    material.castShadowPositionNode = shadowSkin();
    material.normalNode = normal;
    const state = record(shadeRecords.state);
    const spark = record(shadeRecords.spark);
    const wound = record(shadeRecords.fading).w;
    //  The lift of a hit's flare, above zero on a weak spot.
    const struck = record(shadeRecords.wind).w;
    const gold = readFlareGold(struck);
    const origin = record(shadeRecords.halo).xyz;
    const paint = attribute("color", "vec4") as unknown as Node<"vec4">;
    const bind = positionGeometry;
    const isWarden = spec.kind === ShadeKind.Warden;
    //  The head paint runs down the bark behind the jaw. Carry ash
    //  around the face and up into both antlers, leaving the nape dark.
    const paintedHead = smoothstep(0.3, 0.7, paint.z);
    const { jaw } = wardenFace;
    const head = isWarden
        ? paintedHead
              .mul(smoothstep(jaw.x.sub(0.05), jaw.x, bind.y))
              .mul(
                  max(
                      smoothstep(-0.035, 0.085, bind.z),
                      smoothstep(1.62, 1.74, bind.y),
                  ),
              )
        : paintedHead;
    //  Read into a variable first: Chrome's WebGPU compiler refuses a
    //  swizzle of the sample's own swizzle ("swizzle view instruction still
    //  has usages after lowering").
    const painted = (
        map ? texture(map, uv()).rgb : (vec3(0.06) as unknown as Node<"vec3">)
    ).toVar();
    //  The painted embers: where the map runs red over its green and blue,
    //  and bright.
    //  The head's paint is charred from a lower red, so the skull's crack
    //  draws a dark rim wider than the line it lights.
    const redder = painted.x.sub(max(painted.y, painted.z));
    const ember = smoothstep(
        mix(0.18, 0.08, head),
        mix(0.4, 0.24, head),
        redder,
    ).mul(smoothstep(mix(0.3, 0.18, head), mix(0.6, 0.42, head), painted.x));
    //  The share of it charred, and the share that gives off light: on the
    //  head only the paint's reddest middle lights, a thin seam inside a
    //  charred rim a little wider.
    const emberRim = ember.mul(
        mix(float(1), smoothstep(skullSeam.rim, skullSeam.from, redder), head),
    );
    const emberLit = ember.mul(
        mix(float(1), smoothstep(skullSeam.from, skullSeam.to, redder), head),
    );
    //  The crack, its veins, the sockets and the palms, in the bind space.
    const { crack, spill, eyes } = ashenGlow;
    //  The chest crack's map, for a body whose paint is its fire: stood on
    //  the chest's front by each fragment's rest position, so it rides the
    //  skin as the bones move it (`scripts/creatures/crack.py`).
    const { chestCrack } = ashenGlow;
    const crackUv = vec2(
        bind.x.sub(chestCrack.x[0]).div(chestCrack.x[1] - chestCrack.x[0]),
        float(chestCrack.y[1])
            .sub(bind.y)
            .div(chestCrack.y[1] - chestCrack.y[0]),
    );
    const onCrack = step(0, crackUv.x)
        .mul(step(crackUv.x, 1))
        .mul(step(0, crackUv.y))
        .mul(step(crackUv.y, 1))
        .mul(smoothstep(0.05, 0.3, normalGeometry.z))
        .mul(step(0.02, bind.z))
        .toVar();
    //  Far off, past the middle distance, the map hands the chest back to
    //  the segment crack and the whole torso wash: the map's far levels
    //  average the fissure into a round glow that fresh reads took for a
    //  carried lamp at 25 m, where the segment crack's lines, held a pixel
    //  wide, read as a split. A map not yet loaded, or that failed, hands
    //  it back at every distance.
    const crackRange = (
        spec.crack && crackMap
            ? max(
                  smoothstep(
                      ashenPaintedFire.washBack.x,
                      ashenPaintedFire.washBack.y,
                      positionView.length(),
                  ),
                  float(1).sub(crackMap.ready),
              )
            : float(1)
    ).toVar();
    //  The surface's mask dims the line, its heat and its lip, and leaves
    //  the distance from the heart as the map holds it.
    const crackSample = (
        crackMap
            ? texture(crackMap.map, crackUv)
            : (vec4(0) as unknown as Node<"vec4">)
    ).toVar();
    const drawnCrack = vec4(
        crackSample.xyz.mul(onCrack),
        crackSample.w,
    ).toVar();
    //  The eyes' sockets, where the glow's draw stands each eye's point.
    const sockets = spec.eyeSockets ?? [];
    //  A fragment off the parts the glow lights skips the crack's noise and
    //  every segment's distance, work that would otherwise run on every
    //  fragment. Tested per fragment, since the core's records
    //  take every one of WebGPU's 16 vertex outputs.
    const inGlow = readInGlow(bind).toVar();
    //  Which way each fragment faces, for the parts it lights.
    const offHead = float(1).sub(head).toVar();
    const onFront = smoothstep(0.05, 0.35, normalGeometry.z)
        .mul(offHead)
        .toVar();
    const onVeins = smoothstep(-0.2, 0.2, normalGeometry.z)
        .mul(offHead)
        .toVar();
    const onPalm = smoothstep(-0.1, -0.6, normalGeometry.y).toVar();
    //  The crack's core, its lip, its charred rim and its spill; the
    //  veins' core and lip, the sockets' dark, the eyes' rings and the
    //  palms'.
    const lines = Fn(() => {
        //  Off the parts the glow lights, the spill's metres are past its
        //  reach.
        const found = vec4(0, 0, 0, 1).toVar();
        const pixel = readPixelMetres(bind);
        If(inGlow.greaterThan(0.001), () => {
            //  An uneven jag both ways, a noise along each line and a little
            //  fine zigzag, so no two steps of it match and the cross's arms
            //  jag as the main line does. Worked out only round the crack
            //  itself, where the jag shows; the spill past it reads the
            //  lines unjagged.
            const point = vec2(bind.x, bind.y).toVar();
            If(readInCrack(bind).greaterThan(0), () => {
                const jagX = readSmokeFractal(
                    vec3(bind.y.mul(11), bind.x.mul(7), 3.1),
                )
                    .sub(0.5)
                    .mul(crack.jag * 1.7)
                    .add(
                        zigzag(bind.y.mul(67).add(bind.x.mul(31))).mul(
                            crack.zigzag,
                        ),
                    );
                const jagY = readSmokeFractal(
                    vec3(bind.x.mul(11), bind.y.mul(7), 7.7),
                )
                    .sub(0.5)
                    .mul(crack.jag * 1.2);
                //  Faded in above the bounds' foot, so the rim, which reads
                //  the jag, draws no seam where the bounds start.
                const jagIn = smoothstep(
                    ashenGlow.bounds.crack.from,
                    ashenGlow.bounds.crack.from + crack.jagFoot,
                    bind.y,
                );
                point.assign(
                    vec2(
                        bind.x.add(jagX.mul(jagIn)),
                        bind.y.add(jagY.mul(jagIn)),
                    ),
                );
            });
            const point2 = vec2(point.x, point.y).toVar();
            //  Wider at the heart, thin at the tips.
            const heart = readHeart(bind);
            const widen = mix(
                float(crack.heart.tipWidth),
                float(crack.heart.width),
                heart,
            );
            const main = readCrack(
                point2,
                crack.main,
                widen.mul(crack.widths.main),
                [
                    [crack.tip, 1],
                    [1, 1],
                    [1, crack.tip],
                ],
            );
            const cross = readCrack(
                point2,
                crack.cross,
                widen.mul(crack.widths.cross),
                crack.cross.map(() => [1, crack.tip] as const),
            );
            const forks = readCrack(
                point2,
                crack.forks,
                widen.mul(crack.widths.forks),
                crack.forks.map(() => [1, crack.tip] as const),
            );
            const hairs = readCrack(
                point2,
                crack.hairs,
                widen.mul(crack.widths.forks),
                crack.hairs.map(() => [1, crack.tip] as const),
            );
            const nearest = min(min(main.y, cross.y), forks.y);
            //  The molten pool where the arms cross.
            //  The molten pool, an oval along the main line a little above
            //  the crossing.
            const poolAway = point2.sub(vec2(...crack.heart.pool.at));
            const pool = float(1).sub(
                smoothstep(
                    crack.heart.pool.from,
                    crack.heart.pool.to,
                    vec2(
                        poolAway.x.mul(crack.heart.pool.tall),
                        poolAway.y,
                    ).length(),
                ),
            );
            //  The hot core runs along the main line alone; the side arms,
            //  forks and hairs burn at the lip's colour.
            const core = readLine(main.y, main.x, pixel).max(pool.mul(0.7));
            const sides = max(
                max(
                    readLine(cross.y, cross.x, pixel),
                    readLine(forks.y, forks.x, pixel).mul(0.8),
                ),
                readLine(hairs.y, hairs.x, pixel).mul(crack.hairLight),
            );
            //  The spill's metres: off the crack across the chest, off the
            //  chest's face toward the back, and up the face past the chin.
            const spillAway = length(
                vec3(
                    nearest,
                    max(float(spill.surface).sub(bind.z), 0),
                    max(bind.y.sub(spill.chin), 0).mul(3),
                ),
            );
            found.assign(
                vec4(
                    core.mul(onFront),
                    max(
                        readFalloff(
                            nearest,
                            ashenGlowColours.lipReach.mul(
                                mix(float(1), widen, crack.lipWiden),
                            ),
                        ),
                        sides.mul(crack.sideLight),
                    ).mul(onFront),
                    float(1)
                        .sub(smoothstep(crack.rim.from, crack.rim.to, nearest))
                        .mul(onFront),
                    //  The metres, read into the spill's and the halo's
                    //  falloffs past this branch.
                    spillAway,
                ),
            );
        });
        return found;
    })().toVar();
    const lights = Fn(() => {
        const found = vec4(0, 0, 0, 0).toVar();
        const pixel = readPixelMetres(bind);
        If(inGlow.greaterThan(0.001), () => {
            //  The veins jag by the zigzag alone: dim lines, where the crack's
            //  noise would cost more than it shows.
            const point = vec2(
                bind.x,
                bind.y.add(zigzag(bind.x.mul(43)).mul(crack.zigzag)),
            );
            const veinAway = readNearest(point, crack.veins);
            const socketAway = sockets
                .map((socket) => bind.distance(vec3(...socket)))
                .reduce((a, b) => min(a, b), float(1));
            //  Each socket's ring, stretched upright so it lies wider than
            //  tall along the socket, and cut flat by the brow over it.
            const ring = sockets
                .map((socket) =>
                    readFalloff(
                        bind
                            .sub(vec3(...socket))
                            .mul(vec3(1, eyes.ring.squash, 1))
                            .length(),
                        eyes.ring.reach,
                    ).mul(
                        float(1).sub(
                            smoothstep(
                                eyes.ring.brow,
                                eyes.ring.brow + 0.004,
                                bind.y.sub(socket[1]),
                            ),
                        ),
                    ),
                )
                .reduce((a, b) => max(a, b), float(0))
                //  Hollow under the eye's point, so the two together stay
                //  under the bloom threshold.
                .mul(
                    smoothstep(
                        eyes.ring.hollow,
                        eyes.ring.hollow * 2.5,
                        socketAway,
                    ),
                );
            found.assign(
                vec4(
                    max(
                        readLine(veinAway, float(crack.widths.veins), pixel),
                        readFalloff(veinAway, crack.lip).mul(0.5),
                    ).mul(onVeins),
                    float(1).sub(
                        smoothstep(
                            ashenGlowColours.socketDark.x,
                            ashenGlowColours.socketDark.y,
                            socketAway,
                        ),
                    ),
                    ring,
                    smoothstep(
                        spill.hands,
                        spill.hands + 0.06,
                        bind.x.abs(),
                    ).mul(onPalm),
                ),
            );
        });
        return found;
    })().toVar();
    //  The patches the char beside the crack burns in, drifting, each
    //  Ashen's own: worked out round the crack alone.
    const patches = Fn(() => {
        const found = float(0).toVar();
        If(readInCrack(bind).greaterThan(0), () => {
            const { halo } = crack;
            found.assign(
                readSmokeFractal(
                    vec3(
                        bind.x.div(halo.patch),
                        bind.y.div(halo.patch),
                        gameTime.mul(halo.drift).add(state.w.mul(17)),
                    ),
                ),
            );
        });
        return found;
    })().toVar();
    //  The painted embers' own core, where the paint runs reddest.
    const emberCore = smoothstep(0.3, 0.55, redder);
    //  The embers' own paint stays as dark char under their light.
    const sooted = mix(
        float(soot.feet),
        float(1),
        smoothstep(soot.from, soot.to, bind.y),
    );
    const lifted = painted.mul(albedoLift).min(vec3(0.85));
    //  The map's pale ash plates read as bare patches on the charred body
    //  at 3 m: past a light value they dull to the concept's burnt grey.
    const pale = smoothstep(
        ashPlates.from,
        ashPlates.to,
        lifted.dot(vec3(0.2126, 0.7152, 0.0722)),
    ).mul(ashPlates.share);
    //  The skull darker than the body, the concept's burnt grey, so its
    //  lit seams read against it rather than across pale bone. The body's
    //  char is the painted colour's light value in a grey-brown, darker
    //  toward the heart, so the split burns against black and the
    //  lantern's light on it never reads salmon.
    const plated = mix(lifted, vec3(...ashPlates.colour), pale).toVar();
    const { char } = ashenGlow;
    const nearHeart = float(1).sub(
        smoothstep(char.from, char.to, readHeartAway(bind)),
    );
    const charGrey = vec3(plated.dot(vec3(0.2126, 0.7152, 0.0722)))
        .mul(vec3(...char.tint))
        .mul(float(1).sub(nearHeart.mul(char.darker)).mul(offHead).add(head));
    const faceFront = smoothstep(char.face.from, char.face.from + 0.03, bind.y)
        .mul(
            float(1).sub(
                smoothstep(char.face.to - 0.025, char.face.to, bind.y),
            ),
        )
        .mul(smoothstep(0, 0.5, normalGeometry.z));
    //  The warden's wood, its paint's red: the map's own colour lifted and
    //  warmed rather than charred, so its bark reads brown and its skull
    //  charred. Every other kind paints none.
    const wood = smoothstep(0.3, 0.7, paint.x);
    //  The share off the chest hollow, 1 on the bark and 0 on the hollow's
    //  walls, which the coals light.
    const hollowLit = isWarden ? paint.y : float(0);
    const offHollow = float(1).sub(
        smoothstep(wardenHollow.from, wardenHollow.to, hollowLit),
    );
    const barked = painted
        .sub(wardenWood.middle)
        .mul(wardenWood.contrast)
        .add(wardenWood.middle)
        .max(vec3(0))
        .mul(wardenWood.lift)
        .mul(vec3(...wardenWood.tint))
        .min(vec3(0.9));
    const { grey } = wardenWood;
    const greyMix = mix(
        barked,
        vec3(barked.dot(vec3(0.2126, 0.7152, 0.0722))).mul(vec3(...grey.tint)),
        grey.share,
    );
    const greyLight = greyMix.dot(vec3(0.2126, 0.7152, 0.0722));
    const greyed = greyMix.mul(
        float(wardenWood.most)
            .div(greyLight.max(0.001))
            .min(1)
            .mul(wardenWood.dim),
    );
    const { skull: bone } = wardenWood;
    const boned = vec3(
        barked
            .dot(vec3(0.2126, 0.7152, 0.0722))
            .mul(bone.lift)
            .max(bone.least)
            .min(bone.most),
    ).mul(vec3(...bone.tint));
    const { antlers } = wardenWood;
    const antlerWood = smoothstep(antlers.from, antlers.to, bind.y)
        .mul(float(1).sub(smoothstep(antlers.pale, antlers.tip, bind.y)))
        .mul(smoothstep(...antlers.aside, bind.x.abs()))
        .mul(antlers.share);
    const { fold } = wardenWood;
    //  The skull off its antlers.
    const skullShare = isWarden ? head.mul(float(1).sub(antlerWood)) : float(0);
    //  The warden's painted skull on its face, off its antlers: its soot
    //  and its cracks.
    const skullFace =
        isWarden && map
            ? readWardenFace(
                  bind,
                  spec.eyeSockets ?? [],
                  readPixelMetres(bind),
              ).mul(skullShare)
            : vec2(0);
    //  The robe's share: below the waist, off the root feet and off the
    //  chest hollow, whose walls the coals light.
    const robe = float(1)
        .sub(smoothstep(fold.low, fold.high, bind.y))
        .mul(smoothstep(...fold.root, paint.w))
        .mul(offHollow);
    const facingSky = normal.dot(cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz);
    const foldLight = isWarden
        ? mix(
              float(1),
              float(fold.light),
              smoothstep(fold.from, fold.to, facingSky).mul(robe),
          )
        : float(1);
    //  The hollow's walls charred, darkest where the bed lights them most.
    const woodColour = mix(
        mix(greyed, boned, head.mul(bone.share).mul(float(1).sub(antlerWood))),
        vec3(...wardenHollow.soot),
        float(1).sub(offHollow),
    ).mul(foldLight);
    //  The skull's ash over its char, its grain kept darker, and the soot
    //  of its sockets and nose.
    const ashed = isWarden
        ? mix(
              woodColour.mul(mix(float(1), wardenFace.socket.w, skullFace.x)),
              wardenFace.bone.yzw.mul(
                  smoothstep(0, 0.12, painted.dot(vec3(0.2126, 0.7152, 0.0722)))
                      .mul(0.5)
                      .add(0.5),
              ),
              wardenFace.bone.x.mul(skullShare).mul(float(1).sub(skullFace.x)),
          )
        : woodColour;
    const skinColour = mix(
        mix(plated, charGrey, char.share)
            .mul(sooted)
            .mul(
                mix(
                    float(1),
                    mix(
                        float(ashPlates.skull),
                        float(char.face.light),
                        faceFront,
                    ),
                    head,
                ),
            ),
        ashed,
        wood,
    );
    //  How much of the crack burns: the compact split at rest, spreading
    //  over the branches and the arm's vein with the tell's heat.
    const along = readHeartAway(bind);
    const awakeReach = mix(
        //  On the runner the branches burn out past the heart even
        //  before it plants, while the chest is close to the camera.
        float(spec.swell ? 0.23 : crack.awake.rest),
        float(crack.awake.tell),
        smoothstep(crack.awake.from, 1, state.y),
    );
    //  Past the card's fade the look turns to the torso's glow: the whole
    //  crack burns and the spill washes the torso, as at range it finds
    //  each Ashen.
    const atRange = smoothstep(
        ashenGlow.card.fadeFrom,
        ashenGlow.card.reach,
        //  The straight-line metres, as the card's own fade reads them.
        positionView.length(),
    );
    //  The warden's wood carries no crack: its light is its ember bed's.
    const unwooded = float(1).sub(wood);
    const awake = max(
        float(1).sub(smoothstep(awakeReach.mul(0.7), awakeReach, along)),
        atRange,
    ).mul(unwooded);
    //  A body whose paint is its fire draws no segment crack but far off.
    const drawn = crackRange;
    //  The crack's rim burns the skin to char under its light.
    //  The socket's hollow is soot-dark, so the eye's point sits on black.
    //  A body whose paint is its fire chars a lip round each painted
    //  crack, wider than the line it lights.
    const paintedLip = spec.crack
        ? max(
              smoothstep(0.1, 0.24, painted.x.sub(painted.z))
                  .mul(smoothstep(0.22, 0.42, painted.x))
                  .mul(float(1).sub(onCrack)),
              drawnCrack.z,
          )
              .mul(ashenPaintedFire.lipDark)
              .mul(float(1).sub(crackRange))
        : float(0);
    const charred = mix(skinColour, vec3(0.03, 0.025, 0.022), emberRim)
        .mul(float(1).sub(paintedLip))
        //  The rim darkens round the lines that burn alone, so a cold line
        //  leaves no dark band down the body.
        .mul(mix(float(1), ashenGlowColours.bed, lines.z.mul(awake).mul(drawn)))
        .mul(float(1).sub(lights.y.mul(ashenGlowColours.socketDark.z)))
        .toVar();
    //  The warden's robe lining in its own dark, below the waist.
    //  The turn in is the cosine between the face's rest normal and its
    //  rest position across the ground, held near zero where either has
    //  almost no length there, a face turned straight up or a point on
    //  the body's axis, so neither swings the lining on or off.
    const across = normalGeometry.xz;
    const turnedIn = across
        .dot(bind.xz)
        .negate()
        .div(max(across.length().mul(bind.xz.length()), fold.floor));
    const liningLight = isWarden
        ? mix(
              float(1),
              float(fold.lining),
              smoothstep(...fold.inward, turnedIn)
                  .mul(robe)
                  .mul(wood),
          )
        : float(1);
    material.roughnessNode = float(0.95);
    material.metalnessNode = float(0);
    //  The ember: one level at rest in every scheme, brighter through the
    //  wind-up and its flare, by the spark's strength. The cold scheme rests
    //  cold and turns to fire with the wind-up, its heat starting at a third.
    const heat = state.y;
    const whiteHot = heat.mul(heat).mul(ashenWhiteHot);
    const cold = ashenCold.mul(float(1).sub(smoothstep(0, 0.3, heat)));
    //  A glow's colour in the scheme, and gold where a weak spot's hit
    //  flares it, each at the ember's own light, so every kind's weak spot
    //  flares as bright whatever colour its fire burns.
    const readFire = (ember: Node<"vec3">) => {
        //  A kind that burns another colour, such as the runner's green,
        //  cooling to a coal's ash as its spark dulls where it does.
        const fire = spec.coal
            ? readCoalFire(
                  readHuedFire(ember, spec.glowHue),
                  spec.coal.tint,
                  smoothstep(spec.coal.light, spec.coal.full, spark.w),
              )
            : readHuedFire(ember, spec.glowHue);
        return mix(
            mix(fire, ashenColdColour.mul(ember.x), cold),
            goldColour.mul(ember.x),
            gold,
        );
    };
    const lip = readFire(ashenGlowColours.lip);
    const core = readFire(ashenGlowColours.core).add(
        whiteHotColour.mul(whiteHot.mul(whiteHotLuminance)),
    );
    //  The head and the crack gutter with the spark but never flare past
    //  their rest with it: the wind-up's flare and the drain brighten the
    //  body's embers, and the head brightens by the tell's share alone.
    const held = min(spark.w, 1);
    //  A hit alone lifts the crack's resting light past its rest, so the
    //  crack, its spill and its near light pulse with the shot, while the
    //  head and the tell's share read as they would with no hit. The
    //  warden's ember bed takes its own.
    const lift =
        spec.kind === ShadeKind.Warden ? float(1) : struck.abs().add(1);
    //  A weak spot's hit alone lights the head it struck, its embers and
    //  its eyes' rings, gold with the flare, so a head hit shows on the
    //  head. A body hit leaves the head as it was.
    const headStruck =
        spec.kind === ShadeKind.Warden ? float(0) : max(struck, 0);
    const ringGold = spec.kind === ShadeKind.Warden ? float(0) : gold;
    const readPart = (
        part: { rest: number; tell: number },
        strength: Node<"float"> = spark.w,
    ) => strength.mul(part.rest).add(heat.mul(part.tell));
    //  The painted embers, the skull's crack most, in the lip's colour
    //  and the core's where the paint runs reddest, at the lip's light
    //  per unit of their luminance.
    const emberLight = emberLit
        //  The socket's hollow gives off none: the eye's point is its light.
        .mul(float(1).sub(lights.y))
        .mul(
            mix(
                readPart(emberLuminance.body),
                readPart(
                    emberLuminance.head,
                    held.mul(headStruck.mul(weakSpotHead.embers).add(1)),
                ).mul(
                    mix(
                        float(1),
                        float(char.crown),
                        smoothstep(char.brow, char.brow + 0.05, bind.y),
                    ),
                ),
                head,
            ),
        )
        .mul(paintedLight);
    const life = readGlowLife(state.w);
    //  The heat along the crack: full at the heart, falling to none at the
    //  tips, and the junction, where the yellow-orange thread burns.
    const { pulse } = crack;
    const warm = readHeart(bind, crack.heart.from, pulse.reach);
    const junction = readHeart(bind, 0.004, crack.heart.junction);
    //  Heat pulsing out from the heart along each branch, as coals do when
    //  blown on: the tips swing most and the heart least, with a faster
    //  flicker on top, each Ashen's own.
    const swing = sin(
        along
            .div(pulse.wavelength / (Math.PI * 2))
            .sub(gameTime.mul((Math.PI * 2) / pulse.periodSeconds))
            .add(state.w.mul(6.28)),
    ).mul(mix(float(pulse.tips), float(pulse.heart), warm));
    const flicker = sin(
        gameTime.mul(17.3).add(along.mul(90)).add(state.w.mul(13)),
    )
        .mul(sin(gameTime.mul(7.1).add(state.w.mul(29))))
        .mul(pulse.flicker);
    const crackLight = held
        .mul(heat.mul(crack.tell).add(lift))
        .mul(life)
        .mul(swing.add(flicker).add(1));
    //  Hot orange along the arms, the yellow-orange thread at the junction
    //  alone, cooling to ember red and dim toward the tips.
    const tipEmber = readFire(ashenGlowColours.ember);
    const middle = lines.x.mul(lines.x).mul(lines.x).mul(junction);
    const hotCore = mix(
        tipEmber,
        mix(
            core,
            readFire(ashenGlowColours.centre).add(
                whiteHotColour.mul(whiteHot.mul(whiteHotLuminance)),
            ),
            middle,
        ),
        warm,
    ).mul(mix(float(crack.heart.tipLight), float(1), warm));
    //  The lip beside the line takes the same cooling.
    const lipHeat = mix(tipEmber, lip, warm).mul(
        mix(float(pulse.tipLip), float(1), warm),
    );
    //  The char beside the crack, glowing with the heat under it in
    //  patches, wider at the heart.
    const haloCover = readFalloff(
        lines.w,
        ashenGlowColours.haloReach.mul(
            mix(float(crack.halo.tipShare), float(1), warm),
        ),
    )
        .mul(mix(float(crack.halo.least), float(1), patches))
        .mul(onFront);
    //  The skin lit by the crack: its own colour times the lip's, so it
    //  reads as lit, the palms as the concept's are.
    //  Strongest where the surface turns from the eye, the torn cloth's
    //  edges, the jaw's underside and the inner arms, so the light reads
    //  as landing on what is beside it.
    const grazing = float(1).sub(normalView.z.abs()).pow(2);
    const spillLight = readFalloff(lines.w, spill.reach)
        .mul(awake)
        .mul(
            heat
                .mul(mix(float(spill.tell), float(spill.far.tell), atRange))
                .add(
                    mix(
                        float(spill.light),
                        float(spill.far.light),
                        atRange,
                    ).mul(lift),
                ),
        )
        .mul(grazing.mul(spill.rim).add(1))
        .mul(
            spec.crack
                ? mix(
                      float(1),
                      mix(ashenPaintedFire.far.y, float(1), crackRange),
                      atRange,
                  )
                : float(1),
        )
        .add(lights.w.mul(spill.palms).mul(unwooded))
        //  Keep the runner's coat and hands charred even where the far
        //  light takes over. Let the split light them as it swells.
        .mul(spec.swell ? mix(float(0.5), float(0.8), heat) : float(1))
        .mul(held)
        .mul(life);
    //  The warm ring each eye's light throws on its socket's walls and
    //  the cheek: dark at rest, lit by the notice's and the wind-up's
    //  heat. The eye's own point is the glow's draw's.
    const eyesLight = heat
        .add(headStruck.mul(weakSpotHead.eyes))
        .mul(eyes.ring.tell);
    //  The split as a point light on what faces it near by, the coat's
    //  edges beside it and the chin's underside, in the bind space, where
    //  the torso and the head stand as the split's light falls on them:
    //  the chest's own face turns edge-on to it and takes none.
    const toHeart = vec3(
        crack.heart.at[0],
        crack.heart.at[1],
        spill.surface + spill.near.out,
    ).sub(bind);
    const heartMetres = toHeart.length();
    const heartFall = float(1).sub(
        smoothstep(0, spill.near.reach, heartMetres),
    );
    //  Falling off linearly, so the chin, the cheekbones and the brow
    //  take a little of it.
    const nearLight = skinColour
        .mul(lip)
        .mul(
            normalGeometry
                .dot(toHeart.div(max(heartMetres, 0.0001)))
                .max(0)
                .mul(heartFall),
        )
        .mul(held.mul(heat.mul(crack.tell).add(lift)).mul(life))
        .mul(ashenGlowColours.nearLight)
        .mul(unwooded);
    //  A body whose paint is its fire. Its chest's crack from its map:
    //  burning out from the heart to `reach` of the network at rest and to
    //  the tips at the notice, the rest a dull red, hottest where its paint
    //  ran yellow and near the heart, its heat pulsing out along it. Its
    //  other painted embers, the hands' and the face's, from the paint.
    const paintedGlow = spec.crack
        ? (() => {
              const { rest, tell, reach, beyond, embers, eyes, rim, width } =
                  ashenPaintedFire;
              //  The fissure read from its field at a level that falls with
              //  the notice's heat, so it widens as it flares; at range,
              //  where the map's far levels average it away, the field
              //  itself.
              const opens = mix(width.x, width.y, heat);
              const line = mix(
                  smoothstep(opens, opens.add(0.2), drawnCrack.x),
                  drawnCrack.x.mul(1.5).min(1),
                  atRange,
              );
              const hot = drawnCrack.y;
              //  The share of the way out from the heart, from an alpha
              //  that falls from 1 to its floor at the tip.
              const out = float(1)
                  .sub(drawnCrack.w)
                  .div(1 - chestCrack.tipAlpha);
              const burnsTo = mix(reach.x, reach.y, heat);
              const burning = max(
                  float(1).sub(smoothstep(burnsTo.sub(0.25), burnsTo, out)),
                  atRange,
              );
              //  A hit lifts the fissure's resting level as it lifts the
              //  segment crack's, and leaves the tell's.
              const level = mix(
                  mix(rest.x, rest.y, hot).mul(lift),
                  mix(tell.x, tell.y, hot),
                  heat,
              )
                  .mul(mix(beyond, float(1), burning))
                  .mul(mix(float(1), ashenPaintedFire.far.x, atRange));
              const warmth = hot;
              const colour = mix(
                  mix(tipEmber, lip, smoothstep(0, 0.35, warmth)),
                  mix(
                      core,
                      readFire(ashenGlowColours.centre),
                      smoothstep(0.9, 1, warmth),
                  ),
                  smoothstep(0.35, 0.75, warmth),
              );
              const uneven = sin(
                  gameTime.mul(2.3).sub(out.mul(9)).add(state.w.mul(6.28)),
              )
                  .mul(0.22)
                  .add(
                      sin(
                          gameTime
                              .mul(11.7)
                              .add(out.mul(37))
                              .add(state.w.mul(13)),
                      ).mul(0.08),
                  )
                  .add(1);
              //  The heat glows in the char of the lip too, most at the
              //  notice.
              const rimGlow = tipEmber
                  .mul(drawnCrack.z.sub(line).max(0))
                  .mul(mix(rim.x, rim.y, heat))
                  .mul(burning);
              const chest = colour
                  .mul(line)
                  .mul(level)
                  .add(rimGlow.mul(level))
                  .mul(uneven);
              const fireShare = smoothstep(0.2, 0.42, painted.x.sub(painted.z))
                  .mul(smoothstep(0.33, 0.55, painted.x))
                  .mul(float(1).sub(onCrack));
              const paintHeat = smoothstep(
                  0.38,
                  0.7,
                  painted.y.div(painted.x.max(0.01)),
              ).mul(smoothstep(0.45, 0.9, painted.x));
              const ember = mix(tipEmber, lip, paintHeat)
                  .mul(fireShare)
                  .mul(
                      mix(
                          //  The hands dim at range, where a lit hand read
                          //  as a light carried at the hip.
                          mix(embers.x, embers.y, heat).mul(
                              mix(float(1), embers.z, atRange),
                          ),
                          mix(eyes.x, eyes.y, heat),
                          head,
                      ),
                  );
              //  The hands take the spark's whole strength, as the body's
              //  embers do, so a drain brightens them; the chest and the
              //  face never flare past their rest with it.
              return chest
                  .mul(held)
                  .add(ember.mul(mix(spark.w, held, head)))
                  .mul(life)
                  .mul(float(1).sub(crackRange));
          })()
        : vec3(0);
    //  The warden's hollow's walls, lit by its ember bed: its paint's green.
    const hollowLight = mix(
        lip,
        core,
        hollowLit.mul(hollowLit).mul(wardenHollow.core),
    )
        .mul(hollowLit)
        .mul(mix(float(1), float(wardenHollow.walls), wood))
        .mul(wardenHollow.light)
        .mul(held)
        .mul(life);
    //  The warden's skull, lit from inside through its darkest grain, once
    //  its skin has loaded: a skin still loading reads black everywhere.
    const { embers: skullEmbers, sockets: round, daylight } = wardenWood.skull;
    const nearSocket = (spec.eyeSockets ?? []).reduce<Node<"float">>(
        (nearest, socket) => min(nearest, bind.distance(vec3(...socket))),
        float(1),
    );
    const skullAside = mix(
        float(round.share),
        float(1),
        smoothstep(round.near, round.far, nearSocket),
    );
    const skullByNight = smoothstep(
        daylight.day,
        daylight.night,
        inverseExposure.mul(nightScreenExposure),
    );
    const skullLight =
        isWarden && map
            ? float(1)
                  .sub(
                      smoothstep(
                          skullEmbers.dark,
                          skullEmbers.light,
                          painted.dot(vec3(0.2126, 0.7152, 0.0722)),
                      ),
                  )
                  .mul(head)
                  .mul(wood)
                  .mul(float(1).sub(antlerWood))
                  .mul(readPart(skullEmbers, held))
                  .mul(life)
                  .mul(skinReady ?? float(1))
                  .mul(skullAside)
                  .mul(skullByNight)
                  .mul(mix(float(1), wardenFace.lines.z, skullShare))
                  .mul(float(1).sub(skullFace.x))
            : float(0);
    const glow = nearLight
        .add(hollowLight)
        .add(paintedGlow)
        .add(lip.mul(skullLight))
        .add(
            hotCore
                .mul(lines.x.mul(min(crackLight, crack.coreMost)).mul(awake))
                .mul(drawn)
                //  The body's painted embers take the core where their paint runs
                //  reddest; the skull's cracks burn in the lip's orange alone,
                //  since a pale core over the skull read pink on the notice.
                .add(
                    core
                        .mul(emberLight.mul(emberCore).mul(0.5).mul(offHead))
                        .mul(drawn),
                )
                .add(lipHeat.mul(lines.y.mul(crackLight).mul(awake)).mul(drawn))
                .add(
                    lip
                        .mul(drawn)
                        .mul(
                            emberLight
                                .mul(
                                    mix(
                                        float(1).sub(emberCore),
                                        float(1.4),
                                        head,
                                    ),
                                )
                                .add(
                                    lights.x
                                        .mul(readPart(crack.veinLight))
                                        .mul(life)
                                        .mul(awake),
                                ),
                        ),
                )
                //  The spill lands on the char beside the crack too, at a share of
                //  the skin's colour, so the light leaves the crack across its rim.
                .add(
                    max(charred, skinColour.mul(ashenGlowColours.spillFloor))
                        .mul(lip)
                        .mul(spillLight),
                )
                .add(
                    readFire(ashenGlowColours.halo)
                        .mul(haloCover)
                        .mul(crackLight)
                        .mul(awake)
                        .mul(drawn)
                        .mul(mix(float(crack.halo.tipLight), float(1), warm)),
                )
                .add(
                    mix(
                        readHuedFire(ashenGlowColours.eyeRing, spec.glowHue),
                        goldColour.mul(ashenGlowColours.eyeRing.x),
                        ringGold,
                    )
                        .mul(lights.z)
                        .mul(eyesLight),
                ),
        );
    const dying = step(0.0001, state.z);
    //  Over the death's last stretch the edge runs faster, so what it has
    //  not reached, such as the boots a fall leaves planted far from the
    //  killing hit, burns out along a moving edge before the body goes.
    const unravel = readUnravel(
        origin,
        state.z,
        spec.height * reachOfUpright * (spec.drawScale ?? 1),
        spec.kind !== ShadeKind.Warden,
    ).sub(
        smoothstep(ashenBurn.end.x, ashenBurn.end.y, state.z).mul(
            ashenBurn.end.z,
        ),
    );
    const tears = readTears(wound, state.w);
    //  The burn's bands behind its edge, each 1 at the edge and 0 past its
    //  width, on a dying body alone.
    const readBurnBand = (from: Node<"float"> | number, to: Node<"float">) =>
        float(1)
            .sub(smoothstep(from, to, unravel))
            .mul(dying);
    const burnHot = readBurnBand(0, ashenBurn.widths.x);
    const burnGlow = readBurnBand(0, ashenBurn.widths.y);
    const burnChar = readBurnBand(ashenBurn.widths.y, ashenBurn.widths.z);
    //  Embers left in the char, the fine noise's upper tail, read only
    //  inside the char's band, so a standing body pays nothing for it.
    const inChar = readBurnBand(0, ashenBurn.widths.z);
    const charEmbers = Fn(() => {
        const embers = float(0).toVar();
        If(inChar.greaterThan(0), () => {
            embers.assign(
                smoothstep(
                    float(1).sub(ashenBurn.char.z),
                    float(1.06).sub(ashenBurn.char.z),
                    readSmokeFractal(positionWorld.mul(23)),
                ).mul(inChar),
            );
        });
        return embers;
    })();
    const burnLight = mix(
        readHuedFire(ashenBurn.glow, spec.glowHue),
        readHuedFire(ashenBurn.hot, spec.glowHue),
        burnHot,
    ).mul(
        max(
            burnGlow.mul(mix(ashenBurn.light.y, ashenBurn.light.x, burnHot)),
            charEmbers.mul(ashenBurn.char.y),
        ),
    );
    //  Dye the ash and cloth by their own light so the painted creases
    //  stay dark in a lantern's pool. Only the flame-biter carries the mark.
    const surface = spec.crack ? readMarkedFire(charred, state.x) : charred;
    material.colorNode = surface
        .mul(liningLight)
        .mul(float(1).sub(max(burnChar, burnGlow).mul(ashenBurn.char.x)));
    const tearEdge = float(1)
        .sub(smoothstep(0, tearBand, tears))
        .mul(tearLight);
    //  Held through the hour's exposure, as the game's other held glows
    //  are (`src/effects/heldGlow.ts`): drawn by night as tuned, and
    //  as bright by day.
    //  The head's glows, the tell's skull cracks and the eyes' rings, held
    //  under the night's lowest bloom threshold, the dawn's 0.8, so Low
    //  shows the cue as High does; the eyes' points on the glow's draw
    //  hold their own light to it over the rings' hollow. The chest's crack is a look, not a cue: its heart
    //  passes the threshold at the breath's peak, and a cap there takes
    //  the heat that reads it as light.
    //  A kind that burns brighter than the common, such as the runner.
    const brightened = spec.glowLight
        ? glow.mul(
              mix(
                  float(spec.glowLight.near),
                  float(spec.glowLight.far),
                  atRange,
              ),
          )
        : glow;
    //  A body whose paint is its fire smoulders along its outline, in
    //  patches that drift, each Ashen's own, so at range its edge reads
    //  as burning and not as a coat round a lamp. On the head only at
    //  range, where its seams are too fine to draw its shape.
    const outlineEmbers = spec.crack
        ? (() => {
              const { outline } = ashenPaintedFire;
              const patch = smoothstep(
                  0.15,
                  0.7,
                  sin(
                      bind.y
                          .mul(23)
                          .add(bind.x.mul(9))
                          .add(state.w.mul(6.28))
                          .add(gameTime.mul(0.5)),
                  ).mul(
                      sin(
                          bind.x
                              .mul(31)
                              .sub(bind.z.mul(17))
                              .add(gameTime.mul(0.3)),
                      ),
                  ),
              );
              return tipEmber
                  .mul(
                      normalView
                          .dot(positionViewDirection)
                          .abs()
                          .clamp()
                          .oneMinus()
                          .pow(mix(outline.z, outline.w, atRange)),
                  )
                  .mul(patch)
                  .mul(mix(outline.x, outline.y, atRange))
                  .mul(held)
                  .mul(life)
                  .mul(float(1).sub(head.mul(float(1).sub(atRange.mul(0.35)))));
          })()
        : vec3(0);
    //  A body whose paint is its fire hangs its coat's hem in torn
    //  strips, and smoulders along each torn edge in drifting stretches,
    //  so a figure at the light's edge reads ragged and burning rather
    //  than as a dark post.
    const hemTear = spec.crack
        ? readHemTear(bind, state.w, paint.y).toVar()
        : null;
    const hemEmbers = hemTear
        ? (() => {
              const { hemEmbers: embers } = ashenPaintedFire;
              const band = mix(embers.z, embers.w, atRange);
              const near = float(1).sub(smoothstep(0, band, hemTear));
              //  Hottest at the strips' torn ends, cooling up the sides of
              //  each tear, so the strips stay dark char with lit ends and
              //  the hem never reads as one band of fire.
              const { hem } = ashenPaintedFire;
              const ends = float(1).sub(
                  smoothstep(hem.x, hem.x.add(hem.y).add(hem.w), bind.y),
              );
              const stretch = smoothstep(
                  -0.2,
                  0.6,
                  sin(
                      bind.x
                          .mul(19)
                          .add(bind.z.mul(13))
                          .add(state.w.mul(6.28))
                          .add(gameTime.mul(0.6)),
                  ),
              );
              return mix(tipEmber, lip, near.mul(near).mul(ends))
                  .mul(near)
                  .mul(ends.mul(ends).mul(0.9).add(0.1))
                  .mul(stretch.mul(0.5).add(0.5))
                  .mul(mix(embers.x, embers.y, atRange))
                  .mul(held)
                  .mul(life);
          })()
        : vec3(0);
    //  A body whose paint is its fire keeps its ash face faintly lit at
    //  night, as the warden's bark is, so a far head reads as a face.
    const faceFill = spec.crack
        ? skinColour
              .mul(vec3(...wardenWood.fill.tint))
              .mul(
                  mix(
                      ashenPaintedFire.face.x,
                      ashenPaintedFire.face.y,
                      atRange,
                  ),
              )
              .mul(head)
              .mul(faceFront)
              .mul(float(1).sub(lights.y.mul(ashenGlowColours.socketDark.z)))
        : vec3(0);
    //  Keep the runner's limbs and back legible beyond the chest
    //  glow. The seam broadens at distance and follows the ash in the
    //  skin so the folds stay dark.
    const edge = normalView.dot(positionViewDirection).abs().clamp().oneMinus();
    const green = vec3(...lanternHue).mul(life);
    const edgeLight = spec.swell
        ? green
              .mul(
                  edge.pow(
                      mix(
                          float(4),
                          float(1.45),
                          smoothstep(8, 24, positionView.length()),
                      ),
                  ),
              )
              .mul(smoothstep(0.03, 0.4, bind.y))
              .mul(smoothstep(0.02, 0.36, charGrey.x).mul(0.45).add(0.55))
              .mul(heat.mul(0.32).add(0.42))
        : vec3(0);
    //  The same fire runs down the palms and the ragged hem. Colour it
    //  before the head's bloom cap and keep a weak spot's hit gold.
    const lit = brightened
        .add(outlineEmbers)
        .add(faceFill)
        .add(edgeLight)
        .add(hemEmbers);
    const headLit = spec.crack
        ? readMarkedFire(lit, state.x.mul(gold.oneMinus()))
        : lit;
    const glowLuminance = headLit.dot(vec3(0.2126, 0.7152, 0.0722));
    const headHeld = headLit.mul(
        mix(
            float(1),
            min(float(1), float(0.8).div(max(glowLuminance, 0.0001))),
            head,
        ),
    );
    //  The warden's moonlit edge on its bark, off its skull.
    const { rim } = wardenWood;
    const woodRim = vec3(...rim.colour)
        .mul(
            normalView
                .dot(positionViewDirection)
                .abs()
                .clamp()
                .oneMinus()
                .pow(rim.falloff),
        )
        .mul(rim.light)
        .mul(wood)
        .mul(float(1).sub(head));
    //  The bark's own dim light at night, off the skull and the hollow.
    const { fill } = wardenWood;
    const woodFill = greyed
        .mul(vec3(...fill.tint))
        .mul(fill.share)
        .mul(wood)
        .mul(float(1).sub(head))
        .mul(offHollow);
    //  The warden's fire on its own body: the edge on its bark and its
    //  antlers, and its bed's light on what faces the bed, off the hollow,
    //  which the bed lights already. Both keep a share of their light
    //  in a settled kneel, and both cool to its ash as its spark dulls.
    const bed = spec.glowAtRest;
    const bodyLight =
        isWarden && bed
            ? (() => {
                  const {
                      rim: edge,
                      spill: bedLight,
                      skull: onFace,
                      seams,
                      plates,
                  } = wardenBodyLight;
                  //  The skull off its antlers, which keep the bark's.
                  const face = skullShare;
                  //  One strength for both: whole from half the spark
                  //  up, the kneel's share in a settled kneel.
                  const burning = spec.coal
                      ? smoothstep(spec.coal.light, spec.coal.full, spark.w)
                      : float(1);
                  const strength = mix(edge.y, float(1), burning);
                  const emberRim = lip
                      .mul(
                          normalView
                              .dot(positionViewDirection)
                              .abs()
                              .clamp()
                              .oneMinus()
                              .pow(edge.z),
                      )
                      .mul(edge.x)
                      .mul(strength)
                      .mul(wood)
                      .mul(mix(float(1), onFace.x, face))
                      .mul(mix(plates, float(1), face))
                      .mul(float(1).sub(skullFace.x));
                  //  The seams: the bark's darkest grain off the skull and
                  //  the hollow, a pulse climbing it every few seconds.
                  const grain = float(1).sub(
                      smoothstep(
                          seams.y,
                          seams.z,
                          painted.dot(vec3(0.2126, 0.7152, 0.0722)),
                      ),
                  );
                  const pulse = float(1).sub(
                      seams.w.mul(
                          sin(gameTime.mul(1.1).sub(bind.y.mul(2.2)))
                              .mul(0.5)
                              .add(0.5),
                      ),
                  );

                  //  The bed's middle in the bind space, whose front is +z,
                  //  stood out of the hollow toward the front.
                  const toBed = vec3(bed.x, bed.y, bedLight.z.sub(bed.z)).sub(
                      bind,
                  );
                  const bedMetres = toBed.length();
                  const bedSpill = skinColour
                      .mul(core)
                      .mul(
                          normalGeometry
                              .dot(toBed.div(max(bedMetres, 0.0001)))
                              .max(0),
                      )
                      .mul(float(1).sub(smoothstep(0, bedLight.y, bedMetres)))
                      .mul(bedLight.x)
                      .mul(strength)
                      .mul(mix(float(1), onFace.y, face))
                      .mul(offHollow);
                  //  Out once the kneel settles, with no coal's floor, and
                  //  clear of the bed, so the hollow keeps its own fire.
                  const seamLight = map
                      ? lip
                            .mul(grain)
                            .mul(seams.x)
                            .mul(pulse)
                            .mul(burning)
                            .mul(wood)
                            .mul(float(1).sub(head))
                            .mul(offHollow)
                            .mul(smoothstep(0.25, 0.5, bedMetres))
                            .mul(skinReady ?? float(1))
                      : vec3(0);
                  //  The skull's painted cracks, out with the seams.
                  const faceLight = map
                      ? lip
                            .mul(skullFace.y)
                            .mul(wardenFace.lines.x)
                            .mul(burning)
                            .mul(skinReady ?? float(1))
                      : vec3(0);
                  //  Catch the sky along the brow and the forks of the
                  //  antlers. Keep the underside of the jaw in shadow.
                  const ash = ashed
                      .mul(head)
                      .mul(strength)
                      .mul(facingSky.mul(0.32).add(0.45));
                  return emberRim
                      .add(ash)
                      .add(bedSpill)
                      .add(seamLight)
                      .add(faceLight)
                      .mul(life)
                      .mul(skullByNight);
              })()
            : vec3(0);
    //  The holes in the coat burn green too. The death burn keeps its colour.
    const torn = readHuedFire(ashenBurn.glow, spec.glowHue).mul(tearEdge);
    material.emissiveNode = headHeld
        .add(woodRim)
        .add(woodFill)
        .add(bodyLight)
        .add(burnLight)
        .add(spec.crack ? readMarkedFire(torn, state.x) : torn)
        .mul(inverseExposure.mul(nightScreenExposure));
    const whole = unravel.greaterThan(0).and(tears.greaterThan(0));
    material.maskNode = hemTear ? whole.and(hemTear.greaterThan(0)) : whole;
    return material;
}
