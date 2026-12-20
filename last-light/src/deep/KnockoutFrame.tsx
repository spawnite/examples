import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
    findAudioMixer,
    readLocalCharacter,
    useEvent,
    useInspect,
    useLookGrading,
    useWorld,
} from "@spawnite/engine";
import {
    DamageTakenEvent,
    DownedTrait,
    type Entity,
} from "@spawnite/engine/core";
import {
    createFrameGrade,
    createMuffle,
    easeShare,
    knockoutEase,
} from "./knockoutRead";
import { DeepSound, playDeepSound } from "./sounds";

//  The knockout and the homecoming on the player's own page: the frame
//  greys and the effects bus muffles while the player lies down, both come
//  back as they stand by a touch or at home. Each change plays its sound.
//  Stepping into a claim's light lays nothing: its warm bed fades in on
//  its own, a cue heard every time without a chime. Inside the canvas,
//  where `useFrame` runs.

/** Seconds a frame may count at most, so a page back from the background
 *  eases on from where it was rather than jumping. */
const longestFrameSeconds = 0.1;

/** What the frame read last, to hear each change once. */
interface FrameMemory {
    /** The character the last frame read, whose changes the rest hold. */
    character: Entity | undefined;
    /** How far the knockout's grey and muffle are in, 0 to 1. */
    down: number;
    /** Whether the player lay down at the last frame, or null before one. */
    wasDown: boolean | null;
}

export function KnockoutFrame() {
    const world = useWorld();
    const grading = useLookGrading();
    const grade = useMemo(() => createFrameGrade(), []);
    const muffle = useMemo(() => createMuffle(findAudioMixer()), []);
    const memory = useRef<FrameMemory>({
        character: undefined,
        down: 0,
        wasDown: null,
    });
    //  The look's grade and an open bus come back as it unmounts.
    useEffect(
        () => () => {
            grade.lift(grading);
            muffle.dispose();
        },
        [grade, grading, muffle],
    );
    //  The shares as the last frame laid them, for a check that reads them.
    useInspect("knockout frame", () => ({
        down: memory.current.down,
    }));
    useEvent(DamageTakenEvent, ({ entity }) => {
        if (entity && entity === readLocalCharacter(world))
            playDeepSound(DeepSound.Hurt);
    });

    useFrame((_state, deltaSeconds) => {
        const seen = memory.current;
        const delta = Math.min(deltaSeconds, longestFrameSeconds);
        const character = readLocalCharacter(world);
        //  Another character's knockout is not this one's: its first frame
        //  changes nothing, as a spawn's does.
        if (character !== seen.character) {
            seen.character = character;
            seen.wasDown = null;
        }
        const isDown = character?.has(DownedTrait) ?? false;
        if (seen.wasDown !== null && isDown !== seen.wasDown)
            playDeepSound(isDown ? DeepSound.KnockedOut : DeepSound.Stood);
        seen.wasDown = isDown;
        seen.down = easeShare(seen.down, isDown, delta, knockoutEase);
        grade.lay(grading, { down: seen.down });
        muffle.set(seen.down);
    });
    return null;
}
