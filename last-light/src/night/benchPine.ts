import {
    addOrSetTrait,
    cosine,
    readPlayerId,
    readPlayers,
    readGameSeconds,
    readUnixSeconds,
    setTrait,
    sine,
    type AuthoritativeStep,
    type BotPoint,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { bellLeadSeconds } from "./table";
import { gameValley } from "../lantern/valley";
import { readSceneSetting } from "../scenes/sceneTime";
import { findPineSiege, isPineRunning } from "../pine/event";
import { PineKnobsTrait } from "../pine/boss";
import { pineBossBlow, pineBossKnobs, pineBossTree } from "../pine/bossRules";
import { pineTrunk } from "../forest/pineShape";
import { stepPine } from "../devtools/pine";
import { PlaytestPineStep, PlaytestRefusal } from "../devtools/playtest";
import { findBotWalkOverride, findHeightReader } from "./hunter";
import { isRunning, noteActive, SiegeStage, SiegeTrait } from "./siege";
import { isPineBot } from "./benchRoles";

//  The night each world's bench last rang the Pine on.
export const pineRungOn = new WeakMap<World, number>();

//  The Pine's event each world's bench last rang itself, whose gaps a loop
//  may shorten: never one a player rang.
export const benchPines = new WeakMap<World, Entity | undefined>();

//  The Pine's event each world's loop last rang, whose first wave it opens.
const pineLooped = new WeakMap<World, Entity>();

/** Rings the Pine again once the bench rang it and its event ended, and
 *  opens the new event's first wave at once, both through the Play tools'
 *  own steps, its ringer the first of its `pine` bots the room holds. */
export function loopPine(step: AuthoritativeStep, pine: number) {
    const world = step.world;
    if (!pineRungOn.has(world)) return;
    //  Every pass, so the gap's clock reads each stage on the step after it
    //  changed, whether or not a ringer stands in the room.
    shortenPineGap(step);
    const ringer = readPlayers(world).find((player) => isPineBot(player, pine));
    if (!ringer) return;
    if (!isPineRunning(world)) {
        //  The ring takes the ended event away, so its end is counted first.
        tallyPine(world, findPineSiege(world), false);
        if (stepPine(step, ringer, PlaytestPineStep.Ring) !== null) return;
        const rung = findPineSiege(world);
        benchPines.set(world, rung);
        if (rung) pineLooped.set(world, rung);
    }
    const looped = pineLooped.get(world);
    if (
        looped !== undefined &&
        looped === findPineSiege(world) &&
        looped.get(SiegeTrait)?.stage === SiegeStage.Ready
    )
        stepPine(step, ringer, PlaytestPineStep.FirstWave);
}

/** The share of a wave's own length a loop lets the gap after it run.
 *  With the step the Pine's re-ring and each gap's last step take, a
 *  looped event stands in a wave for at least two thirds of its steps at
 *  20 a second wherever each wave lasts 1 s or longer, as a test sweeps:
 *  40 bots clear a wave in 13 to 26 s against the game's 15 s gap, and no
 *  wave of 126 creatures falls in 1 s to guns of a 0.4 s cycle. */
export const loopGapShare = 0.4;

/** The game second a loop ends the gap that opened at `gapOpenedAt`, after
 *  a wave that opened at `waveOpenedAt`: the game's own `gameEnd` where
 *  sooner. */
export function readLoopGapEnd(
    waveOpenedAt: number,
    gapOpenedAt: number,
    gameEnd: number,
) {
    return Math.min(
        gameEnd,
        gapOpenedAt + Math.max(gapOpenedAt - waveOpenedAt, 0) * loopGapShare,
    );
}

//  The Pine's wave each world's loop last saw open, the game second it
//  opened at, and whether the gap after it was shortened.
const pineWaveClocks = new WeakMap<
    World,
    { siege: Entity; wave: number; openedAt: number; isGapSet: boolean }
>();
//  The game second of each world's last pass of the loop: the siege
//  changes stage after the bench's pass, so a stage first seen now changed
//  then.
const loopPassedAt = new WeakMap<World, number>();

/** Ends the Pine's gap by `readLoopGapEnd`. */
function shortenPineGap(step: AuthoritativeStep) {
    const world = step.world;
    const now = readGameSeconds(step);
    const changedAt = loopPassedAt.get(world) ?? now;
    loopPassedAt.set(world, now);
    const siege = findPineSiege(world);
    const record = siege?.get(SiegeTrait);
    if (!siege || !record || siege !== benchPines.get(world)) return;
    const clock = pineWaveClocks.get(world);
    const isSame = clock?.siege === siege && clock.wave === record.wave;
    if (record.stage === SiegeStage.Wave) {
        if (!isSame)
            pineWaveClocks.set(world, {
                siege,
                wave: record.wave,
                openedAt: changedAt,
                isGapSet: false,
            });
        return;
    }
    if (record.stage !== SiegeStage.Gap || !clock || !isSame) return;
    if (clock.isGapSet) return;
    clock.isGapSet = true;
    const end = readLoopGapEnd(
        clock.openedAt,
        changedAt,
        record.stageEndAtSeconds,
    );
    if (end < record.stageEndAtSeconds)
        setTrait(step, siege, SiegeTrait, {
            ...record,
            stageEndAtSeconds: end,
        });
}

/** Rings the Pine's bell once on `night`, through the Play tools' own
 *  step, its ringer the first of its `pine` bots the room holds. A world
 *  whose plaza has not stood yet is asked again next step. */
export function ringPine(
    step: AuthoritativeStep,
    pine: number,
    night: number,
    homesFirst = false,
) {
    const world = step.world;
    if (pineRungOn.get(world) === night) return;
    const ringer = readPlayers(world).find((player) => isPineBot(player, pine));
    if (!ringer) return;
    const refusal = stepPine(step, ringer, PlaytestPineStep.Ring);
    if (homesFirst && refusal === PlaytestRefusal.PineUnderWay)
        throw new Error(
            "BENCH_HOMES_FIRST reads the bench's own Pine after its homes, and another ring had the Pine's event under way: leave the Pine's bell to the bench.",
        );
    if (refusal === null) benchPines.set(world, findPineSiege(world));
    if (refusal === null || refusal === PlaytestRefusal.PineUnderWay) {
        pineRungOn.set(world, night);
        pineRefusedSince.delete(world);
        return;
    }
    //  A refusal that outlasts a plaza's first steps holds every bell for
    //  good, so the bench stops rather than time a night with no fight.
    const now = readUnixSeconds(step);
    const since = pineRefusedSince.get(world) ?? now;
    pineRefusedSince.set(world, since);
    if (now - since > pineRefusalSeconds)
        throw new Error(
            `BENCH_PINE: the Pine's ring was refused "${refusal}" for ${pineRefusalSeconds} s, so no bell rings. The Pine stands on the valley alone: run the room with SCENE_GAME_MAP=valley.`,
        );
}

/** The Pine's knobs a room's bench can set, each by its room setting. */
const pineKnobSettings = [
    {
        knob: "openingPerPlayers",
        address: "benchPineOpening",
        env: "BENCH_PINE_OPENING",
        example: "4",
        isWhole: true,
        says: "opens each of the Pine's stages with one creature for each that many counted",
    },
    {
        knob: "openingMost",
        address: "benchPineOpeningMost",
        env: "BENCH_PINE_OPENING_MOST",
        example: "8",
        isWhole: true,
        says: "tops each of the Pine's openings at that many",
    },
    {
        knob: "commonsMost",
        address: "benchPineCommonsMost",
        env: "BENCH_PINE_COMMONS_MOST",
        example: "24",
        isWhole: true,
        says: "tops each of the Pine's stages at that many commons",
    },
    {
        knob: "streamFireSeconds",
        address: "benchPineStreamFire",
        env: "BENCH_PINE_STREAM_FIRE",
        example: "4",
        isWhole: false,
        says: "sizes the Pine's stream at that many seconds of the counted players' summed fire over the roads",
    },
] as const;

/** The Pine's knobs a room's bench sets, by name. */
export type PineBenchKnobs = Partial<
    Record<(typeof pineKnobSettings)[number]["knob"], number>
>;

/** Puts the bench's knobs on the Pine's event while it gathers, before
 *  its first wave reads them. Every pass, so a looped event takes them
 *  too. */
export function armPineKnobs(step: AuthoritativeStep, knobs: PineBenchKnobs) {
    const siege = findPineSiege(step.world);
    if (!siege || siege.get(SiegeTrait)?.stage !== SiegeStage.Ready) return;
    const held = siege.get(PineKnobsTrait) ?? PineKnobsTrait.schema;
    const names = Object.keys(knobs) as (keyof PineBenchKnobs)[];
    if (names.every((name) => held[name] === knobs[name])) return;
    addOrSetTrait(step, siege, PineKnobsTrait, { ...held, ...knobs });
}

/** The Pine's knobs the room's settings name, each read against its
 *  knob's range, or undefined where none is named. */
export function readPineBenchKnobs(pine: number | undefined) {
    let knobs: PineBenchKnobs | undefined;
    for (const {
        knob,
        address,
        env,
        example,
        isWhole,
        says,
    } of pineKnobSettings) {
        const setting = readSceneSetting(address, env);
        if (!setting) continue;
        const value = Number(setting.value);
        const range = pineBossKnobs[knob];
        const give = setting.isAddress
            ? `?${address}=${example}`
            : `${env}=${example}`;
        if (
            setting.value.trim() === "" ||
            !Number.isFinite(value) ||
            (isWhole && !Number.isInteger(value)) ||
            value < range.min ||
            value > range.max
        )
            throw new Error(
                `${setting.name} ${says}, ${isWhole ? "a whole number" : "a number"} from ${range.min} to ${range.max}: give one such as ${give}.`,
            );
        if (pine === undefined)
            throw new Error(
                `${setting.name} sets the bench's Pine: name BENCH_PINE too, such as BENCH_PINE=100.`,
            );
        knobs = { ...knobs, [knob]: value };
    }
    return knobs;
}

//  The Pine's event each world's bench took to its boss.
const bossCalled = new WeakMap<World, Entity>();

/** Whether a slam's release, with `creatures` of the Pine's alive and
 *  `brands` in flight, fell at the Pine's heaviest: a brand out, and three
 *  quarters of its alive cap standing. */
export function isSlamAtLoad({
    creatures,
    brands,
    cap,
}: {
    creatures: number;
    brands: number;
    cap: number;
}) {
    return brands > 0 && creatures >= cap * 0.75;
}

/** The slams the Pine's boss released, those at its heaviest, and on the last release's step the
 *  Pine's living creatures, the boss among them, and the brands in
 *  flight. */
interface SlamTally {
    slams: number;
    atLoad: number;
    creatures: number;
    brands: number;
}

//  Each world's tally, which `countBossSlams` keeps.
export const slamTallies = new WeakMap<World, SlamTally>();

/** What `world`'s boss has released: nothing where the bench runs none. */
export function readSlamTally(world: World): SlamTally {
    return (
        slamTallies.get(world) ?? {
            slams: 0,
            atLoad: 0,
            creatures: 0,
            brands: 0,
        }
    );
}

/** Takes the bench's own Pine's event to its last round once its `pine`
 *  bots have all joined, through the Play tools' own step, its asker the
 *  first of those bots. The whole crowd is marked active as the Warden is
 *  called, so the last round is sized for the crowd, not for the hits
 *  that happened to land; the round then runs on its own clock. */
export function driveBossPeak(step: AuthoritativeStep, pine: number) {
    const world = step.world;
    const siege = findPineSiege(world);
    if (!siege || siege !== benchPines.get(world) || !isRunning(siege)) return;
    if (bossCalled.get(world) === siege) return;
    const crowd = readPlayers(world).filter((player) =>
        isPineBot(player, pine),
    );
    const [asker] = crowd;
    if (!asker || crowd.length < pine) return;
    if (stepPine(step, asker, PlaytestPineStep.Boss) === null) {
        bossCalled.set(world, siege);
        noteCrowd(step, siege, crowd);
    }
}

/** Marks each of `crowd` active in `siege`'s window now, so the event's
 *  next recount counts them. */
function noteCrowd(
    step: AuthoritativeStep,
    siege: Entity,
    crowd: readonly PlayerEntity[],
) {
    for (const player of crowd) noteActive(step, siege, readPlayerId(player));
}

//  The Unix second each world's bench was first refused the Pine's ring,
//  while the refusal lasts.
const pineRefusedSince = new WeakMap<World, number>();

/** Seconds the bench asks again for a refused ring before it throws. */
const pineRefusalSeconds = 30;

/** Whether the Pine's first wave opens within a bell's lead, or its event
 *  is past its gather: a bell rung then opens its first wave with the
 *  Pine's. False before the Pine is rung. */
export function isPineFirstWaveNear(step: AuthoritativeStep) {
    const record = findPineSiege(step.world)?.get(SiegeTrait);
    if (!record) return false;
    if (record.stage !== SiegeStage.Ready) return true;
    return record.stageEndAtSeconds - readGameSeconds(step) <= bellLeadSeconds;
}

/** Metres from the Pine its bots stand, round the trunk, inside the
 *  event's 20 m ward and clear of the trunk's cut and the post. */
const pineBotRing = 14;

/** Puts a bot on the Warden's side of the tree and inside slam reach.
 *  The other bots fill the rest of the ring. */
const pineBossBotRing =
    pineTrunk.solidRadius + pineBossTree.footing + pineBossBlow.reach / 2;

/** Where bot `number` of the Pine's `pine` stands: its own spot on a ring
 *  round the trunk, in turn, on the map's ground, since a bot's world
 *  mounts none. */
export function readPineBotSpot(
    world: World,
    number: number,
    pine: number,
): BotPoint {
    const isBossBench =
        readSceneSetting("benchPineBoss", "BENCH_PINE_BOSS")?.value === "1";
    const angle =
        ((number - 1) / pine) * Math.PI * 2 +
        (isBossBench ? gameValley.roadBearings[0] : 0);
    const ring = isBossBench ? pineBossBotRing : pineBotRing;
    const x = gameValley.pine.x + cosine(angle) * ring;
    const z = gameValley.pine.z + sine(angle) * ring;
    return [x, findHeightReader(world)(x, z), z];
}

/** The bots at the Pine's plaza, where the page's `?benchPine=` or the
 *  room's `BENCH_PINE` names a count: `Bot 1` to `Bot n`. None where
 *  neither does. Refused in a bots process whose room spreads its bots,
 *  builds or places them, since each of those walks would replace the
 *  plaza's. */
export function readPineBench(): number | undefined {
    const setting = readSceneSetting("benchPine", "BENCH_PINE");
    if (!setting) return undefined;
    const count = Number(setting.value);
    if (setting.value.trim() === "" || !Number.isInteger(count) || count < 1)
        throw new Error(
            `${setting.name} stands a whole number of bots at the Pine from 1: give one such as ${setting.isAddress ? "?benchPine=40" : "BENCH_PINE=40"}.`,
        );
    if (findBotWalkOverride())
        throw new Error(
            `${setting.name}: the room's spread, builder or places walk every bot to a spot of its own over the Pine's plaza, so drop BOT_SPREAD, BOT_BUILD and BOT_PLACES, and plant the homes with BENCH_HOMES=1.`,
        );
    return count;
}

/** The Pine's event as the night bench last saw it, its wave and stage,
 *  how many waves have opened and events ended held, which a loop raises
 *  past one, and the steps it stood in a wave. */
interface PineTally {
    siege: Entity | undefined;
    wave: number;
    stage: SiegeStage | undefined;
    waves: number;
    held: number;
    waveSteps: number;
}

const pineTallies = new WeakMap<World, PineTally>();

/** The Pine's tally the night bench took last step: none where it runs
 *  none. */
export function readPineTally(world: World): PineTally {
    return (
        pineTallies.get(world) ?? {
            siege: undefined,
            wave: 0,
            stage: undefined,
            waves: 0,
            held: 0,
            waveSteps: 0,
        }
    );
}

/** Counts a wave as it opens and an event as it ends held, and, where
 *  `isStep`, the step if the event stands in a wave. */
export function tallyPine(
    world: World,
    pine: Entity | undefined,
    isStep: boolean,
) {
    const last = readPineTally(world);
    const record = pine?.get(SiegeTrait);
    const wave = record?.wave ?? 0;
    const stage = record?.stage;
    const isNew = pine !== last.siege;
    const opened = stage === SiegeStage.Wave && (isNew || wave !== last.wave);
    const held =
        stage === SiegeStage.Held && (isNew || last.stage !== SiegeStage.Held);
    pineTallies.set(world, {
        siege: pine,
        wave,
        stage,
        waves: last.waves + (opened ? 1 : 0),
        held: last.held + (held ? 1 : 0),
        waveSteps:
            last.waveSteps + (isStep && stage === SiegeStage.Wave ? 1 : 0),
    });
}
