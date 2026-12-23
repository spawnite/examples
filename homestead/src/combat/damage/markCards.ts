/** The picture a mark draws. */
export enum MarkPicture {
    /** The first swing's cut through turf: a swath of pale stubble, one
     *  piece of its arc. */
    GrassSlit = "grass-slit",
    /** The chop's short, deep bite through turf. */
    GrassBite = "grass-bite",
    /** The diagonal's long slash through turf, deepest where it ends. */
    GrassGash = "grass-gash",
    Flattened = "flattened",
    /** A chop's short, deep bite in the dirt, its lips raised. */
    Gouge = "gouge",
    /** The first swing's groove in the dirt, one piece of its arc. */
    Furrow = "furrow",
    /** A narrow groove deepest at one end: the diagonal's, slanted across
     *  its aim. */
    Streak = "streak",
    /** The first swing's pale scratch scored in stone, one piece of its
     *  arc. */
    StoneScore = "stone-score",
    /** The chop's short bite in stone: a pale gash, chips flaked off it. */
    StoneBite = "stone-bite",
    /** The diagonal's long scratch across stone, chipped where it ends. */
    StoneGash = "stone-gash",
    Scrape = "scrape",
    Chip = "chip",
    Crack = "crack",
    /** A blade's mark on a wall: pieces of its blocks broken out, short
     *  cracks from them, painted in stages its wear reveals. */
    Spall = "spall",
    /** A heavy blow's mark on a wall: cracks running from a broken
     *  middle, pieces fallen out, painted in stages its wear reveals. */
    Fracture = "fracture",
    DustRing = "dust-ring",
    BarkCut = "bark-cut",
    Notch = "notch",
    Scorch = "scorch",
    Shards = "shards",
    /** A split in the ground, scorched along its lips. */
    Fissure = "fissure",
    /** Turf and dark earth thrown up beside a fissure. */
    Clods = "clods",
    /** Broken paving thrown up beside a fissure, and a fallen thing of
     *  stone once it settles. */
    Rubble = "rubble",
    /** Boards, chips and twigs a broken thing of wood settles into. */
    Splinters = "splinters",
    /** Turf cut short over and over: a crowd of grass cuts become one. */
    Shorn = "shorn",
    /** Earth churned by many blows: a crowd of dirt cuts become one. */
    Churned = "churned",
    /** Paving scuffed pale by many blows: a crowd of scratches become one. */
    Scuffed = "scuffed",
}

/** Metres along Rootcleaver's lane each of its cards covers. */
export const cleaveCardSize = 0.75;

/** The ground's texels a metre, which every mark is painted at. */
export const texelsPerMetre = 16;
/** Shares of the sweep's arc its cut's pieces are laid at, from where the
 *  blade comes in on the left to where it leaves on the right. */
export const sweepShares = [-0.42, -0.21, 0, 0.21, 0.42];
/** Pieces the sweep's cut is laid in, each painted for its place along
 *  the cut, so it deepens as the blade goes. */
export const sweepPieces = sweepShares.length;

/** How many painted looks each picture has, one picked by a hash of the
 *  mark's place. */
export const markVariants: Readonly<Record<MarkPicture, number>> = {
    //  The sweep's cut: one look for each piece along it, in place of a
    //  variant picked by place.
    [MarkPicture.GrassSlit]: sweepPieces,
    [MarkPicture.Furrow]: sweepPieces,
    [MarkPicture.StoneScore]: sweepPieces,
    [MarkPicture.GrassBite]: 2,
    [MarkPicture.GrassGash]: 2,
    [MarkPicture.StoneBite]: 2,
    [MarkPicture.StoneGash]: 2,
    [MarkPicture.Flattened]: 1,
    [MarkPicture.Gouge]: 4,
    [MarkPicture.Shorn]: 2,
    [MarkPicture.Churned]: 2,
    [MarkPicture.Scuffed]: 2,
    [MarkPicture.Streak]: 3,
    [MarkPicture.Scrape]: 3,
    [MarkPicture.Chip]: 4,
    [MarkPicture.Crack]: 4,
    [MarkPicture.Spall]: 4,
    [MarkPicture.Fracture]: 4,
    [MarkPicture.DustRing]: 1,
    [MarkPicture.BarkCut]: 2,
    [MarkPicture.Notch]: 2,
    [MarkPicture.Scorch]: 1,
    [MarkPicture.Shards]: 1,
    [MarkPicture.Fissure]: 1,
    [MarkPicture.Clods]: 3,
    [MarkPicture.Rubble]: 3,
    [MarkPicture.Splinters]: 3,
};

/** The variant of `picture` a mark at (x, y, z) takes: the same for the
 *  same place on every run, scattered across a floor. */
export function readMarkVariant(
    picture: MarkPicture,
    x: number,
    y: number,
    z: number,
): number {
    //  A spatial hash of the place's quarter-metre cell (Teschner et al.,
    //  2003), the same on every page.
    const hash =
        (Math.imul(Math.round(x * 4), 73856093) ^
            Math.imul(Math.round(y * 4), 19349663) ^
            Math.imul(Math.round(z * 4), 83492791)) >>>
        0;
    return hash % markVariants[picture];
}

/** The pictures painted along the blow: a cut's line, which turns with
 *  the swing. */
export const linePictures: ReadonlySet<MarkPicture> = new Set([
    MarkPicture.GrassSlit,
    MarkPicture.GrassBite,
    MarkPicture.GrassGash,
    MarkPicture.Furrow,
    MarkPicture.Gouge,
    MarkPicture.Streak,
    MarkPicture.StoneScore,
    MarkPicture.StoneBite,
    MarkPicture.StoneGash,
]);

/** The sweep's cuts, laid in pieces, each piece its own look. */
export const sweepPictures: ReadonlySet<MarkPicture> = new Set([
    MarkPicture.GrassSlit,
    MarkPicture.Furrow,
    MarkPicture.StoneScore,
]);

/** Slants a line picture is painted at between two quarter turns: 0°,
 *  22.5°, 45° and 67.5°, so a cut lies within 11.25° of its swing. */
export const lineSlants = 4;

/** The looks of `picture` painted between two quarter turns. */
export const readSlants = (picture: MarkPicture) =>
    linePictures.has(picture) ? lineSlants : 1;

/** The card's turn about its face: whole quarter turns, so its texels
 *  keep the grid of the pixel ground under it, and the slant its picture
 *  is painted at within the quarter. */
export interface CardTurn {
    quarterTurns: number;
    slant: number;
}

/** `picture`'s card turn for `rollRadians`: a line's to the nearest
 *  sixteenth of a turn, any other's to its quarter. */
export function readCardTurn(
    picture: MarkPicture,
    rollRadians: number,
): CardTurn {
    const slants = readSlants(picture);
    //  A picture with no line takes the quarter its eighth turn falls in.
    const steps = slants === 1 ? 8 : 4 * slants;
    const step =
        ((Math.round(rollRadians / ((Math.PI * 2) / steps)) % steps) + steps) %
        steps;
    const perQuarter = steps / 4;
    return {
        quarterTurns: Math.floor(step / perQuarter),
        slant: slants === 1 ? 0 : step % perQuarter,
    };
}

/** The radians `picture`'s card is drawn turned at for `rollRadians`. */
export function measureCardRadians(picture: MarkPicture, rollRadians: number) {
    const { quarterTurns, slant } = readCardTurn(picture, rollRadians);
    return (
        quarterTurns * (Math.PI / 2) +
        slant * (Math.PI / (2 * readSlants(picture)))
    );
}
