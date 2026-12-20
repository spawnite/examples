import { NewsRank, TopNews, useNewsAbove } from "./topSlots";
import { Fragment, useEffect, useMemo, useReducer, useRef } from "react";
import {
    formatHudLength,
    Text,
    useCharacter,
    useCoarsePointer,
    useLoading,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import {
    DownedTrait,
    readLocalPlayer,
    readPlayerId,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import {
    inventory,
    InventoryTrait,
    readHotbarLayout,
    type ItemStack,
} from "@spawnite/engine/inventory";
import { sprinting } from "@spawnite/engine/sprinting";
import { homes } from "../home/home.plugin";
import { findPlayerGroup, GroupTrait } from "../group/group";
import { hotbarSlotActions } from "../gathering/hotbarKeys";
import { findGroupHome } from "../lantern/lantern";
import { isGunId, weaponData, WeaponId } from "../weapons/arms";
import { arms } from "../weapons/arms.plugin";
import { useGunPage } from "../weapons/gunStore";
import { noteBiterLine, noteBiterRecord } from "./biterNight";
import { KeyChip, type KeyInput } from "./Card";
import {
    introductions,
    isBankAhead,
    isBiterNear,
    isCharacterHurt,
    readCraftedRound,
    readLessonMoments,
    type HeldGun,
} from "./lessonMoments";
import { isInHealingLight } from "../deep/healing";
import { roundTiers, type RoundKind } from "../weapons/arms";
import { useLessonMarks } from "./lessonMarks";
import { Lesson, readLessonsSeen } from "./lessons";
import { useShownLesson } from "./shownLesson";
import { HealLesson, readCharacterLesson } from "../quickUse/healLesson";
import { quickUse } from "../quickUse/quickUse.plugin";
import { playType, PlayType } from "./type";
import { firstDeepLines } from "../deep/DeepLine";

//  The lessons' line, under the night's strip or the day's track: one at a
//  time, for as long as its words take to read, each the first time its moment comes to the player and
//  never again. A moment that comes under another line waits for it, and
//  one that has passed by then is told at its next. The room keeps what
//  was taught in the player's record.

/** A key inside a lesson's words: an input's own, or a mouse button a page
 *  reads by itself, with the input whose touch control stands for it. One
 *  a touch screen has no control for says what to do there in its place. */
export type LessonKey = {
    input: KeyInput;
    mouse?: "LMB" | "RMB";
    touchWords?: string;
};

/** Each lesson's words, with the keys it names drawn among them. */
export const lessonLines: Readonly<
    Record<Lesson, readonly (string | LessonKey)[]>
> = {
    [Lesson.Move]: [
        "Walk with ",
        { input: characters.inputs.move },
        ". Hold ",
        { input: sprinting.inputs.sprint },
        " to sprint.",
    ],
    [Lesson.Shoot]: [
        "Hold ",
        { input: arms.actions.aim, mouse: "RMB" },
        " to aim, ",
        { input: arms.actions.fire, mouse: "LMB" },
        " to shoot.",
    ],
    [Lesson.Tell]: ["Sidestep when a hunter glows."],
    [Lesson.Runner]: ["Shoot runners before they reach the lantern."],
    [Lesson.Caster]: ["Dodge the fire, then shoot the thrower."],
    [Lesson.Heavy]: ["Keep your distance from the heavy."],
    [Lesson.FlameBiter]: [
        "Shoot the biter in the green coat before it reaches the lantern.",
    ],
    [Lesson.Ember]: ["Walk over embers to restore the lantern's flame."],
    [Lesson.LightHeals]: ["Stand in a lantern's light to heal."],
    [Lesson.Crouch]: [
        "Hold ",
        { input: characters.inputs.crouch },
        " to crouch for better aim.",
    ],
    [Lesson.Rounds]: [
        "Hold ",
        { input: arms.actions.reload },
        " to load your charcoal rounds.",
    ],
    [Lesson.TakeDown]: [
        "Press ",
        { input: homes.actions.takeDown },
        ", then ",
        { input: homes.actions.place, mouse: "LMB" },
        " a piece to take it down. You get its cost back.",
    ],
    [Lesson.HomeReturns]: [
        "Your home returns at dawn. Chests keep everything.",
    ],
    [Lesson.Bank]: [
        "Open your bag ",
        {
            input: inventory.actions.toggleInventory,
            touchWords: "with its button",
        },
        " and press Bank all. Banked embers are safe if you're knocked out.",
    ],
    [Lesson.Iron]: ["Level 4: the kiln smelts iron from ore and wood"],
    [Lesson.HeartCharcoal]: [
        "Level 7: the kiln burns heartwood into heart-charcoal",
    ],
    //  On a touch screen alone: with a mouse and keys the quick item's card
    //  draws its own. A tap takes the heal the card shows in hand.
    [Lesson.Heal]: [
        "Tap ",
        { input: quickUse.actions.item },
        ", then hold ",
        { input: quickUse.actions.use, mouse: "LMB" },
        " to heal",
    ],
    [Lesson.Mark]: [
        "A hit between players marks both for 30 s. Past the home line, a marked player can fight and be fought by rivals marked or in the PvP zone, and no lantern's light lets them in.",
    ],
    //  The Deep's title tells it, and no moment of this line's comes.
    [Lesson.Deep]: [firstDeepLines.join(" ")],
};

/** The heal lesson's words where the card shows another item, so the wheel
 *  a hold opens chooses the heal. */
export const holdHealLine: readonly (string | LessonKey)[] = [
    "Hold ",
    { input: quickUse.actions.item },
    " to choose a heal, then hold ",
    { input: quickUse.actions.use, mouse: "LMB" },
];

/** A gun on the hotbar: its cell, from the first, and the gun. */
export interface HotbarGun {
    position: number;
    gun: WeaponId;
}

/** The first hotbar cell whose bag slot, of `slots`, holds a gun in
 *  `stacks`, or none. */
export function findHotbarGun(
    stacks: readonly (ItemStack | null)[] | undefined,
    slots: readonly number[] | undefined,
): HotbarGun | null {
    if (!stacks || !slots) return null;
    for (const [position, slot] of slots.entries()) {
        const item = stacks[slot]?.item;
        if (item && isGunId(item)) return { position, gun: item };
    }
    return null;
}

/** The shoot lesson's words while a tool is in hand, as after chopping
 *  wood: the key of `found`'s cell first, since a night does not draw the
 *  gun, or a tap on it on a touch screen. None, for the plain line, where
 *  the hotbar holds no gun. */
export function readDrawShootLine(
    found: HotbarGun | null,
    isTouch: boolean,
): readonly (string | LessonKey)[] | undefined {
    if (!found) return undefined;
    const name = weaponData[found.gun].displayName.toLowerCase();
    const rest: (string | LessonKey)[] = [
        { input: arms.actions.aim, mouse: "RMB" },
        " to aim, ",
        { input: arms.actions.fire, mouse: "LMB" },
        " to shoot.",
    ];
    return isTouch
        ? [`Tap your ${name} on the hotbar. Hold `, ...rest]
        : [
              "Press ",
              { input: hotbarSlotActions[found.position] },
              ` for your ${name}. Hold `,
              ...rest,
          ];
}

/** The rounds lesson's words for the round `kind` the bag holds. */
export function readRoundsLine(
    kind: RoundKind,
): readonly (string | LessonKey)[] {
    return [
        "Hold ",
        { input: arms.actions.reload },
        ` to load your ${roundTiers[kind].displayName.toLowerCase()} rounds.`,
    ];
}

/** How long a lesson's line shows: seconds to notice it in a fight and for
 *  each of its words, about half the pace of plain reading, since the eyes
 *  go back to the creatures between glances. The longest, the combat
 *  mark's, is read by day and ends at `most`. Provisional, tuned from
 *  play. */
export const lessonPace = {
    noticeSeconds: 2,
    wordSeconds: 0.5,
    least: 6,
    most: 12,
} as const;

/** The words `line` reads as, each key one word. */
export const countLineWords = (line: readonly (string | LessonKey)[]) =>
    line.reduce(
        (sum, part) =>
            sum +
            (typeof part === "string"
                ? part.split(/\s+/).filter((word) => /\w/.test(word)).length
                : 1),
        0,
    );

/** The lines drawn as the larger callout lower on screen, so an urgent
 *  warning stands apart from every other line. */
const calloutLessons: ReadonlySet<Lesson> = new Set([Lesson.FlameBiter]);

/** The least seconds the flame-biter's warning shows: long enough to read
 *  twice in a fight, however short its words, as its first words took. */
const calloutLeastSeconds = 8.5;

/** Seconds `lesson`'s line shows, sized to its words. The shoot lesson's is
 *  sized to its longest form, which names the gun's key too. */
export function readLessonSeconds(lesson: Lesson): number {
    const { noticeSeconds, wordSeconds, most } = lessonPace;
    const least = calloutLessons.has(lesson)
        ? calloutLeastSeconds
        : lessonPace.least;
    const words = countLineWords(
        (lesson === Lesson.Shoot &&
            readDrawShootLine(
                { position: 0, gun: WeaponId.Revolver },
                false,
            )) ||
            lessonLines[lesson],
    );
    return Math.min(Math.max(noticeSeconds + wordSeconds * words, least), most);
}

/** The lessons that also drive a cue outside the top's news row: the
 *  heal's prompt on the quick item and the flame-biter's warning marks. */
const ownCueLessons: ReadonlySet<Lesson> = new Set([
    Lesson.Heal,
    Lesson.FlameBiter,
]);

/** The prompts whose words hold after their moment: an ember lies where
 *  it fell, under another line or a held page. */
const keptPrompts: ReadonlySet<Lesson> = new Set([Lesson.Ember]);

/** Milliseconds `lesson` waits past its moment: an introduction or a kept
 *  prompt until it shows, since its fact holds whenever it is read, and
 *  any other none, since a prompt read late asks for what has passed, such
 *  as a hunter's glow. */
const readGraceMs = (lesson: Lesson) =>
    lesson !== Lesson.FlameBiter &&
    (introductions.has(lesson) || keptPrompts.has(lesson))
        ? Infinity
        : 0;

/** The line to show next of those `waiting`: the flame-biter's, then the
 *  first ember's, else the first prompt met, else the first introduction,
 *  so a fact never keeps a prompt to act waiting. */
export function readNextLesson(
    waiting: ReadonlyMap<Lesson, number | null>,
): Lesson | undefined {
    //  The first flame-biter reaches the lantern in a few seconds and bites
    //  until it falls, so its line goes ahead of every other waiting.
    if (waiting.has(Lesson.FlameBiter)) return Lesson.FlameBiter;
    //  The first ember falls with the first kill, and its line says what
    //  embers do while they lie there: next, unless a runner met before it
    //  waits, whose death can drop it.
    if (waiting.has(Lesson.Ember))
        for (const lesson of waiting.keys())
            if (lesson === Lesson.Runner || lesson === Lesson.Ember)
                return lesson;
    let introduction: Lesson | undefined;
    for (const lesson of waiting.keys()) {
        // Runners are an introduction that also asks the player to act.
        // Keep it in order with the ember its death can drop.
        if (!introductions.has(lesson) || lesson === Lesson.Runner)
            return lesson;
        introduction ??= lesson;
    }
    return introduction;
}

/** What a page's lessons have met on one world: those whose moment waits
 *  for a line, each with the time it lapses or null while its moment
 *  stands, in the order met; those told here, which the room's mark may
 *  trail; the marks the page last held; and the line on screen, to its end
 *  on the page's steady clock. */
export interface LessonsState {
    world: World;
    waiting: ReadonlyMap<Lesson, number | null>;
    told: ReadonlySet<Lesson>;
    seen: readonly string[];
    shown: ShownLesson | null;
    /** The lines broken into, each with its time left, the latest last:
     *  one the flame-biter's warning broke into, or one the news row held
     *  that stepped aside for a line with a cue of its own. The latest
     *  shows again first. */
    paused: readonly ShownLesson[];
}

/** The line on screen: what is left of its time, from the moment it runs
 *  from, or null while the page holds it out of sight. */
export interface ShownLesson {
    lesson: Lesson;
    leftMs: number;
    runsFromMs: number | null;
}

/** When `shown` ends on the page's clock, or null while it is held. */
const readEnd = (shown: ShownLesson | null) =>
    shown && shown.runsFromMs !== null ? shown.runsFromMs + shown.leftMs : null;

/** `shown` at `atMs`: gone past its end, its time kept while the page
 *  holds it, and running again after. */
function runShown(
    shown: ShownLesson | null,
    isHeld: boolean,
    atMs: number,
): ShownLesson | null {
    if (!shown) return null;
    const endsAtMs = readEnd(shown);
    if (endsAtMs === null)
        return isHeld ? shown : { ...shown, runsFromMs: atMs };
    if (atMs >= endsAtMs) return null;
    return isHeld
        ? { ...shown, leftMs: endsAtMs - atMs, runsFromMs: null }
        : shown;
}

/** A change to the lessons at `atMs` on the page's clock, with the moments
 *  standing on `world` and whether a line may start, or the time passing. */
export interface LessonsChange {
    world: World;
    moments: readonly Lesson[];
    /** The player's marks, as the room keeps them. */
    seen: readonly string[];
    isHeld: boolean;
    /** Whether a line ranked above the lessons' holds the top's news row:
     *  it holds every line drawn there, and lets through those that drive
     *  a cue of their own outside it. */
    isNewsHeld?: boolean;
    atMs: number;
    /** Those whose line ends with its moment, now passed: one on screen,
     *  waiting or broken into ends at once. */
    ended?: readonly Lesson[];
}

/** Whether each lesson whose line ends with its moment has seen that
 *  moment pass. */
export interface EndedMoments {
    /** A heal taken in hand, or the player whole. */
    isHealAnswered: boolean;
    /** No flame-biter comes or stands on the night. */
    isBiterGone: boolean;
    /** The player whole, or inside a light that heals. */
    isLightAnswered?: boolean;
    /** No ember carried, or none where they bank: banked, spent or left. */
    isBankAnswered?: boolean;
}

/** Each lesson of `EndedMoments`, by its flag. */
const endingLessons = [
    ["isHealAnswered", Lesson.Heal],
    ["isBiterGone", Lesson.FlameBiter],
    ["isLightAnswered", Lesson.LightHeals],
    ["isBankAnswered", Lesson.Bank],
] as const;

/** One list for each set of flags, so a page's effect sees the same list
 *  while nothing changes. */
const endedLists = new Map<number, readonly Lesson[]>();

/** The lessons whose line ends with its moment, now passed: the heal's,
 *  the flame-biter's warning, the light's and the bank's. */
export function readEndedLessons(moments: EndedMoments): readonly Lesson[] {
    let key = 0;
    for (const [index, [flag]] of endingLessons.entries())
        if (moments[flag]) key |= 1 << index;
    let list = endedLists.get(key);
    if (!list) {
        list = endingLessons
            .filter(([flag]) => moments[flag])
            .map(([, lesson]) => lesson);
        endedLists.set(key, list);
    }
    return list;
}
const none: readonly Lesson[] = [];

/** Each world's lessons while the line is unmounted, so a return keeps
 *  the page's lesson history. */
const lessonsAway = new WeakMap<World, LessonsState>();

const readAway = (world: World): LessonsState =>
    lessonsAway.get(world) ?? {
        world,
        waiting: new Map(),
        told: new Set(),
        seen: [],
        shown: null,
        paused: [],
    };

/** `state` after `change`: the moments that came added, those that went
 *  left to lapse, and the next line shown where none does. */
export function changeLessons(
    state: LessonsState,
    {
        world,
        moments,
        seen,
        isHeld: isPageHeld,
        isNewsHeld = false,
        atMs,
        ended = none,
    }: LessonsChange,
): LessonsState {
    //  Whether `lesson`'s line waits: every line while the page holds them,
    //  and those drawn in the news row while a higher line holds it.
    const isHeldOf = (lesson: Lesson) =>
        isPageHeld || (isNewsHeld && !ownCueLessons.has(lesson));
    const from = state.world === world ? state : readAway(world);
    const waiting = new Map(from.waiting);
    for (const [lesson, lapsesAtMs] of waiting) {
        //  One the room's record holds is taught, though its moment was
        //  read before the record came: an introduction would wait for ever.
        if (seen.includes(lesson)) {
            waiting.delete(lesson);
            continue;
        }
        if (moments.includes(lesson)) waiting.set(lesson, null);
        else if (lapsesAtMs === null)
            waiting.set(lesson, atMs + readGraceMs(lesson));
        if ((waiting.get(lesson) ?? Infinity) <= atMs) waiting.delete(lesson);
    }
    for (const lesson of ended)
        if (!moments.includes(lesson)) waiting.delete(lesson);
    for (const lesson of moments)
        if (!waiting.has(lesson) && !seen.includes(lesson))
            waiting.set(lesson, null);
    //  A mark the room took off, as a play check's start over does, is
    //  told again, and its line a window held is dropped: the start over
    //  went past it.
    const isTakenOff = (lesson: Lesson) =>
        from.seen.includes(lesson) && !seen.includes(lesson);
    const isOver = (line: ShownLesson | null) =>
        line !== null &&
        (ended.includes(line.lesson) || isTakenOff(line.lesson));
    let shown = runShown(
        from.shown,
        from.shown !== null && isHeldOf(from.shown.lesson),
        atMs,
    );
    if (isOver(shown)) shown = null;
    let paused = from.paused.filter((line) => !isOver(line));
    //  The first flame-biter reaches the lantern within seconds, so its
    //  warning breaks into the line on screen, which keeps what is left of
    //  its time and shows again after the warning.
    if (
        shown &&
        !isPageHeld &&
        shown.lesson !== Lesson.FlameBiter &&
        waiting.has(Lesson.FlameBiter)
    ) {
        paused = [
            ...paused,
            {
                lesson: shown.lesson,
                leftMs: (readEnd(shown) ?? atMs + shown.leftMs) - atMs,
                runsFromMs: null,
            },
        ];
        shown = null;
    }
    let told: ReadonlySet<Lesson> = new Set(
        [...from.told].filter((lesson) => !isTakenOff(lesson)),
    );
    const next = readNextLesson(
        isNewsHeld
            ? new Map([...waiting].filter(([lesson]) => !isHeldOf(lesson)))
            : waiting,
    );
    //  A line the news row holds steps aside, its time kept, for one that
    //  drives a cue of its own, such as the heal's prompt in a wave's lull.
    if (shown && !isPageHeld && isHeldOf(shown.lesson) && next !== undefined) {
        paused = [...paused, shown];
        shown = null;
    }
    //  After the warning, the line it broke into goes on, but for the
    //  ember's, which says what the embers lying there do, as a runner's
    //  line broken into goes ahead of it.
    const latest = paused.at(-1);
    const isNextFirst =
        next === Lesson.FlameBiter ||
        (next === Lesson.Ember && latest?.lesson !== Lesson.Runner);
    if (!shown && latest && !isHeldOf(latest.lesson) && !isNextFirst) {
        shown = { ...latest, runsFromMs: atMs };
        paused = paused.slice(0, -1);
    } else if (!shown && !isPageHeld && next !== undefined) {
        waiting.delete(next);
        told = new Set(told).add(next);
        shown = {
            lesson: next,
            leftMs: readLessonSeconds(next) * 1000,
            runsFromMs: atMs,
        };
    }
    return { world, waiting, told, seen, shown, paused };
}

/** What `LessonLine` takes. */
export interface LessonLineProps {
    /** The player's own night while it is fought, or null. */
    siege: Entity | null;
    /** Whether no line shows, as under an open window or the menu. */
    isHeld: boolean;
}

/** The lesson's line on the page. */
export function LessonLine({ siege, isHeld }: LessonLineProps) {
    const world = useWorld();
    const character = useCharacter() ?? null;
    const drawn = useGunPage((state) => state.drawn);
    const loaded = useGunPage((state) =>
        state.drawn === null ? undefined : state.loaded[state.drawn],
    );
    const gun: HeldGun = { drawn, loaded };
    const isLoading = useLoading((state) => state.covered);
    //  Joined, since the trait's own list changes in place.
    const seenKey = useWorldRead((read) =>
        readLessonsSeen(readLocalPlayer(read) ?? null).join(","),
    );
    const seen = useMemo(
        () => (seenKey === "" ? [] : seenKey.split(",")),
        [seenKey],
    );
    const [state, change] = useReducer(changeLessons, world, readAway);
    const { told, shown } = state;
    const taught = useMemo(
        () => new Set<string>([...seen, ...told]),
        [seen, told],
    );
    const moments = useWorldRead((read) => {
        const own = readLocalPlayer(read);
        const playerId = own ? readPlayerId(own) : "";
        const group = own ? findPlayerGroup(read, playerId) : null;
        const home = group ? findGroupHome(read, group) : null;
        return readLessonMoments(
            read,
            {
                player: own ?? null,
                character,
                group: group?.get(GroupTrait) ?? null,
                home,
                siege,
                gun,
            },
            taught,
        );
    });
    const isDowned = useWorldRead(() => !!character?.has(DownedTrait));
    const healLesson = useWorldRead(() =>
        character ? readCharacterLesson(character) : null,
    );
    const isBiterGone = useWorldRead((read) => !isBiterNear(read, siege));
    const isLightAnswered = useWorldRead(
        () =>
            !character ||
            !isCharacterHurt(character) ||
            isInHealingLight(character),
    );
    const isBankAnswered = useWorldRead((read) => {
        const own = readLocalPlayer(read) ?? null;
        const feet = character?.get(TransformTrait)?.position;
        return !feet || !isBankAhead(read, own, feet);
    });
    const ended = readEndedLessons({
        isHealAnswered: healLesson === null,
        isBiterGone,
        isLightAnswered,
        isBankAnswered,
    });
    //  A line ranked above the lesson's, such as a wave cleared, holds the
    //  top's news row, and a lesson drawn there waits its turn.
    const isNewsHeld = useNewsAbove(NewsRank.Lesson);
    const isWaiting = isHeld || isLoading || isDowned;
    useEffect(() => {
        change({
            world,
            moments,
            seen,
            isHeld: isWaiting,
            isNewsHeld,
            atMs: performance.now(),
            ended,
        });
    }, [moments, seen, isWaiting, isNewsHeld, world, ended]);
    //  Each committed state kept, so a remount goes on.
    useEffect(() => {
        lessonsAway.set(state.world, state);
    }, [state]);
    const endsAtMs = readEnd(shown);
    useEffect(() => {
        if (endsAtMs === null) return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        //  A timer takes whole milliseconds and may wake early, so it waits
        //  again for what is left before the line ends.
        const wake = () => {
            const atMs = performance.now();
            const left = endsAtMs - atMs;
            if (left > 0) timer = setTimeout(wake, Math.ceil(left));
            else
                change({
                    world,
                    moments,
                    seen,
                    isHeld: isWaiting,
                    isNewsHeld,
                    atMs,
                    ended,
                });
        };
        wake();
        return () => clearTimeout(timer);
    }, [endsAtMs, isWaiting, isNewsHeld, moments, seen, world, ended]);
    //  The page marks each as it shows, and sends a mark the link lost again
    //  until the player's record holds it. A page closed before then leaves
    //  the line untaught, so the next one shows it once more.
    const isCurrent = state.world === world;
    const pendingKey = isCurrent
        ? [...told].filter((each) => !state.seen.includes(each)).join(",")
        : "";
    useLessonMarks(world, pendingKey);
    const lesson = isCurrent ? shown?.lesson : undefined;
    const isTouch = useCoarsePointer();
    const hotbarGun = useWorldRead((read) =>
        findHotbarGun(
            character?.get(InventoryTrait)?.stacks,
            readHotbarLayout(read)?.slots,
        ),
    );
    const roundKind = useWorldRead(() =>
        character && drawn ? readCraftedRound(character, drawn) : null,
    );
    //  The rounds line names the crafted round the bag holds for the gun
    //  last in hand, so it keeps its words when the gun goes away or its
    //  last crafted rounds are loaded, and follows the gun drawn after.
    const namedRound = useRef<RoundKind | null>(null);
    if (roundKind) namedRound.current = roundKind;
    const onScreen =
        lesson && !isWaiting && !(isNewsHeld && !ownCueLessons.has(lesson))
            ? lesson
            : null;
    useEffect(() => {
        useShownLesson.setState({ lesson: onScreen });
        return () => useShownLesson.setState({ lesson: null });
    }, [onScreen]);
    //  The night the flame-biter's line first starts on keeps their marks,
    //  though it starts in a retry's countdown, before the marks mount.
    useEffect(() => {
        if (onScreen === Lesson.FlameBiter) noteBiterLine(world, siege);
    }, [onScreen, siege, world]);
    const isBiterTaught = seen.includes(Lesson.FlameBiter);
    const wasBiterTaught = useRef(isBiterTaught);
    useEffect(() => {
        noteBiterRecord(world, {
            wasTaught: wasBiterTaught.current,
            isTaught: isBiterTaught,
        });
        wasBiterTaught.current = isBiterTaught;
    }, [isBiterTaught, world]);
    //  The quick item's card draws the heal's where it shows: on the weapon
    //  bar, which a touch screen has none of.
    const isCardsTurn = onScreen === Lesson.Heal && !isTouch;
    return (
        onScreen &&
        !isCardsTurn && (
            <TopNews
                rank={
                    ownCueLessons.has(onScreen)
                        ? NewsRank.UrgentLesson
                        : NewsRank.Lesson
                }
            >
                <LessonText
                    lesson={onScreen}
                    words={
                        onScreen === Lesson.Heal &&
                        healLesson === HealLesson.Hold
                            ? holdHealLine
                            : onScreen === Lesson.Shoot && drawn === null
                              ? readDrawShootLine(hotbarGun, isTouch)
                              : onScreen === Lesson.Rounds && namedRound.current
                                ? readRoundsLine(namedRound.current)
                                : undefined
                    }
                />
            </TopNews>
        )
    );
}

/** A lesson's words over the world on no plate, held by a dark halo, or
 *  as the larger callout for `calloutLessons`, each key in a chip among
 *  them: its own, or `words` in their place. */
export function LessonText({
    lesson,
    words = lessonLines[lesson],
}: {
    lesson: Lesson;
    words?: readonly (string | LessonKey)[];
}) {
    const isTouch = useCoarsePointer();
    const isCallout = calloutLessons.has(lesson);
    const content = words.map((part, index) => (
        <Fragment key={index}>
            {typeof part === "string" ? (
                part
            ) : part.touchWords && isTouch ? (
                part.touchWords
            ) : part.mouse && !isTouch ? (
                <Text className="ll-key">{part.mouse}</Text>
            ) : (
                <KeyChip input={part.input} />
            )}
        </Fragment>
    ));
    if (isCallout)
        return (
            <Text aria-label="Lesson" className="ll-biter-line">
                {content}
            </Text>
        );
    //  Under the night's strip, in the body face.
    return (
        <Text
            aria-label="Lesson"
            className="ll-body ll-lesson"
            style={{
                ...playType(PlayType.Body),
                fontFamily: "var(--hud-font)",
                maxWidth: formatHudLength(520),
                textAlign: "center",
                textWrap: "balance",
            }}
        >
            {content}
        </Text>
    );
}
