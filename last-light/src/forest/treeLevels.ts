import { Color, type Material, MeshStandardMaterial, Vector2 } from "three";
import {
    defineFoliage,
    setRimLight,
    definePaintedSurface,
    GradientSpace,
    foliage,
    type DetailLevel,
    type ModelMaterial,
    type RimLightOptions,
} from "@spawnite/engine";
import { createGrainedMaterial, readRelief } from "./propMaterials";
import { shareEqualOriginals } from "./shareMaterials";
import { Burn } from "../deep/burn";

//  How the forest edge's trees draw: their bark, their leaves, their
//  levels and the distances they switch at. `ForestDressing.tsx` says
//  where each tree stands and reads its levels from here.

/** The bark as painted at every distance, its scales and furrows whole,
 *  and the sun's light on it half a warm red-brown, so the sun lights a
 *  trunk red-brown, as `pick-b`'s trunks read. Under the AgX look and
 *  the scene's sun, the shaded trunks read 20 to 23 / 0.56 to 0.62 / 0.27 to
 *  0.32 (HSV, sRGB, noon, High) against the references' 19 to 21 / 0.45
 *  to 0.57 / 0.18 to 0.27, with the map's own grey pull
 *  (`scripts/trees/painted_spruce_bark.py`); before, 26 / 0.84 / 0.35. */
const barkSurface = definePaintedSurface({
    grain: false,
    sunlit: { color: "#a87050", share: 0.5 },
});
/** The Deep's bark, charred to over head height under a living crown,
 *  eased over the next metre, in the model's own metres, as a ground fire
 *  leaves a trunk: its colour multiplied toward a near-neutral black over
 *  the painted map, so the furrows still read as form. Linear multipliers
 *  on the map's red-brown, which bring its shaded foot to about 25 of 255
 *  (sRGB); at twice these the sunlit trunks read as brown bark under the
 *  burn's warm grade. Charred lower, band 1's sunlit trunks read as the
 *  living woods' orange from the bowl's rim, so the char reaches 2.4 m and
 *  the sun lights the bark a dull brown, not the woods' red-brown. The bands past band 1 darken the
 *  whole tree further by each copy's tint (`readBurnTint`), and their
 *  burnt models are charred whole in their own vertex colour. */
const charredBark = definePaintedSurface({
    grain: false,
    sunlit: { color: "#8a6a56", share: 0.5 },
    gradient: {
        bottomColor: new Color(0.08, 0.14, 0.24),
        topColor: new Color(1, 1, 1),
        bottomHeight: 2.4,
        topHeight: 3.4,
        space: GradientSpace.Model,
    },
});
/** A scorched tree's bark, band 1's dead-crowned trees: charred its whole
 *  height, as the burnt models' trunks are in their vertex colour. */
const charredWholeBark = definePaintedSurface({
    grain: false,
    sunlit: { color: "#8a6a56", share: 0.5 },
    gradient: {
        bottomColor: new Color(0.08, 0.14, 0.24),
        topColor: new Color(1, 1, 1),
        bottomHeight: 60,
        topHeight: 61,
        space: GradientSpace.Model,
    },
});
/** The bark's paint under `burn`: the living bark inside the line, the
 *  charred one past it, charred whole on a `scorched` tree. */
const readBarkSurface = (burn: Burn, scorched: boolean): ModelMaterial =>
    burn === Burn.None
        ? barkSurface
        : scorched
          ? charredWholeBark
          : charredBark;
/** Metres past which the stand's trees draw their far level. */
const standFar = 50;
/** The young spruces turn to their far level past 25 m. */
const youngSpruceFar = 25;
/** A tree's levels: its far level past `far` metres, the near level's own
 *  boughs on fewer segments, then its canopy level past `canopy`: four
 *  cards baked from the far level, each bough on the card nearest it
 *  (`scripts/trees/painted_spruce_impostor.py`), so the switch keeps the
 *  far level's outline, its bare trunk and its cover. */
interface TreeLevelOptions {
    /** Metres past which the far level draws. */
    far: number;
    /** Metres past which the canopy level draws. */
    canopy: number;
    /** Whether the far level casts the sun's shadow, so a valley's crowns
     *  read as dark masses with lit tops: on at High. */
    farShadow?: boolean;
    /** The canopy level's paint, and the far level's where `farMaterial`
     *  is left out. */
    material?: ModelMaterial;
    /** The far level's leaves: the near level's, so its cards light as they
     *  did a metre nearer. Left out, `material`. */
    farMaterial?: ModelMaterial;
}
const createTreeLevels = (
    name: string,
    {
        far,
        canopy,
        farShadow = false,
        material = foliage,
        farMaterial = material,
    }: TreeLevelOptions,
): DetailLevel[] => [
    {
        model: `assets/forest/${name}-far.glb`,
        distance: far,
        castShadow: farShadow,
        material: farMaterial,
    },
    {
        model: `assets/forest/${name}-impostor.glb`,
        distance: canopy,
        //  None: a far tree's shadow falls past the cascades, where the far
        //  shadow map draws the levels nearer it.
        castShadow: false,
        material,
    },
];
/** The trees' leaves on Low, where no far level casts the sun's shadow:
 *  each card keeps half its own normal, so the cards turned from the sun
 *  shade each crown in place of the shadow. With the crown's normal alone
 *  every crown lit whole and the valley read pale lime. */
/** The stand's light through its leaves, a pale yellow-green under the
 *  engine's white, as Unreal's subsurface colour and Godot's backlight take
 *  a leaf's: each file's transmission mask (`KHR_materials_diffuse_transmission`,
 *  baked by `scripts/trees/painted_bough_atlas.py`) lets it through at a
 *  lobe's fringe and needle tips and a sixth of it in the dense heart, so a
 *  crown toward the sun reads as a dark mass with lit fringes. Unmasked, the
 *  `#5c6a42` of pass 8 kept the undersides from glowing an even lime. */
const standBacklight = "#a8b878";
/** How each stand tree's leaves differ: toward a neutral grey-green by
 *  its own share up to 0.5, and up to 14% brighter or darker, so a stand of
 *  two files reads as trees of many ages and lights, as a spruce stand
 *  does. Grey-green, the set's shade, never blue or teal; a blue-green read
 *  as a teal cast on the crowns at 9 m. The engine's warm dry turn at 0.15
 *  read as one tree stamped across a grove (m4). At up to 0.4 the walk's
 *  crowns read 0.04 more saturated (pixel median, HSV) against set E's
 *  olive grey-green. */
const standVariation = { color: "#4e5e52", share: 0.5, brightness: 0.14 };
/** The leaves (the cut cards, with an alpha test) at Low, at this share of
 *  their colour. Under the foliage's seen-side normal, 0.72 left
 *  Low 6 to 14 levels of 255 under High (sRGB frame means, noon); at 1 the
 *  far levels outshone their impostors by 8 at the 120 m switch, where
 *  High steps 5. At 0.9 Low reads 2 to 7 under High and steps 4 to 6. */
const lowLeafShade = 0.9;
const shadeLowLeaves =
    (leaves: ModelMaterial, shade = lowLeafShade): ModelMaterial =>
    (original) => {
        const leaf = leaves(original);
        if (leaf instanceof MeshStandardMaterial && leaf.alphaTest > 0)
            leaf.color.multiplyScalar(shade);
        return leaf;
    };
const lowTreeFoliage = shadeLowLeaves(
    defineFoliage({
        backlight: standBacklight,
        crownNormalBlend: 0.5,
        variation: standVariation,
    }),
);
/** An impostor's cards on Low, lit by the crown normal alone, since a
 *  card's own normal is its facing, which the engine's edge-on fade reads,
 *  and a step less shaded than the far level's: its colour bakes the far
 *  level's occlusion, which Low's far level, casting no shadow, shows
 *  lighter than High's. The switch pair, 125 and 115 m on `far-stand`'s
 *  bearing, read a crown's mean luma 128 against the far level's 136 at
 *  0.72, and 130 against 133 here. */
const lowImpostorShade = 0.84;
const lowImpostorFoliage = shadeLowLeaves(
    defineFoliage({ backlight: standBacklight, variation: standVariation }),
    lowImpostorShade,
);
/** The stand's leaves, near and far, in their files' own deep green with
 *  the stand's low light through them. */
const valleyFoliage = defineFoliage({
    backlight: standBacklight,
    variation: standVariation,
});
/** The stand's crowns at their near and far levels, the same cards: each
 *  card's normal turns 0.6 of the way to the crown's, so a frond in full sun
 *  shades across its fold and against its neighbours at 2 to 5 m, where the
 *  crown's normal alone lit a sun-facing card whole as one pale sheet, and
 *  a crown lights alike on both sides of its switch. The impostors and the
 *  backdrop keep the crown's normal. */
const nearValleyFoliage = defineFoliage({
    backlight: standBacklight,
    variation: standVariation,
    crownNormalBlend: 0.6,
});
/** A stand's leaves at each level, as one burn left them. */
interface StandFoliage {
    high: ModelMaterial;
    near: ModelMaterial;
    low: ModelMaterial;
    lowImpostor: ModelMaterial;
}
/** The Deep's needles: the fire's heat browned each tree up to 0.6 of
 *  the way to rust by its own share, so the stand reads singed unevenly
 *  rather than as a green forest in haze, and the light through them a
 *  rust orange, as dead needles glow against a low sun. From the line
 *  looking out, band 1's crowns stand against the sky, so their colour
 *  shows only at their lit fringes: with the woods' yellow-green light
 *  through them they read as a living wood in silhouette. The crowns keep every card, so their cover is
 *  the living stand's; the bands darken them further by each copy's tint. */
const scorchedLeaves = {
    variation: { color: "#7a5432", share: 0.6, brightness: 0.15 },
    backlight: "#c8783a",
};
const livingFoliage: StandFoliage = {
    high: valleyFoliage,
    near: nearValleyFoliage,
    low: lowTreeFoliage,
    lowImpostor: lowImpostorFoliage,
};
let burntFoliage: StandFoliage | undefined;
/** The stand's leaves under `burn`: the living stand's for none. */
const readStandFoliage = (burn: Burn): StandFoliage => {
    if (burn === Burn.None) return livingFoliage;
    if (burntFoliage) return burntFoliage;
    const { variation, backlight } = scorchedLeaves;
    const made = {
        high: defineFoliage({ backlight, variation }),
        near: defineFoliage({ backlight, variation, crownNormalBlend: 0.6 }),
        low: shadeLowLeaves(
            defineFoliage({ backlight, crownNormalBlend: 0.5, variation }),
        ),
        lowImpostor: shadeLowLeaves(
            defineFoliage({ backlight, variation }),
            lowImpostorShade,
        ),
    };
    burntFoliage = made;
    return made;
};
/** The multiplier a scorched crown's gradient takes over its needles'
 *  olive: the green and blue drawn down and the red raised, which turns
 *  the atlas's olive a rust-brown, as dead pine needles hang orange-brown
 *  on the tree after a ground fire. */
const deadNeedles = new Color(1.6, 0.58, 0.32);
const white = new Color(1, 1, 1);
/** The crown's gradient under `burn`: the fire's heat dulled the Deep's
 *  a little. */
const readCrownScorch = (burn: Burn) => (burn === Burn.None ? 1 : 0.92);
/** The trees' trunks and limbs in the painted bark map
 *  (`scripts/trees/painted_spruce_bark.py`): long furrows of uneven width
 *  between round red-brown ridges, a tile a metre round the trunk and two
 *  up it, as every level's trunk UVs run, with the ridges' relief from the
 *  same height as a normal map, so they take the sun as form. */
/** The two living barks (`scripts/trees/painted_spruce_bark.py`): the
 *  plated one, its plates broken over runs of the trunk, on the old pines
 *  and the hero, and the furrowed one, long ridges in three values, on the
 *  valley pines and the young, so a stand's trunks are not one
 *  crackle (Firewatch paints its pines' furrows, Valheim tiles more than
 *  one bark). */
export enum Bark {
    Plated = "plated",
    Furrowed = "furrowed",
}
const barkFiles: Record<Bark, string> = {
    [Bark.Plated]: "assets/forest/spruce-bark-painted",
    [Bark.Furrowed]: "assets/forest/spruce-bark-furrowed",
};
/** Each bark's paint under each burn, made once. */
const paintedBarks = new Map<string, ModelMaterial>();
const readPaintedBark = (
    bark: Bark,
    burn: Burn,
    scorched: boolean,
): ModelMaterial => {
    const key = `${bark} ${burn} ${scorched}`;
    let paint = paintedBarks.get(key);
    if (!paint)
        paintedBarks.set(
            key,
            (paint = createGrainedMaterial(
                readBarkSurface(burn, scorched),
                `${barkFiles[bark]}.webp`,
            )),
        );
    return paint;
};
/** How strongly the ridges' relief bends the light: Unity's and Unreal's
 *  bark materials ship their normal at full strength, and the painted map
 *  carries the rest. It multiplies the loaded scale, which glTF's loader
 *  flips in y for a mesh with no tangents. */
const barkReliefScale = new Vector2(1, 1);
/** The trunks' rim against the light: a line along each trunk's outline
 *  as the eye looks toward the sun, as Firewatch's trunks take one
 *  against a low sun. The rim gathers toward the light the eye faces, so
 *  under a high sun it draws little at eye level and against a low one it
 *  lines each trunk. At 2.5 it drew each trunk's edge a pale seam under the
 *  moon (checkpoint 5's `walk-night`); at 1.5 it draws none there. */
const barkRim = { intensity: 1.5, albedoShare: 0.3, power: 3 };
/** The trees' limbs' rim, the painted trees' `limb` material: none, since
 *  a thin limb is all outline, and a rim draws it as a pale line across
 *  the night sky under the moon. Set at 0 rather than left out, so the
 *  limbs share the trunks' program, whose rim values are uniforms, and no
 *  program links mid-play. */
const limbRim = { ...barkRim, intensity: 0 };
/** The near trunk's rim over its level's range, by the metres `far` past
 *  which its far level draws: whole within half of it, and gone a tenth
 *  short of it. A far trunk is a few pixels wide and all outline, so it
 *  takes no rim, and a near trunk that kept its rim to the switch stepped
 *  from a lit edge to none there (`valley_a`'s trunk at High, mean luma
 *  57.9 at 49.5 m against 29.1 at 50.5 m). Unreal fades a term by distance
 *  in the material, with Camera Depth Fade, so a level that drops it shows
 *  no step, and Unity's and Godot's level groups cross-fade the two levels
 *  over a band instead; Godot's rim and Unity's Fresnel take no fade of
 *  their own (from memory). This fades the term, since the switch is cut
 *  at one distance, which the trees' cover keeps alike on every level. */
const createFadingRim = (far: number): RimLightOptions => ({
    ...barkRim,
    fadeNear: far / 2,
    fadeFar: far * 0.9,
});
/** A charred trunk's rim: none, since charcoal takes no sheen along its
 *  outline, set at 0 so it shares the living trunks' program. */
const charredRim = { ...barkRim, intensity: 0 };
/** The hero pine's relief, met at arm's length at the spawn: at full
 *  strength its ridges read carved at 2 m (checkpoint 6's
 *  `closest-trunk`). */
const heroReliefScale = new Vector2(0.6, 0.6);
/** Every bark paint's own rim, which `setBarkRimShare` scales: the paint,
 *  and the copy of it each crown's foliage dresses and draws. */
const barkRims = new Map<MeshStandardMaterial, RimLightOptions>();
/** The share of each bark paint's rim drawn now. */
let barkRimShare = 1;

/** Draws `share` of every bark's rim, 0 to 1: the hour's look sets it, so
 *  the night's moon and lamps lay no seam down each trunk. */
export function setBarkRimShare(share: number) {
    if (share === barkRimShare) return;
    barkRimShare = share;
    for (const [material, rim] of barkRims) drawBarkRim(material, rim);
}

/** Keeps `material`'s rim at the share drawn now, until it is disposed. */
function keepBarkRim(material: MeshStandardMaterial, rim: RimLightOptions) {
    if (!barkRims.has(material))
        material.addEventListener("dispose", () => barkRims.delete(material));
    barkRims.set(material, rim);
    drawBarkRim(material, rim);
}

const drawBarkRim = (material: MeshStandardMaterial, rim: RimLightOptions) =>
    setRimLight(material, {
        ...rim,
        intensity: (rim.intensity ?? 1) * barkRimShare,
    });

/** `paint` dressed by `dress`, the bark's rim kept on the dressed copy,
 *  which a crown's foliage clones from the paint and draws. */
const dressPaint =
    (paint: ModelMaterial, dress: (painted: Material) => Material) =>
    (original: Material) => {
        const painted = paint(original);
        const worn = dress(painted);
        const rim =
            painted instanceof MeshStandardMaterial
                ? barkRims.get(painted)
                : undefined;
        if (rim && worn instanceof MeshStandardMaterial) keepBarkRim(worn, rim);
        return worn;
    };

/** The trees' trunks and limbs: the painted bark with its relief, scaled
 *  by `relief`, and `rim`. */
const createTreeBark =
    (
        rim: RimLightOptions,
        relief: Vector2,
        bark: Bark,
        burn: Burn,
        scorched: boolean,
    ): ModelMaterial =>
    (original) => {
        const painted = readPaintedBark(bark, burn, scorched)(original);
        if (painted instanceof MeshStandardMaterial) {
            painted.normalMap = readRelief(`${barkFiles[bark]}-normal.webp`);
            painted.normalScale.multiply(relief);
            keepBarkRim(painted, rim);
        }
        return painted;
    };
/** A kind of tree's bark and limb paints. */
interface TreeBarks {
    tree: ModelMaterial;
    limb: ModelMaterial;
}
/** The bark and limb paints, one pair for each bark, relief and far
 *  distance, shared by every kind of tree that takes it. */
const barks = new Map<string, Map<Vector2, TreeBarks>>();
const readBarks = (
    relief: Vector2,
    bark: Bark,
    far: number,
    burn: Burn,
    scorched: boolean,
): TreeBarks => {
    const key = `${bark} ${far} ${burn} ${scorched}`;
    const byRelief = barks.get(key) ?? new Map<Vector2, TreeBarks>();
    barks.set(key, byRelief);
    const found = byRelief.get(relief);
    if (found) return found;
    const made = {
        tree: createTreeBark(
            burn === Burn.None ? createFadingRim(far) : charredRim,
            relief,
            bark,
            burn,
            scorched,
        ),
        limb: createTreeBark(limbRim, relief, bark, burn, scorched),
    };
    byRelief.set(relief, made);
    return made;
};
/** Any other card: its picture as it is, plain painted. */
const plainSurface = definePaintedSurface({ grain: false });
/** How a kind of spruce is painted. */
interface PaintedSpruceOptions {
    /** The crown's foot and near its top, in the model's own metres, which
     *  its colour grades between. */
    bottomHeight: number;
    topHeight: number;
    /** The bark's relief scale. Left out, `barkReliefScale`. */
    relief?: Vector2;
    /** The trunk's bark. Left out, the plated bark. */
    bark?: Bark;
    /** Metres past which the kind's far level draws, which its near
     *  trunk's rim fades out short of. Left out, `standFar`, which the
     *  hero pine takes too though it has no far level, so its rim thins
     *  past 25 m as the stand's beside it does. */
    far?: number;
    /** How the kind burned. Left out, unburnt. */
    burn?: Burn;
    /** Whether its needles died on the tree, band 1's scorched belt: its
     *  crown graded rust and its trunk charred whole. Left out, no. */
    scorched?: boolean;
}
/** The painted surface on a spruce: its bark the painted map, its
 *  crown and its impostor's cards neutral at the crown's foot and lighter
 *  and greener at its top, from the crown's foot to near its top in the
 *  model's own metres, under the stand's leaves. */
const createPaintedSpruce = ({
    bottomHeight,
    topHeight,
    relief = barkReliefScale,
    bark = Bark.Plated,
    far = standFar,
    burn = Burn.None,
    scorched = false,
}: PaintedSpruceOptions) => {
    const { tree: treeBark, limb: limbBark } = readBarks(
        relief,
        bark,
        far,
        burn,
        scorched,
    );
    const scorch = readCrownScorch(burn);
    const rust = scorched ? deadNeedles : white;
    const leaves = readStandFoliage(burn);
    //  The crown's colour toward `pick-b`'s and `pick-d`'s, measured by
    //  its leaf pixels at noon (HSV of sRGB): graded from the crown's foot
    //  to its top, the fill darkened at 0.4 of the baked occlusion, and no
    //  flat colour mixed in the sun, so a lit lobe's needle tips read whole
    //  rather than as one pale plate (the walk crown's lit crest 5.8%
    //  against `pick-d`'s 4.9%; mixed at 0.15, 9.3%).
    const crown = definePaintedSurface({
        gradient: {
            bottomColor: new Color(0.9, 0.92, 0.88)
                .multiplyScalar(scorch)
                .multiply(rust),
            //  A step lighter at the top and no greener: at a green of 1.12
            //  the lit tops read a saturated cream against set E's olive.
            topColor: new Color(1.04, 1.04, 1.02)
                .multiplyScalar(scorch)
                .multiply(rust),
            bottomHeight,
            topHeight,
            space: GradientSpace.Model,
        },
        grain: false,
        occlusion: { indirectIntensity: 0.4 },
    });
    //  The far level's cards, `far-foliage`, and the impostor's take the
    //  crown's gradient too, in the same model metres, so a crown reads
    //  alike across its switch. A far level's trunk, `far-bark`, takes the
    //  limbs' bark with no rim: a trunk a few pixels wide is all outline,
    //  and the rim drew a white line down each far stem against the sky.
    //  The same program as the near trunk's, its rim a uniform, and the near trunk's rim fades out
    //  before the switch (`createFadingRim`).
    const paint: ModelMaterial = (original) =>
        original.name === "foliage" ||
        original.name === "far-foliage" ||
        original.name === "impostor"
            ? crown(original)
            : original.name === "bark"
              ? treeBark(original)
              : original.name === "limb" || original.name === "far-bark"
                ? limbBark(original)
                : plainSurface(original);
    return {
        high: shareEqualOriginals(dressPaint(paint, leaves.high)),
        near: shareEqualOriginals(dressPaint(paint, leaves.near)),
        low: shareEqualOriginals((original) =>
            original.name === "impostor"
                ? leaves.lowImpostor(paint(original))
                : dressPaint(paint, leaves.low)(original),
        ),
    };
};
export type PaintedSpruce = ReturnType<typeof createPaintedSpruce>;
/** Each kind of spruce's paint, by its crown's span: the adult pines'
 *  crowns from half their height, since the limb-up bared their trunks
 *  (`scripts/trees/painted_spruce_variants.py`). */
/** The stand's two kinds of spruce, as `paintedSpruces` paints them. */
const standSpruceOptions = {
    valley: { bottomHeight: 11, topHeight: 23, bark: Bark.Furrowed },
    old: { bottomHeight: 11, topHeight: 27 },
} satisfies Record<string, PaintedSpruceOptions>;
export const paintedSpruces = {
    valley: createPaintedSpruce(standSpruceOptions.valley),
    old: createPaintedSpruce(standSpruceOptions.old),
    hero: createPaintedSpruce({
        bottomHeight: 11,
        topHeight: 23,
        relief: heroReliefScale,
    }),
    //  The Pine, the hero pine at the valley's middle: the hero's paint
    //  as its own materials, so its crown's glow lights no other tree.
    pine: createPaintedSpruce({
        bottomHeight: 11,
        topHeight: 23,
        relief: heroReliefScale,
    }),
};
/** The stand's spruces' paints past the line, by kind, made with the
 *  living ones at load, as a painted surface is defined at module scope. */
const deepSpruces = Object.fromEntries(
    (
        Object.keys(standSpruceOptions) as (keyof typeof standSpruceOptions)[]
    ).map((kind) => [
        kind,
        createPaintedSpruce({ ...standSpruceOptions[kind], burn: Burn.Foot }),
    ]),
) as Record<keyof typeof standSpruceOptions, PaintedSpruce>;
/** The scorched belt's spruces' paints, by kind: the living kind's own
 *  file, its needles dead on the tree. A paint and not a model of its own,
 *  so band 1's dead crowns fetch no file the living stand does not. */
const scorchedSpruces = Object.fromEntries(
    (
        Object.keys(standSpruceOptions) as (keyof typeof standSpruceOptions)[]
    ).map((kind) => [
        kind,
        createPaintedSpruce({
            ...standSpruceOptions[kind],
            burn: Burn.Foot,
            scorched: true,
        }),
    ]),
) as Record<keyof typeof standSpruceOptions, PaintedSpruce>;
/** The stand spruce `kind` with its needles dead on the tree, band 1's
 *  scorched belt. */
export const readScorchedSpruce = (
    kind: keyof typeof standSpruceOptions,
): PaintedSpruce => scorchedSpruces[kind];
/** The stand spruce `kind` painted as `burn` left it: the living paint
 *  inside the line, the Deep's past it, one paint for every band so a
 *  kind stays one draw past the line. */
export function readBurntSpruce(
    kind: keyof typeof standSpruceOptions,
    burn: Burn,
): PaintedSpruce {
    return burn === Burn.None ? paintedSpruces[kind] : deepSpruces[kind];
}
/** The young spruces' and the saplings' paint, by file: each crown from a
 *  tenth of its height to 0.94 of it, so a
 *  sapling grades cool at its foot to warm at its tip as the tall trees
 *  do. Heights are the files' foliage tops at scale 1. */
const youngHeights = [
    ["spruce-young-b-v2", 2.41],
    ["spruce-young-c-v2", 3.81],
    ["sapling-spruce-b-v2", 2.49],
] as const;
/** A young spruce's or a sapling's paint under `burn`, by its file's
 *  foliage top at scale 1. */
const paintYoung = (height: number, burn: Burn) =>
    createPaintedSpruce({
        bottomHeight: height * 0.1,
        topHeight: height * 0.94,
        bark: Bark.Furrowed,
        far: youngSpruceFar,
        burn,
    });
export const paintedYoung: Record<string, PaintedSpruce> = Object.fromEntries(
    youngHeights.map(([name, height]) => [name, paintYoung(height, Burn.None)]),
);
/** The young spruces' and saplings' paints past the line, by file, made
 *  at load as the living ones are. */
const deepYoung = Object.fromEntries(
    youngHeights.map(([name, height]) => [name, paintYoung(height, Burn.Foot)]),
) as Record<string, PaintedSpruce>;
/** The young spruce or sapling `name` painted as `burn` left it. */
export const readBurntYoung = (name: string, burn: Burn): PaintedSpruce =>
    burn === Burn.None ? paintedYoung[name] : deepYoung[name];
export const listFarStandLevels = (
    model: string,
    distance: number,
    material: ModelMaterial,
): DetailLevel[] => [
    {
        model: model.replace("-far.glb", "-impostor.glb"),
        distance,
        castShadow: false,
        material,
    },
];
/** Metres past which a young spruce or a sapling draws its impostor,
 *  four cards baked from its far level, 48 triangles against its far
 *  level's 200 to 1,400: at one distance on every quality level, so its
 *  cover is alike for every player. At 100 m a 3.8 m young spruce is about
 *  70 px tall at 1440p, where the cards read as its crown. Unity's
 *  SpeedTree assets and Unreal's foliage end in a billboard level too. */
const coverImpostor = 100;
/** A concealing young spruce's or sapling's levels past its near one:
 *  its far level, then its impostor, both at one distance on every level
 *  and with no fade. */
export const listCoverLevels = (
    model: string,
    material: ModelMaterial,
): DetailLevel[] => [
    {
        model: model.replace(".glb", "-far.glb"),
        distance: youngSpruceFar,
        material,
    },
    {
        model: model.replace(".glb", "-impostor.glb"),
        distance: coverImpostor,
        castShadow: false,
        material,
    },
];
/** Metres past which the stand's trees, the valley spruces and
 *  the backdrop past the lake draw their canopy level, at one distance on
 *  every quality level. Unity's quality presets scale every switch by
 *  `lodBias` (0.4 at Low against 1.0 at High), and Unreal's
 *  `r.StaticMeshLODDistanceScale` multiplies the distance a static mesh
 *  picks its level by, above 1 switching sooner, which a project sets per
 *  scalability level beside `r.ViewDistanceScale` (0.4 at Low against 1.0
 *  at Epic), so a lower setting draws the cheaper level nearer. A tree
 *  hides a character, so here a switch nearer at one level would hide what
 *  another level's tree does not (the art rule's information parity): the
 *  canopy level is built to the far level's cover instead, and the levels
 *  share one distance. At 120 m a 24 m pine is about 110 px tall at 1440p. */
export const standCanopy = 120;
/** The stand's trees: the painted near level within `standFar`, then the far
 *  level of the same boughs on a coarser trunk, then the canopy level past
 *  `standCanopy` metres. */
export const standLevels = (name: string, paint: PaintedSpruce) =>
    createTreeLevels(name, {
        far: standFar,
        canopy: standCanopy,
        farShadow: true,
        material: paint.high,
        farMaterial: paint.near,
    });
/** The valley spruces' levels, as the stand's. */
export const valleyLevels = standLevels;
/** The stand on Low: its levels at the same distances, in Low's leaves,
 *  the far level casting its shadow as at High. */
export const lowStandLevels = (name: string, paint: PaintedSpruce) =>
    createTreeLevels(name, {
        far: standFar,
        canopy: standCanopy,
        //  The far level casts at Low too: without it an adult's shadow
        //  dropped at its 50 m switch, for about 0.01 ms (the frame
        //  workstream's pair, pass 8).
        farShadow: true,
        material: paint.low,
    });
/** One tree's levels in each of several paints, as one list whose levels
 *  each take the paints as an InstancedModel's variants, in their order:
 *  each paint's levels stand at the same distances on the same models. A
 *  level every paint wears alike keeps its one material. */
export const foldPaintLevels = (
    byPaint: readonly (readonly DetailLevel[])[],
): DetailLevel[] =>
    byPaint[0].map(({ model, distance, castShadow, material }, index) => {
        const level = { model, distance, castShadow };
        const paints = byPaint.map((levels) => levels[index].material);
        return paints.every((paint) => paint === material) || !material
            ? { ...level, material }
            : {
                  ...level,
                  variants: paints.map((paint) => paint ?? material),
              };
    });
/** Metres past which the backdrop past the map's edge draws its canopy
 *  level, the stand's at every level: past the lake its far levels cost
 *  about 1.7 ms at the valley view. */
export const backdropLevels = {
    canopy: standCanopy,
};
