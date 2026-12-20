import {
    addTrait,
    createQuery,
    DamagedEvent,
    defineTrait,
    HealthTrait,
    ModelTrait,
    OneShotClipTrait,
    playClip,
    playFlinch,
    playLocomotion,
    readEach,
    readEvents,
    readField,
    readGameSeconds,
    readGameSecondsAfter,
    readTickRate,
    Reach,
    setTrait,
    stopClip,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import { AshenClip, RunnerClip, ThrowerClip } from "../creatures/kinds";
import {
    HitSide,
    isWeakSpotZone,
    readHeading,
    readStagger,
    staggerSeconds,
    knockPeakShare,
    recoilRestSeconds,
    recordedHitClipSeconds,
} from "../creatures/shadeHits";
import {
    commonStrikeSeconds,
    readStepClawSeconds,
    tellSeconds,
} from "../night/claw";
import {
    CommonFeintTrait,
    readCreatureBlowSeconds,
    readShadeScale,
    ShadeKind,
    ShadeNoticeTrait,
    ShadeTrait,
} from "../night/shades";
import {
    readShadeClipSeconds,
    readShadeTellSeconds,
    readWardBlowSeconds,
    SiegeShadeTrait,
} from "../night/siege";
import { commonPlaces, commonPlant } from "../night/table";
import { AshenMode } from "./ashenModel";
import {
    ashenModelName,
    runnerModelName,
    throwerModelName,
} from "./ashenNames";
//  The models' registrations, which the records' clips name.
import "../models";

//  The room's records of each common Ashen and each thrower, which every
//  page's herd draws it from and the room poses a shot's moment from: its
//  loops by the speed it moves at, and over them its notice, its blow, a
//  hit's reaction and its channel's rise. The precedence and the timings
//  are the herd's own: a blow over a hit, a hit over a notice.

/** Seconds a change of clip fades over, and a hit's reaction: a recoil
 *  peaks in an eighth of a second. */
const fadeSeconds = 0.2;
const hitFadeSeconds = 0.05;
const noticeFadeSeconds = 0.1;
const feintFadeSeconds = 0.05;
/** Seconds a rise fades in and out over at most, and those into it the
 *  loops change to the channel's under it: once the rise covers the body
 *  whole, so the herd, which draws two clips, never draws three. */
const drainFadeSeconds = 0.4;
/** Seconds the loops take to change under a rise: the engine's
 *  locomotion fade. */
const loopsChangeSeconds = 0.2;

/** Seconds `rise` fades in and out over: the most, or less for a rise too
 *  short to hold the body whole while the loops change under it, so a
 *  short rise reaches its pose and holds it rather than standing back up
 *  between it and the channel's loop. */
function readRiseFade(riseSeconds: number) {
    return Math.min(drainFadeSeconds, (riseSeconds - loopsChangeSeconds) / 2);
}
/** The clips one kind's records play over its loops, and their seconds
 *  (`spawnite model check`). */
interface RecordedKind {
    kind: ShadeKind;
    /** Its blow: the common's lunge, the thrower's throw. */
    blow: string;
    blowSeconds: number;
    notice: string;
    noticeSeconds: number;
    /** Its swell at the lantern, for a kind that has one: the rise from
     *  its rest into the channel's loop, its seconds, and whether it
     *  swells this step. */
    swell?: {
        rise: string;
        riseSeconds: number;
        isOn: (step: AuthoritativeStep, entity: Entity) => boolean;
    };
    hitLeft: string;
    hitRight: string;
}

/** Each kind the room writes records for, by the model it wears. */
const recordedKinds: ReadonlyMap<string, RecordedKind> = new Map<
    string,
    RecordedKind
>([
    [
        ashenModelName,
        {
            kind: ShadeKind.Shade,
            blow: AshenClip.Lunge,
            blowSeconds: 1.433,
            notice: AshenClip.Notice,
            noticeSeconds: 0.4,
            hitLeft: AshenClip.HitLeft,
            hitRight: AshenClip.HitRight,
        },
    ],
    [
        throwerModelName,
        {
            kind: ShadeKind.Caster,
            blow: ThrowerClip.Throw,
            blowSeconds: 1.433,
            notice: ThrowerClip.Notice,
            noticeSeconds: 0.4,
            hitLeft: ThrowerClip.HitLeft,
            hitRight: ThrowerClip.HitRight,
        },
    ],
    [
        runnerModelName,
        {
            kind: ShadeKind.Shade,
            blow: RunnerClip.Lunge,
            blowSeconds: 1.433,
            notice: RunnerClip.Notice,
            noticeSeconds: 0.4,
            //  Its swell at the lantern plays as a channel: the rise into
            //  its crouch, then the crouch held through the fuse.
            swell: {
                rise: RunnerClip.SwellRise,
                riseSeconds: 0.3,
                //  The room's own reading: planted at the post, its fuse
                //  burning.
                isOn: (_step, entity) =>
                    (readField(entity, SiegeShadeTrait, "burstAtSeconds") ??
                        -1) >= 0,
            },
            hitLeft: RunnerClip.HitLeft,
            hitRight: RunnerClip.HitRight,
        },
    ],
]);

const recorded = createQuery(ShadeTrait, ModelTrait, TransformTrait);

/** What a recorded creature's records read of the pass before: the game
 *  seconds its drain began at, -1 while it drains nothing, and those of
 *  the hit that last recoiled it, -1 before one, whatever clip took the
 *  record since. The room's alone, so a checkpoint's continue keeps them.
 *  Its presence marks a creature the pass has met. */
const AshenStrideTrait = defineTrait(
    "nightAshenStride",
    { drainFromSeconds: -1, recoilAtSeconds: -1 },
    { reach: Reach.Authority },
);

/** Writes each common Ashen's and each thrower's records this step: its
 *  mode, its one-shot plays and a hit's stagger. Runs after the step's
 *  cast and flinch, so a flinch that cancels a wind-up ends its blow on
 *  the same tick. */
export function writeAshenRecords(step: AuthoritativeStep) {
    const now = readGameSeconds(step);
    //  A play made in a step starts on the tick after it.
    const toPlay = readGameSecondsAfter(step, 1 / readTickRate(step)) - now;
    readEach(step.world, recorded, ([shade, model, transform], entity) => {
        const row = recordedKinds.get(model.name);
        if (row?.kind !== shade.kind) return;
        if (import.meta.env?.DEV) checkScale(shade.kind, transform.scale.x);
        const lastDrain = readField(
            entity,
            AshenStrideTrait,
            "drainFromSeconds",
        );
        const drainFromSeconds = writeCreature(step, entity, row, {
            now,
            toPlay,
            isMet: lastDrain !== undefined,
            drainFromSeconds: lastDrain ?? -1,
        });
        if (lastDrain === undefined)
            addTrait(step, entity, AshenStrideTrait, { drainFromSeconds });
        //  Most creatures keep their drain from one step to the next: a
        //  write of the record it holds changes nothing.
        else if (lastDrain !== drainFromSeconds)
            setTrait(step, entity, AshenStrideTrait, { drainFromSeconds });
    });
    for (const { entity, record } of readEvents(step, DamagedEvent)) {
        const row = entity && readRecordedKind(entity);
        if (row) writeHit(step, entity, row, record, now);
    }
}

/** Throws where a creature of `kind` stands at `scale` rather than its
 *  kind's, which its zones on its bones follow: a spawn that left out
 *  `readShadeScale`, found by the first test or page that steps it. */
//  ponytail: a check, not a shape. The engine's spawn takes the scale
//  apart from the traits, so a caller can pair the thrower's traits with
//  scale 1. A creature spawn that returns both together would lift it.
function checkScale(kind: ShadeKind, scale: number) {
    const kept = readShadeScale(kind);
    if (Math.abs(scale - kept) > 1e-6)
        throw new Error(
            `A ${kind} wearing its model stands at the scale ${scale}, where its zones on its bones need ${kept}: pass scale: readShadeScale(kind) to its spawn, beside createShadeTraits.`,
        );
}

/** The records `entity` plays, where it is a kind the records draw. */
function readRecordedKind(entity: Entity) {
    const row = recordedKinds.get(readField(entity, ModelTrait, "name") ?? "");
    return row && entity.get(ShadeTrait)?.kind === row.kind ? row : undefined;
}

/** What `writeCreature` reads of the step beside the creature. */
interface CreatureStep {
    now: number;
    /** Seconds from now to the tick a play made now starts on. */
    toPlay: number;
    /** Whether a pass before this one met the creature. */
    isMet: boolean;
    /** Game seconds its drain began at, -1 for none, the pass before. */
    drainFromSeconds: number;
}

/** Writes `entity`'s records this step, a creature that plays `row`'s,
 *  and returns the game seconds its drain began at, -1 for none. */
function writeCreature(
    step: AuthoritativeStep,
    entity: Entity,
    row: RecordedKind,
    { now, toPlay, isMet, drainFromSeconds }: CreatureStep,
) {
    if ((readField(entity, HealthTrait, "current") ?? 1) <= 0) return -1;
    const play = entity.get(OneShotClipTrait);
    const blow = readBlowSeconds(step, entity, row, now);
    //  The blow, from the claw's clock, wins over everything it meets.
    if (blow >= 0) {
        const { start, rate } = readBlowPlay(entity, row, blow, toPlay);
        //  Only a blow still playing goes on: a strike played out keeps
        //  its name, and the next bite's coil fades in over the pose under it.
        const isPlayed = play?.name === row.blow && isPlaying(play, row, now);
        const coil = readBlowCoil(row);
        if (
            !isPlayAt(play, row.blow, blow, now, toPlay / 2) ||
            play?.speed !== rate
        )
            playClip(step, entity, row.blow, {
                start,
                speed: rate,
                //  The coil holds its last frame until the strike's play
                //  takes over, so a release between two ticks draws no
                //  overrun to step back from.
                ...(rate !== 1 && { end: coil, hold: true }),
                //  The release goes on from the same moment of the same clip.
                fadeSeconds: isPlayed ? 0 : fadeSeconds,
            });
    } else if (play?.name === row.blow && isPlaying(play, row, now))
        stopClip(step, entity);
    const { swell } = row;
    const isDraining = swell?.isOn(step, entity) ?? false;
    const isNewDrain = isDraining && drainFromSeconds < 0;
    const drainedFrom = !isDraining ? -1 : isNewDrain ? now : drainFromSeconds;
    const riseFade = swell ? readRiseFade(swell.riseSeconds) : 0;
    const mode =
        isDraining && now - drainedFrom >= riseFade
            ? AshenMode.Channel
            : AshenMode.Prowl;
    //  A prowl is the engine's already unless a drain ended since the pass
    //  before: that pass named prowl where it returned no drain, and before
    //  its drain's rise had faded, and the fallen stay down, so every pass
    //  before this one lived. A channel is named on each pass it holds.
    if (
        !isMet ||
        mode === AshenMode.Channel ||
        (drainFromSeconds >= 0 && !isDraining)
    )
        playLocomotion(entity, mode);
    if (blow >= 0) return drainedFrom;
    //  A swell that ends mid-rise lets its loops back; a blow or a hit has
    //  replaced the rise already.
    if (swell && !isDraining && play?.name === swell.rise)
        stopClip(step, entity, { play: play.plays });
    if (swell && isNewDrain) {
        playClip(step, entity, swell.rise, { fadeSeconds: riseFade });
        return drainedFrom;
    }
    const feint = readField(entity, CommonFeintTrait, "atSeconds") ?? -1;
    const feintAge = now - feint;
    const feintStart = feintAge + toPlay;
    if (
        row.kind === ShadeKind.Shade &&
        feint >= 0 &&
        feintAge >= 0 &&
        feintAge < commonPlaces.feintSeconds
    ) {
        const claw = readStepClawSeconds(step, entity);
        const tell = readShadeTellSeconds(entity, claw, now);
        if (tell >= 0 && tell < row.blowSeconds) {
            if (
                play?.name === row.notice &&
                play.end === commonPlaces.feintSeconds
            ) {
                const siege = entity.get(SiegeShadeTrait);
                const tellAge =
                    claw >= 0
                        ? claw
                        : readWardBlowSeconds(
                              siege?.wardBlowAtSeconds ?? -1,
                              now,
                              row.kind,
                              siege?.isFlameBiter,
                          );
                //  A blank record takes over at the tell. Its own start
                //  keeps earlier reads on the feint's original curve.
                const cutAt = Math.max(
                    play.atSeconds,
                    //  The stream rounds to four decimals. Keep the cut
                    //  at or before the unrounded tick used by both readers.
                    now - Math.max(0, tellAge) - 0.0001,
                );
                stopClip(step, entity, { play: play.plays });
                setTrait(step, entity, OneShotClipTrait, {
                    atSeconds: cutAt,
                    //  These Ashen only use the full-body slot.
                    plays: play.plays + 1,
                    stopAtSeconds: cutAt,
                    stoppedName: "",
                });
            }
        } else {
            //  A newer play already answered this pick. A hit covering the
            //  pick also takes the cue, even when its clip ends before the cue.
            const hit =
                play?.name === row.hitLeft || play?.name === row.hitRight;
            if (
                feintStart < commonPlaces.feintSeconds &&
                (!play || play.atSeconds <= feint) &&
                !(hit && feint < play.atSeconds + recordedHitClipSeconds)
            )
                playClip(step, entity, row.notice, {
                    start: feintStart,
                    end: commonPlaces.feintSeconds,
                    fadeSeconds: feintFadeSeconds,
                });
        }
        return drainedFrom;
    }
    //  The notice plays once from the room's moment, and a hit or a blow
    //  started since ends it for good. A stop keeps the play's start.
    const notice = readField(entity, ShadeNoticeTrait, "atSeconds") ?? -1;
    const into = now - notice;
    if (
        notice >= 0 &&
        into < row.noticeSeconds &&
        (!play || play.atSeconds < notice + toPlay / 2)
    )
        playClip(step, entity, row.notice, { fadeSeconds: noticeFadeSeconds });
    return drainedFrom;
}

/** Seconds of `row`'s blow clip its coil plays over the wind-up. */
const readBlowCoil = (row: RecordedKind) =>
    row.kind === ShadeKind.Shade
        ? tellSeconds - commonStrikeSeconds
        : tellSeconds;

//  ponytail: the strike is scheduled a tick ahead, so a cast cancelled on
//  its release tick draws one tick of it before the stop stands. A stop
//  that withdraws a play on its own start tick would remove that extra tick.
/** Where a play of `row`'s blow made now starts, `toPlay` seconds on, and
 *  at what rate: one that reaches the coil's end by then starts at the
 *  coil's end at the clip's own pace, on the tick the cast releases, which
 *  the claw's clock reads as the coil's end however the deadline fell
 *  between two ticks. */
function readBlowPlay(
    entity: Entity,
    row: RecordedKind,
    seconds: number,
    toPlay: number,
) {
    const coil = readBlowCoil(row);
    const coilSeconds =
        row.kind === ShadeKind.Shade
            ? commonPlant.coilSeconds
            : readCreatureBlowSeconds(entity).windUp;
    const rate = seconds < coil ? coil / coilSeconds : 1;
    const start = seconds + toPlay * rate;
    //  A tenth of a millisecond of rounding still crosses.
    if (rate === 1 || start < coil - 1e-4) return { start, rate };
    return { start: coil, rate: 1 };
}

/** Seconds into its blow's clip this step, or -1 outside it. */
function readBlowSeconds(
    step: AuthoritativeStep,
    entity: Entity,
    row: RecordedKind,
    now: number,
) {
    const seconds = readShadeClipSeconds(
        entity,
        readStepClawSeconds(step, entity),
        now,
    );
    return seconds >= 0 && seconds < row.blowSeconds ? seconds : -1;
}

/** Whether `play` plays `clip` within `within` seconds of `seconds` into
 *  it now. */
function isPlayAt(
    play: ReturnType<typeof readPlay>,
    clip: string,
    seconds: number,
    now: number,
    within: number,
) {
    return (
        play?.name === clip &&
        Math.abs(play.start + (now - play.atSeconds) * play.speed - seconds) <
            within
    );
}

/** Whether `play`, `row`'s blow, still plays now, short of its clip's
 *  end. */
function isPlaying(
    play: NonNullable<ReturnType<typeof readPlay>>,
    row: RecordedKind,
    now: number,
) {
    return play.start + (now - play.atSeconds) * play.speed < row.blowSeconds;
}

const readPlay = (entity: Entity) => entity.get(OneShotClipTrait);

/** A hit's stagger and, while it does not lunge, its reaction on the
 *  side struck. The killing hit throws neither: its death's clip carries
 *  the knock. */
function writeHit(
    step: AuthoritativeStep,
    entity: Entity,
    row: RecordedKind,
    hit: { source: Entity | null; zone: string | null; healthTaken: number },
    now: number,
) {
    const health = entity.get(HealthTrait);
    if (!health || health.current <= 0) return;
    const transform = entity.get(TransformTrait);
    if (!transform) return;
    const { position, rotation } = transform;
    const source = hit.source?.isAlive()
        ? hit.source.get(TransformTrait)?.position
        : undefined;
    const stagger = readStagger({
        feet: position,
        heading: readHeading(rotation),
        from: source ?? null,
        taken: hit.healthTaken,
        maximum: health.maximum,
        isWeakSpot: isWeakSpotZone(row.kind, hit.zone),
    });
    playFlinch(entity, {
        x: stagger.awayX * stagger.metres,
        z: stagger.awayZ * stagger.metres,
        seconds: staggerSeconds,
        peakShare: knockPeakShare,
    });
    if (readBlowSeconds(step, entity, row, now) >= 0) return;
    const recoilAt = entity.get(AshenStrideTrait)?.recoilAtSeconds ?? -1;
    if (
        recoilAt >= 0 &&
        //  Less half a tick for the clock's rounding, so a gun whose cycle
        //  is the window recoils on each hit.
        now - recoilAt < recoilRestSeconds - 0.5 / readTickRate(step)
    )
        return;
    if (entity.has(AshenStrideTrait))
        setTrait(step, entity, AshenStrideTrait, { recoilAtSeconds: now });
    else addTrait(step, entity, AshenStrideTrait, { recoilAtSeconds: now });
    playClip(
        step,
        entity,
        stagger.side === HitSide.Left ? row.hitLeft : row.hitRight,
        {
            fadeSeconds: hitFadeSeconds,
        },
    );
}
