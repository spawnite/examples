import {
    addOrSetTrait,
    arcCosine,
    castRay,
    CharacterTrait,
    ColliderTrait,
    cosine,
    cylinder,
    createQuery,
    defineEvent,
    definePlugin,
    defineSystem,
    defineTrait,
    DiedEvent,
    emitEvent,
    findBlockAt,
    findBlockMap,
    setBlockCell,
    MapObjectTrait,
    measureLength,
    Phase,
    readEach,
    readEvents,
    readGameSeconds,
    readTrait,
    RigidBodyType,
    setCollider,
    setTrait,
    sine,
    TargetableTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Authority,
    type Entity,
    type EventRecord,
    type World,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { Vector3 } from "three";
import { StruckTrait, toppleSeconds } from "../kits/diorama-village/struck";
import { isBridgeRail } from "./kits/diorama-village/objects/bridge";
import {
    GateRootSweptEvent,
    gateRootSweep,
    GateRootTrait,
    gateRoots,
    gateRootTuning,
} from "./gateRoot";
import { cleaveFeel, markEffects } from "./hitFeel";
import { CleaveAdvancedEvent } from "./rootcleaver";
import { SkillName, SkillSwungEvent } from "./skillHits";
import {
    SwingName,
    SwingShape,
    empowerSwing,
    readWave,
    SwordSwungEvent,
    readSwingTravel,
    swings,
    type Attack,
    type GroundPoint,
} from "./swordplay";

//  After a fight the place shows it, as Nuclear Throne's cacti and Hades'
//  masonry keep the evidence: every surface a blade, a slab or a fall
//  touches answers at contact and keeps a mark until the map resets. One
//  table, material by kind of hit, decides the mark, the bursts and the
//  sound, so a new weapon, monster or skill names a kind and needs no code
//  per surface. Marks are looks only; a prop's break is what changes
//  collision, where its stump, its stub or its pile stays solid and the
//  rest stops blocking.
//  ponytail: marks are the game's own instanced cards, since the engine's
//  decals are `<Impacts>`' alone, keyed by a shot's surface with a
//  lifetime. A decal a game places by kind of hit, in the engine, lifts it.

/** What a struck surface is made of, read from the block under a point or
 *  the map object a blade meets. */
export enum SurfaceMaterial {
    /** Grass, meadow and the grove's tall grass, flowers among them. */
    Grass = "grass",
    /** The dirt path and the forest's floor. */
    Dirt = "dirt",
    /** The shrine's cobbles and its stone floor, from above. */
    Stone = "stone",
    /** The face of a raised stone block: the shrine's broken walls. */
    Wall = "wall",
    /** A boulder's face. */
    Rock = "rock",
    /** A tree's trunk. */
    Bark = "bark",
    /** Worked timber: the bridge's rail, the signpost, a fence. */
    Wood = "wood",
    /** A lamppost and its lantern's glass. */
    Lamp = "lamp",
    /** A crate's or a barrel's boards, which split apart. */
    Crate = "crate",
    /** A campfire or a torch. */
    Fire = "fire",
    /** The stream. */
    Water = "water",
    /** A haystack. */
    Straw = "straw",
}

/** What struck it. */
export enum HitKind {
    /** The sword's wide sweep. */
    Slash = "slash",
    /** The sword's overhead chop, which bites the ground at its end. */
    Chop = "chop",
    /** The sword's diagonal slash, which opens the combo. */
    Diagonal = "diagonal",
    /** The sword's thrust, which pierces the ground once at its tip. */
    Thrust = "thrust",
    /** The sword's plunge landing from a jump, blade first. */
    Plunge = "plunge",
    /** The sword's spin, one turn all the way round. */
    Spin = "spin",
    /** The sword's heavy cut on the right button, slow and wide. */
    HeavyCut = "heavy-cut",
    /** A Gate Root's slab dragged low through its arc. */
    Sweep = "sweep",
    /** A heavy body coming down: a Gate Root's slab as it dies. */
    Fall = "fall",
    /** A jump coming down. */
    Landing = "landing",
    /** Fire on the ground: a skill's blast, for now a devtools action. */
    Scorch = "scorch",
    /** The dash cut's long thin cut along the line it ran. */
    DashCut = "dash-cut",
    /** The multi slash's cuts, each a short arc. */
    TripleSlash = "triple-slash",
    /** Rootcleaver's fissure running through the ground. */
    Cleave = "cleave",
    /** The staff's bolt of energy, where it meets a face or a body. */
    Bolt = "bolt",
    /** The staff's orb bursting where it lands. */
    Burst = "burst",
    /** The ground Rootcleaver's fissure throws up along its lips. */
    Heave = "heave",
}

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

/** What a hit does to the grass's blades where it lands. */
export enum GrassAnswer {
    None = "none",
    /** Cut to stubble: the blades part. */
    Cut = "cut",
    /** Pressed flat: the blades part, a darker flattened patch stays. */
    Flatten = "flatten",
}

/** A burst of particles a hit throws. */
export enum Burst {
    Clippings = "clippings",
    /** Clippings thrown wide to both sides, as a fissure mows its lane. */
    Swath = "swath",
    Petals = "petals",
    Dust = "dust",
    StoneChips = "stone-chips",
    Sparks = "sparks",
    Splinters = "splinters",
    Leaves = "leaves",
    Embers = "embers",
    Splash = "splash",
    /** Rings running out over water. */
    Rings = "rings",
    Glass = "glass",
}

/** A contact's sound, which the view layers under the blade's edge. */
export enum SurfaceSound {
    Rustle = "rustle",
    Dirt = "dirt",
    Stone = "stone",
    Crack = "crack",
    Wood = "wood",
    Glass = "glass",
    Shatter = "shatter",
    Fire = "fire",
    Water = "water",
    /** Boards splitting as a thing of wood comes down. */
    Splinter = "splinter",
    /** Masonry giving way. */
    Collapse = "collapse",
    /** Something heavy landing: a felled tree, a fallen slab. */
    Thud = "thud",
}

/** What a hit of one kind does to one material. */
export interface MarkRule {
    /** The mark it keeps, or none. */
    mark: MarkPicture | null;
    /** The mark's metres across. */
    size: number;
    grass: GrassAnswer;
    bursts: readonly Burst[];
    sounds: readonly SurfaceSound[];
}

/** Metres along Rootcleaver's lane each of its cards covers. */
export const cleaveCardSize = 0.75;

/** The ground's texels a metre, which every mark is painted at. */
export const texelsPerMetre = 16;

/** Shares of an arc's width its blade's rays and its ground cuts take,
 *  its middle first, so the face it meets head on takes the mark. */
export const swingShares = [0, -0.21, 0.21, -0.42, 0.42];
/** The share of an arc's reach where its blade meets the ground. */
export const groundShare = 0.62;
//  The sweep draws its slash at 0.78 of its reach, from the swinger's left
//  to its right, so its cut lies under that slash, start to end.
/** The share of the sweep's reach its cut lies at, under its slash. */
export const sweepShare = 0.78;
/** Shares of the sweep's arc its cut's pieces are laid at, from where the
 *  blade comes in on the left to where it leaves on the right. */
export const sweepShares = [-0.42, -0.21, 0, 0.21, 0.42];
/** Pieces the sweep's cut is laid in, each painted for its place along
 *  the cut, so it deepens as the blade goes. */
export const sweepPieces = sweepShares.length;

/** The sword's three swings, each a kind of hit. */
type SwordKind =
    HitKind.Slash | HitKind.Chop | HitKind.Diagonal | HitKind.Thrust;

//  A cut is as long as the blade's path on the ground: the first swing's
//  arc, laid as a segment at each of its points, each a little longer than
//  the arc between them so no join shows a gap; the chop's bite a share of
//  its reach; the diagonal's slash most of its reach; the thrust's pierce
//  a blade's width or two.
/** The share of a cut's card its line spans, the rest its lips and
 *  chips. */
export const lineFill = 0.75;
const firstSwing = swings[0];
/** Each sword swing's cut, metres long on the ground. */
export const cutLengths: Readonly<Record<SwordKind, number>> = {
    [HitKind.Slash]:
        firstSwing.reach *
        sweepShare *
        (sweepShares[1] - sweepShares[0]) *
        firstSwing.arcRadians *
        1.1,
    [HitKind.Chop]: swings[1].reach * 0.35,
    [HitKind.Diagonal]: swings[2].reach * 0.6,
    //  ponytail: the pierce paints the chop's bite at a pierce's size; a
    //  drawn pierce picture would read rounder.
    [HitKind.Thrust]: 0.2,
};
/** Each sword swing's card, metres across, a whole number of texels. */
export const cutCards: Readonly<Record<SwordKind, number>> = {
    [HitKind.Slash]: measureCutCard(cutLengths[HitKind.Slash]),
    [HitKind.Chop]: measureCutCard(cutLengths[HitKind.Chop]),
    [HitKind.Diagonal]: measureCutCard(cutLengths[HitKind.Diagonal]),
    [HitKind.Thrust]: measureCutCard(cutLengths[HitKind.Thrust]),
};

function measureCutCard(length: number) {
    return Math.ceil((length / lineFill) * texelsPerMetre) / texelsPerMetre;
}

const rule = (fields: Partial<MarkRule>): MarkRule => ({
    mark: null,
    size: 0.4,
    grass: GrassAnswer.None,
    bursts: [],
    sounds: [],
    ...fields,
});

/** A sword's cut through turf: the blades part along it. */
const grassCut = (mark: MarkPicture, kind: SwordKind) =>
    rule({
        mark,
        size: cutCards[kind],
        grass: GrassAnswer.Cut,
        bursts: [Burst.Clippings, Burst.Petals],
        sounds: [SurfaceSound.Rustle],
    });
const flattened = (size: number) =>
    rule({
        mark: MarkPicture.Flattened,
        size,
        grass: GrassAnswer.Flatten,
        bursts: [Burst.Clippings, Burst.Dust],
        sounds: [SurfaceSound.Rustle],
    });
const scorch = (size: number) =>
    rule({
        mark: MarkPicture.Scorch,
        size,
        grass: GrassAnswer.Cut,
        bursts: [Burst.Embers, Burst.Dust],
        sounds: [SurfaceSound.Fire],
    });
/** The orb's burst on the ground: the grass parts and dust flies, and the
 *  staff's view draws its mark, so no scorch is painted. */
const orbBurst: MarkRule = { ...scorch(1.8), mark: null };
const dirt = (mark: MarkPicture, size: number) =>
    rule({
        mark,
        size,
        bursts: [Burst.Dust],
        sounds: [SurfaceSound.Dirt],
    });
/** Metres across a wall's marks take on their first blow: a blade's
 *  spall, and a heavy blow's fracture. */
export const wallMarkSizes = { spall: 0.9, fracture: 1.3 };
const stone = (mark: MarkPicture, size: number) =>
    rule({
        mark,
        size,
        bursts: [Burst.StoneChips, Burst.Sparks, Burst.Dust],
        sounds:
            mark === MarkPicture.Crack || mark === MarkPicture.Fracture
                ? [SurfaceSound.Stone, SurfaceSound.Crack]
                : [SurfaceSound.Stone],
    });
const bark = rule({
    mark: MarkPicture.BarkCut,
    size: 0.6,
    bursts: [Burst.Splinters, Burst.Leaves],
    sounds: [SurfaceSound.Wood, SurfaceSound.Rustle],
});
const notch = rule({
    mark: MarkPicture.Notch,
    size: 0.45,
    bursts: [Burst.Splinters],
    sounds: [SurfaceSound.Wood],
});
const crate = rule({
    mark: MarkPicture.Notch,
    size: 0.45,
    bursts: [Burst.Splinters],
    sounds: [SurfaceSound.Wood],
});
const lamp = rule({
    bursts: [Burst.Sparks],
    sounds: [SurfaceSound.Glass],
});
const straw = rule({
    bursts: [Burst.Clippings],
    sounds: [SurfaceSound.Rustle],
});
//  One card a metre of the lane, laid end to end along it. Grass is cut
//  either side, and a card may cross from one ground onto another, as the
//  split runs on through a seam.
const fissure = (bursts: readonly Burst[], sounds: readonly SurfaceSound[]) =>
    rule({
        mark: MarkPicture.Fissure,
        size: cleaveCardSize,
        grass: GrassAnswer.Cut,
        bursts,
        sounds,
    });
const grassFissure = fissure(
    [Burst.Dust, Burst.Swath, Burst.Embers],
    [SurfaceSound.Dirt, SurfaceSound.Rustle],
);
const earthFissure = fissure([Burst.Dust, Burst.Embers], [SurfaceSound.Dirt]);
//  The fissure's lips: what its slabs leave as they fall back.
const heave = (mark: MarkPicture) => rule({ mark, size: 0.9 });
const stoneFissure = fissure(
    [Burst.StoneChips, Burst.Sparks, Burst.Dust],
    [SurfaceSound.Stone, SurfaceSound.Crack],
);
const fire = rule({ bursts: [Burst.Embers], sounds: [SurfaceSound.Fire] });
const water = rule({
    bursts: [Burst.Splash, Burst.Rings],
    sounds: [SurfaceSound.Water],
});

//  Tunic and Link's Awakening cut grass under the sword; a heavy slab
//  flattens it. A blade leaves a line on every ground, in the swing's
//  shape, so a player reads what hit and which way: the first swing's cut
//  along its arc, the chop's short bite, the diagonal's long slash; pale
//  cropped stubble in grass, a groove with one thrown lip in dirt, a pale
//  scored scratch with chips at its end in stone. A slab
//  scrapes its arc and cracks the ground where it falls. Hades II's props
//  break after a few blows; here a lamp's glass.
/** Each material's answer to each kind of hit; a kind left out does
 *  nothing to it. */
export const markTable: Readonly<
    Record<SurfaceMaterial, Partial<Record<HitKind, MarkRule>>>
> = {
    [SurfaceMaterial.Grass]: {
        [HitKind.Slash]: grassCut(MarkPicture.GrassSlit, HitKind.Slash),
        [HitKind.TripleSlash]: grassCut(MarkPicture.GrassSlit, HitKind.Slash),
        [HitKind.Chop]: grassCut(MarkPicture.GrassBite, HitKind.Chop),
        [HitKind.Thrust]: grassCut(MarkPicture.GrassBite, HitKind.Thrust),
        [HitKind.Diagonal]: grassCut(MarkPicture.GrassGash, HitKind.Diagonal),
        [HitKind.Plunge]: flattened(1.3),
        [HitKind.Spin]: grassCut(MarkPicture.GrassSlit, HitKind.Slash),
        [HitKind.HeavyCut]: grassCut(MarkPicture.GrassGash, HitKind.Diagonal),
        [HitKind.DashCut]: grassCut(MarkPicture.GrassGash, HitKind.Diagonal),
        [HitKind.Sweep]: flattened(0.9),
        [HitKind.Fall]: flattened(1.3),
        [HitKind.Landing]: flattened(0.55),
        [HitKind.Scorch]: scorch(1.4),
        [HitKind.Cleave]: grassFissure,
        [HitKind.Bolt]: scorch(0.6),
        [HitKind.Burst]: orbBurst,
        [HitKind.Heave]: heave(MarkPicture.Clods),
    },
    [SurfaceMaterial.Dirt]: {
        [HitKind.Slash]: dirt(MarkPicture.Furrow, cutCards[HitKind.Slash]),
        [HitKind.TripleSlash]: dirt(
            MarkPicture.Furrow,
            cutCards[HitKind.Slash],
        ),
        [HitKind.Chop]: dirt(MarkPicture.Gouge, cutCards[HitKind.Chop]),
        [HitKind.Thrust]: dirt(MarkPicture.Gouge, cutCards[HitKind.Thrust]),
        [HitKind.Diagonal]: dirt(
            MarkPicture.Streak,
            cutCards[HitKind.Diagonal],
        ),
        [HitKind.Plunge]: dirt(MarkPicture.Crack, 2),
        [HitKind.Spin]: dirt(MarkPicture.Furrow, cutCards[HitKind.Slash]),
        [HitKind.HeavyCut]: dirt(
            MarkPicture.Streak,
            cutCards[HitKind.Diagonal],
        ),
        [HitKind.DashCut]: dirt(MarkPicture.Streak, cutCards[HitKind.Diagonal]),
        [HitKind.Sweep]: dirt(MarkPicture.Scrape, 2),
        [HitKind.Fall]: dirt(MarkPicture.Crack, 2),
        [HitKind.Landing]: dirt(MarkPicture.DustRing, 1),
        [HitKind.Scorch]: scorch(1.4),
        [HitKind.Cleave]: earthFissure,
        [HitKind.Bolt]: scorch(0.6),
        [HitKind.Burst]: orbBurst,
        [HitKind.Heave]: heave(MarkPicture.Clods),
    },
    [SurfaceMaterial.Stone]: {
        [HitKind.Slash]: stone(MarkPicture.StoneScore, cutCards[HitKind.Slash]),
        [HitKind.TripleSlash]: stone(
            MarkPicture.StoneScore,
            cutCards[HitKind.Slash],
        ),
        [HitKind.Chop]: stone(MarkPicture.StoneBite, cutCards[HitKind.Chop]),
        [HitKind.Thrust]: stone(
            MarkPicture.StoneBite,
            cutCards[HitKind.Thrust],
        ),
        [HitKind.Diagonal]: stone(
            MarkPicture.StoneGash,
            cutCards[HitKind.Diagonal],
        ),
        [HitKind.Sweep]: stone(MarkPicture.Scrape, 2),
        [HitKind.Plunge]: stone(MarkPicture.Crack, 2.4),
        [HitKind.Spin]: stone(MarkPicture.StoneScore, cutCards[HitKind.Slash]),
        [HitKind.HeavyCut]: stone(
            MarkPicture.StoneGash,
            cutCards[HitKind.Diagonal],
        ),
        [HitKind.DashCut]: stone(
            MarkPicture.StoneGash,
            cutCards[HitKind.Diagonal],
        ),
        [HitKind.Fall]: stone(MarkPicture.Crack, 2.4),
        [HitKind.Landing]: dirt(MarkPicture.DustRing, 1),
        [HitKind.Scorch]: scorch(1.4),
        [HitKind.Cleave]: stoneFissure,
        [HitKind.Bolt]: scorch(0.6),
        [HitKind.Burst]: orbBurst,
        [HitKind.Heave]: heave(MarkPicture.Rubble),
    },
    [SurfaceMaterial.Wall]: {
        [HitKind.Slash]: stone(MarkPicture.Spall, wallMarkSizes.spall),
        [HitKind.TripleSlash]: stone(MarkPicture.Spall, wallMarkSizes.spall),
        [HitKind.Chop]: stone(MarkPicture.Fracture, wallMarkSizes.fracture),
        [HitKind.Thrust]: stone(MarkPicture.Fracture, wallMarkSizes.fracture),
        [HitKind.Diagonal]: stone(MarkPicture.Spall, wallMarkSizes.spall),
        [HitKind.Sweep]: stone(MarkPicture.Fracture, wallMarkSizes.fracture),
        [HitKind.Plunge]: stone(MarkPicture.Fracture, wallMarkSizes.fracture),
        [HitKind.Spin]: stone(MarkPicture.Spall, wallMarkSizes.spall),
        [HitKind.HeavyCut]: stone(MarkPicture.Fracture, wallMarkSizes.fracture),
        [HitKind.DashCut]: stone(MarkPicture.Fracture, wallMarkSizes.fracture),
        [HitKind.Scorch]: scorch(0.8),
        [HitKind.Cleave]: stone(MarkPicture.Fracture, wallMarkSizes.fracture),
        [HitKind.Bolt]: scorch(0.5),
        [HitKind.Burst]: scorch(0.8),
    },
    [SurfaceMaterial.Rock]: {
        [HitKind.Slash]: stone(MarkPicture.Chip, 0.6),
        [HitKind.TripleSlash]: stone(MarkPicture.Chip, 0.6),
        [HitKind.Chop]: stone(MarkPicture.Chip, 0.75),
        [HitKind.Thrust]: stone(MarkPicture.Chip, 0.75),
        [HitKind.Diagonal]: stone(MarkPicture.Chip, 0.65),
        [HitKind.Plunge]: stone(MarkPicture.Chip, 0.75),
        [HitKind.Spin]: stone(MarkPicture.Chip, 0.6),
        [HitKind.HeavyCut]: stone(MarkPicture.Chip, 0.75),
        [HitKind.DashCut]: stone(MarkPicture.Chip, 0.75),
        [HitKind.Sweep]: stone(MarkPicture.Chip, 0.75),
        [HitKind.Scorch]: scorch(0.8),
        [HitKind.Cleave]: stone(MarkPicture.Chip, 0.75),
        [HitKind.Bolt]: scorch(0.5),
        [HitKind.Burst]: scorch(0.8),
    },
    [SurfaceMaterial.Bark]: {
        [HitKind.Slash]: bark,
        [HitKind.TripleSlash]: bark,
        [HitKind.Chop]: bark,
        [HitKind.Thrust]: bark,
        [HitKind.Diagonal]: bark,
        [HitKind.Plunge]: bark,
        [HitKind.Spin]: bark,
        [HitKind.HeavyCut]: bark,
        [HitKind.DashCut]: bark,
        [HitKind.Sweep]: bark,
        [HitKind.Cleave]: bark,
        [HitKind.Bolt]: bark,
        [HitKind.Burst]: bark,
    },
    [SurfaceMaterial.Wood]: {
        [HitKind.Slash]: notch,
        [HitKind.TripleSlash]: notch,
        [HitKind.Chop]: notch,
        [HitKind.Thrust]: notch,
        [HitKind.Diagonal]: notch,
        [HitKind.Plunge]: notch,
        [HitKind.Spin]: notch,
        [HitKind.HeavyCut]: notch,
        [HitKind.DashCut]: notch,
        [HitKind.Sweep]: notch,
        [HitKind.Cleave]: notch,
        [HitKind.Bolt]: notch,
        [HitKind.Burst]: notch,
    },
    [SurfaceMaterial.Crate]: {
        [HitKind.Slash]: crate,
        [HitKind.TripleSlash]: crate,
        [HitKind.Chop]: crate,
        [HitKind.Thrust]: crate,
        [HitKind.Diagonal]: crate,
        [HitKind.Plunge]: crate,
        [HitKind.Spin]: crate,
        [HitKind.HeavyCut]: crate,
        [HitKind.DashCut]: crate,
        [HitKind.Sweep]: crate,
        [HitKind.Cleave]: crate,
        [HitKind.Bolt]: crate,
        [HitKind.Burst]: crate,
    },
    [SurfaceMaterial.Lamp]: {
        [HitKind.Slash]: lamp,
        [HitKind.TripleSlash]: lamp,
        [HitKind.Chop]: lamp,
        [HitKind.Thrust]: lamp,
        [HitKind.Diagonal]: lamp,
        [HitKind.Plunge]: lamp,
        [HitKind.Spin]: lamp,
        [HitKind.HeavyCut]: lamp,
        [HitKind.DashCut]: lamp,
        [HitKind.Sweep]: lamp,
        [HitKind.Cleave]: lamp,
        [HitKind.Bolt]: lamp,
        [HitKind.Burst]: lamp,
    },
    [SurfaceMaterial.Fire]: {
        [HitKind.Slash]: fire,
        [HitKind.TripleSlash]: fire,
        [HitKind.Chop]: fire,
        [HitKind.Thrust]: fire,
        [HitKind.Diagonal]: fire,
        [HitKind.Plunge]: fire,
        [HitKind.Spin]: fire,
        [HitKind.HeavyCut]: fire,
        [HitKind.DashCut]: fire,
        [HitKind.Sweep]: fire,
        [HitKind.Cleave]: fire,
        [HitKind.Bolt]: fire,
        [HitKind.Burst]: fire,
    },
    [SurfaceMaterial.Water]: {
        [HitKind.Slash]: water,
        [HitKind.TripleSlash]: water,
        [HitKind.Chop]: water,
        [HitKind.Thrust]: water,
        [HitKind.Diagonal]: water,
        [HitKind.Plunge]: water,
        [HitKind.Spin]: water,
        [HitKind.HeavyCut]: water,
        [HitKind.DashCut]: water,
        [HitKind.Sweep]: water,
        [HitKind.Fall]: water,
        [HitKind.Landing]: water,
        [HitKind.Cleave]: water,
        [HitKind.Bolt]: water,
        [HitKind.Burst]: water,
    },
    [SurfaceMaterial.Straw]: {
        [HitKind.Slash]: straw,
        [HitKind.TripleSlash]: straw,
        [HitKind.Chop]: straw,
        [HitKind.Thrust]: straw,
        [HitKind.Diagonal]: straw,
        [HitKind.Plunge]: straw,
        [HitKind.Spin]: straw,
        [HitKind.HeavyCut]: straw,
        [HitKind.DashCut]: straw,
        [HitKind.Sweep]: straw,
        [HitKind.Cleave]: straw,
        [HitKind.Bolt]: straw,
        [HitKind.Burst]: straw,
    },
};

/** What a hit of `kind` does to `material`, or null where it does
 *  nothing. */
export const readMarkRule = (material: SurfaceMaterial, kind: HitKind) =>
    markTable[material][kind] ?? null;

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

/** The one worn look a crowd of cuts on each walkable ground becomes. */
export const wornPictures: Readonly<
    Partial<Record<SurfaceMaterial, MarkPicture>>
> = {
    [SurfaceMaterial.Grass]: MarkPicture.Shorn,
    [SurfaceMaterial.Dirt]: MarkPicture.Churned,
    [SurfaceMaterial.Stone]: MarkPicture.Scuffed,
};

const wornSet: ReadonlySet<MarkPicture> = new Set(Object.values(wornPictures));

//  A cut reads strongly only while it is fresh, as Link's Awakening's cut
//  grass and Hades' slashes read only as they land; then it weathers to a
//  scar that stays, so the ground remembers the fight without piling up.
/** A mark's strength at `nowSeconds`, 1 drawn whole to 0 gone: a cut's
 *  crisp for its first seconds, then weathering to a faint scar, which it
 *  keeps; a worn patch's its own; every other mark's whole. */
export function readMarkStrength(
    mark: Pick<Mark, "picture" | "bornSeconds">,
    nowSeconds: number,
) {
    const { freshSeconds, weatherSeconds, scarStrength, wornStrength } =
        worldDamageTuning;
    if (wornSet.has(mark.picture)) return wornStrength;
    if (!linePictures.has(mark.picture)) return 1;
    const share = Math.min(
        1,
        Math.max(
            0,
            (nowSeconds - mark.bornSeconds - freshSeconds) / weatherSeconds,
        ),
    );
    //  Eased, so it leaves the fresh look gently and settles into the scar.
    const eased = share * share * (3 - 2 * share);
    return 1 - (1 - scarStrength) * eased;
}

/** Each mark's layer, by index: one above every older mark its card
 *  overlaps, so where cuts cross the newer draws over the older and the
 *  ground shows one depth, never two. A worn patch lies under them all. */
//  ponytail: every pair, about 130 thousand checks at the cap, run only
//  when the marks change; a grid of places if a frame ever shows it.
export function measureMarkLayers(marks: readonly Mark[]): Uint8Array {
    const layers = new Uint8Array(marks.length);
    const top = worldDamageTuning.mostLayers - 1;
    for (let index = 0; index < marks.length; index += 1) {
        const mark = marks[index];
        if (wornSet.has(mark.picture) || mark.normalY < 0.5) continue;
        let layer = 0;
        for (let older = 0; older < index; older += 1) {
            const other = marks[older];
            if (other.normalY < 0.5) continue;
            const reach = (mark.size + other.size) / 2;
            const x = mark.x - other.x;
            const z = mark.z - other.z;
            if (x * x + z * z < reach * reach)
                layer = Math.max(layer, layers[older] + 1);
        }
        layers[index] = Math.min(top, layer);
    }
    return layers;
}

/** A mark's metres across with its wear: each blow on its place grows it. */
export const measureWornSize = (mark: Pick<Mark, "size" | "wear">) =>
    mark.size * (1 + worldDamageTuning.wearGrowth * mark.wear);

/** The pictures painted in stages, one a blow of wear: a worn one draws
 *  at its most worn size from its first blow, and its wear reveals its
 *  stages, so it grows with the wall's own texels, never larger ones. */
export const stagedPictures: ReadonlySet<MarkPicture> = new Set([
    MarkPicture.Spall,
    MarkPicture.Fracture,
]);

/** The alpha a staged picture's texel of `stage` is painted with: 1 for
 *  the first blow's, less for each later stage's. */
export const readStageAlpha = (stage: number) =>
    1 - stage / (worldDamageTuning.mostWear + 1);

/** The alpha a staged picture's texel must pass to draw at `wear`: every
 *  stage up to the wear's, halfway to the next. */
export const readWearThreshold = (wear: number) =>
    readStageAlpha(wear) - 0.5 / (worldDamageTuning.mostWear + 1);

/** The picture a broken lamp's glass leaves on the ground under it. */
export const breakMark = { picture: MarkPicture.Shards, size: 0.9 };

//  Everything a blade can reach answers it, as Hades' urns and pillars,
//  Link's Awakening's grass and pots and Diablo IV's staged doors do: a
//  small thing breaks in a blow or two, a large one comes down a stage at
//  a time, and a tree falls after four, leaning on its third, as
//  Breath of the Wild's and Stardew Valley's fall away from the axe. A
//  break takes its collision at once and leaves only what reads solid.
/** How many blows each kind of hit counts for against a prop: a heavy
 *  slab or Rootcleaver for several of the sword's. */
export const blowWeights: Readonly<Record<HitKind, number>> = {
    [HitKind.Slash]: 1,
    [HitKind.Chop]: 1,
    [HitKind.Diagonal]: 1,
    [HitKind.Thrust]: 1,
    [HitKind.Plunge]: 2,
    [HitKind.Spin]: 1,
    [HitKind.HeavyCut]: 4,
    [HitKind.Sweep]: 3,
    [HitKind.Cleave]: 4,
    [HitKind.TripleSlash]: 2,
    [HitKind.DashCut]: 4,
    [HitKind.Fall]: 0,
    [HitKind.Landing]: 0,
    [HitKind.Scorch]: 0,
    [HitKind.Heave]: 0,
    //  A bolt chips as a light swing does; the orb's burst knocks a prop
    //  as a sweep does, the charged one's harder as its damage is.
    [HitKind.Bolt]: 1,
    [HitKind.Burst]: 3,
};

/** How a kind of prop breaks. */
export interface BreakRule {
    /** The blows at which it drops each stage, the last bringing it down;
     *  empty where it never breaks whole. */
    stages: readonly number[];
    /** Why it never breaks whole, where it does not. */
    keeps: string;
    /** Whether it has a body a blade meets. */
    hasBody: boolean;
    /** Blows a span takes, where its spans break one at a time: a fence's,
     *  a bridge's rail. 0 where it has none. */
    spanHits: number;
    /** Metres of it that fall away from the last blow, a tree or a
     *  lamppost; 0 where it bursts where it stands. */
    fallReach: number;
    /** The stump that still blocks once it is down, or null where nothing
     *  of it does. */
    stump: { radius: number; height: number } | null;
    /** A floor a player crosses the map on, which never gives way. */
    keepsFloor: boolean;
}

const breaks = (
    stages: readonly number[],
    fields: Partial<BreakRule> = {},
): BreakRule => ({
    stages,
    keeps: "",
    hasBody: true,
    spanHits: 0,
    fallReach: 0,
    stump: null,
    keepsFloor: false,
    ...fields,
});
const keeps = (reason: string, fields: Partial<BreakRule> = {}) =>
    breaks([], { keeps: reason, ...fields });

/** How the prop of `kind` with `fields` breaks, or null for a kind this
 *  game never placed. */
export function readBreakRule(
    kind: string,
    fields: Readonly<Record<string, unknown>>,
): BreakRule | null {
    const size = typeof fields.size === "number" ? fields.size : 0.6;
    const height = typeof fields.height === "number" ? fields.height : 5.4;
    switch (kind) {
        case "crate":
        case "haystack":
            return breaks([1]);
        case "barrel":
        case "handcart":
        case "market-stall":
        case "notice-board":
        case "stump":
            return breaks([2]);
        //  The glass on the first blow, the post on the second.
        case "lamppost":
            return breaks([1, 2], { fallReach: 2.4 });
        case "grave":
            return breaks([3]);
        case "rock":
            return breaks(size <= 0.6 ? [3] : [3, 6]);
        //  A sapling under 3 m leans on the first blow and falls on the
        //  second, as Stardew's young trees go in one or two.
        case "tree":
            return breaks(height < 3 ? [1, 2] : [3, 4], {
                fallReach: height * 0.55,
                stump: { radius: 0.05 * height + 0.12, height: 0.45 },
            });
        case "root":
            if (fields.thickness === "fine") return breaks([2]);
            if (fields.thickness === "thick") return breaks([4, 8]);
            if (fields.thickness === "mark")
                return keeps("drawn flat in the ground with no body", {
                    hasBody: false,
                });
            return keeps(
                "the great tree's mass roots carry the dais and wall the square: they scar and shake, as the tree does",
            );
        case "house":
            return breaks([6, 12, 18]);
        case "ruined-cottage":
            return breaks(fields.collapsed ? [10] : [6, 12]);
        case "gate-post":
            return breaks(fields.fallen ? [6] : [4, 8]);
        case "well":
            return breaks(fields.fallen ? [8] : [5, 10]);
        case "mill-frame":
            return breaks([5, 10]);
        case "fence":
            return keeps("breaks a span at a time, never as one run", {
                spanHits: 2,
            });
        case "bridge":
            return keeps(
                "its deck is the brook's crossing: its rails break a span at a time",
                { spanHits: 3, keepsFloor: true },
            );
        case "great-tree":
            return keeps(
                "the shrine's tree, 20 m over the dais: it takes cuts and shakes but stands, so the map keeps its centre",
            );
        case "wall-torch":
            return keeps(
                "mounted 2.4 m up the shrine's wall, over the blade, with no body",
                { hasBody: false },
            );
        case "god-rays":
        case "particle-area":
            return keeps("light and air, with nothing to strike", {
                hasBody: false,
            });
        default:
            return null;
    }
}

/** One blow on a prop: what struck it, the way it went, and the collider
 *  it met. */
export interface PropBlow {
    kind: HitKind;
    aimX: number;
    aimZ: number;
    colliderIndex: number;
}

/** What a blow did: whether it broke the prop, dropped it a stage, or
 *  broke one of its spans. */
export interface PropBlowResult {
    isBreak: boolean;
    isStageDrop: boolean;
    isSpanBreak: boolean;
}

/** A prop's colliders as it stood whole, kept at its first break so the
 *  restore can stand it again. */
export const IntactCollidersTrait = defineTrait("intactColliders", {
    colliders: (): readonly IntactCollider[] => [],
});

/** One collider's shape and place, as the restore puts it back. */
type IntactCollider = Pick<ColliderRecord, "shape" | "offset" | "trigger">;
type ColliderRecord = NonNullable<ReturnType<typeof readColliderList>>[number];

const readColliderList = (entity: Entity) =>
    readTrait(entity, ColliderTrait)?.colliders;

/** Keeps `entity`'s colliders as they stand, once. */
function keepIntact(authority: Authority, entity: Entity) {
    if (entity.has(IntactCollidersTrait)) return;
    const colliders = readColliderList(entity) ?? [];
    addOrSetTrait(authority, entity, IntactCollidersTrait, {
        colliders: colliders.map(({ shape, offset, trigger }) => ({
            shape,
            offset,
            trigger,
        })),
    });
}

const noBlow: PropBlowResult = {
    isBreak: false,
    isStageDrop: false,
    isSpanBreak: false,
};

/** The kinds of map object a scene lets break, where it names them: a
 *  scene whose kit draws only some kinds broken lists those, so no other
 *  prop loses its collision while it still stands drawn whole. With none
 *  in the world, every kind with a break rule breaks. */
export const BreakableKindsTrait = defineTrait("breakableKinds", {
    kinds: (): readonly string[] => [],
});

/** Whether the scene `world` holds lets a map object of `kind` break. */
function isBreakableKind(world: World, kind: string) {
    const holder = world.queryFirst(BreakableKindsTrait);
    const kinds = holder && readTrait(holder, BreakableKindsTrait)?.kinds;
    return !kinds || kinds.includes(kind);
}

/** Strikes the map object `entity` with `blow`: counts the blow at its
 *  kind's weight, drops it a stage or breaks it where the count reaches
 *  its rule's, and takes the collision of what broke. Outside a step, a
 *  test's or a devtools action's. */
export function strikeProp(
    authority: Authority,
    world: World,
    entity: Entity,
    blow: PropBlow,
): PropBlowResult {
    const placed = readTrait(entity, MapObjectTrait);
    const found =
        placed &&
        isBreakableKind(world, placed.kind) &&
        readBreakRule(placed.kind, placed.fields);
    const weight = blowWeights[blow.kind];
    if (!found || weight === 0) return noBlow;
    const struck = readTrait(entity, StruckTrait);
    const hits = (struck?.hits ?? 0) + weight;
    const wasBroken = struck?.isBroken ?? false;
    const colliders = readColliderList(entity) ?? [];
    let spans = struck?.spans ?? [];
    let isSpanBreak = false;
    const isSpan =
        found.spanHits > 0 &&
        (placed.kind !== "bridge" ||
            isBridgeRail(colliders[blow.colliderIndex]?.shape));
    if (isSpan) {
        const before = spans[blow.colliderIndex] ?? 0;
        const next = [...spans];
        for (let index = next.length; index < colliders.length; index++)
            next[index] = 0;
        next[blow.colliderIndex] = before + weight;
        spans = next;
        isSpanBreak =
            before < found.spanHits && before + weight >= found.spanHits;
    }
    let stage = 0;
    while (stage < found.stages.length && hits >= found.stages[stage])
        stage += 1;
    const isBroken = found.stages.length > 0 && stage >= found.stages.length;
    const isBreak = isBroken && !wasBroken;
    const isStageDrop = !isBroken && stage > (struck?.stage ?? 0);
    addOrSetTrait(authority, entity, StruckTrait, {
        hits,
        stage,
        isBroken,
        //  The last blow's way, which a lean and a fall follow, held once
        //  it is down.
        aimX: wasBroken ? (struck?.aimX ?? blow.aimX) : blow.aimX,
        aimZ: wasBroken ? (struck?.aimZ ?? blow.aimZ) : blow.aimZ,
        spans,
        brokenSpans: isSpanBreak
            ? [...(struck?.brokenSpans ?? []), blow.colliderIndex]
            : (struck?.brokenSpans ?? []),
        isSettled: struck?.isSettled ?? false,
    });
    if (isSpanBreak) {
        keepIntact(authority, entity);
        setCollider(
            authority,
            entity,
            { trigger: true },
            { index: blow.colliderIndex },
        );
    }
    if (isBreak) {
        keepIntact(authority, entity);
        colliders.forEach((_, index) => {
            if (index === 0 && found.stump) {
                const { radius, height } = found.stump;
                setCollider(authority, entity, {
                    shape: cylinder({ radius, height }),
                    offset: [0, height / 2, 0],
                });
                return;
            }
            setCollider(authority, entity, { trigger: true }, { index });
        });
        addDebris(authority, world, entity, found, blow);
    }
    return { isBreak, isStageDrop, isSpanBreak };
}

/** What fell from a broken prop, lying until it settles: the prop, its
 *  foot, the way it fell, how far, and the seconds since. */
export interface Debris {
    /** Null once the prop is gone from the world. */
    entity: Entity | null;
    x: number;
    z: number;
    aimX: number;
    aimZ: number;
    reach: number;
    seconds: number;
}

/** The world's lying debris, oldest first. */
export const DebrisTrait = defineTrait(
    "lyingDebris",
    { lying: (): readonly Debris[] => [] },
    { entities: ["lying.entity"] },
);

/** Lays `entity`'s debris; the next step settles the oldest where the
 *  cap is over. */
function addDebris(
    authority: Authority,
    world: World,
    entity: Entity,
    found: BreakRule,
    blow: PropBlow,
) {
    const holder = world.queryFirst(WorldMarksTrait);
    const at = entity.get(TransformTrait)?.position;
    if (!holder || !at) return;
    const length = measureLength(blow.aimX, blow.aimZ) || 1;
    addOrSetTrait(authority, holder, DebrisTrait, {
        lying: [
            ...(readTrait(holder, DebrisTrait)?.lying ?? []),
            {
                entity,
                x: at.x,
                z: at.z,
                aimX: blow.aimX / length,
                aimZ: blow.aimZ / length,
                reach: found.fallReach,
                seconds: 0,
            },
        ],
    });
}

/** The picture each material's debris settles into. */
const settledPictures: Partial<Record<SurfaceMaterial, MarkPicture>> = {
    [SurfaceMaterial.Wall]: MarkPicture.Rubble,
    [SurfaceMaterial.Rock]: MarkPicture.Rubble,
    [SurfaceMaterial.Stone]: MarkPicture.Rubble,
    [SurfaceMaterial.Straw]: MarkPicture.Flattened,
    [SurfaceMaterial.Lamp]: MarkPicture.Scrape,
};

/** Settles `debris` into a flat mark where it lay. */
function settleDebris(
    authority: Authority,
    world: World,
    write: MarkWrite,
    debris: Debris,
) {
    const { entity } = debris;
    if (!entity) return;
    const struck = readTrait(entity, StruckTrait);
    if (struck)
        setTrait(authority, entity, StruckTrait, {
            ...struck,
            isSettled: true,
        });
    const kind = readTrait(entity, MapObjectTrait)?.kind ?? "";
    const material = propMaterials[kind] ?? SurfaceMaterial.Wood;
    const picture = settledPictures[material] ?? MarkPicture.Splinters;
    //  A felled length lies along its fall, a burst round its foot.
    const along = debris.reach / 2;
    const x = debris.x + debris.aimX * along;
    const z = debris.z + debris.aimZ * along;
    const ground = readGround(world, write.map, x, z);
    if (!ground) return;
    addMark(write, {
        picture,
        material: ground.material,
        grass:
            picture === MarkPicture.Flattened
                ? GrassAnswer.Flatten
                : GrassAnswer.None,
        clearRadius: picture === MarkPicture.Flattened ? 0.6 : 0,
        x,
        y: ground.top + worldDamageTuning.groundLift,
        z,
        normalX: 0,
        normalY: 1,
        normalZ: 0,
        rollRadians: measureTurn(debris.aimX, debris.aimZ),
        size: Math.max(1.1, debris.reach * 0.6),
    });
}

/** Ages the lying debris: a toppling prop lands, with a thud and a mark
 *  where its top comes down, and debris past its seconds settles. */
function stepDebris(step: AuthoritativeStep, write: MarkWrite) {
    const held = readTrait(write.holder, DebrisTrait)?.lying;
    if (!held || held.length === 0) return;
    const lying: Debris[] = [];
    //  Over the cap, the oldest settle at once.
    const over = held.length - worldDamageTuning.mostDebris;
    held.forEach((debris, index) => {
        const seconds = debris.seconds + step.deltaSeconds;
        if (
            debris.entity &&
            debris.reach > 0 &&
            debris.seconds < toppleSeconds &&
            seconds >= toppleSeconds
        )
            markGroundIn(step, step.world, debris.entity, write, {
                x: debris.x + debris.aimX * debris.reach,
                z: debris.z + debris.aimZ * debris.reach,
                kind: HitKind.Fall,
                alongX: debris.aimX,
                alongZ: debris.aimZ,
            });
        if (index < over || seconds >= worldDamageTuning.debrisSeconds)
            settleDebris(step, step.world, write, debris);
        else lying.push({ ...debris, seconds });
    });
    setTrait(step, write.holder, DebrisTrait, { lying });
}

/** The marks' numbers. */
export const worldDamageTuning = {
    /** Marks standing at once, the oldest fading out first: a long fight's
     *  worth, about 80 swings, across the whole clearing. */
    mostMarks: 512,
    /** Seconds a mark the cap takes fades over. */
    fadeSeconds: 1.5,
    /** Metres a ground mark stands off the block's top, clear of a
     *  cobble's relief. */
    groundLift: 0.035,
    /** Metres a mark stands off a face it struck. */
    faceLift: 0.02,
    /** Metres a jump's fall must reach to mark the ground as it lands. */
    landingDrop: 0.3,
    /** Metres a sword's cut parts the grass round each point along its
     *  line. */
    cutRadius: 0.3,
    /** Metres Rootcleaver clears past each side of its lane. */
    laneMargin: 0.2,
    /** Metres round a mark a new blow counts as the same place. */
    placeRadius: 0.45,
    /** Metres off a mark a blow in its place lays a neighbour, not only
     *  wears it. */
    neighbourGap: 0.2,
    /** Marks one place holds, worn ones included. */
    mostPerPlace: 3,
    /** Blows a mark wears to, each growing and darkening it. */
    mostWear: 3,
    /** Its size's share each blow of wear adds. */
    wearGrowth: 0.2,
    /** Seconds what falls from a broken thing lies before it settles into
     *  a flat mark: a felled trunk, a crate's boards. */
    debrisSeconds: 8,
    /** Broken things whose debris lies at once; the oldest settles first. */
    mostDebris: 12,
    /** Weighted blows that bring a shrine wall's cell down a step. */
    wallBlowsPerStep: 4,
    /** Ground texels a sword's cut is across at its deepest: a blade's
     *  width, its depth in its dark core and its one pale lip. 1 to 3. */
    cutTexels: 2,
    /** Seconds a cut stays crisp after it lands. */
    freshSeconds: 4,
    /** Seconds a cut then weathers over to its faint scar. */
    weatherSeconds: 30,
    /** A weathered cut's strength, the share of its fresh look it keeps
     *  for good. */
    scarStrength: 0.3,
    /** A worn patch's strength over the ground under it. */
    wornStrength: 0.7,
    /** Metres round a new cut its crowd is counted in: about a square
     *  metre. */
    crowdRadius: 0.56,
    /** Cuts in a crowd, the new one included, past which the oldest
     *  weather at once, so only the newest read strongly. */
    crowdWeather: 3,
    /** Cuts in a crowd, the new one included, at which the older ones
     *  become one worn patch of their ground. */
    crowdWorn: 6,
    /** A worn patch's metres across. */
    wornSize: 1.25,
    /** Layers of overlapping ground marks, newest on top. */
    mostLayers: 12,
    /** Metres each layer stands over the one under it. */
    layerLift: 0.003,
};

/** Each map object's kind, as the kit names it, and what it is made of. */
export const propMaterials: Readonly<Record<string, SurfaceMaterial>> = {
    rock: SurfaceMaterial.Rock,
    grave: SurfaceMaterial.Rock,
    tree: SurfaceMaterial.Bark,
    "great-tree": SurfaceMaterial.Bark,
    root: SurfaceMaterial.Bark,
    stump: SurfaceMaterial.Bark,
    "gate-post": SurfaceMaterial.Wall,
    "ruined-cottage": SurfaceMaterial.Wall,
    house: SurfaceMaterial.Wall,
    well: SurfaceMaterial.Wall,
    signpost: SurfaceMaterial.Wood,
    bridge: SurfaceMaterial.Wood,
    fence: SurfaceMaterial.Wood,
    handcart: SurfaceMaterial.Wood,
    "mill-frame": SurfaceMaterial.Wood,
    "market-stall": SurfaceMaterial.Wood,
    "notice-board": SurfaceMaterial.Wood,
    crate: SurfaceMaterial.Crate,
    barrel: SurfaceMaterial.Crate,
    lamppost: SurfaceMaterial.Lamp,
    haystack: SurfaceMaterial.Straw,
    campfire: SurfaceMaterial.Fire,
    "wall-torch": SurfaceMaterial.Fire,
};

/** Each block of the village's set and the material it is from above. */
export const blockMaterials: Readonly<Record<string, SurfaceMaterial>> = {
    grass: SurfaceMaterial.Grass,
    lawn: SurfaceMaterial.Grass,
    meadow: SurfaceMaterial.Grass,
    grove: SurfaceMaterial.Grass,
    bank: SurfaceMaterial.Grass,
    fallow: SurfaceMaterial.Grass,
    stony: SurfaceMaterial.Grass,
    dirt: SurfaceMaterial.Dirt,
    forestFloor: SurfaceMaterial.Dirt,
    farmland: SurfaceMaterial.Dirt,
    cobblestone: SurfaceMaterial.Stone,
    pavers: SurfaceMaterial.Stone,
    brokenPavers: SurfaceMaterial.Stone,
    strayPavers: SurfaceMaterial.Dirt,
    stone: SurfaceMaterial.Stone,
    drystone: SurfaceMaterial.Stone,
    shrineWall: SurfaceMaterial.Stone,
    stairs: SurfaceMaterial.Stone,
    quay: SurfaceMaterial.Stone,
};

/** The blocks of dirt that grow blades: a hit marks the dirt as it marks
 *  any, and parts the blades over it as it parts grass. */
const overgrownBlocks: ReadonlySet<string> = new Set(["forestFloor"]);

/** One mark on the world: its picture, its variant and what it lies on,
 *  where, the way its face looks, its turn about that way, its metres
 *  across, the blows its place took since, the blades it parts and the
 *  metres round it they part, the seconds since it began to fade, -1
 *  while it stands, and the game seconds it was made at. */
export interface Mark {
    id: number;
    picture: MarkPicture;
    variant: number;
    material: SurfaceMaterial;
    grass: GrassAnswer;
    x: number;
    y: number;
    z: number;
    normalX: number;
    normalY: number;
    normalZ: number;
    rollRadians: number;
    size: number;
    wear: number;
    clearRadius: number;
    fadeSeconds: number;
    /** The game seconds it was made at, which its age is read from. */
    bornSeconds: number;
}

/** The marks the world keeps, oldest first, the next one's id, and the
 *  block map the ground is read from. */
export const WorldMarksTrait = defineTrait("worldMarks", {
    map: "",
    nextId: 1,
    marks: (): readonly Mark[] => [],
});

/** A surface struck: what it is, what struck it, where, the way its face
 *  looks and the way the blow went, and whether the blow broke a prop. The
 *  view plays the table's bursts and sound from it. */
export const SurfaceStruckEvent = defineEvent("surfaceStruck", {
    material: SurfaceMaterial.Grass,
    kind: HitKind.Slash,
    x: 0,
    y: 0,
    z: 0,
    normalX: 0,
    normalY: 1,
    normalZ: 0,
    aimX: 0,
    aimZ: 1,
    isBreak: false,
});

/** A character's jump, so its landing marks the ground: whether it is in
 *  the air and the highest its feet reached there. */
export const LandingTrait = defineTrait("landing", {
    isAirborne: false,
    peakY: 0,
});

const struckQuery = createQuery(StruckTrait);
const intactQuery = createQuery(IntactCollidersTrait);
const jumpers = createQuery(LandingTrait, TransformTrait);
const knocked = createQuery(GateRootTrait, TransformTrait);

/** The world's marks, oldest first; none where no `WorldDamage` stands. */
export function readMarks(world: World): readonly Mark[] {
    const holder = world.queryFirst(WorldMarksTrait);
    return (holder && readTrait(holder, WorldMarksTrait)?.marks) ?? [];
}

/** A round of cover a mark parts, its middle on the ground. */
export interface CutClearing {
    /** Its mark's id and its place along the cut. */
    key: string;
    x: number;
    z: number;
    radius: number;
}

/** Whether `mark` still parts the cover: one that fades gives it back. */
export const isParting = (mark: Mark) =>
    mark.clearRadius > 0 && mark.fadeSeconds < 0;

/** The cover `mark` parts: round a flattened mark's middle, and along a
 *  cut's line, a clearing a radius apart. */
export function readCutClearings(mark: Mark): CutClearing[] {
    const length = linePictures.has(mark.picture) ? mark.size * lineFill : 0;
    const count = Math.max(1, Math.round(length / mark.clearRadius));
    const turn = measureCardRadians(mark.picture, mark.rollRadians);
    return Array.from({ length: count }, (_, index) => {
        const along = ((index + 0.5) / count - 0.5) * length;
        return {
            key: `${mark.id}-${index}`,
            x: mark.x + cosine(turn) * along,
            z: mark.z - sine(turn) * along,
            radius: mark.clearRadius,
        };
    });
}

/** Whether one of `clearings` reaches a thing that stands `footprint`
 *  metres round (x, z). */
export const isCleared = (
    clearings: readonly CutClearing[],
    { x, z, footprint }: { x: number; z: number; footprint: number },
) =>
    clearings.some(
        (cut) => measureLength(cut.x - x, cut.z - z) <= cut.radius + footprint,
    );

/** One step's change of the marks: the list it writes once at its end,
 *  copied at its first change, so a quiet step copies nothing. */
interface MarkWrite {
    holder: Entity;
    map: string;
    nextId: number;
    marks: readonly Mark[];
    isChanged: boolean;
    /** The game seconds the change happens at. */
    seconds: number;
}

/** The marks to change, or null with no holder. */
function openMarks(world: World): MarkWrite | null {
    const holder = world.queryFirst(WorldMarksTrait);
    const held = holder && readTrait(holder, WorldMarksTrait);
    if (!holder || !held) return null;
    return {
        holder,
        map: held.map,
        nextId: held.nextId,
        marks: held.marks,
        isChanged: false,
        seconds: readGameSeconds(world),
    };
}

function closeMarks(authority: Authority, write: MarkWrite) {
    if (!write.isChanged) return;
    setTrait(authority, write.holder, WorldMarksTrait, {
        map: write.map,
        nextId: write.nextId,
        marks: write.marks,
    });
}

/** The place, facing and size a new mark takes. */
type MarkPlace = Omit<
    Mark,
    "id" | "variant" | "wear" | "fadeSeconds" | "bornSeconds"
>;

/** Pictures that never build up: the fissure's own cards and lips, laid
 *  end to end, and a broken prop's glass. */
const unbuilt = new Set([
    MarkPicture.Fissure,
    MarkPicture.Clods,
    MarkPicture.Rubble,
    MarkPicture.Shards,
]);

/** The metres across of the grass `found` parts round its mark's middle. */
function measureClearRadius(found: MarkRule) {
    if (found.grass === GrassAnswer.Flatten) return found.size / 2;
    if (found.grass === GrassAnswer.None) return 0;
    //  Rootcleaver mows its whole lane, a little wider, so its crack shows
    //  in tall grass.
    return found.mark === MarkPicture.Fissure
        ? cleaveFeel.laneWidth / 2 + worldDamageTuning.laneMargin
        : worldDamageTuning.cutRadius;
}

/** Whether two marks of one picture lie the same way: any two with no
 *  line do, and two lines within a sixteenth of a turn, either end first,
 *  so cuts that cross stay as crossed lines. */
const isSameWay = (
    mark: Pick<Mark, "picture" | "rollRadians">,
    place: Pick<Mark, "rollRadians">,
) =>
    !linePictures.has(mark.picture) ||
    Math.abs(sine(mark.rollRadians - place.rollRadians)) <
        sine(Math.PI / (4 * lineSlants));

/** Wears the place `place` lands on, as repeated blows read worse: the
 *  nearest mark of its picture there grows and darkens. Answers whether
 *  the place still takes the new mark beside it. */
function wearPlace(marks: Mark[], place: MarkPlace): boolean {
    let inPlace = 0;
    let nearest = -1;
    let nearestDistance = Infinity;
    let nearestSame = -1;
    let sameDistance = Infinity;
    marks.forEach((mark, index) => {
        if (
            mark.fadeSeconds >= 0 ||
            mark.material !== place.material ||
            unbuilt.has(mark.picture) ||
            mark.normalX * place.normalX +
                mark.normalY * place.normalY +
                mark.normalZ * place.normalZ <
                0.9
        )
            return;
        const distance = measureLength(
            measureLength(mark.x - place.x, mark.y - place.y),
            mark.z - place.z,
        );
        if (distance > worldDamageTuning.placeRadius) return;
        inPlace += 1;
        if (distance < nearestDistance) {
            nearest = index;
            nearestDistance = distance;
        }
        if (
            mark.picture === place.picture &&
            isSameWay(mark, place) &&
            distance < sameDistance
        ) {
            nearestSame = index;
            sameDistance = distance;
        }
    });
    const worn = nearestSame >= 0 ? nearestSame : nearest;
    const isFull = inPlace >= worldDamageTuning.mostPerPlace;
    //  A new picture beside the others, or a blow a little off the last,
    //  adds a neighbour while the place has room; else the mark it lands
    //  on wears.
    const isNeighbour =
        !isFull &&
        (nearestSame < 0 || sameDistance >= worldDamageTuning.neighbourGap);
    if (worn >= 0 && (nearestSame >= 0 || isFull)) {
        const mark = marks[worn];
        if (mark.wear < worldDamageTuning.mostWear)
            marks[worn] = { ...mark, wear: mark.wear + 1 };
    }
    return isNeighbour;
}

/** Adds a mark, worn into what its place already holds, and fades the
 *  oldest standing one out where the cap is full. A cut is never worn: it
 *  crowds the ground round it instead. `piece` names the look of a cut
 *  laid in pieces, in place of one picked by its place. */
function addMark(write: MarkWrite, place: MarkPlace, piece?: number) {
    //  A changed list is this step's own copy, never the trait's, so it may
    //  be written in place: the type cannot say which the list is.
    const marks = write.isChanged ? (write.marks as Mark[]) : [...write.marks];
    write.marks = marks;
    write.isChanged = true;
    const isLine = linePictures.has(place.picture);
    const builds =
        place.grass === GrassAnswer.None &&
        !unbuilt.has(place.picture) &&
        !isLine;
    if (builds && !wearPlace(marks, place)) return;
    let standing = 0;
    for (const mark of marks) if (mark.fadeSeconds < 0) standing += 1;
    for (let index = 0; index < marks.length; index += 1) {
        if (standing < worldDamageTuning.mostMarks) break;
        if (marks[index].fadeSeconds >= 0) continue;
        marks[index] = { ...marks[index], fadeSeconds: 0 };
        standing -= 1;
    }
    marks.push({
        ...place,
        id: write.nextId,
        variant:
            piece ?? readMarkVariant(place.picture, place.x, place.y, place.z),
        wear: 0,
        fadeSeconds: -1,
        bornSeconds: write.seconds,
    });
    write.nextId += 1;
    if (isLine) crowdCuts(write, marks);
}

//  A Link to the Past swaps a cut patch of grass for one cut tile, and
//  Hades keeps one Hallowed Ground at a time, so a spot struck again never
//  darkens past one state. Here a new cut among a few weathers the oldest
//  at once, and a crowd of them becomes one worn look of its ground.
/** Crowds the ground round the newest mark, a cut: past `crowdWeather`
 *  cuts there the oldest weather at once, and at `crowdWorn` the older
 *  ones fade into one worn patch, laid once, which the new cut draws
 *  over. */
function crowdCuts(write: MarkWrite, marks: Mark[]) {
    const { crowdRadius, crowdWeather, crowdWorn, wornSize } =
        worldDamageTuning;
    const cut = marks[marks.length - 1];
    const worn = wornPictures[cut.material];
    const crowd: number[] = [];
    let hasPatch = false;
    marks.forEach((mark, index) => {
        if (
            mark.fadeSeconds >= 0 ||
            mark.material !== cut.material ||
            mark.normalY < 0.5
        )
            return;
        const distance = measureLength(mark.x - cut.x, mark.z - cut.z);
        if (linePictures.has(mark.picture) && distance <= crowdRadius)
            crowd.push(index);
        if (mark.picture === worn && distance <= mark.size / 2) hasPatch = true;
    });
    if (worn && crowd.length >= crowdWorn) {
        let x = 0;
        let z = 0;
        const older = crowd.slice(0, -1);
        for (const index of older) {
            marks[index] = { ...marks[index], fadeSeconds: 0 };
            x += marks[index].x / older.length;
            z += marks[index].z / older.length;
        }
        if (hasPatch) return;
        const isGrass = cut.grass !== GrassAnswer.None;
        //  Laid under the new cut, which still reads on top of it.
        marks.splice(marks.length - 1, 0, {
            id: write.nextId,
            picture: worn,
            variant: readMarkVariant(worn, x, cut.y, z),
            material: cut.material,
            grass: isGrass ? GrassAnswer.Cut : GrassAnswer.None,
            x,
            y: cut.y,
            z,
            normalX: 0,
            normalY: 1,
            normalZ: 0,
            rollRadians: turnOf(write.nextId),
            size: wornSize,
            wear: 0,
            clearRadius: isGrass ? wornSize / 2 : 0,
            fadeSeconds: -1,
            bornSeconds: write.seconds,
        });
        write.nextId += 1;
        return;
    }
    if (crowd.length < crowdWeather) return;
    const { freshSeconds, weatherSeconds } = worldDamageTuning;
    const weathered = write.seconds - freshSeconds - weatherSeconds;
    for (const index of crowd.slice(0, crowd.length - (crowdWeather - 1)))
        if (marks[index].bornSeconds > weathered)
            marks[index] = { ...marks[index], bornSeconds: weathered };
}

/** Counts each fading mark's seconds on, and lets those faded out go. */
function fadeMarks(write: MarkWrite, deltaSeconds: number) {
    if (!write.marks.some((mark) => mark.fadeSeconds >= 0)) return;
    write.marks = write.marks
        .filter(
            (mark) =>
                mark.fadeSeconds < 0 ||
                mark.fadeSeconds + deltaSeconds < worldDamageTuning.fadeSeconds,
        )
        .map((mark) =>
            mark.fadeSeconds < 0
                ? mark
                : { ...mark, fadeSeconds: mark.fadeSeconds + deltaSeconds },
        );
    write.isChanged = true;
}

//  Scratch, written in place.
const probe = new Vector3();
const rayFrom = new Vector3();
const rayWay = new Vector3();
const fixedBodies = [RigidBodyType.Fixed];

/** The material of the block at (x, z) from above and its top, or null off
 *  the map. */
export function readGround(world: World, map: string, x: number, z: number) {
    const blockMap = findBlockMap(world, map);
    const found = blockMap && findBlockAt(blockMap, probe.set(x, 0, z));
    if (!found) return null;
    const material = found.water
        ? SurfaceMaterial.Water
        : blockMaterials[found.block];
    //  A struck stream answers at its surface, where its rings show, and
    //  its bed's top still says which ground a mark may lie on.
    const surface = found.water?.surface ?? found.top;
    return material
        ? {
              material,
              top: found.top,
              surface,
              isOvergrown: !found.water && overgrownBlocks.has(found.block),
          }
        : null;
}

/** The height a thing lands on at (x, z), a stream's surface over its
 *  bed: null off the map, or where no `WorldDamage` holds the map's
 *  name. */
export function findGroundY(world: World, x: number, z: number) {
    const map = findMarkedMap(world);
    if (!map) return null;
    return readGround(world, map, x, z)?.surface ?? null;
}

/** The name of the map a `WorldDamage` keeps the marks of, or null where
 *  none stands. */
export function findMarkedMap(world: World) {
    const holder = world.queryFirst(WorldMarksTrait);
    return (holder && readTrait(holder, WorldMarksTrait)?.map) || null;
}

/** The turn about +y that carries world x onto (x, z): atan2(-z, x),
 *  from the engine's arc cosine, which every engine rounds alike. */
const measureTurn = (x: number, z: number) => {
    const turn = arcCosine(x / (measureLength(x, z) || 1));
    return z > 0 ? -turn : turn;
};

/** A mark's turn about its face from its id: the golden angle, so marks
 *  side by side never repeat their turn, the same on every run. */
const turnOf = (id: number) => (id * 2.39996) % (Math.PI * 2);

/** What `markGround` takes: the point, what struck it, and the way along
 *  which a long mark lies, such as a gouge along a swing's line. */
export interface MarkGroundOptions {
    x: number;
    z: number;
    kind: HitKind;
    alongX?: number;
    alongZ?: number;
    /** The feet of what struck, so a raised block's top, a wall, is left
     *  to the blade's rays. */
    feetY?: number;
    /** The piece of a cut laid in pieces this mark is, which names its
     *  look. */
    piece?: number;
    /** Lays a mark on grass with no burst and no sound. */
    isQuiet?: boolean;
}

/** Marks the ground at (x, z) for a hit of `kind`: the mark the table
 *  gives the block's material there, flat on its top, unless it would
 *  hang over the block's edge, and the burst and sound it plays. Answers
 *  the material, or null where nothing was there. */
function markGroundIn(
    authority: Authority,
    world: World,
    entity: Entity,
    write: MarkWrite,
    {
        x,
        z,
        kind,
        alongX = 0,
        alongZ = 1,
        feetY,
        piece,
        isQuiet,
    }: MarkGroundOptions,
) {
    const ground = readGround(world, write.map, x, z);
    if (!ground) return null;
    if (feetY !== undefined && ground.top > feetY + 0.35) return null;
    const found = readMarkRule(ground.material, kind);
    if (!found) return null;
    if (!isQuiet || ground.material !== SurfaceMaterial.Grass)
        emitStruck(authority, entity, {
            material: ground.material,
            kind,
            x,
            y: ground.surface,
            z,
            normalX: 0,
            normalY: 1,
            normalZ: 0,
            aimX: alongX,
            aimZ: alongZ,
            isBreak: false,
        });
    if (!found.mark) return ground.material;
    //  A mark whose corners stand on another block's top, or another
    //  material, would hang over an edge or across a seam: it shrinks to
    //  half, and is left out where half overhangs too. A cut through grass
    //  and a cut's line run on across a seam, as the blade did.
    const isLine = linePictures.has(found.mark);
    const isFit = (size: number) =>
        corners.every(([cornerX, cornerZ]) => {
            const corner = readGround(
                world,
                write.map,
                x + cornerX * size * 0.4,
                z + cornerZ * size * 0.4,
            );
            return (
                !!corner &&
                Math.abs(corner.top - ground.top) <= 0.02 &&
                (corner.material === ground.material ||
                    found.grass !== GrassAnswer.None ||
                    isLine)
            );
        });
    const cover = ground.isOvergrown
        ? readMarkRule(SurfaceMaterial.Grass, kind)
        : found;
    const size = isFit(found.size)
        ? found.size
        : isFit(found.size / 2)
          ? found.size / 2
          : 0;
    if (size === 0) return ground.material;
    //  Its texels on the ground's own: a card of an odd count centred on a
    //  texel, an even one on a texel's corner.
    const shift = (Math.round(size * texelsPerMetre) % 2) / 2;
    const snap = (value: number) =>
        (Math.round(value * texelsPerMetre - shift) + shift) / texelsPerMetre;
    addMark(
        write,
        {
            picture: found.mark,
            material: ground.material,
            grass: cover?.grass ?? GrassAnswer.None,
            clearRadius: cover ? measureClearRadius(cover) : 0,
            x: snap(x),
            y: ground.top + worldDamageTuning.groundLift,
            z: snap(z),
            normalX: 0,
            normalY: 1,
            normalZ: 0,
            //  The picture's x axis along the blow, a face's normal its z.
            rollRadians:
                alongX === 0 && alongZ === 0
                    ? turnOf(write.nextId)
                    : measureTurn(alongX, alongZ),
            size,
        },
        piece,
    );
    return ground.material;
}

const corners = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
] as const;

/** The record a `SurfaceStruckEvent` carries. */
type StruckRecord = EventRecord<typeof SurfaceStruckEvent>;

const emitStruck = (
    authority: Authority,
    entity: Entity,
    record: StruckRecord,
) => emitEvent(authority, SurfaceStruckEvent, record, { entity });

/** What a ray along a blade met: a prop's or a wall's face. */
interface FaceHit {
    entity: Entity;
    material: SurfaceMaterial;
    x: number;
    y: number;
    z: number;
    normalX: number;
    normalY: number;
    normalZ: number;
    distance: number;
    colliderIndex: number;
}

/** Heights above the feet a blade's rays go at: the hip, where the sword
 *  meets a trunk or a wall, then the shin, for a low rock or a fire's
 *  ring. */
const bladeHeights = [0.6, 0.25];

/** The first prop or wall a blade from `from` along (x, z) meets within
 *  `reach`, or null. A body, a monster or a
 *  training post, is the fight's own and no surface. */
function castBlade(
    world: World,
    write: MarkWrite,
    from: { x: number; y: number; z: number },
    way: GroundPoint,
    reach: number,
    swinger: Entity,
): FaceHit | null {
    for (const height of bladeHeights) {
        rayFrom.set(from.x, from.y + height, from.z);
        rayWay.set(way.x, 0, way.z);
        const hit = castRay(world, {
            from: rayFrom,
            direction: rayWay,
            maxDistance: reach,
            ignore: [swinger],
            bodyTypes: fixedBodies,
        });
        if (!hit) continue;
        const entity = hit.entity;
        if (entity.has(TargetableTrait) || entity.has(CharacterTrait)) continue;
        const kind = readTrait(entity, MapObjectTrait)?.kind;
        let material = kind === undefined ? undefined : propMaterials[kind];
        if (material === undefined && kind === undefined) {
            //  A block's face: the block a hair inside it, a raised one
            //  above the feet being a wall.
            const inside = readGround(
                world,
                write.map,
                hit.point.x - hit.normal.x * 0.05,
                hit.point.z - hit.normal.z * 0.05,
            );
            //  Over its drawn top stands only the wall a blocked cell keeps
            //  the walkers off with, no face to mark.
            if (inside && inside.top > from.y + 0.2 && hit.point.y < inside.top)
                material =
                    inside.material === SurfaceMaterial.Stone
                        ? SurfaceMaterial.Wall
                        : inside.material;
        }
        if (material === undefined) continue;
        //  Level, so a card on a curved boulder stands upright.
        const level = measureLength(hit.normal.x, hit.normal.z) || 1;
        return {
            entity,
            material,
            x: hit.point.x,
            y: hit.point.y,
            z: hit.point.z,
            normalX: hit.normal.x / level,
            normalY: 0,
            normalZ: hit.normal.z / level,
            distance: hit.distance,
            colliderIndex: hit.colliderIndex,
        };
    }
    return null;
}

const faceFrom = new Vector3();
const faceWay = new Vector3();

/** The metres across a face mark of `size` takes on `hit`'s face: its
 *  size, or half where the face ends within it above or below, as a low
 *  wall's top does, so no mark hangs in the air; 0 where half overhangs
 *  too. */
function fitFace(world: World, hit: FaceHit, size: number) {
    //  A face struck from straight above has no way to stand a card on.
    if (hit.normalX === 0 && hit.normalZ === 0) return 0;
    faceWay.set(-hit.normalX, 0, -hit.normalZ);
    const isFit = (reach: number) =>
        [reach, -reach].every((up) => {
            faceFrom.set(
                hit.x + hit.normalX * 0.1,
                hit.y + up,
                hit.z + hit.normalZ * 0.1,
            );
            const found = castRay(world, {
                from: faceFrom,
                direction: faceWay,
                maxDistance: 0.25,
                bodyTypes: fixedBodies,
            });
            return found?.entity === hit.entity;
        });
    if (isFit(size * 0.4)) return size;
    return isFit(size * 0.2) ? size / 2 : 0;
}

/** Marks the face `hit` for a blow of `kind` along `aim`, and strikes the
 *  prop it belongs to: its shake, and its break on its last blow. */
function markFace(
    step: AuthoritativeStep,
    swinger: Entity,
    write: MarkWrite,
    hit: FaceHit,
    kind: HitKind,
    aim: GroundPoint,
) {
    const found = readMarkRule(hit.material, kind);
    if (!found) return;
    const blow = hit.entity.has(MapObjectTrait)
        ? strikeProp(step, step.world, hit.entity, {
              kind,
              aimX: aim.x,
              aimZ: aim.z,
              colliderIndex: hit.colliderIndex,
          })
        : strikeWall(step, write, hit, kind)
          ? wallDrop
          : noBlow;
    //  A lamp's glass goes on its first stage, the post on its last.
    const isGlass = hit.material === SurfaceMaterial.Lamp && blow.isStageDrop;
    const isBreak = blow.isBreak || blow.isSpanBreak || isGlass;
    emitStruck(step, swinger, {
        material: hit.material,
        kind,
        x: hit.x,
        y: hit.y,
        z: hit.z,
        normalX: hit.normalX,
        normalY: hit.normalY,
        normalZ: hit.normalZ,
        aimX: aim.x,
        aimZ: aim.z,
        isBreak,
    });
    //  A wall this blow brought down below the point struck keeps no mark.
    const isFallen =
        blow === wallDrop &&
        hit.y >=
            (readGround(
                step.world,
                write.map,
                hit.x - hit.normalX * 0.05,
                hit.z - hit.normalZ * 0.05,
            )?.top ?? 0);
    const size =
        found.mark && !isFallen ? fitFace(step.world, hit, found.size) : 0;
    if (found.mark && size > 0)
        addMark(write, {
            picture: found.mark,
            material: hit.material,
            grass: GrassAnswer.None,
            clearRadius: 0,
            x: hit.x + hit.normalX * worldDamageTuning.faceLift,
            y: hit.y,
            z: hit.z + hit.normalZ * worldDamageTuning.faceLift,
            normalX: hit.normalX,
            normalY: 0,
            normalZ: hit.normalZ,
            //  A chop's cut stands upright, a swing's lies across, each a
            //  little off true.
            rollRadians:
                (kind === HitKind.Chop ? Math.PI / 2 : 0) +
                (turnOf(write.nextId) % 0.5) -
                0.25,
            size,
        });
    if (!isGlass) return;
    //  The broken glass at the post's foot, on the side struck.
    const at = hit.entity.get(TransformTrait)?.position;
    if (!at) return;
    const ground = readGround(step.world, write.map, at.x, at.z);
    if (ground)
        addMark(write, {
            picture: breakMark.picture,
            material: ground.material,
            grass: GrassAnswer.None,
            clearRadius: 0,
            x: at.x + hit.normalX * 0.45,
            y: ground.top + worldDamageTuning.groundLift,
            z: at.z + hit.normalZ * 0.45,
            normalX: 0,
            normalY: 1,
            normalZ: 0,
            rollRadians: turnOf(write.nextId),
            size: breakMark.size,
        });
}

/** Each of the sword's moves by its kind of hit: the running cut, the
 *  cross cut, the rising diagonal and the rising cut slant as the diagonal
 *  does, and the thrust bites once at its tip. */
export const swingKinds: Readonly<Record<SwingName, HitKind>> = {
    [SwingName.Sweep]: HitKind.Slash,
    [SwingName.Chop]: HitKind.Chop,
    [SwingName.Diagonal]: HitKind.Diagonal,
    [SwingName.Plunge]: HitKind.Plunge,
    [SwingName.Spin]: HitKind.Spin,
    [SwingName.RunningCut]: HitKind.Slash,
    [SwingName.Thrust]: HitKind.Thrust,
    [SwingName.RisingDiagonal]: HitKind.Diagonal,
    [SwingName.CrossCut]: HitKind.Diagonal,
    [SwingName.RisingCut]: HitKind.Diagonal,
    [SwingName.HeavyCut]: HitKind.HeavyCut,
};

/** The sword's swings by their kind of hit. */
const swordKinds = [
    HitKind.Slash,
    HitKind.Chop,
    HitKind.Diagonal,
    HitKind.Thrust,
];
/** The swings that bite the ground once, at their arc's middle. */
const bites = new Set([HitKind.Chop, HitKind.Diagonal, HitKind.Thrust]);

/** Shares of a line's reach its ground cuts take along it. */
const lineShares = [0.45, 0.8];

const way = { x: 0, z: 0 };
const aimed = { x: 0, z: 0 };
const laneFrom = { x: 0, y: 0, z: 0 };
const struckFaces = new Set<string>();

/** The part of a swing its marks read: its shape and its size. */
type SwingArea = Pick<Attack, "shape" | "reach" | "arcRadians">;

/** A face's key, so a blow marks it once: a prop's body, which a wide arc
 *  meets at several normals round a trunk, or a wall's body and the way
 *  the face looks. */
const readFaceKey = (face: FaceHit) =>
    face.entity.has(MapObjectTrait)
        ? `${face.entity.id()}`
        : `${face.entity.id()}:${Math.round(face.normalX)}:${Math.round(face.normalZ)}`;

/** Marks everything `swing` from `swinger` along `aim` meets: each prop or
 *  wall its blade passes, once, and the ground under its arc, where a
 *  wall did not stop it first. */
function markSwing(
    step: AuthoritativeStep,
    write: MarkWrite,
    swinger: Entity,
    swing: SwingArea,
    kind: HitKind,
    aim: GroundPoint,
    start?: { x: number; y: number; z: number },
) {
    const from = start ?? swinger.get(TransformTrait)?.position;
    if (!from) return;
    struckFaces.clear();
    const isLine = swing.shape === SwingShape.Line;
    const shares = isLine ? [0] : swingShares;
    let hardMark: SurfaceMaterial | null = null;
    for (const share of shares) {
        const turn = share * swing.arcRadians;
        way.x = aim.x * cosine(turn) - aim.z * sine(turn);
        way.z = aim.x * sine(turn) + aim.z * cosine(turn);
        const face = castBlade(
            step.world,
            write,
            from,
            way,
            swing.reach,
            swinger,
        );
        //  One mark a prop, and one a wall's face, a swing.
        const faceKey = face && readFaceKey(face);
        if (face && faceKey && !struckFaces.has(faceKey)) {
            struckFaces.add(faceKey);
            markFace(step, swinger, write, face, kind, way);
        }
        //  The sweep's cut is laid along its own arc, below.
        if (kind === HitKind.Slash) continue;
        //  The ground the blade passes, short of what stopped it.
        const groundAt = isLine ? lineShares : [groundShare];
        for (const reachShare of groundAt) {
            const distance = swing.reach * reachShare;
            if (face && face.distance < distance) continue;
            const x = from.x + way.x * distance;
            const z = from.z + way.z * distance;
            const ground = readGround(step.world, write.map, x, z);
            if (!ground) continue;
            const found = readMarkRule(ground.material, kind);
            //  The first swing traces its cut under every point, and the
            //  chop and the diagonal bite once, at the arc's middle. A slab
            //  flattens grass under every point and takes one mark a swing
            //  on a hard surface, at the middle of its arc.
            const isHard = found?.grass === GrassAnswer.None;
            if (bites.has(kind) && share !== 0) continue;
            if (
                !swordKinds.includes(kind) &&
                isHard &&
                (hardMark !== null || Math.abs(share) > 0.25)
            )
                continue;
            const material = markGroundIn(step, step.world, swinger, write, {
                x,
                z,
                kind,
                //  An arc's gouge runs across the aim, a line's and a
                //  chop's along it, and the diagonal's slants from the
                //  right hand toward the left, where its blade comes down.
                alongX:
                    kind === HitKind.Diagonal
                        ? (way.x + way.z) * Math.SQRT1_2
                        : isLine ||
                            kind === HitKind.Chop ||
                            kind === HitKind.Thrust
                          ? way.x
                          : -way.z,
                alongZ:
                    kind === HitKind.Diagonal
                        ? (way.z - way.x) * Math.SQRT1_2
                        : isLine ||
                            kind === HitKind.Chop ||
                            kind === HitKind.Thrust
                          ? way.z
                          : way.x,
                feetY: from.y,
                //  Mows the whole arc, but throws tufts at its middle alone.
                isQuiet: kind === HitKind.TripleSlash && share !== 0,
            });
            if (isHard && material) hardMark = material;
        }
    }
    if (kind === HitKind.Slash) cutSweep(step, write, swinger, swing, aim);
}

/** Lays the sweep's cut under its slash, a piece at each of its shares,
 *  from where its blade comes in to where it leaves, the way the swing
 *  travels, each piece short of a wall that stopped the blade. */
function cutSweep(
    step: AuthoritativeStep,
    write: MarkWrite,
    swinger: Entity,
    swing: SwingArea,
    aim: GroundPoint,
) {
    const from = swinger.get(TransformTrait)?.position;
    if (!from) return;
    const distance = swing.reach * sweepShare;
    const travel = readSwingTravel(aim.x, aim.z);
    sweepShares.forEach((share, piece) => {
        const turn = travel * share * swing.arcRadians;
        way.x = aim.x * cosine(turn) - aim.z * sine(turn);
        way.z = aim.x * sine(turn) + aim.z * cosine(turn);
        const face = castBlade(
            step.world,
            write,
            from,
            way,
            swing.reach,
            swinger,
        );
        if (face && face.distance < distance) return;
        markGroundIn(step, step.world, swinger, write, {
            x: from.x + way.x * distance,
            z: from.z + way.z * distance,
            kind: HitKind.Slash,
            alongX: -way.z * travel,
            alongZ: way.x * travel,
            feetY: from.y,
            piece,
        });
    });
}

const empoweredSwing = { ...swings[0] };
const waveSwing = { ...swings[0] };

/** Marks what each sword swing met at its contact, and what an empowered
 *  finisher's wave met down its aim. */
function markSwords(step: AuthoritativeStep, write: MarkWrite) {
    for (const swung of readEvents(step, SwordSwungEvent)) {
        const plain = swings[swung.record.swing - 1];
        if (!plain || !swung.entity) continue;
        const { level } = swung.record;
        const swing =
            level > 0 ? empowerSwing(plain, level, empoweredSwing) : plain;
        const kind = swingKinds[plain.name];
        way.x = swung.record.aimX;
        way.z = swung.record.aimZ;
        markSwing(step, write, swung.entity, swing, kind, {
            x: way.x,
            z: way.z,
        });
        if (level === 0) continue;
        way.x = swung.record.aimX;
        way.z = swung.record.aimZ;
        markSwing(
            step,
            write,
            swung.entity,
            readWave(plain, level, waveSwing),
            kind,
            { x: way.x, z: way.z },
        );
    }
}

/** Marks what each Gate Root's sweep dragged its slab through. */
function markSweeps(step: AuthoritativeStep, write: MarkWrite) {
    for (const swept of readEvents(step, GateRootSweptEvent)) {
        if (!swept.entity) continue;
        markSwing(step, write, swept.entity, gateRootSweep, HitKind.Sweep, {
            x: swept.record.aimX,
            z: swept.record.aimZ,
        });
    }
}

/** Metres ahead of a dying Gate Root its slab comes down. */
const slabReach = 0.7;

/** Cracks the ground where each Gate Root's slab comes down as it dies,
 *  ahead of it along its last aim. */
function markFalls(step: AuthoritativeStep, write: MarkWrite) {
    for (const died of readEvents(step, DiedEvent)) {
        const root = died.entity && readTrait(died.entity, GateRootTrait);
        const at = died.entity?.get(TransformTrait)?.position;
        if (!died.entity || !root || !at) continue;
        markGroundIn(step, step.world, died.entity, write, {
            x: at.x + root.aimX * slabReach,
            z: at.z + root.aimZ * slabReach,
            kind: HitKind.Fall,
            alongX: root.aimX,
            alongZ: root.aimZ,
        });
    }
}

/** The knock each Gate Root last threw into a prop, by its count of
 *  staggers, so one knock strikes a prop once. */
const KnockStruckTrait = defineTrait("knockStruck", { staggers: -1 });

/** Strikes the prop a knocked-back Gate Root is thrown into, as a heavy
 *  body that breaks what it lands against. */
function markKnocks(step: AuthoritativeStep, write: MarkWrite) {
    readEach(step.world, knocked, ([state, transform], root) => {
        if (state.knockSeconds <= 0) return;
        if (readTrait(root, KnockStruckTrait)?.staggers === state.staggers)
            return;
        const speed = measureLength(state.knockX, state.knockZ);
        if (speed === 0) return;
        aimed.x = state.knockX / speed;
        aimed.z = state.knockZ / speed;
        const face = castBlade(
            step.world,
            write,
            transform.position,
            aimed,
            gateRootTuning.radius + 0.25,
            root,
        );
        if (!face?.entity.has(MapObjectTrait)) return;
        addOrSetTrait(step, root, KnockStruckTrait, {
            staggers: state.staggers,
        });
        markFace(step, root, write, face, HitKind.Sweep, aimed);
    });
}

/** Offsets across Rootcleaver's lane its rays go at, so a prop beside
 *  the split takes its share. */
const laneShares = [0, -0.45, 0.45];
/** Metres off the split its lips' rubble lies. */
const lipOffset = 0.55;

/** Marks what Rootcleaver's front ran through this step: a card on the
 *  ground for each metre it passed, and each prop or wall beside or across
 *  its lane, once, as the front first moves. */
function markCleaves(step: AuthoritativeStep, write: MarkWrite) {
    for (const advanced of readEvents(step, CleaveAdvancedEvent)) {
        const cleaver = advanced.entity;
        if (!cleaver) continue;
        const run = advanced.record;
        aimed.x = run.aimX;
        aimed.z = run.aimZ;
        if (run.startDistance === 0) {
            struckFaces.clear();
            for (const share of laneShares) {
                const offset = share * cleaveFeel.laneWidth;
                laneFrom.x = run.fromX + run.aimZ * offset;
                laneFrom.y = run.fromY;
                laneFrom.z = run.fromZ - run.aimX * offset;
                const face = castBlade(
                    step.world,
                    write,
                    laneFrom,
                    aimed,
                    //  A hair past the lane's end, so the wall that stopped it
                    //  takes the blow.
                    run.laneLength + 0.3,
                    cleaver,
                );
                const faceKey = face && readFaceKey(face);
                if (!face || !faceKey || struckFaces.has(faceKey)) continue;
                struckFaces.add(faceKey);
                markFace(step, cleaver, write, face, HitKind.Cleave, aimed);
            }
        }
        //  Each card's middle, half a card on from the last.
        const first =
            Math.ceil(
                (run.startDistance - cleaveCardSize / 2) / cleaveCardSize,
            ) *
                cleaveCardSize +
            cleaveCardSize / 2;
        for (
            let distance = Math.max(cleaveCardSize / 2, first);
            distance <= run.endDistance + 1e-6;
            distance += cleaveCardSize
        ) {
            const x = run.fromX + run.aimX * distance;
            const z = run.fromZ + run.aimZ * distance;
            markGroundIn(step, step.world, cleaver, write, {
                x,
                z,
                kind: HitKind.Cleave,
                alongX: run.aimX,
                alongZ: run.aimZ,
                feetY: run.fromY,
            });
            //  Every other card, past the first, leaves its lip's rubble,
            //  one side then the other.
            const card = Math.round(
                (distance - cleaveCardSize / 2) / cleaveCardSize,
            );
            if (card % 2 === 0 || !markEffects.lips) continue;
            const side = card % 4 === 1 ? lipOffset : -lipOffset;
            markGroundIn(step, step.world, cleaver, write, {
                x: x + run.aimZ * side,
                z: z - run.aimX * side,
                kind: HitKind.Heave,
                alongX: run.aimX,
                alongZ: run.aimZ,
                feetY: run.fromY,
            });
        }
    }
}

/** Each skill's kind of hit, by its hit's place in the skill, 0 up: its
 *  marks and its weight on a prop. Rootcleaver marks through its own
 *  event. */
export const skillKinds: Readonly<
    Partial<Record<SkillName, readonly HitKind[]>>
> = {
    [SkillName.DashCut]: [HitKind.DashCut],
    [SkillName.StaffBolt]: [HitKind.Bolt],
    [SkillName.StaffOrb]: [HitKind.Burst],
    [SkillName.FireBolt]: [HitKind.Bolt],
    [SkillName.Blink]: [HitKind.Burst],
    [SkillName.RuneCircle]: [HitKind.Burst, HitKind.Burst],
    [SkillName.TripleSlash]: [
        HitKind.TripleSlash,
        HitKind.TripleSlash,
        HitKind.TripleSlash,
        HitKind.TripleSlash,
        HitKind.HeavyCut,
    ],
    [SkillName.HopStrike]: [HitKind.Diagonal, HitKind.Chop],
};

/** Metres along a skill's line each of its ground cards covers. */
const skillCardSpacing = 0.75;
const skillFrom = { x: 0, y: 0, z: 0 };

/** Marks what each skill's blade passed: along a line, each prop or wall
 *  across it once and a cut every card's length; round an arc or a ring,
 *  as a swing of the sword marks. */
function markSkills(step: AuthoritativeStep, write: MarkWrite) {
    for (const swung of readEvents(step, SkillSwungEvent)) {
        const swinger = swung.entity;
        const run = swung.record;
        const kinds = skillKinds[run.skill];
        const kind = kinds?.[Math.min(run.hit, kinds.length - 1)];
        if (!swinger || kind === undefined) continue;
        aimed.x = run.aimX;
        aimed.z = run.aimZ;
        skillFrom.x = run.fromX;
        skillFrom.y = run.fromY;
        skillFrom.z = run.fromZ;
        if (run.shape !== SwingShape.Line) {
            markSwing(step, write, swinger, run, kind, aimed, skillFrom);
            continue;
        }
        struckFaces.clear();
        let reach = run.reach;
        for (const share of laneShares) {
            const offset = share * run.width;
            laneFrom.x = run.fromX + run.aimZ * offset;
            laneFrom.y = run.fromY;
            laneFrom.z = run.fromZ - run.aimX * offset;
            const face = castBlade(
                step.world,
                write,
                laneFrom,
                aimed,
                run.reach + 0.3,
                swinger,
            );
            const faceKey = face && readFaceKey(face);
            if (!face || !faceKey || struckFaces.has(faceKey)) continue;
            struckFaces.add(faceKey);
            if (share === 0) reach = Math.min(reach, face.distance);
            markFace(step, swinger, write, face, kind, aimed);
        }
        for (
            let distance = skillCardSpacing / 2;
            distance <= reach + 1e-6;
            distance += skillCardSpacing
        )
            markGroundIn(step, step.world, swinger, write, {
                x: run.fromX + run.aimX * distance,
                z: run.fromZ + run.aimZ * distance,
                kind,
                alongX: run.aimX,
                alongZ: run.aimZ,
                feetY: run.fromY,
            });
    }
}

/** Marks the ground under each jump that comes down from high enough. */
function markLandings(step: AuthoritativeStep, write: MarkWrite) {
    readEach(step.world, jumpers, ([landing, transform], character) => {
        const isGrounded = character.get(CharacterTrait)?.isGrounded ?? true;
        const y = transform.position.y;
        if (!isGrounded) {
            if (!landing.isAirborne || y > landing.peakY)
                setTrait(step, character, LandingTrait, {
                    isAirborne: true,
                    peakY: landing.isAirborne ? Math.max(y, landing.peakY) : y,
                });
            return;
        }
        if (!landing.isAirborne) return;
        setTrait(step, character, LandingTrait, {
            isAirborne: false,
            peakY: 0,
        });
        if (landing.peakY - y < worldDamageTuning.landingDrop) return;
        markGroundIn(step, step.world, character, write, {
            x: transform.position.x,
            z: transform.position.z,
            kind: HitKind.Landing,
        });
    });
}

/** Reads past the blows the marks answer while no marks stand, as
 *  between two maps' marks, so the next map's marks start from its own
 *  first blow rather than reading the wait's late. */
function passBlows(step: AuthoritativeStep) {
    readEvents(step, SwordSwungEvent);
    readEvents(step, GateRootSweptEvent);
    readEvents(step, DiedEvent);
    readEvents(step, CleaveAdvancedEvent);
    readEvents(step, SkillSwungEvent);
}

/** Steps the world's marks: each blow's, each landing's and each fall's,
 *  and the fade of those the cap took. */
function stepMarks(step: AuthoritativeStep) {
    const write = openMarks(step.world);
    if (!write) {
        passBlows(step);
        return;
    }
    fadeMarks(write, step.deltaSeconds);
    markSwords(step, write);
    markSweeps(step, write);
    markFalls(step, write);
    markLandings(step, write);
    markCleaves(step, write);
    markSkills(step, write);
    markKnocks(step, write);
    stepDebris(step, write);
    closeMarks(step, write);
}

/** Marks the ground at a point for a hit of `kind`, outside a step: a
 *  devtools action's scorch at the cursor. */
export function markGround(
    authority: Authority,
    world: World,
    options: MarkGroundOptions,
) {
    const write = openMarks(world);
    if (!write) return null;
    const material = markGroundIn(
        authority,
        world,
        write.holder,
        write,
        options,
    );
    closeMarks(authority, write);
    return material;
}

/** The block a raised wall of the shrine is built of, the one block a
 *  blow brings down: the map's edge and every floor stay. */
const breakableWall = "shrineWall";

/** A shrine wall's cell some blows struck: its place, its height before
 *  the first, and the weighted blows since. */
interface WallCell {
    column: number;
    row: number;
    height: number;
    hits: number;
}

/** The shrine wall cells blows have struck, so the restore stands them
 *  again. */
const WallBlowsTrait = defineTrait("wallBlows", {
    cells: (): readonly WallCell[] => [],
});

const wallDrop: PropBlowResult = {
    isBreak: true,
    isStageDrop: true,
    isSpanBreak: false,
};

//  Hades' Tartarus pillars and Diablo IV's staged doors come down a piece
//  at a time; a block wall comes down a step at a time, to the floor the
//  attacker stands on, so no blow digs a hole or opens the map's edge.
/** Counts `kind`'s blow on the shrine wall cell `hit` met, and lowers
 *  the cell a step at each `wallBlowsPerStep`. Answers whether it fell. */
function strikeWall(
    step: AuthoritativeStep,
    write: MarkWrite,
    hit: FaceHit,
    kind: HitKind,
) {
    const weight = blowWeights[kind];
    const blockMap = weight > 0 && findBlockMap(step.world, write.map);
    if (!blockMap) return false;
    const cell = findBlockAt(
        blockMap,
        probe.set(hit.x - hit.normalX * 0.05, 0, hit.z - hit.normalZ * 0.05),
    );

    if (cell?.block !== breakableWall) return false;
    //  The lookup answers in one record it reuses, so the wall's is copied
    //  before the floor's is read.
    const { column, row, height: was } = cell;
    const front = findBlockAt(
        blockMap,
        probe.set(hit.x + hit.normalX * 0.5, 0, hit.z + hit.normalZ * 0.5),
    );
    const floor = front?.height ?? was;
    const cells = readTrait(write.holder, WallBlowsTrait)?.cells ?? [];
    const held = cells.find(
        (each) => each.column === column && each.row === row,
    );
    const before = held?.hits ?? 0;
    const { wallBlowsPerStep } = worldDamageTuning;
    const steps =
        Math.floor((before + weight) / wallBlowsPerStep) -
        Math.floor(before / wallBlowsPerStep);
    const next: WallCell = {
        column,
        row,
        height: held?.height ?? was,
        hits: before + weight,
    };
    addOrSetTrait(step, write.holder, WallBlowsTrait, {
        cells: held
            ? cells.map((each) => (each === held ? next : each))
            : [...cells, next],
    });
    const height = Math.max(floor, was - steps);
    if (height === was) return false;
    setBlockCell(step, blockMap, { column, row, height });
    //  The marks on the courses that fell go with them.
    const top =
        findBlockAt(
            blockMap,
            probe.set(
                hit.x - hit.normalX * 0.05,
                0,
                hit.z - hit.normalZ * 0.05,
            ),
        )?.top ?? 0;
    const marks = write.marks.map((mark) => {
        if (mark.fadeSeconds >= 0 || mark.normalY > 0.5 || mark.y < top)
            return mark;
        const cell = findBlockAt(
            blockMap,
            probe.set(
                mark.x - mark.normalX * 0.1,
                0,
                mark.z - mark.normalZ * 0.1,
            ),
        );
        return cell?.column === column && cell.row === row
            ? { ...mark, fadeSeconds: 0 }
            : mark;
    });
    write.marks = marks;
    write.isChanged = true;
    return true;
}

/** Takes every mark and all debris at once, mends every struck prop and
 *  stands its collision again: the map as it started. */
export function restoreMap(authority: Authority, world: World) {
    const write = openMarks(world);
    if (write) {
        write.marks = [];
        write.isChanged = true;
        closeMarks(authority, write);
        if (write.holder.has(DebrisTrait))
            setTrait(authority, write.holder, DebrisTrait, { lying: [] });
        const blockMap = findBlockMap(world, write.map);
        const walls = readTrait(write.holder, WallBlowsTrait)?.cells ?? [];
        if (blockMap)
            for (const { column, row, height } of walls)
                setBlockCell(authority, blockMap, { column, row, height });
        if (walls.length > 0)
            setTrait(authority, write.holder, WallBlowsTrait, { cells: [] });
    }
    readEach(world, struckQuery, (_, entity) =>
        setTrait(authority, entity, StruckTrait, {
            hits: 0,
            stage: 0,
            isBroken: false,
            aimX: 0,
            aimZ: 1,
            spans: [],
            brokenSpans: [],
            isSettled: false,
        }),
    );
    readEach(world, intactQuery, ([intact], entity) =>
        intact.colliders.forEach(({ shape, offset, trigger }, index) =>
            setCollider(
                authority,
                entity,
                { shape, offset, trigger },
                { index },
            ),
        ),
    );
}

/** Metres between the points `fillMarks` tries across the map. */
const fillSpacing = 1.25;

/** Fills the map to the cap with a chop's mark at every point of a grid,
 *  the cost's worst case: a long fight's marks everywhere. Answers how
 *  many it laid. */
export function fillMarks(authority: Authority, world: World) {
    const write = openMarks(world);
    if (!write) return 0;
    let laid = 0;
    for (
        let z = -12;
        z < 22 && laid < worldDamageTuning.mostMarks;
        z += fillSpacing
    )
        for (
            let x = -20;
            x < 20 && laid < worldDamageTuning.mostMarks;
            x += fillSpacing
        ) {
            const before = write.nextId;
            markGroundIn(authority, world, write.holder, write, {
                x,
                z,
                kind: HitKind.Chop,
                alongX: sine(x + z),
                alongZ: cosine(x + z),
            });
            if (write.nextId !== before) laid++;
        }
    closeMarks(authority, write);
    return laid;
}

/** The world's marks and the props' blows: sword swings, Gate Root sweeps
 *  and falls, and landings mark what they meet, with `WorldDamage` in the
 *  scene to hold and draw them. */
export const worldDamage = definePlugin(() => ({
    name: "world-damage",
    requires: [characters, gateRoots],
    onCharacterSpawn: ({ writer, character }) => {
        addOrSetTrait(writer, character, LandingTrait, {
            isAirborne: false,
            peakY: 0,
        });
    },
    systems: [
        defineSystem({
            name: "marks",
            phase: Phase.Rules,
            after: [gateRoots.systems.acts, gateRoots.systems.deaths],
            run: stepMarks,
        }),
    ],
}));
