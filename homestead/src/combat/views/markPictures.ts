import {
    cosine,
    definePixelTexture,
    measureLength,
    sine,
    TextureVariation,
    type PixelPaintContext,
    type PixelTexture,
} from "@spawnite/engine";
import { palette } from "../kits/diorama-village";
import {
    cutCards,
    cutLengths,
    HitKind,
    measureWornSize,
    readStageAlpha,
    wallMarkSizes,
    worldDamageTuning,
} from "../worldDamage";
import {
    lineSlants,
    MarkPicture,
    markVariants,
    readSlants,
    sweepPieces,
    texelsPerMetre,
} from "../damage/markCards";

//  Each mark painted in the kit's palette at the ground's 16 texels a
//  metre, as the size its usual card takes, so a mark's texels match the
//  ground's under it. Its x axis runs along the blow: a cut, a scrape and
//  a flattened patch lie along it. Tones of the surface it lies on, never
//  a glowing edge, as the research asks of a mark that is no longer
//  dangerous, but the surface's darkest beside its palest, with a painted
//  depth, so a mark reads from the play camera. A picture has up to four
//  looks, and a cut each of them at four slants.

const {
    grass,
    grassYellow,
    dirt,
    stone,
    cliff,
    sand,
    wood,
    thatch,
    daisy,
    bluebell,
} = palette.ramps;

type Paint = (context: PixelPaintContext) => void;

/** A painter that starts every texel clear, then paints `draw`. */
const clear =
    (draw: Paint): Paint =>
    (context) => {
        const [width, height] = context.size;
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) context.alpha.setPixel(x, y, 0);
        draw(context);
    };

/** Sets texel (x, y) to `color`, opaque, inside the picture. */
function dot(context: PixelPaintContext, x: number, y: number, color: number) {
    const [width, height] = context.size;
    const column = Math.round(x);
    const row = Math.round(y);
    if (column < 0 || row < 0 || column >= width || row >= height) return;
    context.color.setPixel(column, row, color);
    context.alpha.setPixel(column, row, 1);
}

/** Texel (x, y)'s distance from the middle, 0 there to 1 at the edge of
 *  an ellipse `across` wide and `tall` high, as shares of the picture. */
function readSpread(
    context: PixelPaintContext,
    x: number,
    y: number,
    across = 1,
    tall = 1,
) {
    const [width, height] = context.size;
    const dx = (x + 0.5 - width / 2) / ((width / 2) * across);
    const dy = (y + 0.5 - height / 2) / ((height / 2) * tall);
    return measureLength(dx, dy);
}

/** One look of a picture: its variant, and its slant, the sixteenths of
 *  a turn its line runs off the card's x. */
interface Look {
    variant: number;
    slant: number;
}

type LookPaint = (context: PixelPaintContext, look: Look) => void;

const picture = (name: string, size: number, paint: Paint) =>
    definePixelTexture({
        name: `mark-${name}`,
        width: size,
        height: size,
        variation: TextureVariation.None,
        normalScale: 0.6,
        paint: clear(paint),
    });

/** A picture's looks: one texture per variant at each of its slants,
 *  every one its own random stream, `kind` naming a set of them apart. */
function looks(
    name: MarkPicture,
    size: number,
    paint: LookPaint,
    kind = "",
): MarkLooks {
    return Array.from({ length: readSlants(name) }, (_, slant) =>
        Array.from({ length: markVariants[name] }, (_, variant) =>
            picture(
                `${name}${kind && `-${kind}`}-${variant}${slant > 0 ? `-slant-${slant}` : ""}`,
                size,
                (context) => paint(context, { variant, slant }),
            ),
        ),
    );
}

/** A painter for a line along the card: `along` and `across` in texels
 *  from the middle, turned by its slant toward the card's top, so a slant
 *  of 2 runs bottom-left to top-right, the card's +45°. */
function lineSpace(context: PixelPaintContext, look: Look) {
    const [width, height] = context.size;
    const turn = (look.slant * Math.PI) / (2 * lineSlants);
    const wayX = cosine(turn);
    const wayY = -sine(turn);
    return (along: number, across: number) =>
        [
            width / 2 - 0.5 + along * wayX + across * wayY,
            height / 2 - 0.5 + along * wayY - across * wayX,
        ] as const;
}

/** Sets texel (x, y) to `color` and its height to `depth` texels. */
function dig(
    context: PixelPaintContext,
    [x, y]: readonly [number, number],
    color: number,
    depth: number,
) {
    dot(context, x, y, color);
    const [width, height] = context.size;
    const column = Math.round(x);
    const row = Math.round(y);
    if (column < 0 || row < 0 || column >= width || row >= height) return;
    context.height.setPixel(column, row, depth);
}

/** A cut's width along it, 0 at its ends to 1 at its widest, by its share
 *  of the way from where the blade comes in, -1, to where it leaves, 1. */
type CutProfile = (share: number) => number;

//  A blade's cut is a blade's width, pointed at both ends, its depth told
//  by a dark core and one pale lip rather than by its width, as a pixel
//  game draws a scratch a texel or two wide.
/** Each cut's shape along it. */
export const cutProfiles = {
    /** Even about its middle: the chop's bite. */
    lens: (share: number) => Math.sqrt(Math.max(0, 1 - share * share)),
    /** Deepening as the blade goes, deepest just short of where it
     *  leaves: the diagonal's slash, and the sweep's whole cut. */
    deepening: (share: number) => {
        const way = Math.min(1, Math.max(0, (share + 1) / 2));
        return (
            Math.min(1, way / 0.8) * Math.sqrt(Math.min(1, (1 - way) / 0.12))
        );
    },
} satisfies Record<string, CutProfile>;

/** A cut's texels across at `share` of its way, for its `widest`: 0 at
 *  both ends. */
export const measureCutWidth = (
    profile: CutProfile,
    share: number,
    widest: number,
) => (Math.abs(share) >= 1 ? 0 : widest * profile(share));

/** What a cut's painter draws: its line's length in texels, its widest
 *  texels across, its profile, and the share of the whole cut its look
 *  paints, for a cut laid in pieces. */
interface CutShape {
    length: number;
    widest: number;
    profile: CutProfile;
    from: number;
    to: number;
}

/** Each half texel along a cut: `along` in texels from the middle, its
 *  share of the whole cut's way, its texels across and its middle,
 *  wandering a hair. */
function walkCut(
    context: PixelPaintContext,
    { length, widest, profile, from, to }: CutShape,
    visit: (
        along: number,
        share: number,
        width: number,
        middle: number,
    ) => void,
) {
    const { random } = context;
    let wander = 0;
    for (let along = -length / 2; along <= length / 2; along += 0.5) {
        const local = (along / (length / 2) + 1) / 2;
        const share = from + (to - from) * local;
        wander = Math.max(
            -0.3,
            Math.min(0.3, wander + (random() - 0.5) * 0.25),
        );
        visit(along, share, measureCutWidth(profile, share, widest), wander);
    }
}

/** The offsets across a core `width` texels wide takes: one texel for a
 *  hair line, none where it has narrowed to nothing. */
function readCore(width: number) {
    if (width < 0.35) return [];
    const count = Math.max(1, Math.round(width));
    return Array.from({ length: count }, (_, index) => index - (count - 1) / 2);
}

/** A blade through turf: the blades cropped to a pale stubble in a swath a
 *  little wider than the cut, their cut tips thrown down beside it, and a
 *  hair of dark soil only where a heavy blade bit deepest. */
function paintGrassCut(
    context: PixelPaintContext,
    look: Look,
    shape: CutShape,
    isHeavy: boolean,
) {
    const { random } = context;
    const at = lineSpace(context, look);
    walkCut(context, shape, (along, _share, width, middle) => {
        if (width < 0.2) return;
        const swath = width / 2 + 1.5;
        for (let across = -swath; across <= swath; across += 0.5) {
            //  A ragged edge, as cropped turf leaves.
            if (Math.abs(across) > swath - 1 && random() < 0.4) continue;
            const roll = random();
            //  The cut ends catch the light, paler and yellower than the
            //  blades standing round them.
            dig(
                context,
                at(along, middle + across),
                roll < 0.45
                    ? grass[6]
                    : roll < 0.8
                      ? grassYellow[6]
                      : roll < 0.92
                        ? grassYellow[5]
                        : grass[4],
                -0.5,
            );
        }
        //  The standing blades' shade along the swath's far edge.
        if (random() < 0.7)
            dig(context, at(along, middle + swath + 0.5), grass[1], 0);
        if (isHeavy && width >= shape.widest * 0.75)
            for (const across of readCore(width - 1))
                dig(context, at(along, middle + across), dirt[1], -1.5);
    });
    //  The cut tips, thrown down on the side the blade travelled to.
    for (let tip = 0; tip < 3 + look.variant; tip += 1) {
        const along = (random() - 0.5) * shape.length * 0.8;
        const across = shape.widest / 2 + 2.5 + random() * 1.5;
        for (const step of [0, 1])
            dot(
                context,
                ...at(along + step, across),
                step === 0 ? grass[5] : grass[6],
            );
    }
}

/** A blade's groove in the dirt: dark turned earth in its core, a pale lip
 *  of earth thrown up on one side, and a little soil spilled past it. */
function paintDirtCut(
    context: PixelPaintContext,
    look: Look,
    shape: CutShape,
    spills: number,
) {
    const { random } = context;
    const at = lineSpace(context, look);
    walkCut(context, shape, (along, _share, width, middle) => {
        const core = readCore(width);
        //  Darkest only where it bit deepest.
        const isDeep = width >= shape.widest * 0.8;
        for (const across of core)
            dig(
                context,
                at(along, middle + across),
                isDeep ? dirt[0] : dirt[1],
                isDeep ? -2 : -1,
            );
        if (core.length > 0 && width >= 0.6)
            dig(context, at(along, middle - core.length / 2 - 0.5), dirt[4], 1);
    });
    for (let spill = 0; spill < spills; spill += 1) {
        const along = (random() - 0.2) * shape.length * 0.5;
        const across = -(shape.widest / 2 + 1.5 + random() * 2);
        dig(context, at(along, across), random() < 0.5 ? dirt[3] : dirt[4], 1);
    }
}

/** A blade scored across stone: a pale scratch with no depth, its far
 *  edge a dark hair, and `chips` flaked off where it ends, with grit past
 *  them. */
function paintStoneCut(
    context: PixelPaintContext,
    look: Look,
    shape: CutShape,
    chips: number,
) {
    const { random } = context;
    const at = lineSpace(context, look);
    walkCut(context, shape, (along, _share, width, middle) => {
        //  Fresh stone paler than any sett's face, warm so it sits in them.
        const core = readCore(width);
        for (const across of core)
            dig(context, at(along, middle + across), sand[4], 0);
        const edge = core.at(-1);
        if (edge !== undefined)
            dot(context, ...at(along, middle + edge + 1), cliff[1]);
    });
    if (chips === 0) return;
    const end = shape.length / 2;
    for (let chip = 0; chip < chips; chip += 1) {
        const along = end - 1 + random() * 2;
        const across = (random() - 0.5) * (shape.widest + 3);
        dig(context, at(along, across), stone[1], -1);
        dot(context, ...at(along + 1, across), stone[5]);
    }
    for (let grit = 0; grit < chips + 1; grit += 1)
        dot(
            context,
            ...at(end + 1 + random() * 2, (random() - 0.5) * 4),
            random() < 0.5 ? stone[4] : cliff[1],
        );
}

/** The widths a cut is painted at, texels across at its widest: what the
 *  devtools' `cutTexels` picks among. */
export const cutTexelOptions = [1, 2, 3] as const;

/** A cut's texels across at its widest for a swing: the light sweep a
 *  texel short of the heavier blows, never under one. */
const widestFor = (kind: SwordKind, texels: number) =>
    kind === HitKind.Slash ? Math.max(1, texels - 0.5) : texels;

type SwordKind = keyof typeof cutCards;

/** A sword's cut picture at `texels` across: its card the swing's, its
 *  line the swing's length, each look a piece of the sweep's cut or a
 *  variant of another's. */
const cut = (
    name: MarkPicture,
    kind: SwordKind,
    texels: number,
    paint: (context: PixelPaintContext, look: Look, shape: CutShape) => void,
) =>
    looks(
        name,
        Math.round(cutCards[kind] * texelsPerMetre),
        (context, look) => {
            const isSweep = kind === HitKind.Slash;
            //  A sweep's piece paints its share of the whole cut's way.
            const from = isSweep ? (look.variant / sweepPieces) * 2 - 1 : -1;
            const to = isSweep ? ((look.variant + 1) / sweepPieces) * 2 - 1 : 1;
            paint(context, look, {
                length: cutLengths[kind] * texelsPerMetre,
                widest: widestFor(kind, texels),
                profile:
                    kind === HitKind.Chop
                        ? cutProfiles.lens
                        : cutProfiles.deepening,
                from,
                to,
            });
        },
        `w${texels}`,
    );

/** Each sword cut's looks at `texels` across. */
function paintCuts(texels: number) {
    return {
        [MarkPicture.GrassSlit]: cut(
            MarkPicture.GrassSlit,
            HitKind.Slash,
            texels,
            (context, look, shape) =>
                paintGrassCut(context, look, shape, false),
        ),
        [MarkPicture.GrassBite]: cut(
            MarkPicture.GrassBite,
            HitKind.Chop,
            texels,
            (context, look, shape) => paintGrassCut(context, look, shape, true),
        ),
        [MarkPicture.GrassGash]: cut(
            MarkPicture.GrassGash,
            HitKind.Diagonal,
            texels,
            (context, look, shape) => paintGrassCut(context, look, shape, true),
        ),
        [MarkPicture.Furrow]: cut(
            MarkPicture.Furrow,
            HitKind.Slash,
            texels,
            (context, look, shape) =>
                paintDirtCut(
                    context,
                    look,
                    shape,
                    look.variant === sweepPieces - 1 ? 2 : 0,
                ),
        ),
        [MarkPicture.Gouge]: cut(
            MarkPicture.Gouge,
            HitKind.Chop,
            texels,
            (context, look, shape) =>
                paintDirtCut(context, look, shape, 2 + look.variant),
        ),
        [MarkPicture.Streak]: cut(
            MarkPicture.Streak,
            HitKind.Diagonal,
            texels,
            (context, look, shape) =>
                paintDirtCut(context, look, shape, 3 + look.variant),
        ),
        [MarkPicture.StoneScore]: cut(
            MarkPicture.StoneScore,
            HitKind.Slash,
            texels,
            (context, look, shape) =>
                paintStoneCut(
                    context,
                    look,
                    shape,
                    look.variant === sweepPieces - 1 ? 2 : 0,
                ),
        ),
        [MarkPicture.StoneBite]: cut(
            MarkPicture.StoneBite,
            HitKind.Chop,
            texels,
            (context, look, shape) =>
                paintStoneCut(context, look, shape, 3 + look.variant),
        ),
        [MarkPicture.StoneGash]: cut(
            MarkPicture.StoneGash,
            HitKind.Diagonal,
            texels,
            (context, look, shape) =>
                paintStoneCut(context, look, shape, 4 + look.variant),
        ),
    };
}

/** A crowd of cuts become one worn patch of the ground: `paint` gives the
 *  colour of each texel it keeps, or null, inside a ragged round edge. */
const worn = (
    name: MarkPicture,
    paint: (context: PixelPaintContext, x: number, y: number) => number | null,
) =>
    looks(
        name,
        Math.round(worldDamageTuning.wornSize * texelsPerMetre),
        (context) => {
            const { random } = context;
            const [width, height] = context.size;
            for (let y = 0; y < height; y += 1)
                for (let x = 0; x < width; x += 1) {
                    const spread = readSpread(context, x, y);
                    //  Thinning toward a ragged edge, so it fades into the
                    //  ground round it.
                    if (spread > 1 || random() < spread * spread) continue;
                    const color = paint(context, x, y);
                    if (color !== null) dig(context, [x, y], color, -0.5);
                }
        },
    );

/** Turf cut short over and over: pale stubble, a speck of soil. */
const shorn = worn(MarkPicture.Shorn, ({ random }) => {
    const roll = random();
    if (roll < 0.25) return null;
    return roll < 0.55
        ? grassYellow[5]
        : roll < 0.8
          ? grass[5]
          : roll < 0.95
            ? grass[3]
            : dirt[2];
});

/** Earth churned by many blows: dark clods, paler crumbs. */
const churned = worn(MarkPicture.Churned, ({ random }) => {
    const roll = random();
    if (roll < 0.2) return null;
    return roll < 0.5
        ? dirt[2]
        : roll < 0.75
          ? dirt[1]
          : roll < 0.9
            ? dirt[3]
            : dirt[4];
});

/** Paving scuffed pale by many blows: short pale scores, no depth. */
const scuffed = worn(MarkPicture.Scuffed, ({ random }) => {
    const roll = random();
    if (roll < 0.6) return null;
    return roll < 0.85 ? stone[4] : stone[5];
});

/** The worn patches' looks. */
const wornLooks = {
    [MarkPicture.Shorn]: shorn,
    [MarkPicture.Churned]: churned,
    [MarkPicture.Scuffed]: scuffed,
};

/** Grass pressed flat along the blow: long streaks, light and shade. */
const flattened = picture("flattened", 14, (context) => {
    const { random } = context;
    const [width, height] = context.size;
    for (let streak = 0; streak < 26; streak += 1) {
        const y = Math.floor(random() * height);
        const from = Math.floor(random() * width * 0.6);
        const length = 3 + Math.floor(random() * 6);
        const tone = random() < 0.5 ? grass[3] : grass[5];
        for (let x = from; x < from + length; x += 1)
            if (readSpread(context, x, y, 1, 0.75) < 1)
                dot(context, x, y, x === from + length - 1 ? grass[6] : tone);
    }
});

/** A slab's scrape: three curved scores across the ground, with dust. */
const scrape = looks(MarkPicture.Scrape, 32, (context, look) => {
    const { random } = context;
    const [width, height] = context.size;
    const scores = 3 + (look.variant % 2);
    for (let score = 0; score < scores; score += 1) {
        const bow = 4 + score * 2.4 + look.variant;
        for (let x = 2; x < width - 2; x += 1) {
            const t = x / (width - 1) - 0.5;
            const y = height * 0.3 + score * 3.2 + bow * t * t * 4;
            if (random() < 0.1) continue;
            dig(context, [x, y], score === 1 ? dirt[0] : dirt[1], -1);
            if (random() < 0.5) dig(context, [x, y - 1], dirt[5], 1);
        }
    }
    for (let speck = 0; speck < 30; speck += 1)
        dot(
            context,
            random() * width,
            height * 0.2 + random() * height * 0.6,
            dirt[5],
        );
});

/** A chip: a dark pit bitten out of stone, a pale spall round it, grit
 *  thrown off, each look a different bite. */
const chip = looks(MarkPicture.Chip, 14, (context, look) => {
    const { random } = context;
    const [width, height] = context.size;
    //  One pit, two side by side, one long, or one with short cracks.
    const pits =
        look.variant === 1
            ? [
                  [-2.2, 0.8, 0.75],
                  [2.4, -1, 0.6],
              ]
            : [[0, 0, look.variant === 2 ? 0.95 : 0.85]];
    const stretch = look.variant === 2 ? 0.6 : 1;
    for (let y = 0; y < height; y += 1)
        for (let x = 0; x < width; x += 1) {
            let spread = Infinity;
            for (const [offsetX, offsetY, reach] of pits)
                spread = Math.min(
                    spread,
                    readSpread(
                        context,
                        x - offsetX,
                        y - offsetY,
                        reach,
                        reach * stretch,
                    ),
                );
            spread += (random() - 0.5) * 0.35;
            if (spread < 0.32) dig(context, [x, y], stone[0], -2);
            else if (spread < 0.5) dig(context, [x, y], stone[1], -1);
            else if (spread < 0.78) dig(context, [x, y], stone[5], 1);
            else if (spread < 1.05 && random() < 0.3)
                dot(context, x, y, random() < 0.5 ? stone[4] : stone[0]);
        }
    if (look.variant !== 3) return;
    for (let branch = 0; branch < 4; branch += 1) {
        let x = width / 2;
        let y = height / 2;
        const angle = branch * 1.6 + random();
        for (let step = 0; step < 6; step += 1) {
            x += cosine(angle);
            y += sine(angle);
            dot(context, x, y, cliff[0]);
        }
    }
});

/** A crack: dark lines wandering out from a split middle, a pale edge on
 *  one side, each look with its own count and reach of branches. */
const crack = looks(MarkPicture.Crack, 24, (context, look) => {
    const { random } = context;
    const [width, height] = context.size;
    const branches = 3 + look.variant;
    for (let branch = 0; branch < branches; branch += 1) {
        let x = width / 2;
        let y = height / 2;
        let angle = (branch / branches) * Math.PI * 2 + random() * 0.8;
        const length = 7 + random() * 5 - look.variant;
        for (let step = 0; step < length; step += 1) {
            //  A pale broken lip each side, so the crack reads on a wall in
            //  shade as well as on sunlit cobbles.
            dig(context, [x, y - 1], stone[5], 1);
            dig(context, [x, y + 1], stone[4], 1);
            dig(context, [x, y], cliff[0], -2);
            if (step < length * 0.5) dig(context, [x + 1, y], cliff[0], -2);
            angle += (random() - 0.5) * 0.9;
            x += cosine(angle);
            y += sine(angle);
            //  A short fork off the branch.
            if (step > 2 && random() < 0.25) {
                const fork = angle + (random() < 0.5 ? 0.9 : -0.9);
                for (let twig = 1; twig < 4; twig += 1)
                    dot(
                        context,
                        x + cosine(fork) * twig,
                        y + sine(fork) * twig,
                        cliff[1],
                    );
            }
        }
    }
    //  The split middle, where the blow landed.
    for (let y = -1; y <= 1; y += 1)
        for (let x = -1; x <= 1; x += 1)
            dig(context, [width / 2 + x, height / 2 + y], cliff[0], -3);
});

/** How a wall's damage spreads: cracks from its broken middle, each
 *  `reach` texels long at its most worn, a piece broken out of a block at
 *  `pieces` places along them, and its middle hole `hole` texels across. */
interface WallDamage {
    cracks: number;
    reach: number;
    pieces: number;
    hole: number;
}

/** A wall's damage painted in stages, each texel's alpha the stage that
 *  first shows it, so the view draws more of it at each blow of wear and
 *  the blocks keep showing between. A piece broken out of a block is a
 *  dark hole under a shaded top, its broken ledge and rim pale; a crack
 *  is a line of shadow, two texels wide near the middle. */
function paintWallDamage(
    context: PixelPaintContext,
    { cracks, reach, pieces, hole }: WallDamage,
) {
    const { random } = context;
    const [width, height] = context.size;
    const { mostWear } = worldDamageTuning;
    const stages = new Int8Array(width * height).fill(-1);
    const put = (
        x: number,
        y: number,
        color: number,
        depth: number,
        stage: number,
    ) => {
        const column = Math.round(x);
        const row = Math.round(y);
        if (column < 0 || row < 0 || column >= width || row >= height) return;
        const index = row * width + column;
        if (stages[index] >= 0 && stages[index] <= stage) return;
        stages[index] = stage;
        context.color.setPixel(column, row, color);
        context.alpha.setPixel(column, row, readStageAlpha(stage));
        context.height.setPixel(column, row, depth);
    };
    const piece = (
        middle: readonly [number, number],
        across: number,
        tall: number,
        stage: number,
    ) => {
        const left = Math.round(middle[0] - across / 2);
        const top = Math.round(middle[1] - tall / 2);
        for (let y = -1; y <= tall; y += 1)
            for (let x = -1; x <= across; x += 1) {
                const isRim = x < 0 || y < 0 || x === across || y === tall;
                const isCorner =
                    (x <= 0 || x >= across - 1) && (y <= 0 || y >= tall - 1);
                if (isCorner && random() < 0.55) continue;
                if (isRim) {
                    //  Fresh stone broken round the hole, here and there.
                    if (y < tall && random() < 0.45)
                        put(left + x, top + y, stone[5], 1, stage);
                    continue;
                }
                const color =
                    y === 0
                        ? cliff[0]
                        : y === tall - 1
                          ? stone[4]
                          : random() < 0.25
                            ? cliff[1]
                            : stone[1];
                put(left + x, top + y, color, y === tall - 1 ? 0 : -2, stage);
            }
    };
    const middle = [Math.floor(width / 2), Math.floor(height / 2)] as const;
    //  The hole the blows open, wider at each.
    for (let stage = 0; stage <= mostWear; stage += 1) {
        const share = (stage + 1) / (mostWear + 1);
        piece(
            middle,
            Math.round(hole * (0.45 + 0.55 * share)),
            Math.round(2 + share * hole * 0.35),
            stage,
        );
    }
    //  Cracks from it, each stage a further length, and pieces of blocks
    //  broken out along them.
    let left = pieces;
    for (let crack = 0; crack < cracks; crack += 1) {
        let x = middle[0];
        let y = middle[1];
        let angle = (crack / cracks) * Math.PI * 2 + random() * 0.8;
        for (let step = 0; step < reach; step += 1) {
            const stage = Math.min(
                mostWear,
                Math.floor((step / reach) * (mostWear + 1)),
            );
            put(x, y, cliff[0], -1, stage);
            if (step < reach * 0.4) put(x, y + 1, cliff[1], -1, stage);
            else if (random() < 0.35) put(x, y - 1, stone[5], 1, stage);
            angle += (random() - 0.5) * 0.7;
            x += cosine(angle);
            y += sine(angle);
            if (left > 0 && step > reach * 0.3 && random() < 0.12) {
                piece(
                    [x, y],
                    3 + Math.floor(random() * 3),
                    2 + Math.floor(random() * 2),
                    Math.max(1, stage),
                );
                left -= 1;
            }
        }
    }
}

/** A blade's spall on a wall: a piece broken out of a block, two cracks
 *  from it, spreading with each blow. */
const spall = looks(
    MarkPicture.Spall,
    measureWallTexels(wallMarkSizes.spall),
    (context, look) =>
        paintWallDamage(context, {
            cracks: 2 + (look.variant % 2),
            reach: 10,
            pieces: 2,
            hole: 9,
        }),
);

/** A heavy blow's fracture in a wall: cracks from a broken middle, with
 *  pieces fallen out along them, spreading with each blow. */
const fracture = looks(
    MarkPicture.Fracture,
    measureWallTexels(wallMarkSizes.fracture),
    (context, look) =>
        paintWallDamage(context, {
            cracks: 3 + (look.variant % 2),
            reach: 15,
            pieces: 3 + (look.variant >> 1),
            hole: 12,
        }),
);

/** The texels across a wall's mark first `size` metres across takes at
 *  its most worn, at the wall's 16 a metre. */
function measureWallTexels(size: number) {
    const worn = measureWornSize({ size, wear: worldDamageTuning.mostWear });
    return Math.round(worn * texelsPerMetre);
}

/** A landing's ring: earth scuffed dark where the feet came down, dust
 *  kicked pale past it, so it reads on the pale path and on paving. */
const dustRing = picture("dust-ring", 16, (context) => {
    const { random } = context;
    const [width, height] = context.size;
    for (let y = 0; y < height; y += 1)
        for (let x = 0; x < width; x += 1) {
            const spread = readSpread(context, x, y) + (random() - 0.5) * 0.12;
            if (spread > 0.5 && spread < 0.72 && random() < 0.75)
                dig(context, [x, y], random() < 0.6 ? dirt[1] : dirt[2], -1);
            else if (spread >= 0.72 && spread < 1 && random() < 0.35)
                dot(context, x, y, random() < 0.5 ? dirt[4] : dirt[5]);
        }
});

/** A cut in bark: a pale wedge of heartwood, edged dark all round, so it
 *  reads on a dark trunk from the play camera. */
const barkCut = looks(MarkPicture.BarkCut, 10, (context, look) => {
    const [width, height] = context.size;
    const middle = height / 2 - 0.5;
    const wide = 2.2 + look.variant * 0.6;
    for (let x = 0; x < width; x += 1) {
        const half = sine(((x + 0.5) / width) * Math.PI) * wide;
        for (let y = -half - 1; y <= half + 1; y += 1) {
            const isEdge = y < -half || y > half;
            dig(
                context,
                [x, middle + y],
                isEdge ? wood[0] : y < 0 ? daisy[1] : thatch[5],
                isEdge ? 0 : -1,
            );
        }
    }
});

/** A notch in worked timber: a pale gash up the post with a dark shadow
 *  under it, narrow enough for the signpost's post. */
const notch = looks(MarkPicture.Notch, 8, (context, look) => {
    const [, height] = context.size;
    for (let y = 1; y < height - 1; y += 1) {
        const isTip = y === 1 || y === height - 2;
        dig(context, [3, y], isTip ? wood[1] : daisy[1], -1);
        if (!isTip) dig(context, [4, y], thatch[5], -1);
        dig(context, [look.variant === 0 ? 2 : 5, y], wood[0], 0);
    }
});

/** A scorch: soot, darkest in the middle, ragged at its edge. */
const scorch = picture("scorch", 22, (context) => {
    const { random } = context;
    const [width, height] = context.size;
    for (let y = 0; y < height; y += 1)
        for (let x = 0; x < width; x += 1) {
            const spread = readSpread(context, x, y) + (random() - 0.5) * 0.25;
            if (spread < 0.45) dot(context, x, y, cliff[0]);
            else if (spread < 0.75) dot(context, x, y, cliff[1]);
            else if (spread < 1 && random() < 0.5) dot(context, x, y, cliff[2]);
        }
});

/** Broken glass: bright slivers among dark iron grit. */
const shards = picture("shards", 14, (context) => {
    const { random } = context;
    const [width, height] = context.size;
    for (let shard = 0; shard < 16; shard += 1) {
        const x = random() * width;
        const y = random() * height;
        if (readSpread(context, x, y) > 0.95) continue;
        dot(context, x, y, random() < 0.6 ? daisy[3] : bluebell[3]);
        if (random() < 0.5) dot(context, x + 1, y, daisy[2]);
    }
    for (let grit = 0; grit < 5; grit += 1)
        dot(context, random() * width, random() * height, stone[0]);
});

/** A fissure's length of split ground: a jagged black split along x that
 *  meets the card before and after it at the middle of each end, its lips
 *  pale and broken, soot spreading either side. Cards laid end to end along
 *  Rootcleaver's lane draw one crack. */
const fissure = picture("fissure", 12, (context) => {
    const { random } = context;
    const [width, height] = context.size;
    const middle = height / 2;
    let y = middle;
    for (let x = 0; x < width; x += 1) {
        //  Back toward the middle at both ends, so cards join.
        const edge = Math.min(x, width - 1 - x);
        if (edge < 2) y = middle;
        else y += Math.round((random() - 0.5) * 2.2);
        y = Math.max(middle - 2, Math.min(middle + 1, y));
        for (let soot = -4; soot <= 4; soot += 1) {
            const away = Math.abs(soot);
            if (away > 1 && random() < away / 5) continue;
            dot(context, x, y + soot, away <= 2 ? cliff[1] : cliff[2]);
        }
        dot(context, x, y, cliff[0]);
        dot(context, x, y - 1, cliff[0]);
        if (random() < 0.6) dot(context, x, y - 2, stone[5]);
        if (random() < 0.3) dot(context, x, y + 1, stone[4]);
    }
});

/** Ground heaved up beside a fissure: a ragged bed of dark torn earth
 *  with chunks lying on it, each a top over a side, big enough to read
 *  from the play camera. */
function paintHeaved(
    context: PixelPaintContext,
    look: Look,
    [top, side]: readonly [number, number],
) {
    const { random } = context;
    const [width, height] = context.size;
    for (let y = 0; y < height; y += 1)
        for (let x = 0; x < width; x += 1)
            if (readSpread(context, x, y) + (random() - 0.5) * 0.3 < 0.6)
                dig(context, [x, y], random() < 0.7 ? dirt[0] : cliff[0], -1);
    for (let piece = 0; piece < 3 + look.variant; piece += 1) {
        const x = 2 + random() * (width - 6);
        const y = 2 + random() * (height - 5);
        for (let along = 0; along < 3; along += 1) {
            dig(context, [x + along, y + 1], side, 1);
            dig(context, [x + along, y], top, 2);
        }
    }
}

/** Turf torn up beside a fissure in grass or dirt. */
const clods = looks(MarkPicture.Clods, 12, (context, look) =>
    paintHeaved(context, look, [grass[4], dirt[2]]),
);

/** Paving broken beside a fissure in stone. */
const rubble = looks(MarkPicture.Rubble, 12, (context, look) =>
    paintHeaved(context, look, [stone[5], stone[2]]),
);

/** Boards, chips and twigs a broken thing of wood settled into. */
const splinters = looks(MarkPicture.Splinters, 14, (context, look) =>
    paintHeaved(context, look, [wood[4], wood[1]]),
);

/** A picture of one look only. */
const single = (texture: PixelTexture): MarkLooks => [[texture]];

/** Every look of a mark's picture, by its slant, then its variant: one
 *  slant for a picture with no line. */
export type MarkLooks = readonly (readonly PixelTexture[])[];

/** Each mark's looks but a sword's cut and a worn patch, which take their
 *  own. */
const otherLooks = {
    [MarkPicture.Flattened]: single(flattened),
    [MarkPicture.Scrape]: scrape,
    [MarkPicture.Chip]: chip,
    [MarkPicture.Crack]: crack,
    [MarkPicture.Spall]: spall,
    [MarkPicture.Fracture]: fracture,
    [MarkPicture.DustRing]: single(dustRing),
    [MarkPicture.BarkCut]: barkCut,
    [MarkPicture.Notch]: notch,
    [MarkPicture.Scorch]: single(scorch),
    [MarkPicture.Shards]: single(shards),
    [MarkPicture.Fissure]: single(fissure),
    [MarkPicture.Clods]: clods,
    [MarkPicture.Rubble]: rubble,
    [MarkPicture.Splinters]: splinters,
};

/** Each mark's looks, with the sword's cuts painted `texels` across at
 *  their widest; a texture paints on its first draw, so a width never
 *  drawn costs nothing. */
const looksByWidth = new Map<number, Readonly<Record<MarkPicture, MarkLooks>>>(
    cutTexelOptions.map((texels) => [
        texels,
        { ...otherLooks, ...wornLooks, ...paintCuts(texels) },
    ]),
);

/** The width of the painted cuts nearest `texels`. */
export const readCutTexels = (texels: number) =>
    cutTexelOptions.reduce((nearest, option) =>
        Math.abs(option - texels) < Math.abs(nearest - texels)
            ? option
            : nearest,
    );

/** Each mark's looks, with the cuts at the painted width nearest
 *  `texels`. */
export function readMarkLooks(texels: number) {
    const found = looksByWidth.get(readCutTexels(texels));
    //  Every option is painted, so the nearest one is always found.
    if (!found) throw new Error(`No cuts are painted ${texels} texels across.`);
    return found;
}
