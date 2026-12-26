import {
    characterAdventurer,
    characterAdventurerCaptain,
    characterAdventurerFarmer,
    characterAdventurerScarecrow,
    characterAdventurerScarecrowMillpond,
    characterBaker,
    characterCaptain,
    characterElder,
    characterElderSanta,
    characterFarmer,
    characterGuard,
    characterMiller,
    characterMiner,
    characterMinerSanta,
    characterSmith,
    characterSmithSanta,
    characterScarecrow,
    characterScarecrowMillpond,
    characterVillagerBraid,
    characterVillagerBraidSanta,
    characterVillagerVest,
    characterVillagerVestSanta,
} from "@spawnite/assets/sprites";
import adventurerData from "@spawnite/assets/sprites/characters/character-adventurer.json";
import bakerData from "@spawnite/assets/sprites/characters/character-baker.json";
import captainData from "@spawnite/assets/sprites/characters/character-captain.json";
import elderData from "@spawnite/assets/sprites/characters/character-elder.json";
import elderSantaData from "@spawnite/assets/sprites/characters/character-elder-santa.json";
import farmerData from "@spawnite/assets/sprites/characters/character-farmer.json";
import guardData from "@spawnite/assets/sprites/characters/character-guard.json";
import millerData from "@spawnite/assets/sprites/characters/character-miller.json";
import minerData from "@spawnite/assets/sprites/characters/character-miner.json";
import minerSantaData from "@spawnite/assets/sprites/characters/character-miner-santa.json";
import smithData from "@spawnite/assets/sprites/characters/character-smith.json";
import smithSantaData from "@spawnite/assets/sprites/characters/character-smith-santa.json";
import scarecrowData from "@spawnite/assets/sprites/characters/character-scarecrow.json";
import scarecrowMillpondData from "@spawnite/assets/sprites/characters/character-scarecrow-millpond.json";
import villagerBraidData from "@spawnite/assets/sprites/characters/character-villager-braid.json";
import villagerBraidSantaData from "@spawnite/assets/sprites/characters/character-villager-braid-santa.json";
import villagerVestData from "@spawnite/assets/sprites/characters/character-villager-vest.json";
import villagerVestSantaData from "@spawnite/assets/sprites/characters/character-villager-vest-santa.json";
import {
    ClipLoopMode,
    defineSpriteSheet,
    type SpriteClip,
    type SpriteDataClipOptions,
    type SpriteRecolor,
    type SpriteRecolorOption,
    type SpriteSheet,
} from "@spawnite/engine/2d";
import { Color, SRGBColorSpace } from "three";
import { hash32 } from "@spawnite/engine";
import {
    CharacterTrait,
    ControlledTrait,
    OneShotClipTrait,
    playClip,
    readSecondsSince,
    SteerTrait,
    type Authority,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    characterPalette,
    type ClothRamp,
    type EyeRamp,
    type HairRamp,
    pickIndex,
    requireOneOf,
    requireSeed,
    type SkinRamp,
} from "./painters/characters";
import {
    type FigureClip,
    readFigureClips,
    walkCycleSeconds,
} from "./painters/figure";
import { footstepMark } from "./strides";

//  A preset is a role a character's look starts from, as RPG Maker's
//  generator starts from a base and Roblox's HumanoidDescription from a
//  bundle; never "player", which names the person.
export enum CharacterPreset {
    Adventurer = "adventurer",
    Villager = "villager",
    Elder = "elder",
    Guard = "guard",
    Farmer = "farmer",
    Miller = "miller",
    Baker = "baker",
    Miner = "miner",
    Smith = "smith",
    /** The farmer dressed as a harbour captain: a look a player wears,
     *  with every act the farmer's sheet draws. */
    Captain = "captain",
    /** The farmer dressed as a scarecrow, with every act the farmer's
     *  sheet draws. */
    Scarecrow = "scarecrow",
}
export enum HairStyle {
    /** Bald, a ring of hair at the sides. */
    None = "none",
    Short = "short",
    Tousled = "tousled",
    Long = "long",
    Bun = "bun",
}
export enum HatStyle {
    None = "none",
    Helmet = "helmet",
    Straw = "straw",
    Hood = "hood",
    Kerchief = "kerchief",
    /** A soft flat cap, as a miller wears. */
    Cap = "cap",
    /** A red Santa hat with a white fur band and a pompom, which a look
     *  names for the Christmas season. */
    Santa = "santa",
}
export enum TopStyle {
    Tunic = "tunic",
    Jacket = "jacket",
    Dress = "dress",
    Robe = "robe",
    Tabard = "tabard",
}
export enum BeardStyle {
    None = "none",
    Short = "short",
    Long = "long",
}

/** A character's parts, flat as Roblox's `HumanoidDescription`: what a
 *  drawn character wears, which its options pick it by. */
export interface CharacterParts {
    preset: CharacterPreset;
    skin: SkinRamp;
    eyes: EyeRamp;
    hair: HairStyle;
    hairColor: HairRamp;
    beard: BeardStyle;
    hat: HatStyle;
    hatColor: ClothRamp;
    top: TopStyle;
    topColor: ClothRamp;
    /** The shirt under a jacket, and a collar at a tunic's neck. */
    shirtColor: ClothRamp;
    bottomColor: ClothRamp;
    bootsColor: ClothRamp;
    beltColor: ClothRamp;
}

/** What `defineCharacterSheet` takes: a preset, the seed that picks one
 *  of its drawn characters, and any part named outright, which keeps only
 *  the characters wearing it. */
export interface CharacterSheetOptions extends Partial<
    Omit<CharacterParts, "preset" | "hair" | "beard" | "hat" | "top">
> {
    preset: CharacterPreset | `${CharacterPreset}`;
    /** A whole number: one seed gives the same character on every page
     *  and in every game, so a village is set by its seeds. */
    seed: number;
    hair?: HairStyle | `${HairStyle}`;
    beard?: BeardStyle | `${BeardStyle}`;
    hat?: HatStyle | `${HatStyle}`;
    top?: TopStyle | `${TopStyle}`;
}

/** The acts a character swings a tool for: the axe's chop, the
 *  pickaxe's mine and the hammer's build. */
export enum SwingAct {
    Chop = "chop",
    Mine = "mine",
    Build = "build",
}

/** A drawn character's swing clips, one each way for each act, such as
 *  `chop-left`, which `playClip(step, character, "chop")` plays the way it
 *  faces. */
export type SwingClip = `${SwingAct}-${"down" | "left" | "right" | "up"}`;

//  Stardew Valley's farmer chops in 0.475 s and its axe lands 0.19 s in;
//  the blow here lands as the strike shows, 0.18 s in, so the tree and
//  its sound answer the body, not the press.
/** Seconds each of a swing's three drawn frames shows: the tool raised
 *  over the head, the strike, and the recovery. */
export const swingFrameSeconds = {
    raise: 0.18,
    strike: 0.12,
    recover: 0.16,
} as const;

/** The mark a swing clip carries on its strike, where a look lands the
 *  blow with `useClipMark`. */
export const swingStrikeMark = "hit";

/** The swing clips of a drawn sheet: three frames each way for each act,
 *  played once, with a `hit` mark on the strike. */
function readSwingClips() {
    const { raise, strike, recover } = swingFrameSeconds;
    const clips = {} as Record<SwingClip, SpriteDataClipOptions>;
    for (const act of Object.values(SwingAct))
        for (const way of ["down", "left", "right", "up"] as const)
            clips[`${act}-${way}`] = {
                frames: [0, 1, 2].map((pose) => `${act}-${way}-${pose}`),
                durationSeconds: [raise, strike, recover],
                loop: ClipLoopMode.Once,
                marks: { [swingStrikeMark]: 1 },
            };
    return clips;
}

/** The acts a character's body plays in the field and at a counter: a
 *  stoop to the ground to sow, harvest or weed, a can's pour, a hoe's
 *  stroke, a hand-over, and a cheer, both arms up, at a gathering. */
export enum FieldAct {
    Stoop = "stoop",
    Pour = "pour",
    Till = "till",
    HandOver = "hand-over",
    Cheer = "cheer",
}

/** The ways every sheet draws a field row. */
const fieldWays = ["down", "left", "up"] as const;

/** A drawn character's field clips, one each way for each act, such as
 *  `stoop-down`, which `playClip(step, character, "stoop")` plays the way it
 *  faces, and its carry, a walk with a crate held at the chest, and the
 *  crate held standing. */
export type FieldClip =
    `${FieldAct | "carry" | "carry-idle"}-${(typeof fieldWays)[number]}`;

/** A field clip's right, which a sheet draws where its costume wears
 *  something on one side; without it, the left plays mirrored. */
export type FieldRightClip = `${FieldAct | "carry" | "carry-idle"}-right`;

/** The four ways between the facing rows, which a sheet may draw a still
 *  and a walk row for, as the farmer's does. */
const diagonalWays = [
    "down-left",
    "down-right",
    "up-left",
    "up-right",
] as const;

/** A diagonal's idle, walk and run, which a sheet that draws the diagonal
 *  carries beside the facing rows' clips. */
export type DiagonalClip =
    `${"idle" | "walk" | "run"}-${(typeof diagonalWays)[number]}`;

/** A way a sheet's rows may face: a facing row's or a diagonal's. */
export type RowWay =
    "down" | "left" | "right" | "up" | (typeof diagonalWays)[number];

/** The ways `sheet`'s rows face, as `CharacterSprite`'s `directions`:
 *  eight where it draws a diagonal's walk or run, four otherwise. */
export const readSheetDirections = (sheet: SpriteSheet) =>
    diagonalWays.some(
        (way) =>
            Object.hasOwn(sheet.clips, `walk-${way}`) ||
            Object.hasOwn(sheet.clips, `run-${way}`),
    )
        ? 8
        : 4;

//  Stardew Valley's farmer plants and harvests in one crouch of about
//  0.4 s and holds its can's pour for about 0.6 s; Harvest Moon's crouch
//  is the same. The contact frame, the hand at the soil, the can tipped,
//  the hoe in the ground or the arms held out, is the middle of three.
/** Seconds each of a field act's three drawn frames shows: the reach,
 *  the contact and the return, and where its contact lands. */
export const fieldFrameSeconds: Record<
    FieldAct,
    readonly [number, number, number]
> = {
    [FieldAct.Stoop]: [0.14, 0.24, 0.16],
    [FieldAct.Pour]: [0.16, 0.56, 0.16],
    [FieldAct.Till]: [
        swingFrameSeconds.raise,
        swingFrameSeconds.strike,
        swingFrameSeconds.recover,
    ],
    [FieldAct.HandOver]: [0.16, 0.26, 0.16],
    //  Animal Crossing's islanders crouch and spring with both arms up,
    //  and hold the top of the hop longest.
    [FieldAct.Cheer]: [0.14, 0.4, 0.18],
};

/** Seconds from a field act's start to its contact, and to its end. */
export function measureFieldAct(act: FieldAct) {
    const [reach, contact, back] = fieldFrameSeconds[act];
    return { contactSeconds: reach, seconds: reach + contact + back };
}

const isFieldAct = (act: FieldAct | SwingAct): act is FieldAct =>
    act in fieldFrameSeconds;

/** Seconds a swing shows, from the raise to the end of its recovery. */
const swingSeconds =
    swingFrameSeconds.raise +
    swingFrameSeconds.strike +
    swingFrameSeconds.recover;

/** Seconds `act` shows, from its first frame to the end of its last. */
const readActSeconds = (act: FieldAct | SwingAct) =>
    isFieldAct(act) ? measureFieldAct(act).seconds : swingSeconds;

const swingActs: readonly string[] = Object.values(SwingAct);

//  Stardew Valley takes no tool press while the farmer's swing plays, so
//  each swing that lands shows its strike: a press during one is dropped.
/** Whether `swinger`'s last swing still plays, from its clip's start in
 *  game seconds. */
export function isSwinging(world: World, swinger: Entity) {
    const play = swinger.get(OneShotClipTrait);
    return (
        !!play &&
        swingActs.includes(play.name) &&
        readSecondsSince(world, play.atSeconds) < swingSeconds
    );
}

//  A run-time check: an `Entity` carries no type of the traits it holds,
//  and a game may add or remove control at any step.
/** Whether an act is playable on `actor`: anything not controlled, or a
 *  controlled character the controller moves, whose move the act holds.
 *  A controlled prop, such as a cart a player drives, takes none. */
export const isActPlayable = (actor: Entity) =>
    !actor.has(ControlledTrait) ||
    (actor.has(SteerTrait) && actor.has(CharacterTrait));

//  Stardew Valley, Harvest Moon and Animal Crossing root the farmer while
//  a tool's act plays, and drop a move pressed meanwhile.
/** Plays `act` with `character`'s body the way it faces, and returns the
 *  play's number. A player's character stands through it: its move is
 *  held until the act's last frame, and a move still held walks on the
 *  tick after. Any other character, such as a villager, plays it unheld,
 *  since what walks it holds it. */
export function playAct(
    authority: Authority,
    character: Entity,
    act: FieldAct | SwingAct,
) {
    if (!character.has(ControlledTrait))
        return playClip(authority, character, act);
    //  A drawn body declares no clip length to the step, so the act's own
    //  seconds end the lock, as they end its frames.
    return playClip(authority, character, act, {
        lockMovement: true,
        end: readActSeconds(act),
    });
}

/** The field clips of a drawn sheet: three frames each way for each act,
 *  played once with a `contact` mark on the middle, the carry's eight
 *  steps looped at the walk's rate and cycle, and its passing step held,
 *  feet together, as the crate held standing. The right is read from the
 *  sheet where it draws one. */
function readFieldClips({ frames }: DrawnCharacter["data"]) {
    //  Filled for every way below; the right only where the sheet draws it.
    const clips = {} as Record<FieldClip, SpriteDataClipOptions> &
        Partial<Record<FieldRightClip, SpriteDataClipOptions>>;
    const isRightDrawn = Object.hasOwn(frames, "carry-right-0");
    for (const way of isRightDrawn
        ? [...fieldWays, "right" as const]
        : fieldWays) {
        for (const act of Object.values(FieldAct))
            clips[`${act}-${way}`] = {
                frames: [0, 1, 2].map((pose) => `${act}-${way}-${pose}`),
                durationSeconds: [...fieldFrameSeconds[act]],
                loop: ClipLoopMode.Once,
                marks: { contact: 1 },
            };
        clips[`carry-${way}`] = {
            frames: Array.from(
                { length: 8 },
                (_, pose) => `carry-${way}-${pose}`,
            ),
            durationSeconds: 1 / 8,
        };
        clips[`carry-idle-${way}`] = { frames: [`carry-${way}-2`] };
    }
    return clips;
}

/** A clip for each row a sheet draws beyond the kit's own acts, such as a
 *  game's `sweep-left`, played once at its frames' drawn durations, so a
 *  game's `playClip` names it with no change here. A two-frame
 *  `jump-<way>` row gives the sprite's `jump`, its rise, and its
 *  `fall`, the frame after. */
function readDrawnRowClips({ frames }: DrawnCharacter["data"]) {
    const clips: Record<string, SpriteDataClipOptions> = {};
    for (const name of Object.keys(frames)) {
        const row = /^(.+-(?:down|left|right|up))-0$/.exec(name)?.[1];
        if (!row) continue;
        const names: string[] = [];
        while (Object.hasOwn(frames, `${row}-${names.length}`))
            names.push(`${row}-${names.length}`);
        clips[row] = {
            frames: names,
            durationSeconds: names.map(
                (frame) => (frames[frame].duration ?? 100) / 1000,
            ),
            loop: ClipLoopMode.Once,
        };
        const jump = /^jump-(.+)$/.exec(row);
        if (jump && names.length === 2) {
            clips[row] = { frames: [names[0]] };
            clips[`fall-${jump[1]}`] = { frames: [names[1]] };
        }
    }
    return clips;
}

/** The walk and the run of each way whose sheet draws a `walk-<way>` or a
 *  `run-<way>` row, such as the farmer's 24 walk frames a way or the
 *  adventurer's 8 run frames, with a `footstep` mark on each contact, its
 *  first frame and its middle one. A walk row gives its way the walk and,
 *  with no run row, the run on the walk's frames, one cycle as long as the
 *  eight-frame walk's at the walk's and the run's rates. A run row gives
 *  the run, one cycle at the run's rate. `walkCycleDistance` and each
 *  way's `runCycleDistance`, the ground one cycle's feet cover, give the
 *  clips their `strideSpeed`, so each plays at its own frames per metre. A way
 *  with neither row keeps its facing row's walk. A held thing's
 *  `<thing>-idle-<way>`, `<thing>-walk-<way>` and `<thing>-run-<way>`
 *  rows loop the same way, the walk at the walk's stride, and the run at
 *  its own stride in `carriedRunCycleDistance` where drawn with one, and
 *  at the bare run's otherwise. Throws, naming the
 *  frame, for a row not numbered from 0 with no gap. */
export function readWalkClips(
    { frames }: DrawnCharacter["data"],
    walkCycleDistance?: number,
    runCycleDistance?: Readonly<Partial<Record<RowWay, number>>>,
    carriedRunCycleDistance?: DrawnCharacter["carriedRunCycleDistance"],
) {
    //  ponytail: two shapes of walk, the facing row's eight frames and a
    //  walk row of its own; one shape once every cast sheet is redrawn with
    //  a walk row.
    const clips: Partial<
        Record<FigureClip | DiagonalClip, SpriteDataClipOptions>
    > = {};
    //  A held thing's rows, such as `staff-idle-right` and
    //  `staff-run-right`, loop as the bare idle, walk and run do, the run
    //  at its own stride or its way's.
    const carried: Record<string, SpriteDataClipOptions> = {};
    const carries = new Set(
        Object.keys(frames).flatMap(
            (name) =>
                /^(.+)-(?:idle|walk|run)-[a-z-]+-\d+$/.exec(name)?.[1] ?? [],
        ),
    );
    //  A diagonal idles on its one drawn still.
    for (const way of diagonalWays)
        if (Object.hasOwn(frames, `${way}-0`))
            clips[`idle-${way}`] = { frames: [`${way}-0`] };
    for (const way of [
        "down",
        "left",
        "right",
        "up",
        ...diagonalWays,
    ] as const) {
        const walk = readCycleRow(frames, `walk-${way}-`);
        const run = readCycleRow(frames, `run-${way}-`);
        if (walk) {
            clips[`walk-${way}`] = readCycleClip(
                walk,
                walkCycleSeconds.walk,
                walkCycleDistance,
            );
            clips[`run-${way}`] = readCycleClip(
                walk,
                walkCycleSeconds.run,
                walkCycleDistance,
            );
        }
        if (run)
            clips[`run-${way}`] = readCycleClip(
                run,
                walkCycleSeconds.run,
                runCycleDistance?.[way],
            );
        for (const carry of carries) {
            const idle = readCycleRow(frames, `${carry}-idle-${way}-`);
            if (idle)
                carried[`${carry}-idle-${way}`] = {
                    frames: idle,
                    durationSeconds: idle.map(
                        (frame) => (frames[frame].duration ?? 100) / 1000,
                    ),
                };
            const carryWalk = readCycleRow(frames, `${carry}-walk-${way}-`);
            if (carryWalk)
                carried[`${carry}-walk-${way}`] = readCycleClip(
                    carryWalk,
                    walkCycleSeconds.walk,
                    walkCycleDistance,
                );
            const carryRun = readCycleRow(frames, `${carry}-run-${way}-`);
            if (carryRun)
                carried[`${carry}-run-${way}`] = readCycleClip(
                    carryRun,
                    walkCycleSeconds.run,
                    carriedRunCycleDistance?.[carry]?.[way] ??
                        runCycleDistance?.[way],
                );
        }
    }
    return { ...clips, ...carried };
}

/** The frames of the row `<prefix><pose>`, numbered from 0, or none where
 *  the sheet draws no such row. Throws, naming the frame, for a row not
 *  numbered from 0 with no gap. */
function readCycleRow(
    frames: DrawnCharacter["data"]["frames"],
    prefix: string,
) {
    //  Numbered frames only, so `walk-up-` counts none of `walk-up-right-`.
    const count = Object.keys(frames).filter(
        (name) =>
            /^\d+$/.test(name.slice(prefix.length)) && name.startsWith(prefix),
    ).length;
    if (!count) return undefined;
    const row = Array.from({ length: count }, (_, pose) => `${prefix}${pose}`);
    const missing = row.find((name) => !Object.hasOwn(frames, name));
    if (missing)
        throw new Error(
            `defineCharacterSheet: the sheet draws ${count} ${prefix} frames but no ${missing}: number its row from 0 with no gap`,
        );
    return row;
}

/** A cycle's clip: `row` in one cycle of `cycleSeconds`, with a `footstep`
 *  mark on each contact, and the `strideSpeed` its feet's `cycleDistance`
 *  gives, where known. */
function readCycleClip(
    row: string[],
    cycleSeconds: number,
    cycleDistance: number | undefined,
): SpriteDataClipOptions {
    return {
        frames: row,
        durationSeconds: cycleSeconds / row.length,
        //  A cycle starts on a contact and lands the other foot halfway,
        //  as the eight-frame walk's contact, down, passing and high point
        //  run on each leg.
        marks: { [footstepMark]: [0, Math.floor(row.length / 2)] },
        ...(cycleDistance !== undefined && {
            strideSpeed: cycleDistance / cycleSeconds,
        }),
    };
}

/** A character's sheet and the parts it wears. */
export interface CharacterSheet extends SpriteSheet<
    FigureClip | SwingClip | FieldClip
> {
    /** Its clips, the field rows' right among them where it draws one. */
    readonly clips: SpriteSheet<FigureClip | SwingClip | FieldClip>["clips"] &
        Readonly<Partial<Record<FieldRightClip | DiagonalClip, SpriteClip>>>;
    /** Every character is drawn as an image file, so a portrait can cut
     *  from it. */
    readonly image: string;
    readonly parts: Readonly<CharacterParts>;
    /** The recolor that dresses its top, and its trim, in
     *  `parts.topColor`, which its sprite and its portrait draw; undefined
     *  where the drawing wears it as painted. */
    readonly recolor: SpriteRecolorOption | undefined;
    /** Its top's main tone as drawn, before `recolor`, as `#rrggbb`: what
     *  a swatch of its colour paints through `recolor`. Undefined where
     *  the drawing names none. */
    readonly topTone: string | undefined;
}

/** A character's frame in texels, 2 m square at 64 a metre. */
export const characterFrameSize = 128;

//  Octopath and Triangle Strategy draw their figures finer than the
//  ground they stand on, and Unity's Pixels Per Unit is set per sprite.
//  Each drawing keeps the grid Codex drew it on, 99 to 123 texels from
//  crown to sole, so each sheet takes its own texels a metre: its figure's
//  rows over the height it stands, about 1.7 m, under a camera that does
//  not snap.
/** A drawn character: its sheet in the shared asset library, the image's
 *  URL and its Aseprite frames, its texels a metre and the parts it
 *  wears. */
interface DrawnCharacter {
    image: string;
    data: {
        readonly frames: Readonly<
            Record<string, { readonly duration?: number }>
        >;
    };
    pixelsPerMetre: number;
    /** The ground one cycle of its walk row covers, two steps, measured
     *  off the drawing: a planted foot's texels back from one contact to
     *  the next over the texels a metre. Left out, its walk plays at its
     *  own pace. */
    walkCycleDistance?: number;
    /** The ground one cycle of each `run-<way>` row covers, where it
     *  draws them, measured as the walk's: each row is drawn on its own,
     *  so each has its own stride. A row left out plays at its own pace. */
    runCycleDistance?: Readonly<Partial<Record<RowWay, number>>>;
    /** The ground one cycle of each held thing's `<thing>-run-<way>` row
     *  covers, by the thing, where it is drawn with a stride of its own.
     *  A way left out takes the bare run's. */
    carriedRunCycleDistance?: Readonly<
        Record<string, Readonly<Partial<Record<RowWay, number>>>>
    >;
    parts: Readonly<CharacterParts>;
    /** The other colours its top takes, where its cloth's hues stand
     *  apart from the rest of the drawing. */
    topColors?: TopColors;
    /** Its top's main tone as drawn, as `#rrggbb`, measured off its
     *  down-0 frame: the commonest lit tone of the cloth, past the shade. */
    topTone?: string;
    /** The side drawn as the other mirrored, as the sheet's option of the
     *  name says, where a held thing shows which hand holds it. */
    mirroredSide?: SpriteSheet["mirroredSide"];
    /** Whether it is its preset dressed in an outfit a player wears, which
     *  a seed never picks while an undressed drawing fits the parts named,
     *  so it is drawn only for a look that names its parts. */
    isDressed?: boolean;
}

//  Pokémon's trainer classes and RPG Maker's generator dress one drawing
//  in several colours, where Stardew Valley draws each villager its own
//  sheet; a recolor in the sprite's draw costs no copy of the image.
/** The colours a drawing's top takes besides the one it was drawn in:
 *  the hues its cloth is painted in, and each colour with the brightness
 *  it needs over the drawing's shading. A seed picks the same colour in
 *  every build while the list stays as it is; a colour added moves some
 *  seeds to another. */
interface TopColors {
    hueRange: readonly [number, number];
    colors: Partial<Record<ClothRamp, number>>;
    /** Colours worn only where a look names them, which no seed picks. */
    namedOnly?: readonly ClothRamp[];
    /** A second part dressed in the top's colour, such as a hat band. */
    trim?: TopTrim;
}

//  Pokémon's trainers and Stardew Valley's farmer wear a hat or a scarf
//  in the shirt's colour; the trim's hues may share a darker outline's,
//  so it takes a least saturation too.
/** The hues of a drawing's trim, and the least saturation a pixel of
 *  them takes the colour at, above the outline's. */
interface TopTrim {
    hueRange: readonly [number, number];
    minSaturation: number;
}

/** The parts every drawn character shares unless it says otherwise. */
const plain = {
    skin: "skin-fair",
    eyes: "eyes-brown",
    beard: BeardStyle.None,
    hat: HatStyle.None,
    hatColor: "cream",
    shirtColor: "cream",
    bottomColor: "brown",
    bootsColor: "leather",
    beltColor: "leather",
} as const satisfies Partial<CharacterParts>;

/** The farmer's parts, which his outfit dresses the adventurer in too. */
const farmerParts = {
    ...plain,
    preset: CharacterPreset.Farmer,
    hair: HairStyle.Tousled,
    hairColor: "hair-brown",
    hat: HatStyle.Straw,
    hatColor: "straw",
    top: TopStyle.Tunic,
    topColor: "blue",
} as const satisfies CharacterParts;

//  The tunic, hues 207° to 223°, left of the watering can's water at 202°
//  and 230°; one dark edge of a drop, at 211°, takes the colour. The hat's
//  red band, hues 358° to 5° at saturation 0.86 and over, above the
//  outline's 0.57 in the same red.
/** The farmer's other tunic colours, on his sheet and on the adventurer
 *  dressed as him alike. */
const farmerTopColors: TopColors = {
    hueRange: [0.575, 0.62],
    colors: { red: 1, plum: 1, teal: 1, green: 0.8 },
    namedOnly: ["green"],
    trim: { hueRange: [0.995, 0.015], minSaturation: 0.8 },
};

/** The captain's parts. */
const captainParts = {
    ...plain,
    preset: CharacterPreset.Captain,
    hair: HairStyle.Tousled,
    hairColor: "hair-brown",
    hat: HatStyle.Cap,
    hatColor: "cream",
    top: TopStyle.Jacket,
    topColor: "blue",
    shirtColor: "cream",
} as const satisfies CharacterParts;

/** The scarecrow's parts. */
const scarecrowParts = {
    ...plain,
    preset: CharacterPreset.Scarecrow,
    hair: HairStyle.Tousled,
    hairColor: "hair-brown",
    hat: HatStyle.Straw,
    hatColor: "straw",
    top: TopStyle.Tunic,
    topColor: "slate",
    beltColor: "straw",
} as const satisfies CharacterParts;

/** The scarecrow's parts in Millpond teal, its hat teal too. */
const scarecrowMillpondParts = {
    ...scarecrowParts,
    hatColor: "teal",
    topColor: "teal",
} as const satisfies CharacterParts;

/** The adventurer's grid and strides, which every sheet of it shares, the
 *  ones dressed in an outfit included. */
const adventurerStride = {
    //  101 rows, 1.75 m.
    pixelsPerMetre: 58,
    //  The farmer's facing walk: 32 texels a step.
    walkCycleDistance: (2 * 32) / 58,
    //  Its run, each way drawn on its own: a planted heel from contact to
    //  the flat foot, then its toe to push-off, moves back 25.25 texels a
    //  frame on the left run and 26.75 on the right, so 202 and 214
    //  texels in 8 frames. The front and back runs show no stride, so
    //  they take the mean.
    runCycleDistance: {
        left: 202 / 58,
        right: 214 / 58,
        down: 208 / 58,
        up: 208 / 58,
        //  The diagonals take the mean too, until each is measured.
        "down-right": 208 / 58,
        "down-left": 208 / 58,
        "up-right": 208 / 58,
        "up-left": 208 / 58,
    },
    //  The staff run, drawn with a longer stride so it plays slower: its
    //  right row's heel and toe move back 29.5 texels a frame, 236 in 8
    //  frames, and its left row mirrors it. The front and back rows take
    //  the same.
    carriedRunCycleDistance: {
        staff: {
            left: 236 / 58,
            right: 236 / 58,
            down: 236 / 58,
            up: 236 / 58,
            "down-right": 236 / 58,
            "down-left": 236 / 58,
            "up-right": 236 / 58,
            "up-left": 236 / 58,
        },
    },
    //  Its lefts are its rights mirrored, the sword in the left hand,
    //  and its front and back rows hold it in the right hand.
    mirroredSide: "left",
} as const satisfies Partial<DrawnCharacter>;

/** The villager in a braid and a dress, which its drawing in a Santa
 *  hat copies but for its sheet and its hat. */
const villagerBraid = {
    image: characterVillagerBraid,
    data: villagerBraidData,
    //  110 rows, 1.65 m.
    pixelsPerMetre: 67,
    parts: {
        ...plain,
        preset: CharacterPreset.Villager,
        hair: HairStyle.Long,
        hairColor: "hair-brown",
        top: TopStyle.Dress,
        topColor: "green",
    },
    //  The dress, hues 55° to 125°; the hair, the boots and the belt's
    //  browns sit below it.
    topColors: {
        hueRange: [0.15, 0.35],
        colors: { blue: 1, plum: 1, olive: 1.15 },
    },
} as const satisfies DrawnCharacter;

/** The villager in a vest and a tunic, which its drawing in a Santa
 *  hat copies but for its sheet and its hat. */
const villagerVest = {
    image: characterVillagerVest,
    data: villagerVestData,
    //  99 rows, 1.72 m.
    pixelsPerMetre: 58,
    parts: {
        ...plain,
        preset: CharacterPreset.Villager,
        hair: HairStyle.Short,
        hairColor: "hair-black",
        top: TopStyle.Tunic,
        topColor: "teal",
        bottomColor: "slate",
    },
    //  The tunic, hues 140° to 210°; the vest's and the trousers'
    //  browns sit below it.
    topColors: {
        hueRange: [0.39, 0.58],
        colors: { red: 1, olive: 1.1, plum: 1 },
    },
} as const satisfies DrawnCharacter;

/** The mine's own miner, which its drawing in a Santa hat copies but for
 *  its sheet and its hat. */
const miner = {
    //  A miner of the mine's own, dressed apart from the village's
    //  dresses and tunics: no cap, so her braid shows, and a short tool
    //  apron over dust-grey and charcoal.
    image: characterMiner,
    data: minerData,
    //  108 rows, 1.66 m.
    pixelsPerMetre: 65,
    parts: {
        ...plain,
        preset: CharacterPreset.Miner,
        hair: HairStyle.Long,
        hairColor: "hair-chestnut",
        top: TopStyle.Tunic,
        topColor: "slate",
        shirtColor: "slate",
        bottomColor: "slate",
    },
} as const satisfies DrawnCharacter;

/** The smith, which its drawing in a Santa hat copies but for its sheet
 *  and its hat. */
const smith = {
    //  A smith in a long dark leather apron over rolled sleeves, as
    //  Stardew Valley's Clint and Moonlighter's Andrei dress, so he
    //  reads apart from the miller's pale apron and the miner's short
    //  one.
    image: characterSmith,
    data: smithData,
    //  108 rows, 1.74 m.
    pixelsPerMetre: 62,
    parts: {
        ...plain,
        preset: CharacterPreset.Smith,
        hair: HairStyle.None,
        hairColor: "hair-black",
        beard: BeardStyle.Short,
        top: TopStyle.Tunic,
        topColor: "red",
        shirtColor: "red",
    },
} as const satisfies DrawnCharacter;

/** The elder, which its drawing in a Santa hat copies but for its sheet
 *  and its hat. */
const elder = {
    image: characterElder,
    data: elderData,
    //  123 rows, 1.68 m.
    pixelsPerMetre: 73,
    parts: {
        ...plain,
        preset: CharacterPreset.Elder,
        hair: HairStyle.Long,
        hairColor: "hair-grey",
        beard: BeardStyle.Long,
        top: TopStyle.Robe,
        topColor: "brown",
        beltColor: "red",
    },
} as const satisfies DrawnCharacter;

/** `character` drawn again in a Santa hat, on `image` and its `data`:
 *  dressed, so a seed picks it only where the hat is named. */
const inSantaHat = (
    character: DrawnCharacter,
    image: string,
    data: DrawnCharacter["data"],
): DrawnCharacter => ({
    ...character,
    image,
    data,
    parts: { ...character.parts, hat: HatStyle.Santa, hatColor: "red" },
    isDressed: true,
});

//  Each sheet is Codex's drawing of a character of ours, sampled 1:1 from
//  its art-pixel grid and quantized per material, kept in the shared
//  asset library under the platform licence, so the kit carries code
//  alone. The library packs the frames, so a frame's place is read from
//  the JSON and never from a grid. They face down, left, right and up, the
//  right drawn where a costume wears something on one side. Each way has
//  an idle, breathing a texel up, then an eight-frame walk, the contact,
//  down, passing and high point on each leg, as Octopath Traveler's and
//  Eastward's casts walk, where RPG Maker draws four. A chop, a mine and a
//  hammer's build each way are in cells of 192 by 176 round the tool. A
//  sheet may add a longer walk each way, such as the farmer's 24 frames,
//  which its walk and run play in place of the facing eight.
const drawnCharacters: readonly DrawnCharacter[] = [
    {
        image: characterFarmer,
        data: farmerData,
        //  103 rows, 1.75 m.
        pixelsPerMetre: 59,
        //  Seen from the side, a planted foot slides 32 texels back
        //  between the two contacts, 0.54 m a step.
        walkCycleDistance: (2 * 32) / 59,
        parts: farmerParts,
        topColors: farmerTopColors,
        topTone: "#4c7ba4",
    },
    {
        //  The farmer's face, hair and body in a captain's cap and pea
        //  coat, on the farmer's frames, rows and names.
        image: characterCaptain,
        data: captainData,
        //  103 rows, as the farmer.
        pixelsPerMetre: 59,
        //  A planted foot, followed along the sole row of both side walks,
        //  slides 1.28 times as far as the farmer's: 82 texels a cycle.
        walkCycleDistance: 82 / 59,
        parts: captainParts,
    },
    {
        //  The farmer's face, hair and body in a scarecrow's hat and
        //  patched tunic, on the farmer's frames, rows and names.
        image: characterScarecrow,
        data: scarecrowData,
        //  The farmer's 59 texels a metre, so the body stands his 103
        //  rows; the hat's tip takes the idle to 108 to 113.
        pixelsPerMetre: 59,
        //  A planted foot, followed along the sole row of both side walks,
        //  slides 1.2 times as far as the farmer's: 77 texels a cycle.
        walkCycleDistance: 77 / 59,
        parts: scarecrowParts,
        topTone: "#6682a2",
    },
    {
        //  The same Scarecrow in a teal tunic and a teal cloth hat, its
        //  own drawing, since its patches and straw share the cloth's
        //  hues and no hue range recolours the cloth alone.
        image: characterScarecrowMillpond,
        data: scarecrowMillpondData,
        pixelsPerMetre: 59,
        walkCycleDistance: 77 / 59,
        parts: scarecrowMillpondParts,
        topTone: "#519493",
    },
    {
        //  The farmer bare-headed, in teal and charcoal.
        image: characterAdventurer,
        data: adventurerData,
        ...adventurerStride,
        parts: {
            ...plain,
            preset: CharacterPreset.Adventurer,
            hair: HairStyle.Tousled,
            hairColor: "hair-brown",
            top: TopStyle.Tunic,
            topColor: "teal",
            bottomColor: "slate",
        },
    },
    //  The adventurer in each outfit a player wears, frame for frame its
    //  own sheet, so its weapon layers fit, dressed by
    //  packages/assets/scripts/outfit-sheet.mjs in the outfit's head, hat
    //  and cloth. Each names the outfit's parts, so a look in the outfit
    //  picks it. The bake packs each on the bare adventurer's layout, so
    //  each reads its data and only its image is its own, fetched when
    //  worn: the first load carries no outfit.
    {
        image: characterAdventurerFarmer,
        data: adventurerData,
        ...adventurerStride,
        parts: { ...farmerParts, preset: CharacterPreset.Adventurer },
        topColors: farmerTopColors,
        topTone: "#4c7ba4",
        isDressed: true,
    },
    {
        image: characterAdventurerCaptain,
        data: adventurerData,
        ...adventurerStride,
        parts: { ...captainParts, preset: CharacterPreset.Adventurer },
        isDressed: true,
    },
    {
        image: characterAdventurerScarecrow,
        data: adventurerData,
        ...adventurerStride,
        parts: { ...scarecrowParts, preset: CharacterPreset.Adventurer },
        topTone: "#6682a2",
        isDressed: true,
    },
    {
        image: characterAdventurerScarecrowMillpond,
        data: adventurerData,
        ...adventurerStride,
        parts: {
            ...scarecrowMillpondParts,
            preset: CharacterPreset.Adventurer,
        },
        topTone: "#519493",
        isDressed: true,
    },
    {
        image: characterMiller,
        data: millerData,
        //  105 rows, 1.72 m.
        pixelsPerMetre: 61,
        parts: {
            ...plain,
            preset: CharacterPreset.Miller,
            hair: HairStyle.Short,
            hairColor: "hair-grey",
            beard: BeardStyle.Short,
            hat: HatStyle.Cap,
            hatColor: "slate",
            top: TopStyle.Tunic,
            topColor: "ochre",
        },
    },
    {
        image: characterBaker,
        data: bakerData,
        //  111 rows, 1.65 m.
        pixelsPerMetre: 67,
        parts: {
            ...plain,
            preset: CharacterPreset.Baker,
            hair: HairStyle.Bun,
            hairColor: "hair-chestnut",
            hat: HatStyle.Kerchief,
            hatColor: "cream",
            top: TopStyle.Dress,
            topColor: "red",
        },
    },
    miner,
    inSantaHat(miner, characterMinerSanta, minerSantaData),
    smith,
    inSantaHat(smith, characterSmithSanta, smithSantaData),
    villagerBraid,
    villagerVest,
    inSantaHat(
        villagerBraid,
        characterVillagerBraidSanta,
        villagerBraidSantaData,
    ),
    inSantaHat(villagerVest, characterVillagerVestSanta, villagerVestSantaData),
    elder,
    inSantaHat(elder, characterElderSanta, elderSantaData),
    {
        image: characterGuard,
        data: guardData,
        //  114 rows, 1.8 m.
        pixelsPerMetre: 63,
        parts: {
            ...plain,
            preset: CharacterPreset.Guard,
            hair: HairStyle.Short,
            hat: HatStyle.Helmet,
            hatColor: "metal",
            hairColor: "hair-brown",
            top: TopStyle.Tabard,
            topColor: "blue",
            shirtColor: "metal",
            bottomColor: "slate",
        },
        //  The tabard, hues 209° to 245°; its gold trim, the mail and the
        //  helmet keep their own.
        topColors: { hueRange: [0.58, 0.68], colors: { red: 1, green: 1 } },
    },
];

const rampNames = Object.keys(characterPalette.ramps);
const cloths = rampNames.filter(
    (name) => !/^(skin|hair|eyes|coat)-|^outline$/.test(name),
);
/** The values each part takes, which a named part is checked against. */
const optionValues: Readonly<
    Record<keyof Omit<CharacterParts, "preset">, readonly string[]>
> = {
    skin: rampNames.filter((name) => name.startsWith("skin-")),
    eyes: rampNames.filter((name) => name.startsWith("eyes-")),
    hair: Object.values(HairStyle),
    hairColor: rampNames.filter((name) => name.startsWith("hair-")),
    beard: Object.values(BeardStyle),
    hat: Object.values(HatStyle),
    hatColor: cloths,
    top: Object.values(TopStyle),
    topColor: cloths,
    shirtColor: cloths,
    bottomColor: cloths,
    bootsColor: cloths,
    beltColor: cloths,
};

/** The top colours `character` wears: the one it was drawn in first. */
const readTopColors = ({ parts, topColors }: DrawnCharacter) => [
    parts.topColor,
    ...(Object.keys(topColors?.colors ?? {}) as ClothRamp[]),
];

//  FNV-1a's lowest bit is the parity of every character it hashed, so
//  `pickIndex`'s even counts for two parts of one seed share it: a seed's
//  drawing would fix half its colours. The colour reads the hash's high
//  bits, which its multiplies mix, and leaves every drawing's pick as it
//  was.
/** The index of the top colour `seed` dresses a drawing in, of `count`. */
const pickTopColor = (seed: number, count: number) =>
    (hash32(`${String(seed)}:top`) >>> 16) % count;

/** The hue of `ramp`'s middle tone, as its file stores it. */
function readRampHue(ramp: ClothRamp) {
    const tone = characterPalette.ramps[ramp][2];
    return new Color(tone).getHSL({ h: 0, s: 0, l: 0 }, SRGBColorSpace).h;
}

/** The recolor that dresses a drawing's top, and its trim where it has
 *  one, in `color`. */
function readTopRecolor(
    { hueRange, trim }: TopColors,
    color: ClothRamp,
    brightness: number,
): SpriteRecolorOption {
    const hue = readRampHue(color);
    const top: SpriteRecolor = { hueRange, hue, brightness };
    return trim ? [top, { ...trim, hue, brightness }] : top;
}

/** Whether any drawing of `kind` wears `hat`, so a look may name it, such
 *  as a season's hat on whoever is drawn in it. A kind that is no preset,
 *  such as a critter, wears none. */
export const isHatDrawn = (kind: string, hat: HatStyle | `${HatStyle}`) =>
    drawnCharacters.some(
        (character) =>
            character.parts.preset === kind && character.parts.hat === hat,
    );

/** The drawn character a preset, a seed and the parts named pick, and the
 *  colour its top wears. Throws, naming the option and what it takes, for
 *  a preset or a seed it does not draw, and for a part none of the
 *  preset's characters wears. */
function pickDrawnCharacter(options: CharacterSheetOptions) {
    const preset = requireOneOf(
        "preset",
        options.preset,
        Object.values(CharacterPreset),
    );
    requireSeed(options.seed);
    let drawn = drawnCharacters.filter(
        (character) => character.parts.preset === preset,
    );
    for (const name of Object.keys(
        optionValues,
    ) as (keyof typeof optionValues)[]) {
        const given = options[name];
        if (given === undefined) continue;
        requireOneOf(name, given, optionValues[name]);
        const wears = (character: DrawnCharacter) =>
            name === "topColor"
                ? (readTopColors(character) as string[]).includes(given)
                : character.parts[name] === given;
        const wearing = drawn.filter(wears);
        if (!wearing.length)
            throw new Error(
                `No drawn ${preset} wears the ${name} "${given}": give one of ${[...new Set(drawn.flatMap((character) => (name === "topColor" ? readTopColors(character) : [character.parts[name]])))].join(", ")}, or leave it out.`,
            );
        drawn = wearing;
    }
    //  A seed picks among the undressed drawings that fit, so a look that
    //  names no outfit's parts never comes out dressed.
    const undressed = drawn.filter((character) => !character.isDressed);
    if (undressed.length) drawn = undressed;
    const character = drawn[pickIndex(options.seed, "drawn", drawn.length)];
    const colors = readTopColors(character).filter(
        (color) => !character.topColors?.namedOnly?.includes(color),
    );
    const topColor =
        options.topColor ?? colors[pickTopColor(options.seed, colors.length)];
    const brightness = character.topColors?.colors[topColor];
    const recolor: SpriteRecolorOption | undefined =
        character.topColors && brightness !== undefined
            ? readTopRecolor(character.topColors, topColor, brightness)
            : undefined;
    return { character, topColor, recolor };
}

/** Declares a character's sheet at module scope: one of its preset's
 *  drawn characters, picked by the seed and the parts named. It has 10
 *  frames facing each of down, left, right and up, idle 2 and walk 8, in
 *  cells of 128 by 128 texels at its own texels a metre, so it stands
 *  about 1.7 m, and a three-frame chop, mine and build each way.
 *  Its clips play in `<CharacterSprite directions={readSheetDirections(sheet)} />`:
 *  idle at a seeded 0.5 to 0.62 of 2.5 frames a second, walk at 8 and run,
 *  the walk's frames, at 13. A sheet that draws a `walk-<way>` row, as the
 *  farmer's does in 24 frames, walks and runs on it, one cycle as long as
 *  the eight frames', and a diagonal it lacks plays the nearest row it
 *  draws. `playClip` plays `chop`, `mine` or `build` once the way
 *  it faces. A villager's or a guard's top takes one of its drawing's
 *  colours by the seed, the same on every page, or `topColor` named
 *  outright, and its `recolor` dresses the sprite in it. Throws, naming
 *  the option, for a preset, a part or a seed it does not draw. */
export function defineCharacterSheet(
    options: CharacterSheetOptions,
): CharacterSheet {
    const { character, topColor, recolor } = pickDrawnCharacter(options);
    const {
        image,
        data,
        pixelsPerMetre,
        parts,
        walkCycleDistance,
        runCycleDistance,
        carriedRunCycleDistance,
        topTone,
        mirroredSide,
    } = character;
    //  Luminati's villagers each idle at a seeded 0.5 to 0.62 of its pace.
    const idleRate = 0.5 + (0.12 * pickIndex(options.seed, "idle", 13)) / 12;
    //  Typed by the clips every sheet has; a drawn right rides along as
    //  the optional clips `CharacterSheet` names.
    const clips = {
        ...readDrawnRowClips(data),
        ...readFigureClips({ walkFrames: 8, idleRate }),
        ...readWalkClips(
            data,
            walkCycleDistance,
            runCycleDistance,
            carriedRunCycleDistance,
        ),
        ...readSwingClips(),
        ...readFieldClips(data),
    };
    return Object.freeze({
        ...defineSpriteSheet<FigureClip | SwingClip | FieldClip>({
            image,
            data,
            pixelsPerMetre,
            clips,
            mirroredSide,
        }),
        //  The drawn file, over the sheet type's image-or-texture.
        image,
        parts: { ...parts, topColor },
        recolor,
        topTone,
    });
}
