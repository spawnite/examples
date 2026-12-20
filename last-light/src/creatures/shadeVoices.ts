import {
    defineSoundConcurrency,
    playSound,
    preloadSound,
    SoundConcurrencyRule,
    type SoundInstance,
} from "@spawnite/engine";
import type { Entity, World } from "@spawnite/engine/core";
import {
    ashenBreath,
    ashenDeath,
    ashenHurt,
    ashenRoar,
    ashenStrain,
    ashenSwipe,
    heavyBellow,
    heavyBreath,
    heavyDeath,
    heavyHeave,
    heavyHurt,
    heavySmash,
    throwerBreath,
    throwerDeath,
    throwerGasp,
    throwerHurt,
    throwerShriek,
    throwerThrow,
} from "@spawnite/assets/sounds";
import type { Vector3Like } from "three";
import { commonReaction } from "./shadeHits";
import { ShadeKind } from "../night/shades";
import { PineBossTrait } from "../pine/eventTrait";
import { runnerKind } from "./kinds";

//  The creatures' voices: each kind's breath, its call as it notices a
//  player, its wind-up, its blow, its hurt and its death cry, the
//  library's `creatures/` pack, played once each through the engine's
//  one-shot from the creature's mouth, which it follows while it sounds,
//  on the effects bus beside the guns' mix. A herd draws a hundred
//  creatures, so a page sounds only its nearest few, a breath never takes
//  a call's place, and each creature says one voice at a time.

/** What a creature says. */
export enum ShadeVoice {
    /** Its idle breath, now and then, near it. */
    Breath = "breath",
    /** Its call as it turns to hunt a player. */
    Notice = "notice",
    /** Its wind-up, ending as the blow lands. */
    WindUp = "wind-up",
    /** Its blow landing. */
    Blow = "blow",
    /** A hit that takes its health and leaves it standing. */
    Hurt = "hurt",
    /** A hit a thrower's throw goes on through: its wind-up's gasp again,
     *  which cuts the wind-up's own and starts over, so the hit is heard. */
    Shrug = "shrug",
    /** Its death cry, heard by every page within its reach. */
    Death = "death",
}

/** The voices by weight, the lightest first. A creature has one mouth: of
 *  two voices in one frame it says the weightier, and a voice as weighty
 *  as the one it says, or weightier, cuts that one off. */
export const shadeVoiceWeights: readonly ShadeVoice[] = [
    ShadeVoice.Breath,
    ShadeVoice.Notice,
    ShadeVoice.WindUp,
    ShadeVoice.Shrug,
    ShadeVoice.Hurt,
    ShadeVoice.Blow,
    ShadeVoice.Death,
];

/** `voice`'s place in `shadeVoiceWeights`, higher for a weightier one. */
export const readShadeVoiceWeight = (voice: ShadeVoice) =>
    shadeVoiceWeights.indexOf(voice);

/** The kinds that have a voice, and the runner's own: a watcher, which
 *  only gathers at a rim, says nothing. */
export type VoicedKind =
    Exclude<ShadeKind, ShadeKind.Watcher> | typeof runnerKind;
export const voicedKinds: readonly VoicedKind[] = [
    ShadeKind.Shade,
    ShadeKind.Caster,
    ShadeKind.Breaker,
    ShadeKind.Guardian,
    ShadeKind.Warden,
    runnerKind,
];

/** One voice's file and how it carries. */
export interface ShadeVoiceRecipe {
    url: string;
    /** The file's length, which its place under the cap is held for. */
    seconds: number;
    volume: number;
    pitch: number;
    /** Metres within which it sounds whole, and at which it falls
     *  silent. */
    fullMetres: number;
    reachMetres: number;
}

/** How each voice carries, the same for every kind. Every level and
 *  reach is provisional, for the Deep's play check. */
const carry: Readonly<
    Record<ShadeVoice, Pick<ShadeVoiceRecipe, "fullMetres" | "reachMetres">>
> = {
    //  A breath is close: heard before the creature is seen in the dark,
    //  as Deep Rock's swarm is (from memory), never across a clearing.
    [ShadeVoice.Breath]: { fullMetres: 2, reachMetres: 14 },
    //  The call carries to the 25 m a lit lamp is noticed from and past.
    [ShadeVoice.Notice]: { fullMetres: 4, reachMetres: 45 },
    [ShadeVoice.WindUp]: { fullMetres: 3, reachMetres: 30 },
    [ShadeVoice.Blow]: { fullMetres: 3, reachMetres: 30 },
    [ShadeVoice.Hurt]: { fullMetres: 3, reachMetres: 40 },
    [ShadeVoice.Shrug]: { fullMetres: 3, reachMetres: 30 },
    [ShadeVoice.Death]: { fullMetres: 4, reachMetres: 60 },
};

/** One voice's file, its length and its volume. */
type ShadeVoiceFile = Pick<ShadeVoiceRecipe, "url" | "seconds" | "volume">;

/** A kind's recipes from each voice's file, each at the file's own pitch
 *  and carrying as `carry` says; its shrug is its wind-up's file. */
function createShadeVoiceRecipes(
    files: Readonly<
        Record<Exclude<ShadeVoice, ShadeVoice.Shrug>, ShadeVoiceFile>
    >,
): Readonly<Record<ShadeVoice, ShadeVoiceRecipe>> {
    return Object.fromEntries(
        Object.values(ShadeVoice).map((which) => [
            which,
            {
                ...files[
                    which === ShadeVoice.Shrug ? ShadeVoice.WindUp : which
                ],
                pitch: 1,
                ...carry[which],
            },
        ]),
    ) as Record<ShadeVoice, ShadeVoiceRecipe>;
}

//  Each file peaks at -3 dBFS, so the volumes even out their loudness, as
//  `sounds/SOURCES.md` measured it: a call near -20 LUFS, a breath near
//  -30, and the breaker 2 dB over the rest for its size. Provisional, for
//  the Deep's play check.
const kindRecipes: Readonly<
    Record<
        Exclude<
            VoicedKind,
            ShadeKind.Guardian | ShadeKind.Warden | typeof runnerKind
        >,
        Readonly<Record<ShadeVoice, ShadeVoiceRecipe>>
    >
> = {
    [ShadeKind.Shade]: createShadeVoiceRecipes({
        [ShadeVoice.Breath]: { url: ashenBreath, seconds: 1.55, volume: 0.23 },
        [ShadeVoice.Notice]: { url: ashenRoar, seconds: 1.23, volume: 0.67 },
        [ShadeVoice.WindUp]: { url: ashenStrain, seconds: 0.6, volume: 0.7 },
        [ShadeVoice.Blow]: { url: ashenSwipe, seconds: 0.52, volume: 0.78 },
        [ShadeVoice.Hurt]: { url: ashenHurt, seconds: 0.47, volume: 0.72 },
        [ShadeVoice.Death]: { url: ashenDeath, seconds: 1.26, volume: 1 },
    }),
    [ShadeKind.Caster]: createShadeVoiceRecipes({
        [ShadeVoice.Breath]: {
            url: throwerBreath,
            seconds: 1.69,
            volume: 0.19,
        },
        [ShadeVoice.Notice]: {
            url: throwerShriek,
            seconds: 0.88,
            volume: 0.56,
        },
        [ShadeVoice.WindUp]: { url: throwerGasp, seconds: 0.56, volume: 1.05 },
        [ShadeVoice.Blow]: { url: throwerThrow, seconds: 0.5, volume: 1.12 },
        [ShadeVoice.Hurt]: { url: throwerHurt, seconds: 0.41, volume: 0.58 },
        [ShadeVoice.Death]: { url: throwerDeath, seconds: 1.5, volume: 1.19 },
    }),
    [ShadeKind.Breaker]: createShadeVoiceRecipes({
        [ShadeVoice.Breath]: { url: heavyBreath, seconds: 2.92, volume: 0.56 },
        [ShadeVoice.Notice]: { url: heavyBellow, seconds: 1.81, volume: 0.62 },
        [ShadeVoice.WindUp]: { url: heavyHeave, seconds: 0.79, volume: 1.2 },
        [ShadeVoice.Blow]: { url: heavySmash, seconds: 0.67, volume: 1.2 },
        [ShadeVoice.Hurt]: { url: heavyHurt, seconds: 0.54, volume: 0.85 },
        [ShadeVoice.Death]: { url: heavyDeath, seconds: 2.84, volume: 1.2 },
    }),
};

/** The runner's call: the thrower's shriek pitched up by about five
 *  semitones, so it is shorter and higher than the common's roar and
 *  the thrower's own, and carrying past the common's call, so a player
 *  hears "runner" before seeing it. An estimate for the play check. */
const runnerCall: ShadeVoiceRecipe = {
    ...kindRecipes[ShadeKind.Caster][ShadeVoice.Notice],
    pitch: 1.35,
    volume: 0.7,
    fullMetres: 6,
    reachMetres: 60,
};

/** Each kind's voices; a guardian's are the heavy's, pitched down for its
 *  size, and the runner's the common's, pitched up for its lean body, with
 *  a call of its own (estimates for the play check). */
const recipes: Readonly<
    Record<VoicedKind, Readonly<Record<ShadeVoice, ShadeVoiceRecipe>>>
> = {
    ...kindRecipes,
    [ShadeKind.Shade]: {
        ...kindRecipes[ShadeKind.Shade],
        [ShadeVoice.Breath]: {
            ...kindRecipes[ShadeKind.Shade][ShadeVoice.Breath],
            reachMetres: commonReaction.breathReach,
        },
    },
    [ShadeKind.Guardian]: Object.fromEntries(
        Object.values(ShadeVoice).map((which) => [
            which,
            { ...kindRecipes[ShadeKind.Breaker][which], pitch: 0.8 },
        ]),
    ) as Record<ShadeVoice, ShadeVoiceRecipe>,
    //  The heavy's, pitched lower still for the warden's size.
    [ShadeKind.Warden]: Object.fromEntries(
        Object.values(ShadeVoice).map((which) => [
            which,
            { ...kindRecipes[ShadeKind.Breaker][which], pitch: 0.7 },
        ]),
    ) as Record<ShadeVoice, ShadeVoiceRecipe>,
    [runnerKind]: Object.fromEntries(
        Object.values(ShadeVoice).map((which) => [
            which,
            which === ShadeVoice.Notice
                ? runnerCall
                : { ...kindRecipes[ShadeKind.Shade][which], pitch: 1.15 },
        ]),
    ) as Record<ShadeVoice, ShadeVoiceRecipe>,
};

// The Pine's Warden draws a take for either of its attacks, with its
// lower pitch already mixed into the four recordings.
const pineWardenWindUp = {
    ...recipes[ShadeKind.Warden][ShadeVoice.WindUp],
    url: [
        "/assets/sounds/warden-wind-up-1.mp3",
        "/assets/sounds/warden-wind-up-2.mp3",
        "/assets/sounds/warden-wind-up-3.mp3",
        "/assets/sounds/warden-wind-up-4.mp3",
    ] as const,
    pitch: 1,
    seconds: 1.15,
};

//  Loaded under the loading screen, so the first call is not late.
const arrivalSound = "/assets/sounds/ashen-arrival.mp3";
preloadSound(arrivalSound, { placed: true });
preloadSound(pineWardenWindUp.url, { placed: true });
for (const kind of voicedKinds)
    for (const { url } of Object.values(recipes[kind]))
        preloadSound(url, { placed: true });

/** `kind`'s `voice`, as it plays. */
export function readShadeVoiceRecipe(kind: VoicedKind, which: ShadeVoice) {
    return recipes[kind][which];
}

/** The file `kind`'s `voice` plays. */
export function readShadeVoiceUrl(kind: VoicedKind, which: ShadeVoice) {
    return recipes[kind][which].url;
}

//  The page's total is the game's own: the engine's concurrency counts a
//  limit in total or for each entity, not both, so the book keeps the
//  total and the breaths' share, and the engine each creature's one
//  voice. Holdfast's rule, the newest turned away, so each voice plays
//  whole, unless its own creature cuts it off with a weightier one.
/** The most creature voices a page sounds at once, of every kind. */
export const mostShadeVoices = 6;
/** The most breaths among them, so the calls always have room. */
export const mostShadeBreaths = 3;
/** The most of one kind's one voice at once, so a pack that notices
 *  together calls as two, not as one loud stack. */
export const mostOfOneVoice = 2;
/** How far each play's pitch strays from its recipe's, either way. */
export const shadeVoicePitchSpread = 0.06;
/** Seconds a creature's hurt or shrug waits after the last of its kind,
 *  so a burst of pellets is one cry. */
const hurtGapSeconds = 0.08;

/** Each creature's voice in the engine, one at a time, the older one
 *  stopped: Unreal's concurrency limited to its owner. The book cuts a
 *  creature's voice off before its next, so this holds the same line in
 *  the engine's own count, which `spawnite play state` lists by name. */
const creatureVoices = defineSoundConcurrency({
    name: "creature voices",
    maxCount: 1,
    limitPerEntity: true,
    resolutionRule: SoundConcurrencyRule.StopOldest,
});

/** One creature asking to say `voice` from `at`. */
export type ShadeVoiceAsk = {
    kind: VoicedKind;
    voice: ShadeVoice;
    /** Where its mouth stands in the world as it asks. A death cry plays
     *  here, since its creature is gone by the time it is heard, and
     *  every voice is ranked by it. */
    at: Vector3Like;
} & (
    | {
          /** The creature that says it, which every voice but its death
           *  cry follows while it sounds, and which says one voice at a
           *  time. */
          creature: Entity;
          /** Its mouth in the creature's own axes, which a voice that
           *  follows it sounds from. */
          mouth: [x: number, y: number, z: number];
      }
    | {
          /** None: a cry from a place, such as a yard that stirs, which
           *  plays at `at`. */
          creature?: undefined;
          mouth?: undefined;
      }
);

/** A voice that sounds: which, whose, and when it ends. */
interface Sounding {
    key: string;
    isBreath: boolean;
    endsAt: number;
    /** The creature whose one voice it is, or null for a death cry or a
     *  cry from a place. */
    creature: Entity | null;
    weight: number;
    /** What stops it, and says whether the engine still plays it, once
     *  it plays. */
    instance: SoundInstance | null;
}

/** The voices that cut a creature's voice off whether or not they sound
 *  themselves: a hit and a death end what it was saying, even where the
 *  cap turns their own cry away. */
const interruptions: ReadonlySet<ShadeVoice> = new Set([
    ShadeVoice.Hurt,
    ShadeVoice.Death,
]);

/** The voices a page sounds now, and when each kind's voice last began. */
export interface ShadeVoiceBook {
    sounding: Sounding[];
    lastStarts: Map<string, number>;
    commonHurts: Map<Entity, number>;
    /** How many of each voice it said and turned away, by its key. */
    said: Map<string, number>;
    turnedAway: Map<string, number>;
}

export function createShadeVoiceBook(): ShadeVoiceBook {
    return {
        sounding: [],
        lastStarts: new Map(),
        commonHurts: new Map(),
        said: new Map(),
        turnedAway: new Map(),
    };
}

/** Play just the nearest arrival this frame. Drop the others, including
 *  those in the rest after a sound, so a wave never trails a queue. */
export function playArrival(
    arrivals: readonly Vector3Like[],
    listener: Vector3Like,
    now: number,
    last: number,
) {
    if (now >= last && now - last < commonReaction.arrivalRestSeconds)
        return last;
    let nearest: Vector3Like | undefined;
    let reach: number = commonReaction.arrivalReach;
    for (const at of arrivals) {
        const metres = metresBetween(at, listener);
        if (metres < reach) {
            nearest = at;
            reach = metres;
        }
    }
    if (!nearest) return last;
    playSound(arrivalSound, {
        position: [nearest.x, nearest.y, nearest.z],
        volume: commonReaction.arrivalVolume,
        minDistance: commonReaction.arrivalFull,
        maxDistance: commonReaction.arrivalReach,
    });
    return now;
}

const keyOf = ({ kind, voice: which }: ShadeVoiceAsk) => `${kind}:${which}`;

const metresBetween = (a: Vector3Like, b: Vector3Like) =>
    Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** An ask taken, and its place in the book. */
interface Admitted {
    ask: ShadeVoiceAsk;
    sounding: Sounding;
}

/** The asks of `asks` that sound `now` from where `listener` hears them,
 *  calls first and then breaths, each the nearest first, under the caps;
 *  each one taken is written in `book`, and stops the voice its creature
 *  said before. An ask past its voice's reach, turned away, or lighter
 *  than the voice its creature still says, says nothing, but a hurt or a
 *  death stops its creature's voice all the same. */
export function admitShadeVoices(
    book: ShadeVoiceBook,
    asks: readonly ShadeVoiceAsk[],
    listener: Vector3Like,
    now: number,
): ShadeVoiceAsk[] {
    return admitPlays(book, asks, listener, now).map(({ ask: each }) => each);
}

/** `admitShadeVoices`, with each ask's place in the book. */
function admitPlays(
    book: ShadeVoiceBook,
    asks: readonly ShadeVoiceAsk[],
    listener: Vector3Like,
    now: number,
): Admitted[] {
    //  A voice holds its place while the engine plays it: one that ended
    //  early, as one whose creature ran past its reach, gives it back, and
    //  one that waits on its file keeps it past its length. A voice with
    //  no instance yet holds it for its length.
    book.sounding = book.sounding.filter(({ endsAt, instance }) =>
        instance ? instance.isPlaying() : endsAt > now,
    );
    for (const each of asks)
        if (interruptions.has(each.voice))
            if (each.creature)
                hush(
                    book,
                    each.creature,
                    //  A lighter voice only: a second hurt inside the
                    //  pellets' gap leaves the first one sounding.
                    (own) => own.weight < readShadeVoiceWeight(each.voice),
                );
    const heard = asks
        .map((each) => ({
            ask: each,
            metres: metresBetween(each.at, listener),
        }))
        .filter(
            ({ ask: each, metres }) =>
                metres < recipes[each.kind][each.voice].reachMetres,
        )
        .sort(
            (a, b) =>
                Number(a.ask.voice === ShadeVoice.Breath) -
                    Number(b.ask.voice === ShadeVoice.Breath) ||
                a.metres - b.metres,
        );
    const admitted: Admitted[] = [];
    for (const { ask: each } of heard) {
        const sounding = admit(book, each, now);
        if (sounding) admitted.push({ ask: each, sounding });
        else count(book.turnedAway, keyOf(each));
    }
    return admitted;
}

/** Adds one to `key`'s count in `counts`. */
function count(counts: Map<string, number>, key: string) {
    counts.set(key, (counts.get(key) ?? 0) + 1);
}

/** `each`'s place in `book` where it sounds `now` under the caps, with
 *  the voice its creature said before stopped and taken out; null where
 *  it does not sound. */
function admit(
    book: ShadeVoiceBook,
    each: ShadeVoiceAsk,
    now: number,
): Sounding | null {
    const weight = readShadeVoiceWeight(each.voice);
    const own =
        each.creature &&
        book.sounding.find(({ creature }) => creature === each.creature);
    //  One mouth: a lighter voice waits for the weightier one to end.
    if (own && weight < own.weight) return null;
    //  The voice it cuts off gives its place to it.
    const others = own
        ? book.sounding.filter((sounding) => sounding !== own)
        : book.sounding;
    if (others.length >= mostShadeVoices) return null;
    const isBreath = each.voice === ShadeVoice.Breath;
    if (
        isBreath &&
        others.filter((sounding) => sounding.isBreath).length >=
            mostShadeBreaths
    )
        return null;
    const key = keyOf(each);
    const isCommonHurt =
        each.kind === ShadeKind.Shade && each.voice === ShadeVoice.Hurt;
    if (isCommonHurt) {
        if (book.sounding.some((voice) => voice.key === key)) return null;
        for (const [creature, start] of book.commonHurts)
            if (now - start >= commonReaction.hurtRestSeconds)
                book.commonHurts.delete(creature);
        if (each.creature && book.commonHurts.has(each.creature)) return null;
    }
    if (
        others.filter((sounding) => sounding.key === key).length >=
        mostOfOneVoice
    )
        return null;
    const last = book.lastStarts.get(key);
    if (
        (each.voice === ShadeVoice.Hurt || each.voice === ShadeVoice.Shrug) &&
        last !== undefined &&
        now - last < hurtGapSeconds
    )
        return null;
    if (own) {
        own.instance?.stop();
        book.sounding = others;
    }
    //  Held for its slowest pitch, which plays it longest.
    const { seconds, pitch } = readVoicePlayRecipe(each);
    const sounding: Sounding = {
        key,
        isBreath,
        endsAt: now + seconds / (pitch * (1 - shadeVoicePitchSpread)),
        //  A death cry is no longer its creature's voice: it plays where
        //  the creature fell.
        creature:
            each.voice === ShadeVoice.Death ? null : (each.creature ?? null),
        weight,
        instance: null,
    };
    book.sounding.push(sounding);
    book.lastStarts.set(key, now);
    if (isCommonHurt && each.creature) book.commonHurts.set(each.creature, now);
    count(book.said, key);
    return sounding;
}

/** Stops the voice `creature` says on `world`'s page, as a stagger knocks
 *  it out of its mouth, and gives its place back. */
export function hushShadeVoice(world: World, creature: Entity) {
    hush(findShadeVoiceBook(world), creature, () => true);
}

/** Stops the voice `creature` says in `book` where `isCut` holds of it,
 *  and takes it out. */
function hush(
    book: ShadeVoiceBook,
    creature: Entity,
    isCut: (own: Sounding) => boolean,
) {
    const own = book.sounding.find(
        (sounding) => sounding.creature === creature,
    );
    if (!own || !isCut(own)) return;
    own.instance?.stop();
    book.sounding = book.sounding.filter((sounding) => sounding !== own);
}

/** What `kind` said by voice, and what the cap turned away, as a tool
 *  reads them through `useInspect`. */
export function readShadeVoiceTally(book: ShadeVoiceBook, kind: VoicedKind) {
    const tally = (counts: Map<string, number>) =>
        Object.fromEntries(
            Object.values(ShadeVoice)
                .map((each) => [each, counts.get(`${kind}:${each}`) ?? 0])
                .filter(([, total]) => total !== 0),
        ) as Partial<Record<ShadeVoice, number>>;
    return { said: tally(book.said), turnedAway: tally(book.turnedAway) };
}

/** Each page's book, as two pages in one process, a test room's, keep
 *  their own. */
const books = new WeakMap<World, ShadeVoiceBook>();

/** `world`'s page's book, made at its first read. */
export function findShadeVoiceBook(world: World) {
    let book = books.get(world);
    if (!book) books.set(world, (book = createShadeVoiceBook()));
    return book;
}

/** Each page's asks this frame, and where its listener stands. */
interface Pending {
    asks: ShadeVoiceAsk[];
    listener: Vector3Like;
}
const pending = new Map<World, Pending>();

/** Queues `asks` of one herd on `world`'s page, heard from `listener`, and
 *  plays the frame's asks of every herd together once the frame's herds
 *  have all asked: ranked as one, so the cap takes a page's nearest calls
 *  whichever herd asks first. Each plays once from its creature's mouth,
 *  following it while it sounds, a little higher or lower each time.
 *  Silent before the player's first input, as the browser holds audio
 *  until then. */
export function sayShadeVoices(
    world: World,
    asks: readonly ShadeVoiceAsk[],
    listener: Vector3Like,
) {
    if (asks.length === 0) return;
    const queued = pending.get(world);
    if (queued) {
        queued.asks.push(...asks);
        queued.listener = listener;
        return;
    }
    pending.set(world, { asks: [...asks], listener });
    //  Every herd's frame runs in one task, so the frame's last ask is in
    //  before the task's microtasks run.
    queueMicrotask(() => {
        const frame = pending.get(world);
        pending.delete(world);
        if (frame) playShadeVoices(world, frame);
    });
}

/** The Pine boss has its own wind-up takes. The Heart's Warden uses the
 *  shared Warden voice. */
function readVoicePlayRecipe({ kind, voice, creature }: ShadeVoiceAsk) {
    return kind === ShadeKind.Warden &&
        voice === ShadeVoice.WindUp &&
        creature?.has(PineBossTrait)
        ? pineWardenWindUp
        : recipes[kind][voice];
}

/** Plays the asks of `frame` that `world`'s page sounds now. */
function playShadeVoices(world: World, { asks, listener }: Pending) {
    const book = findShadeVoiceBook(world);
    const now = performance.now() / 1000;
    for (const { ask: each, sounding } of admitPlays(
        book,
        asks,
        listener,
        now,
    )) {
        const { url, volume, pitch, fullMetres, reachMetres } =
            readVoicePlayRecipe(each);
        const { creature } = sounding;
        sounding.instance = playSound(url, {
            volume,
            pitch: [
                pitch * (1 - shadeVoicePitchSpread),
                pitch * (1 + shadeVoicePitchSpread),
            ],
            ...(creature === null
                ? { position: { x: each.at.x, y: each.at.y, z: each.at.z } }
                : {
                      entity: creature,
                      position: each.mouth ?? [0, 0, 0],
                      //  A creature the room takes with no death, such as
                      //  a runner's burst, takes its voice with it.
                      stopWithEntity: true,
                      concurrency: creatureVoices,
                  }),
            minDistance: fullMetres,
            maxDistance: reachMetres,
        });
    }
}
