import { useFrame } from "@react-three/fiber";
import {
    Sound,
    useControlled,
    useQuery,
    useQueryFirst,
    useTrait,
    useWorld,
    type SoundHandle,
} from "@spawnite/engine";
import { readGameSeconds, readSecondsSince } from "@spawnite/engine/core";
import { useMemo, useRef } from "react";
import { CarTrait } from "../car/car";
import { findMatchEntity, MatchPhase, MatchTrait } from "../rules/match";
import { SideTrait, type Side } from "../rules/sides";
import { tuningDefaults } from "../tuning/defaults";
import { TuningTrait } from "../tuning/tuning";
import { endFiles, playEndCue } from "./courtSounds";
import {
    createEndHeard,
    EndSting,
    isCrowdHeard,
    isOwnWin,
    noteLossCue,
    stepEndSounds,
    type EndMoment,
} from "./matchEnd";

//  The match's end as `matchEnd.ts` reads it, from the room's phase: the
//  crowd's loop mounts while the match is won, near on a winner's page and
//  far on any other that hears it, and each frame sets its volume and plays
//  the sting the verdict brings.
//  What the page heard lives as long as the won phase, so a page whose
//  side changes swaps the crowd's file and never hears the win again.

/** The match's end's sounds. */
export function MatchEndSounds() {
    const record = useTrait(useQueryFirst(MatchTrait), MatchTrait);
    const isWon = record?.phase === MatchPhase.Over && record.winner !== null;
    return isWon ? <EndCrowd winner={record.winner} /> : null;
}

interface EndCrowdProps {
    winner: Side;
}

function EndCrowd({ winner }: EndCrowdProps) {
    const world = useWorld();
    const tuning =
        useTrait(useQuery(TuningTrait)[0], TuningTrait) ?? tuningDefaults;
    const [ownCar] = useControlled(CarTrait);
    const ownSide = useTrait(ownCar, SideTrait)?.side ?? null;
    const url = isOwnWin(ownSide, winner) ? endFiles.crowd : endFiles.farCrowd;
    const isHeard = isCrowdHeard(ownSide, winner);
    const crowdRef = useRef<SoundHandle>(null);
    //  What each frame reads and writes, made once.
    const endState = useMemo(() => {
        const moment: EndMoment = {
            isOver: false,
            winner: null,
            phaseAtSeconds: 0,
            elapsedSeconds: 0,
            roomElapsedSeconds: 0,
            ownSide: null,
            celebrationSeconds: 0,
        };
        return { moment, heard: createEndHeard() };
    }, []);
    useFrame(() => {
        const match = findMatchEntity(world);
        const record = match?.get(MatchTrait);
        if (!match || !record) return;
        const { moment } = endState;
        moment.isOver = record.phase === MatchPhase.Over;
        moment.winner = record.winner;
        moment.phaseAtSeconds = record.phaseAtSeconds;
        //  The page's own clock, as the end's beats read it.
        moment.elapsedSeconds = readGameSeconds(world) - record.phaseAtSeconds;
        moment.roomElapsedSeconds = readSecondsSince(
            match,
            MatchTrait,
            record.phaseAtSeconds,
        );
        moment.ownSide = ownCar?.get(SideTrait)?.side ?? null;
        moment.celebrationSeconds = tuning.celebrationSeconds;
        const sounds = stepEndSounds(endState.heard, moment);
        const played =
            sounds.sting === null ? null : playEndCue(stingFiles[sounds.sting]);
        //  The music waits on the phrase only where it started, whatever the
        //  page's side is later.
        if (sounds.isMet)
            noteLossCue(
                world,
                record.phaseAtSeconds,
                sounds.sting === EndSting.Loss && played?.isPlaying()
                    ? readGameSeconds(world)
                    : null,
            );
        crowdRef.current?.setVolume(sounds.crowd);
    });
    return isHeard ? <Sound url={url} loop volume={0} ref={crowdRef} /> : null;
}

/** Each sting's file. */
const stingFiles: Readonly<Record<EndSting, string>> = {
    [EndSting.Win]: endFiles.win,
    [EndSting.Loss]: endFiles.loss,
};
