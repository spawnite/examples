import {
    AdditiveBlending,
    BufferAttribute,
    type DataTexture,
    InstancedBufferGeometry,
    Uint16BufferAttribute,
    Vector2,
    Vector3,
    Vector4,
} from "three";
import {
    attribute,
    float,
    length,
    max,
    min,
    mix,
    modelViewMatrix,
    positionGeometry,
    select,
    sin,
    smoothstep,
    uniform,
    varying,
    vec3,
    vec4,
    cameraProjectionMatrix,
    viewportSize,
} from "three/tsl";
import { MeshBasicNodeMaterial, type Node } from "three/webgpu";
import { gameTime, inverseExposure } from "@spawnite/engine/nodes";
import { nightScreenExposure } from "../scenes/forestLooks";
import type { SkinnedPoint } from "./shadeBake";
import {
    goldColour,
    readCarriedPoint,
    readFlareGold,
    record,
    shadeRecords,
} from "./shadeMaterials";

//  The Ashen's glow: the chest's crack, the light it lifts off the body,
//  its spill on the skin and the eyes' light, as one
//  table a kind built on the Ashen's body reads (`ashenMaterials.ts`).

/** A segment's ends in the bind space's x and y, in metres. */
export type Segment = readonly [
    readonly [number, number],
    readonly [number, number],
];

/** Every glow value of the Ashen's body, in metres in its bind space (the
 *  body facing +z, its bare left arm along +x) and in light per pixel at
 *  the night's exposure. The head's glows, the tell's cue, are held under
 *  the night's lowest bloom threshold, the dawn's 0.8, so Low shows the
 *  cue as High does. The chest's heart, a look, passes it at its peak. */
export const ashenGlow = {
    /** The crack down the chest: a main split from the throat to the
     *  belly, its side arms rooted apart on it above and below the
     *  sternum, short and uneven, with short forks, so it reads as a split
     *  and not a star: a cross through the heart read as a lens glint.
     *  Two longer forks, up toward the collarbone and down toward the
     *  belly, burn only as the notice spreads it. Each segment runs from its root to its tip,
     *  and the cross's and the forks' taper to a point there; the main
     *  line tapers at its two ends. */
    crack: {
        main: [
            [
                [0.002, 1.46],
                [0.014, 1.38],
            ],
            [
                [0.014, 1.38],
                [0.006, 1.3],
            ],
            [
                [0.006, 1.3],
                [0.016, 1.21],
            ],
        ] as readonly Segment[],
        cross: [
            [
                [0.006, 1.335],
                [-0.04, 1.312],
            ],
            [
                [-0.04, 1.312],
                [-0.088, 1.325],
            ],
            [
                [0.013, 1.402],
                [0.048, 1.42],
            ],
            [
                [0.048, 1.42],
                [0.075, 1.405],
            ],
        ] as readonly Segment[],
        forks: [
            [
                [0.006, 1.3],
                [-0.035, 1.272],
            ],
            [
                [-0.04, 1.312],
                [-0.055, 1.285],
            ],
            [
                [0.048, 1.42],
                [0.062, 1.445],
            ],
            [
                [0.008, 1.44],
                [-0.03, 1.478],
            ],
            [
                [0.016, 1.235],
                [0.05, 1.205],
            ],
        ] as readonly Segment[],
        /** Hair-thin cracks off the arms and the main line, drawn at
         *  `hairLight` of the forks' width and light. */
        hairs: [
            [
                [-0.02, 1.324],
                [-0.028, 1.305],
            ],
            [
                [-0.065, 1.318],
                [-0.078, 1.342],
            ],
            [
                [0.03, 1.411],
                [0.036, 1.39],
            ],
            [
                [0.062, 1.413],
                [0.074, 1.43],
            ],
            [
                [0.01, 1.42],
                [-0.012, 1.44],
            ],
            [
                [0.011, 1.25],
                [0.03, 1.235],
            ],
        ] as readonly Segment[],
        hairLight: 0.5,
        /** The vein that runs from it up the neck, lit by the spread with
         *  the notice's flash and the wind-up: the concept draws no line
         *  down the arm. */
        veins: [
            [
                [0.002, 1.46],
                [0.0, 1.57],
            ],
        ] as readonly Segment[],
        /** Half-widths of the main line, the cross, the forks and the
         *  veins at their roots: a wide lit band reads as a painted rune
         *  at 3 m. */
        widths: { main: 0.0014, cross: 0.0012, forks: 0.001, veins: 0.003 },
        /** The share of its root's width a tip keeps. */
        tip: 0.15,
        /** The heart, the sternum where the cross meets, and the metres
         *  from it over which the crack narrows to its tips: the width it
         *  takes there and at the tips, a share of `widths`, and the tips'
         *  light, a share of the heart's. */
        heart: {
            at: [0.013, 1.372],
            from: 0.008,
            to: 0.13,
            width: 7.7,
            tipWidth: 0.45,
            tipLight: 0.2,
            /** Metres from the heart the yellow-orange thread burns to. */
            junction: 0.07,
            /** How much faster the left and the right arm cool than the
             *  main line, so the two sides differ by a third. */
            left: 2.4,
            right: 1.6,
            /** The molten pool: its middle, a little above the crossing,
             *  the metres its hot middle and its edge reach up the main
             *  line, and how many times taller than wide it is. */
            pool: { at: [0.012, 1.39], from: 0.012, to: 0.036, tall: 4 },
        },
        /** The side arms' and forks' light, a share of the lip's, since
         *  only the main line carries the hot core. */
        sideLight: 0.6,
        /** Metres the jag moves a line across, its fine zigzag, and the
         *  metres over which it fades in above the foot of the crack's
         *  bounds, so the bed's jagged edge draws no seam there. */
        jag: 0.02,
        zigzag: 0.003,
        jagFoot: 0.05,
        /** Metres either side of a line its charred rim darkens the skin
         *  fully and to none: dark lips round the opening, lit or not, so
         *  the cold crack still reads as a split in the char. */
        rim: { from: 0.012, to: 0.05 },
        /** Metres along the crack from the heart that burn, at rest and at
         *  the tell's full heat: at rest a compact split at the sternum, as
         *  the concept's, spreading over the branches and the arm's vein
         *  with the notice's flash and the wind-up, so the spread is an
         *  event. It spreads from the heat at `from`. */
        awake: { rest: 0.11, tell: 0.32, from: 0.3 },
        /** The char beside the crack glows with the heat under it, in
         *  `ashenGlowColours.halo`: its reach at the tips as a share of
         *  `haloReach` and its light there as a share of the heart's, and
         *  the drifting patches it burns in, their size
         *  in metres, their drift a second and the light the darkest
         *  keeps, so it reads as heat under a crust and not a ring. */
        halo: {
            tipShare: 0.5,
            tipLight: 0.45,
            patch: 0.022,
            drift: 0.45,
            least: 0.2,
        },
        /** Heat pulsing out from the heart along each branch, as coals do
         *  when blown on: seconds a pulse, metres from one pulse to the
         *  next along the crack, the share of light it swings at the tips and
         *  at the heart, the faster flicker's share, the metres along the
         *  crack over which the heat cools to the tips, and the lip's
         *  light left there. */
        pulse: {
            periodSeconds: 1.6,
            wavelength: 0.44,
            tips: 0.38,
            heart: 0.1,
            flicker: 0.12,
            reach: 0.17,
            tipLip: 0.35,
        },
        /** The most the core's own light rises over its rest, so the tell's
         *  heat and the breath brighten the lip and the halo round it and
         *  the core keeps its orange rather than going white. */
        coreMost: 1.6,
        /** The share of the heart's widening the lip's glow takes, so the
         *  heart's lip stays a rim: its whole widening sums with the core
         *  into a pale blob at 3 m. */
        lipWiden: 0.045,
        /** Metres past a vein its lip's glow reaches. */
        lip: 0.012,
        /** The share the tell's heat adds to the crack's light, and the
         *  veins' light at rest and at the tell, a share of the lip's. */
        tell: 0.8,
        veinLight: { rest: 0.35, tell: 0.9 },
    },
    /** The light the crack casts on the skin and the coat round it, the
     *  chin's underside and the palms: the skin's own colour times the
     *  lip's, so it reads as lit, never painted. */
    spill: {
        reach: 0.18,
        light: 0.65,
        tell: 0.39,
        palms: 5,
        /** How much more it lights a surface seen edge-on: more spreads
         *  it into a torso-wide patch at 8 m. */
        rim: 2,
        /** The chest's face's depth, past which toward the back the spill
         *  falls off, the chin's height, past which up the face it falls
         *  off three times as fast, and where the hands begin along x. */
        surface: 0.095,
        chin: 1.52,
        hands: 0.72,
        /** The split as a point light on what faces it near by, the coat's
         *  edges beside it and the chin's underside: its metres to none and
         *  the metres it stands out from the chest's face; its light is
         *  `ashenGlowColours.nearLight`. Surfaces across the chest's face
         *  take none, so it never washes the torso. */
        near: { reach: 0.4, out: 0.02 },
        /** Past the card's `fadeFrom`, rising to all of it by its `reach`:
         *  the whole crack burns and the spill takes this light and tell
         *  over the torso, the look before the compact split. A wash reads
         *  as a texture close by, and at range it is what finds each Ashen
         *  and never reads as a carried lamp, as a lone glow there did. */
        far: { light: 3.25, tell: 1.95 },
    },
    /** The body's char: the painted colour's light value in a grey-brown,
     *  the share of it taken over the painted colour, and how much darker
     *  it falls toward the heart, from `from` metres along the crack to
     *  none at `to`, so the light burns against black. The head keeps its
     *  own, the skull's char, and its cracks' light above the brow falls
     *  to `crown`, so the face, not the crown, holds the head's light. */
    char: {
        tint: [0.95, 0.85, 0.74] as const,
        share: 0.85,
        darker: 0.55,
        from: 0.06,
        to: 0.3,
        brow: 1.66,
        crown: 0.35,
        /** The face's front, between these heights, keeps this share of
         *  its light over the skull's, so the brow, the cheekbones and the
         *  jaw take the lantern's and the split's light round the eyes. */
        face: { from: 1.55, to: 1.69, light: 0.85 },
    },
    /** The slow breath in every glow's strength and the faster flicker
     *  over it: seconds a breath, its share, and the flicker's share. */
    life: {
        breathSeconds: 2.5,
        breath: 0.32,
        flicker: 0.1,
        /** How far the card's breath trails the core's, in radians. */
        lag: 0.7,
    },
    /** The card the crack's light stands off the body on, camera-facing:
     *  round, about one and a half times the split at rest, so the light
     *  reads as leaving the opening and never as a band up to the chin.
     *  Its width and height in metres, the share the heat grows it by and
     *  adds to its light, and how far it stands toward the camera off the
     *  chest; drawn within `reach` metres of the camera, fading out from
     *  `fadeFrom`, as the torso's glow at range takes its place. */
    card: {
        size: 0.24,
        grow: 0.3,
        tell: 1.2,
        pull: 0.12,
        reach: 10,
        fadeFrom: 6,
    },
    /** The eyes, each a small hot point on the glow's draw at its socket
     *  (the creature file's `eyeSockets`), set back inside it so the brow
     *  cuts it as the head bows, with a warm ring the body takes round it.
     *  The point's metres tall, how much wider than tall it is, its light
     *  at rest as a share of its full light (`ashenGlowColours.eyeLight`),
     *  the heat at which it is full, and how many times its light it burns
     *  in the middle distance, where its floor holds it, so two points
     *  show over the chest there, clear of the brow; the ring's metres to none, its
     *  light at full heat, how many times wider than tall it lies, the
     *  metres over the socket's middle where the brow cuts it flat, and the
     *  metres round the middle it leaves dark under the point. The socket's
     *  hollow is `ashenGlowColours.socketDark`. */
    eyes: {
        metres: 0.018,
        wide: 1,
        rest: 0.75,
        full: 0.35,
        far: 2,
        /** At range the pair stands apart on its face, so two eyes keep a
         *  dark gap between them where their pixels would merge into one
         *  warm patch: their middles kept `pixels` apart on screen, up to
         *  `most` times their own spacing, which keeps them inside the
         *  face's 0.15 m at the sockets' height, and each at least `floor`
         *  pixels tall. A head turned from the view stands them apart
         *  less. Past 20 m a head is about five pixels wide and the
         *  pair still blurs into one mark, so their brighter light eases
         *  back over `fadeTo` metres from the camera, and the mark stays a
         *  dim warm one and never a lamp. The kinds with their own eyes
         *  keep them as they are. */
        spread: {
            pixels: 5,
            most: 2.4,
            floor: 2.2,
            fadeTo: [18, 30] as const,
        },
        /** Metres such a far eye stands toward the camera, and the
         *  metres from the camera over which that pull and its brighter
         *  light fade back to the base's eye. */
        farPull: 0.05,
        pullTo: [14, 20] as const,
        /** The share of its light an eye keeps once a kind that dulls to a
         *  coal has dulled, such as the warden through its kneel, so the
         *  face reads as two dying coals and not a stare. */
        coal: 0.3,
        ring: {
            reach: 0.014,
            tell: 2.5,
            squash: 1.8,
            brow: 0.004,
            hollow: 0.003,
        },
    },
    /** The parts of the body the glow's work runs on, in the bind space:
     *  the upper body's front with the head, the arms' veins and the
     *  hands. A fragment outside them skips every segment's distance. */
    /** The chest crack's map's box in the bind space, metres, and its
     *  alpha at the network's furthest tip: the same numbers as `BOX` and
     *  `TIP_ALPHA` in `scripts/creatures/crack.py`. */
    chestCrack: { x: [-0.14, 0.14], y: [1.14, 1.6], tipAlpha: 0.25 },
    bounds: {
        /** Round the crack and its forks, with the jag's reach: the only
         *  place the crack's noise is worked out. */
        crack: { x: 0.15, from: 1.05, to: 1.5, z: 0.02 },
        front: { x: 0.26, from: 0.98, to: 1.72, z: -0.03 },
        arms: { from: 0.1, to: 0.7, low: 1.38, high: 1.56 },
        hands: 0.7,
    },
};

/** Every glow's colour, linear, as the night's exposure draws it: each
 *  channel low enough to stay under the tone curve's shoulder, where a
 *  bright red goes pink-white. A hue scaled to a luminance puts too much
 *  in red. The lying ember's halo, at 142, 29, 1 on screen by night, is
 *  the reference. Uniforms, so a tuning session sets them on a
 *  development page through `spawnite play eval --file`. */
/** The light of a body's own painted fire, for a kind with a crack map
 *  (`crack` in `kinds.ts`):
 *
 *  - `rest`, `tell`: the chest's crack per unit of its colour, at its
 *    coolest (x) and its hottest (y), at rest and at the notice's full heat.
 *  - `reach`: the share of the network from the heart that burns at rest
 *    and at the notice, so the notice spreads it to the tips.
 *  - `width`: the level of the map's line field the fissure is read at,
 *    at rest and at the notice, so it opens wider as it flares.
 *  - `beyond`: the light of the network past `reach`, a dull red.
 *  - `rim`: the charred lip's own glow, a share of the crack's, at rest
 *    and at the notice, so the heat bleeds off the lines into the char.
 *  - `lipDark`: the share of the skin's light the charred lip loses.
 *  - `embers`: the hands' painted embers at rest and at the notice, and
 *    the share they keep at range.
 *  - `eyes`: the painted eye sockets' light, at rest and at the notice.
 *  - `far`: at range, past the card's fade (`atRange`), how many times
 *    its light the whole network burns at, so it reads as a tall seam,
 *    and the share of the torso's wash the spill keeps, which read as a
 *    carried lamp round it at 10 m, and `washBack` the metres over which
 *    the chest hands back to the segment crack and the whole wash.
 *  - `outline`: the embers smouldering along the body's outline, in broken
 *    patches, their light near (x) and at range (y), and how tight to the
 *    outline they hold near (z) and at range (w), so the figure reads as
 *    burning at 25 m.
 *  - `face`: the ash face's own dim light at night, a share of its colour,
 *    near (x) and at range (y), so the head reads as a face at 10 m and
 *    not as a dark oval round two eyes. */
export const ashenPaintedFire = {
    rest: uniform(new Vector2(0.4, 0.8)),
    tell: uniform(new Vector2(1.6, 2.2)),
    reach: uniform(new Vector2(0.55, 1.1)),
    width: uniform(new Vector2(0.25, 0.05)),
    beyond: uniform(0.15),
    rim: uniform(new Vector2(0.12, 0.4)),
    lipDark: uniform(0.9),
    embers: uniform(new Vector3(0.3, 0.9, 0.4)),
    eyes: uniform(new Vector2(0.7, 1.2)),
    far: uniform(new Vector2(5, 0.35)),
    /** The metres from the camera over which the chest hands back to the
     *  segment crack and the whole torso wash, which read better at 25 m
     *  than the map's averaged glow. */
    washBack: uniform(new Vector2(12, 22)),
    outline: uniform(new Vector4(0.15, 0.8, 2.5, 3)),
    face: uniform(new Vector2(0.05, 0.3)),
    /** The coat's hem torn into hanging strips, so a figure at the
     *  light's edge reads ragged and not as a post: the metres up the
     *  bind space a strip's tip hangs to (x), just over the body's own
     *  hem at 0.25 to 0.3 m, the most a tip is ordinarily shortened by
     *  (y), 1.8 times it for one strip in four, and the
     *  least and most metres a tear between two strips runs up (z, w). */
    hem: uniform(new Vector4(0.31, 0.07, 0.12, 0.3)),
    /** The torn edges' smoulder: its light near (x) and at range (y), and
     *  the metres it burns up from an edge near (z) and at range (w),
     *  wider at range, where a strip is a pixel or two across. */
    hemEmbers: uniform(new Vector4(0.55, 1.7, 0.018, 0.03)),
};

export const ashenGlowColours = {
    /** The lip beside each line, at its line: about 180, 90, 40 on screen
     *  by night in the woods, by the engine's AgX helper. */
    lip: uniform(new Vector3(0.8, 0.13, 0)),
    /** The hot core along the main line, one to two pixels wide at 3 m:
     *  hot orange, the brightest thing on the body, with `centre` along
     *  the line's middle only. A core near white reads cream. */
    core: uniform(new Vector3(1.1, 0.33, 0.004)),
    centre: uniform(new Vector3(1.35, 0.7, 0.008)),
    /** The char round the crack lit by the heat under it, and the metres
     *  the glow reaches off a line at the heart. */
    halo: uniform(new Vector3(0.75, 0.06, 0)),
    haloReach: uniform(0.065),
    /** The crack's colour where it cools at its tips: ember red. */
    ember: uniform(new Vector3(0.55, 0.06, 0)),
    /** The share of the skin's colour the crack's spill lands on inside
     *  the rim, so the light falls on the char beside the crack. */
    spillFloor: uniform(0.12),
    /** The card's middle: a deep orange under the core's, so the split
     *  keeps its own hot middle inside the glow round it. */
    card: uniform(new Vector3(0.2, 0.04, 0.0006)),
    /** An eye's hot middle and its edge, on the glow's draw, and the
     *  warm ring the body takes round its socket. Their blue stays near
     *  0, so the Deep's night grade, which spares only near-pure colour,
     *  keeps them. */
    eyeCore: uniform(new Vector3(1, 0.7, 0.06)),
    eyeEdge: uniform(new Vector3(0.8, 0.22, 0.002)),
    /** A far eye's colour where its pair stands apart at range: hotter
     *  than the chest's orange, so the two points read apart from it, and
     *  short of the core's yellow, which the night's fog greens at a pixel
     *  or two. */
    eyeFar: uniform(new Vector3(1, 0.34, 0.015)),
    eyeRing: uniform(new Vector3(0.4, 0.05, 0)),
    /** An eye's least height in pixels, past which far off it burns in
     *  the lip's orange. */
    eyePixels: uniform(3),
    /** Metres past a line its lip's glow on the skin reaches. */
    lipReach: uniform(0.01),
    /** The share of the skin's colour the charred rim round each line
     *  keeps, so the lantern at 3 m lights nothing pale beside the split. */
    bed: uniform(0.03),
    /** The split as a point light on what faces it near by: its light. */
    nearLight: uniform(1.6),
    /** An eye's point: its light at full heat, and a scale on its metres. */
    eyeLight: uniform(0.62),
    eyeSize: uniform(1),
    /** The socket's hollow round each eye: metres fully and to none, and
     *  the share of the skin's light it takes. */
    socketDark: uniform(new Vector3(0.008, 0.016, 0.85)),
    /** The glow's breath and flicker held at this share on a development
     *  page, under 0 for none: the creature shot list holds 1, the mean,
     *  so two shots of one kind compare like with like. */
    heldLife: uniform(-1),
};

/** A dying Ashen burning away to embers along the edge its death eats out
 *  (`readUnravel` in `shadeMaterials.ts`). */
export const ashenBurn = {
    /** Widths past the edge, in the death's measure, a share of the body's
     *  height: the hot line's (x), the orange glow's (y) and the char's
     *  behind them (z). A glow as wide as the char lit whole patches of
     *  the body flat. */
    widths: uniform(new Vector3(0.012, 0.05, 0.14)),
    /** The line along the edge, yellower than the glow, so the edge reads
     *  as fire's heat and not a red fill. */
    hot: uniform(new Vector3(1.3, 0.7, 0.01)),
    glow: uniform(new Vector3(1.1, 0.27, 0.003)),
    /** The light of the hot line (x) and of the glow (y). */
    light: uniform(new Vector2(3, 2.4)),
    /** The char: the share of the skin's colour it takes (x), the light of
     *  the embers left in it (y), and the share of the char they cover
     *  (z). */
    char: uniform(new Vector3(0.85, 0.9, 0.22)),
    /** The share of the death the edge starts to run faster at (x), the
     *  share by which it has eaten the whole body (y), and how far past
     *  its own pace it has run by then, in the death's measure (z). */
    end: uniform(new Vector3(0.7, 0.95, 0.6)),
};

/** The green of a creature that wants the lantern, the runner's own: it
 *  keeps the ember's red light in its green, and its blue near none for
 *  the Deep's night grade, which spares only near-pure colour. */
export const lanternHue = [0.3, 1, 0.02] as const;

/** The weights of a colour's light on screen. */
const luma = vec3(0.2126, 0.7152, 0.0722);

/** Give green the strength of the common's red so the creases in the
 *  cloth stay dark and the thin embers stand out at night. */
export const readMarkedFire = (fire: Node<"vec3">, mark: Node<"float">) =>
    mix(fire, vec3(...lanternHue).mul(fire.x), mark);

/** `fire` as a kind that dulls to a coal has come back from it by `share`:
 *  itself at 1, at rest, and at 0 a grey at its own light in the coal's
 *  ash `tint`, so a dying coal greys to ash and never reddens, which the
 *  slam's rings use. */
export const readCoalFire = (
    fire: Node<"vec3">,
    tint: readonly [number, number, number],
    share: Node<"float">,
) => mix(vec3(...tint).mul(fire.dot(luma)), fire, share);

/** Keep the ember's heat when changing its hue. The orange's green
 *  channel rises from the dim lip to the hot centre, where the runner's
 *  green pales too. */
export function readHuedFire(
    fire: Node<"vec3">,
    hue: readonly [number, number, number] | undefined,
): Node<"vec3"> {
    if (!hue) return fire;
    return mix(vec3(...hue), vec3(1), fire.y.mul(0.55)).mul(fire.x);
}

/** The breath and the flicker over every glow, about 1, for the creature
 *  of `seed`, 0 to 1, on the game's clock. */
export function readGlowLife(seed: Node<"float">, lag = 0) {
    const { life } = ashenGlow;
    const breath = sin(
        gameTime
            .mul((Math.PI * 2) / life.breathSeconds)
            .add(seed.mul(6.28))
            .sub(lag),
    ).mul(life.breath);
    //  Three beats that never line up, each creature's own, so the flicker
    //  is uneven and a group does not pulse as one.
    const flicker = sin(gameTime.mul(9.3).add(seed.mul(20)))
        .add(sin(gameTime.mul(5.1).add(seed.mul(37))))
        .add(sin(gameTime.mul(13.7).add(seed.mul(11))))
        .mul(life.flicker / 3);
    const live = float(1).add(breath).add(flicker);
    if (!import.meta.env.DEV) return live;
    const { heldLife } = ashenGlowColours;
    return select(heldLife.lessThan(0), live, heldLife);
}

/** The card and the eyes: one quad for the card and one an eye of
 *  `sockets`, each corner's z naming which, 0 for the card. An eye's
 *  corners carry its socket's point and bones, which the draw moves as the
 *  body's skin. */
export function createGlowGeometry(sockets: readonly SkinnedPoint[] = []) {
    const corners: number[] = [];
    const binds: number[] = [];
    const bones: number[] = [];
    const weights: number[] = [];
    const index: number[] = [];
    const quads = 1 + sockets.length;
    for (let quad = 0; quad < quads; quad++) {
        const first = corners.length / 3;
        corners.push(-1, -1, quad, 1, -1, quad, 1, 1, quad, -1, 1, quad);
        index.push(first, first + 1, first + 2, first, first + 2, first + 3);
        const socket = sockets[quad - 1];
        for (let corner = 0; corner < 4; corner++) {
            binds.push(...(socket ? socket.bind.toArray() : [0, 0, 0]));
            bones.push(...(socket ? socket.bones : [0, 0, 0, 0]));
            weights.push(...(socket ? socket.weights : [0, 0, 0, 0]));
        }
    }
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(corners), 3),
    );
    geometry.setAttribute(
        eyeBindName,
        new BufferAttribute(new Float32Array(binds), 3),
    );
    geometry.setAttribute("skinIndex", new Uint16BufferAttribute(bones, 4));
    geometry.setAttribute(
        "skinWeight",
        new BufferAttribute(new Float32Array(weights), 4),
    );
    geometry.setIndex(index);
    return geometry;
}

/** The attribute an eye's corners carry its socket's bind point in. */
const eyeBindName = "ashenEyeBind";

/** A kind's eyes' points, as its creature file's `eyePoint` gives them,
 *  `ashenGlow.eyes` where it gives none. */
export interface AshenEyePoint {
    metres: number;
    rest: number;
    far?: number;
    light?: number;
    /** Metres a far eye stands toward the camera, `ashenGlow.eyes`'s
     *  `farPull` where none is given: a larger skull's brow stands
     *  further over its eye. */
    pull?: number;
    /** The metres from the camera over which the far eye's pull and
     *  brighter light fade back to the base's eye, `ashenGlow.eyes`'s
     *  `pullTo` where none is given. */
    pullTo?: readonly [number, number];
    /** The metres from the camera over which the far eye's pull and
     *  brighter light come in, where they come in by distance rather than
     *  as the pixel floor takes the eye: a large eye the floor never takes
     *  at the middle distance. */
    pullFrom?: readonly [number, number];
    /** The share of its light the eye keeps once its kind has dulled to a
     *  coal, `ashenGlow.eyes`'s `coal` where none is given: a brighter eye
     *  keeps less, so its coals burn no brighter than a common's eye. */
    coal?: number;
    /** The metres from the camera over which the eye grows with its depth,
     *  so it keeps its size on screen from the first out to the second and
     *  shrinks again past it: a large eye that reads as a socket's ember
     *  near and would fall to a pixel or two across a yard. */
    hold?: readonly [number, number];
    /** An eye's hot middle and its edge, where they differ from
     *  `ashenGlowColours`' `eyeCore` and `eyeEdge`. */
    colours?: {
        core: readonly [number, number, number];
        edge: readonly [number, number, number];
    };
    /** How its pair stands apart at range, as `ashenGlow.eyes`' `spread`
     *  says; its `fadeTo` takes the place of `pullTo`. */
    spread?: {
        pixels: number;
        most: number;
        floor: number;
        fadeTo: readonly [number, number];
    };
}

/** The crack's light off the body: a soft camera-facing card at the
 *  sternum, each Ashen's from its records,
 *  whose halo carries the sternum and the card's share, 0 to 1, and the
 *  eyes, each a hot point carried in its socket on `bones`, the body's
 *  bake, at `drawScale`. Added to the frame and depth-tested, so a wall
 *  or a trunk hides it as it hides the chest, and the brow an eye. */
class AshenGlowMaterial extends MeshBasicNodeMaterial {
    private readonly view: Node<"vec3">;

    constructor(
        bones: DataTexture,
        drawScale: number,
        hue?: readonly [number, number, number],
        grow: number = ashenGlow.card.grow,
        eyePoint: AshenEyePoint = ashenGlow.eyes,
        coal?: {
            tint: readonly [number, number, number];
            light: number;
            full: number;
        },
        cardScale: { size: number; light: number } = { size: 1, light: 1 },
    ) {
        super();
        this.name = "ashen glow";
        this.transparent = true;
        this.depthWrite = false;
        this.blending = AdditiveBlending;
        this.lights = false;
        //  Fog over an added glow would add the fog's own colour.
        this.fog = false;
        const { card, eyes } = ashenGlow;
        const glow = record(shadeRecords.halo);
        const state = record(shadeRecords.state);
        const seed = state.w;
        const corner = positionGeometry;
        const quad = corner.z;
        const isCard = quad.lessThan(0.5);
        const isEye = quad.greaterThan(0.5);
        //  An eye stands where the body's skin carries its socket's point,
        //  and shows as the eyes' record says, at any distance: the card
        //  shows as the halo's does, within the card's reach.
        const socket = attribute(eyeBindName, "vec3");
        const skinIndex = attribute("skinIndex", "uvec4");
        const skinWeight = attribute("skinWeight", "vec4");
        const socketAt = readCarriedPoint(
            bones,
            socket,
            skinIndex,
            skinWeight,
            drawScale,
        );
        const { spread } = eyePoint;
        const eyeAt = spread
            ? (() => {
                  //  The pair's other eye, carried on this one's bones, which
                  //  the head alone moves: each eye reads its own depth and
                  //  the pair's gap on screen, so no other creature's record
                  //  sets it.
                  const otherAt = readCarriedPoint(
                      bones,
                      vec3(socket.x.negate(), socket.y, socket.z),
                      skinIndex,
                      skinWeight,
                      drawScale,
                  );
                  const own = modelViewMatrix
                      .mul(vec4(socketAt, 1))
                      .xyz.toVar();
                  const other = modelViewMatrix
                      .mul(vec4(otherAt, 1))
                      .xyz.toVar();
                  const pixel = max(own.z.negate(), 0.05)
                      .mul(2)
                      .div(cameraProjectionMatrix.mul(vec4(0, 1, 0, 0)).y)
                      .div(viewportSize.toVar().y);
                  //  The gap across the view, and the share of the pair's
                  //  true gap it shows: 1 face on, 0 side on.
                  const across = own.xy.distance(other.xy);
                  const facing = across
                      .div(max(socketAt.distance(otherAt), 0.0001))
                      .clamp();
                  //  Out from the face's middle by the share that keeps the
                  //  middles `pixels` apart, no further than the face is
                  //  wide, and less as the head turns from the view, so the
                  //  points never leave the face's side.
                  const apart = mix(
                      float(1),
                      pixel
                          .mul(spread.pixels)
                          .div(max(across, 0.0001))
                          .clamp(1, spread.most),
                      facing.mul(facing),
                  );
                  const middle = socketAt.add(otherAt).mul(0.5);
                  return middle.add(socketAt.sub(middle).mul(apart));
              })()
            : socketAt;
        const shownHere = select(
            isEye,
            record(shadeRecords.eyes).w,
            glow.w,
        ).toVar();
        const point = modelViewMatrix
            .mul(vec4(select(isEye, eyeAt, glow.xyz), 1))
            .toVar();
        const depth = max(point.z.negate(), 0.05).toVar();
        const metresPerPixel = depth
            .mul(2)
            .div(cameraProjectionMatrix.mul(vec4(0, 1, 0, 0)).y)
            .div(viewportSize.toVar().y);
        //  An eye's point keeps its metres near and a few pixels far, so
        //  two points stay apart at range; where the floor holds it, it
        //  burns in the crack's orange, so a far eye reads as an ember and
        //  not a lamp, or, for a pair that stands apart, in `eyeFar`.
        const eyeFloor = metresPerPixel.mul(
            spread ? float(spread.floor) : ashenGlowColours.eyePixels,
        );
        const eyeMetres = ashenGlowColours.eyeSize
            .mul(eyePoint.metres)
            .mul(
                eyePoint.hold
                    ? depth
                          .div(eyePoint.hold[0])
                          .clamp(1, eyePoint.hold[1] / eyePoint.hold[0])
                    : 1,
            );
        const eyeTall = max(eyeMetres, eyeFloor);
        const eyeFarShare = smoothstep(1, 1.6, eyeFloor.div(eyeMetres));
        const eyeFar = varying(eyeFarShare, "vGlowEyeFar");
        //  A far eye of a kind that burns its eyes at range stands clear
        //  of the brow, which would cut its few pixels away, and burns
        //  brighter, out to the middle distance. Further, the pair's pixels
        //  merge into one warm patch, which a fresh read took for a
        //  headlamp at 25 m, so both fade back to the base's eye there; a
        //  pair that stands apart keeps them further out.
        const middle = eyePoint.far
            ? (eyePoint.pullFrom
                  ? smoothstep(...eyePoint.pullFrom, depth)
                  : eyeFarShare
              ).mul(
                  float(1).sub(
                      smoothstep(
                          ...(spread?.fadeTo ?? eyePoint.pullTo ?? eyes.pullTo),
                          depth,
                      ),
                  ),
              )
            : float(0);
        const eyeMiddle = varying(middle, "vGlowEyeMiddle");
        const cardSize = state.y
            .mul(grow)
            .add(1)
            .mul(card.size * cardScale.size);
        const wide = select(isCard, cardSize, eyeTall.mul(eyes.wide));
        const tall = select(isCard, cardSize, eyeTall);
        //  Toward the camera, clear of the chest: the card stands in front
        //  of the crack. An eye takes no pull: it stands set back in its
        //  socket, and the brow and the cheek hide what of it they stand in
        //  front of.
        //  The pull moves the eye along its own ray, so only its depth
        //  changes, by at most `farPull`: less than the body's capsule
        //  keeps a wall or a trunk from the socket.
        const eyePull = middle.mul(eyePoint.pull ?? eyes.farPull);
        const pull = min(
            //  A larger card stands as much further out, clear of the
            //  hollow's lip.
            select(isCard, float(card.pull * cardScale.size), eyePull),
            depth.mul(0.5),
        );
        this.view = select(
            shownHere.greaterThan(0.001),
            point.xyz
                .mul(depth.sub(pull).div(depth))
                .add(
                    vec3(
                        corner.x.mul(wide).mul(0.5),
                        corner.y.mul(tall).mul(0.5),
                        0,
                    ),
                ),
            vec3(0, 0, 1),
        );
        this.positionNode = glow.xyz;
        const local = varying(corner.xy, "vGlowCorner");
        const kind = varying(select(isEye, float(1), float(0)), "vGlowKind");
        const shown = varying(shownHere, "vGlowShown");
        const heat = varying(state.y, "vGlowHeat");
        const gold = varying(
            readFlareGold(record(shadeRecords.wind).w),
            "vGlowGold",
        );
        //  The spark's strength, which a kneel dulls, so the card cools to
        //  ash with the body's embers.
        const spark = varying(record(shadeRecords.spark).w, "vGlowSpark");
        const mark = varying(state.x, "vGlowMark");
        const life = varying(
            readGlowLife(seed, ashenGlow.life.lag),
            "vGlowLife",
        );
        //  How far a kind that dulls to a coal has come back from it: 0 at
        //  its coal's light, 1 from its `full` up, past a wound's flicker.
        const coalShare = coal
            ? smoothstep(coal.light, coal.full, spark)
            : undefined;
        const radius = length(local);
        //  The card's soft round falloff, its light gathered to the middle.
        const fall = float(1).sub(smoothstep(0, 1, radius));
        const cardShape = fall.mul(fall);
        const isEyeDrawn = kind.greaterThan(0.5);
        //  An eye: a hot middle cooling to its edge, gone by the quad's
        //  rim, dark at rest and full from the notice's heat.
        const eyeShape = float(1).sub(smoothstep(0.3, 1, radius));
        const eyeFire = readMarkedFire(
            mix(
                mix(
                    readHuedFire(
                        eyePoint.colours
                            ? vec3(...eyePoint.colours.edge)
                            : ashenGlowColours.eyeEdge,
                        hue,
                    ),
                    readHuedFire(
                        eyePoint.colours
                            ? vec3(...eyePoint.colours.core)
                            : ashenGlowColours.eyeCore,
                        hue,
                    ),
                    float(1).sub(smoothstep(0, 0.55, radius)),
                ),
                readHuedFire(
                    spread ? ashenGlowColours.eyeFar : ashenGlowColours.lip,
                    hue,
                ),
                eyeFar,
            ),
            mark,
        );
        //  A coal's eyes cool to its ash.
        const eyeColour =
            coal && coalShare
                ? readCoalFire(eyeFire, coal.tint, coalShare)
                : eyeFire;
        const eyeLight = mix(
            float(eyePoint.rest),
            float(1),
            smoothstep(0, eyes.full, heat),
        )
            .mul(ashenGlowColours.eyeLight)
            .mul(eyePoint.light ?? 1)
            .mul(mix(float(1), float(eyePoint.far ?? 1), eyeMiddle))
            //  It dulls with the spark to a coal, as the card does.
            .mul(
                coalShare
                    ? mix(
                          float(eyePoint.coal ?? eyes.coal),
                          float(1),
                          coalShare,
                      )
                    : 1,
            )
            //  The breath dims it and never lifts it, so its middle stays
            //  under the bloom threshold at the breath's peak.
            .mul(min(life, 1));
        const shape = select(isEyeDrawn, eyeShape, cardShape);
        const light = select(
            isEyeDrawn,
            eyeLight,
            heat.mul(card.tell).add(1).mul(life).mul(cardScale.light),
        );
        const cardFire = readMarkedFire(
            readHuedFire(ashenGlowColours.card, hue),
            mark,
        );
        //  A weak spot's hit flares it gold, at the gold's own light.
        const colour = mix(
            select(
                isEyeDrawn,
                eyeColour,
                //  A coal's card cools to its ash with its eyes.
                coal && coalShare
                    ? readCoalFire(cardFire, coal.tint, coalShare)
                    : cardFire,
            ),
            goldColour.mul(0.3),
            gold,
        );
        this.colorNode = vec4(
            colour
                .mul(light)
                .mul(shown)
                .mul(inverseExposure.mul(nightScreenExposure)),
            shape,
        );
        this.maskNode = shape.mul(shown).greaterThan(0.002);
    }

    override setupPositionView() {
        return this.view as ReturnType<
            MeshBasicNodeMaterial["setupPositionView"]
        >;
    }
}

export const createAshenGlowMaterial = (
    bones: DataTexture,
    drawScale: number,
    hue?: readonly [number, number, number],
    grow?: number,
    eyePoint?: AshenEyePoint,
    coal?: {
        tint: readonly [number, number, number];
        light: number;
        full: number;
    },
    cardScale?: { size: number; light: number },
) =>
    new AshenGlowMaterial(
        bones,
        drawScale,
        hue,
        grow,
        eyePoint,
        coal,
        cardScale,
    );
