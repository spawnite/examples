import {
    createQuery,
    findCharacter,
    HealthTrait,
    readGameSeconds,
    readGameSecondsAfter,
    readPlayerId,
    setTrait,
    teleport,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    destroySiege,
    destroySiegeCreatures,
    noteActive,
    SiegeStage,
    SiegeTrait,
} from "../night/siege";
import { cutHomeNights } from "../night/admission";
import { standPinePost } from "../pine/bell";
import { findPineBoss, kneelPineBoss } from "../pine/boss";
import {
    callPine,
    endPine,
    findPineSiege,
    isPineRunning,
    openFirstPineWave,
    readPineCounted,
} from "../pine/event";
import {
    isBossKneeling,
    PineEnd,
    PineEventTrait,
    PinePlazaTrait,
} from "../pine/eventTrait";
import { pineDeadlineSeconds, pineWaves, timedWaves } from "../pine/rules";
import {
    findPlaytestPlace,
    PlaytestPineStep,
    PlaytestPlace,
    PlaytestRefusal,
    standOnPlaytestSpot,
} from "./playtest";
import { readGroundHeight } from "../night/ground";

//  The Play tools' steps through the Pine's event, so a person stands in
//  each of its states without waiting: the bell rung past its rests, the
//  first wave past the gather, the Warden past the third wave, the Warden
//  on its knee, each end, a death in its fight and a newcomer's join.

const plazas = createQuery(PinePlazaTrait);

/** Metres east of the Pine a bleed-out stands the character: in the
 *  event's fight, past its 20 m ward, between two roads. */
const bleedOutOffset = 30;

/** Why a Pine step did not land. */
type PineRefusal =
    | PlaytestRefusal.NoCharacter
    | PlaytestRefusal.NoPlaza
    | PlaytestRefusal.PineUnderWay
    | PlaytestRefusal.NoPineEvent
    | PlaytestRefusal.NoPineBoss
    | PlaytestRefusal.PineBossKneels;

/** Does `asked` to the Pine's event for `player`: null where it landed,
 *  else why not. */
export function stepPine(
    step: AuthoritativeStep,
    player: PlayerEntity,
    asked: PlaytestPineStep,
): PineRefusal | null {
    if (!step.world.queryFirst(plazas)) return PlaytestRefusal.NoPlaza;
    const post = standPinePost(step);
    const siege = findPineSiege(step.world);
    if (asked === PlaytestPineStep.Ring) {
        if (siege && isPineRunning(step.world))
            return PlaytestRefusal.PineUnderWay;
        //  An ended event drawing its dark back goes first, so the new one
        //  is the one every read finds.
        if (siege) destroySiege(step, siege);
        callPine(step, post, player);
        return null;
    }
    const record = siege?.get(SiegeTrait);
    if (!siege || !record || !isPineRunning(step.world))
        return PlaytestRefusal.NoPineEvent;
    if (
        asked === PlaytestPineStep.Boss ||
        asked === PlaytestPineStep.SecondWave ||
        asked === PlaytestPineStep.ThirdWave
    ) {
        const targetWave = asked === PlaytestPineStep.SecondWave ? 2 : 3;
        const beforeBoss = asked === PlaytestPineStep.Boss;
        if (
            record.wave > targetWave ||
            (siege.get(PineEventTrait)?.wavesDone ?? 0) >= timedWaves
        )
            return PlaytestRefusal.NoPineEvent;
        primePineStage(step, siege, player, { targetWave, beforeBoss });
        return null;
    }
    if (asked === PlaytestPineStep.BossKneel) {
        const boss = findPineBoss(step.world);
        if (!boss) return PlaytestRefusal.NoPineBoss;
        if (isBossKneeling(boss)) return PlaytestRefusal.PineBossKneels;
        kneelPineBoss(step, siege, boss);
        return null;
    }
    if (
        asked === PlaytestPineStep.BleedOut ||
        asked === PlaytestPineStep.Newcomer
    ) {
        const character = findCharacter(step.world, player);
        if (!character) return PlaytestRefusal.NoCharacter;
        if (asked === PlaytestPineStep.Newcomer) {
            //  Where every join stands, outside the event's dark.
            const spawn = findPlaytestPlace(
                step.world,
                player,
                PlaytestPlace.Spawn,
            );
            if (!spawn) return PlaytestRefusal.NoCharacter;
            standOnPlaytestSpot(step, character, spawn);
            return null;
        }
        const at = siege.get(TransformTrait)?.position;
        if (!at) return PlaytestRefusal.NoPineEvent;
        const x = at.x + bleedOutOffset;
        teleport(step, character, {
            position: { x, y: readGroundHeight(step.world, x, at.z), z: at.z },
        });
        //  At zero health, which the next reap knocks out, whatever the
        //  character's invulnerability.
        setTrait(step, character, HealthTrait, { current: 0 });
        return null;
    }
    if (
        asked === PlaytestPineStep.FirstWave ||
        asked === PlaytestPineStep.ForceFirstWave
    ) {
        if (record.stage !== SiegeStage.Ready)
            return PlaytestRefusal.NoPineEvent;
        if (asked === PlaytestPineStep.ForceFirstWave)
            openFirstPineWave(step, siege, post);
        else
            setTrait(step, siege, SiegeTrait, {
                ...record,
                stageEndAtSeconds: readGameSeconds(step),
            });
        return null;
    }
    endPine(
        step,
        siege,
        post,
        asked === PlaytestPineStep.Hold ? PineEnd.Held : PineEnd.Lost,
        readPineCounted(step, siege),
    );
    return null;
}

/** Clears earlier stages so the event itself opens the requested stage
 *  or calls its boss. An event in its gather starts the clock here. */
function primePineStage(
    step: AuthoritativeStep,
    siege: Entity,
    player: PlayerEntity,
    { targetWave, beforeBoss }: { targetWave: number; beforeBoss: boolean },
) {
    destroySiegeCreatures(step, siege);
    const pine = siege.get(PineEventTrait);
    const record = siege.get(SiegeTrait);
    if (!pine || !record) return;
    const isGathering = pine.firstWaveAtSeconds < 0;
    //  The fight starts here, so the homes take the first wave's cut.
    if (isGathering) cutHomeNights(step);
    setTrait(step, siege, PineEventTrait, {
        ...pine,
        wavesDone: targetWave - 1,
        spawnEndsAtSeconds: readGameSeconds(step),
        ...(isGathering && {
            firstWaveAtSeconds: readGameSeconds(step),
            deadlineAtSeconds: readGameSecondsAfter(step, pineDeadlineSeconds),
        }),
    });
    setTrait(step, siege, SiegeTrait, {
        ...record,
        stage: beforeBoss ? SiegeStage.Wave : SiegeStage.Gap,
        stageEndAtSeconds: readGameSeconds(step),
        wave: beforeBoss ? targetWave : targetWave - 1,
        waves: pineWaves,
        shadesLeft: 0,
        bitersLeft: 0,
        runnersLeft: 0,
        castersLeft: 0,
        breakersLeft: 0,
    });
    noteActive(step, siege, readPlayerId(player));
}
