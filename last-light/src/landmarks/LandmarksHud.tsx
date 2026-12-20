import {
    AudioBusName,
    Hud,
    playSound,
    preloadSound,
    readGameSeconds,
    readSecondsSince,
    Slot,
    TransformTrait,
    useCharacter,
    useEvent,
    useWorld,
    useWorldRead,
    Views,
} from "@spawnite/engine";
import { readUnixSeconds } from "@spawnite/engine/core";
import { emberBurst } from "@spawnite/assets/sounds";
import { readItem } from "@spawnite/engine/inventory";
import { useState, type PropsWithChildren } from "react";
import { Notice, NoticeTone, toneColors, useOnceNews } from "../hud/Notice";
import { NewsRank } from "../hud/topSlots";
import { resultRowSound } from "../hud/plateSounds";
import { chestMoment, listChestStackTimes } from "./chestMoment";
import { ChestReveal, readChestRevealMs } from "./ChestReveal";
import { tierCues } from "./payCues";
import { ShadeKind } from "../night/shades";
import {
    isCacheNoticeDue,
    isCacheTaken,
    readCacheTakenAt,
    readNextCacheSeconds,
} from "./cache";
import { ChestAnsweredEvent, type ChestAnswer } from "./chest";
import { GuardianClearedEvent, GuardianStirredEvent } from "./guardian";
import { GuardsStirredEvent } from "./guards";
import { sayShadeVoices, ShadeVoice } from "../creatures/shadeVoices";
import { readGroundHeight } from "../night/ground";
import { GuardianBar } from "./GuardianBar";
import { guardianTellSeconds } from "./guardianRule";
import { ChestRefusal } from "./record";
import type { PaidStack } from "./pay";

//  What a landmark tells the player: what its chest gave, shown stack by
//  stack as the lid comes to rest in the ink and sound of its roll's tier,
//  over the opening's latch, creak and spill, or why it gave nothing,
//  under the screen's middle. It also shows its guards' bark before they
//  stand again.

/** Seconds a landmark's line stays. */
export const landmarkLineSeconds = 5;

/** The line a chest's answer shows. */
export function describeChestAnswer(
    answer: ChestAnswer,
    nowSeconds: number,
): string {
    if (answer.refusal === ChestRefusal.BagFull)
        return "Your bag is full: make room to take what the chest holds.";
    if (answer.refusal === ChestRefusal.NoCredit)
        return "No credit from this fight.";
    if (answer.refusal === ChestRefusal.OpenedThisClear)
        return "You took your share of this chest.";
    if (answer.refusal === ChestRefusal.CacheGuarded)
        return "Clear the guards first.";
    if (answer.refusal === ChestRefusal.CacheTaken) {
        const minutes = Math.max(
            1,
            Math.ceil((answer.opensAtSeconds - nowSeconds) / 60),
        );
        return `Someone took this half hour's cache. It stands again in ${minutes} min.`;
    }
    const pay = answer.stacks
        .map(
            ({ item, count }) =>
                `${count} ${readItem(item).displayName.toLowerCase()}`,
        )
        .join(", ");
    return `${pay} taken.`;
}

/** A chest's opening in one take: the latch, the creak and the lid on its
 *  stop, built by scripts/sounds/reward_sounds.py. */
export const chestOpenSound = "/assets/sounds/chest-open.mp3";

for (const { sound } of Object.values(tierCues)) preloadSound(sound);
preloadSound([chestOpenSound, emberBurst, resultRowSound]);

/** What an opening sounds, as `delaySeconds` from its answer: the latch,
 *  creak and lid, the embers as the lid clears, the tier's sound with the
 *  first stack and a soft knock with each one after. */
export function listChestOpenSounds(
    tierSound: string,
    stacks: number,
): { url: string; delaySeconds: number; volume: number; pitch: number }[] {
    const times = listChestStackTimes(stacks);
    return [
        { url: chestOpenSound, delaySeconds: 0, volume: 0.9, pitch: 1 },
        {
            url: emberBurst,
            delaySeconds: chestMoment.spillAtMs / 1000,
            volume: 0.55,
            pitch: 0.9,
        },
        ...times.map(({ showAtMs }, index) =>
            index === 0
                ? {
                      url: tierSound,
                      delaySeconds: showAtMs / 1000,
                      volume: 1,
                      pitch: 1,
                  }
                : {
                      url: resultRowSound,
                      delaySeconds: showAtMs / 1000,
                      volume: 0.5,
                      pitch: 1.15 + index * 0.04,
                  },
        ),
    ];
}

/** The cache's notice in the 5 minutes before it stands again, by the
 *  whole minutes left, once this half hour's was taken at
 *  `takenAtSeconds`; null while it stands, and outside those minutes. */
export function describeCacheNotice(
    takenAtSeconds: number,
    nowSeconds: number,
): string | null {
    if (!isCacheTaken(takenAtSeconds, nowSeconds)) return null;
    if (!isCacheNoticeDue(nowSeconds)) return null;
    const minutes = Math.max(
        1,
        Math.ceil((readNextCacheSeconds(nowSeconds) - nowSeconds) / 60),
    );
    return `The PvP zone's cache stands again in ${minutes} min.`;
}

/** The line a site's guards' bark shows at `nowSeconds`, by the whole
 *  seconds left before they stand again at `returnAtSeconds`, at least 1. */
export function describeGuardsStirred(
    nowSeconds: number,
    returnAtSeconds: number,
): string {
    const seconds = Math.max(1, Math.round(returnAtSeconds - nowSeconds));
    return `The guards stir. They stand again in ${seconds} s.`;
}

/** A line shown for `landmarkLineSeconds` from the game seconds it came. */
interface Shown {
    line: string;
    atSeconds: number;
    /** Whether it is one-time news, which no later event says again. */
    isOnce?: boolean;
}

/** `shown`'s line while its seconds last, read on the world's clock. */
function useTimedLine(shown: Shown | null) {
    return useWorldRead((read) =>
        shown && readSecondsSince(read, shown.atSeconds) < landmarkLineSeconds
            ? shown.line
            : null,
    );
}

/** The landmarks plugin's component: the game's own children, and beside
 *  them the landmarks' lines on the HUD. */
export function LandmarksView({ children }: PropsWithChildren) {
    return (
        <>
            {children}
            <Views>
                <GuardianBar />
                <LandmarksHud />
            </Views>
        </>
    );
}

/** The line a guardian's clear shows its crediting player. */
export function describeGuardianClear(record: { spark: string }) {
    return record.spark
        ? "The guardian falls. Your group earns a spark, and its chest holds your share."
        : "The guardian falls. Its chest holds your share.";
}

/** Each opening's reveal, so a second opening replaces the first. */
let revealIds = 0;

/** The landmarks' lines on the HUD. */
function LandmarksHud() {
    const world = useWorld();
    const character = useCharacter();
    const [answer, setAnswer] = useState<Shown | null>(null);
    //  What an opening gave, while its reveal stands.
    const [reveal, setReveal] = useState<{
        id: number;
        stacks: readonly PaidStack[];
        ink: string;
    } | null>(null);
    const [tone, setTone] = useState(NoticeTone.Plain);
    const [guardian, setGuardian] = useState<Shown | null>(null);
    const [guards, setGuards] = useState<Shown | null>(null);
    useEvent(ChestAnsweredEvent, ({ record }) => {
        const cue = record.tier ? tierCues[record.tier] : null;
        //  An opening that paid is its moment: the stacks show as the lid
        //  rests, and the line stays for a refusal.
        if (cue && !record.refusal && record.stacks.length > 0) {
            for (const { url, ...options } of listChestOpenSounds(
                cue.sound,
                record.stacks.length,
            ))
                playSound(url, { bus: AudioBusName.Interface, ...options });
            const id = ++revealIds;
            setAnswer(null);
            setReveal({
                id,
                stacks: record.stacks,
                ink: toneColors[cue.tone],
            });
            setTimeout(
                () => setReveal((shown) => (shown?.id === id ? null : shown)),
                readChestRevealMs(record.stacks.length),
            );
            return;
        }
        if (cue) playSound(cue.sound, { bus: AudioBusName.Interface });
        setTone(cue?.tone ?? NoticeTone.Plain);
        setAnswer({
            line: describeChestAnswer(record, readUnixSeconds(world)),
            atSeconds: readGameSeconds(world),
        });
    });
    useEvent(GuardianStirredEvent, ({ record }) => {
        const seconds = Math.min(
            guardianTellSeconds,
            Math.max(
                1,
                Math.round(record.returnAtSeconds - readUnixSeconds(world)),
            ),
        );
        setGuardian({
            line: `The guardian stirs. It stands again in ${seconds} s.`,
            atSeconds: readGameSeconds(world),
        });
    });
    //  A cry from the yard, a common's call, and the line.
    useEvent(GuardsStirredEvent, ({ record }) => {
        const listener = character?.get(TransformTrait)?.position;
        if (listener)
            sayShadeVoices(
                world,
                [
                    {
                        kind: ShadeKind.Shade,
                        voice: ShadeVoice.Notice,
                        at: {
                            x: record.x,
                            y: readGroundHeight(world, record.x, record.z),
                            z: record.z,
                        },
                    },
                ],
                listener,
            );
        setGuards({
            line: describeGuardsStirred(
                readUnixSeconds(world),
                record.returnAtSeconds,
            ),
            atSeconds: readGameSeconds(world),
        });
    });
    //  The newest guardian record is the news: a clearance not yet shown
    //  gives way to a later clearance or stirring, as every one-time
    //  notice gives way to its producer's newer record.
    useEvent(GuardianClearedEvent, ({ record }) =>
        setGuardian({
            line: describeGuardianClear(record),
            atSeconds: readGameSeconds(world),
            isOnce: true,
        }),
    );
    const timedGuardianLine = useTimedLine(guardian);
    //  A guardian stirring is live, gone with its seconds; a guardian
    //  cleared is one-time news, which waits for its turn in the row.
    const cleared = useOnceNews(guardian?.isOnce ? guardian.atSeconds : null);
    const clearedLine =
        guardian?.isOnce && cleared.due === guardian.atSeconds
            ? guardian.line
            : null;
    const stirLine = guardian?.isOnce ? null : timedGuardianLine;
    const guardianLine = clearedLine ?? stirLine;
    const guardsLine = useTimedLine(guards);
    const answerLine = useTimedLine(answer);
    const cacheLine = useWorldRead((read) =>
        describeCacheNotice(readCacheTakenAt(read), readUnixSeconds(read)),
    );
    if (!answerLine && !guardianLine && !guardsLine && !cacheLine && !reveal)
        return null;
    return (
        <Hud>
            {clearedLine && (
                <Notice
                    key={guardian?.atSeconds}
                    title="Guardian"
                    rank={NewsRank.Guardian}
                    showSeconds={landmarkLineSeconds}
                    onShown={cleared.onShown}
                >
                    {clearedLine}
                </Notice>
            )}
            {stirLine && (
                <Notice
                    key={guardian?.atSeconds}
                    title="Guardian"
                    rank={NewsRank.Guardian}
                >
                    {stirLine}
                </Notice>
            )}
            {guardsLine && !guardianLine && (
                <Notice title="Guards" rank={NewsRank.Guardian}>
                    {guardsLine}
                </Notice>
            )}
            {cacheLine && <Notice title="PvP zone">{cacheLine}</Notice>}
            {answerLine && (
                <Notice slot={Slot.Bottom} tone={tone}>
                    {answerLine}
                </Notice>
            )}
            {reveal && (
                <ChestReveal
                    key={reveal.id}
                    stacks={reveal.stacks}
                    ink={reveal.ink}
                />
            )}
        </Hud>
    );
}
