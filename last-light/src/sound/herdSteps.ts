import { Vector3, type Vector3Like } from "three";
import {
    creatureStepMoss1,
    creatureStepMoss2,
    creatureStepMoss3,
    creatureStepMoss4,
} from "@spawnite/assets/sounds";
import type { Entity } from "@spawnite/engine";
import { ShadeKind } from "../night/shades";
import {
    AshenClip,
    HeavyClip,
    RunnerClip,
    runnerKind,
    ThrowerClip,
    type BakedKind,
} from "../creatures/kinds";
import ashenLandings from "../creatures/ashenLandings.json";
import { countBeats, pickNearest, pickVariant } from "./steps";

//  The herd's steps. The engine bakes a creature's clips into a texture
//  and poses no skeleton on the page, so `useFootsteps`, which reads a
//  posed body's feet, cannot hear one: a step lands instead on the beats
//  of its stride as its clip plays. Unity, Unreal and Godot place a
//  crowd's steps as events in each clip by hand, and Unreal's crowds
//  play them from the nearest few (memory); the landings here stand in
//  for those events.

/** The creatures' step files, a heavier, softer foot on the keeper's
 *  moss, any of which a step plays. */
export const herdStepFiles: readonly string[] = [
    creatureStepMoss1,
    creatureStepMoss2,
    creatureStepMoss3,
    creatureStepMoss4,
];

/** How many creatures of one herd step aloud at once, the nearest, so a
 *  crowd plays a few voices; metres past which none is heard. Estimates
 *  to tune by ear. */
export const herdStepVoices = 3;
export const herdStepReach = 25;

/** One clip's stride: the share of its cycle at which each foot lands,
 *  and how loud and at what pitch each step plays. */
interface Stride {
    landings: readonly number[];
    volume: number;
    pitch: number;
}

//  The thrower and the heavy on the common's rig walk on two feet, each
//  foot landing where its stance starts on their own clips, as
//  `ashenLandings.json` keeps it, the heavy lower and heavier. A watcher's
//  hover makes no step. Volumes and pitches are estimates to tune by ear.
const riggedStrides: Partial<
    Record<ShadeKind, Readonly<Record<string, Stride>>>
> = {
    [ShadeKind.Caster]: {
        [ThrowerClip.Stalk]: {
            landings: ashenLandings.throwerStalk,
            volume: 0.35,
            pitch: 1.1,
        },
        [ThrowerClip.Gallop]: {
            landings: ashenLandings.throwerGallop,
            volume: 0.5,
            pitch: 1,
        },
    },
    [ShadeKind.Breaker]: {
        [HeavyClip.Walk]: {
            landings: ashenLandings.heavyWalk,
            volume: 0.75,
            pitch: 0.75,
        },
        [HeavyClip.Gallop]: {
            landings: ashenLandings.heavyGallop,
            volume: 0.9,
            pitch: 0.7,
        },
    },
    //  The heavy's, heavier and lower for a guardian's size (est.).
    [ShadeKind.Guardian]: {
        [HeavyClip.Walk]: {
            landings: ashenLandings.heavyWalk,
            volume: 0.95,
            pitch: 0.6,
        },
        [HeavyClip.Gallop]: {
            landings: ashenLandings.heavyGallop,
            volume: 1,
            pitch: 0.55,
        },
    },
    //  The warden's own file at its size: lower still (est.).
    [ShadeKind.Warden]: {
        [HeavyClip.Walk]: {
            landings: ashenLandings.wardenWalk,
            volume: 1,
            pitch: 0.45,
        },
        [HeavyClip.Gallop]: {
            landings: ashenLandings.wardenGallop,
            volume: 1,
            pitch: 0.42,
        },
    },
};

/** How far each step's pitch strays either way, so a stride never repeats
 *  one sample. */
const pitchSpread = 0.05;

//  The common Ashen walks on two feet, so each foot lands once a cycle,
//  where its stance starts on its own clips, as `test/creatures/ashen.test.ts`
//  reads them.
const ashenStrides: Readonly<Record<string, Stride>> = {
    [AshenClip.Stalk]: {
        landings: ashenLandings.stalk,
        volume: 0.35,
        pitch: 1.1,
    },
    [AshenClip.Walk]: {
        landings: ashenLandings.walk,
        volume: 0.35,
        pitch: 1.1,
    },
    [AshenClip.Jog]: { landings: ashenLandings.jog, volume: 0.5, pitch: 1 },
    [AshenClip.Gallop]: {
        landings: ashenLandings.gallop,
        volume: 0.6,
        pitch: 1,
    },
};

//  The runner wears its own file, so its feet land where its own clips'
//  stances start, at the common's volumes.
const runnerStrides: Readonly<Record<string, Stride>> = {
    [RunnerClip.Stalk]: {
        ...ashenStrides[AshenClip.Stalk],
        landings: ashenLandings.runnerStalk,
    },
    [RunnerClip.Gallop]: {
        ...ashenStrides[AshenClip.Gallop],
        landings: ashenLandings.runnerGallop,
    },
};

/** Each herd's strides, by the file it draws: the runner's herd is a
 *  common to the room's rules on a file of its own. */
const strides: Partial<Record<BakedKind, Readonly<Record<string, Stride>>>> = {
    [ShadeKind.Shade]: ashenStrides,
    [runnerKind]: runnerStrides,
    ...riggedStrides,
};

/** What a herd's creature shows the steps: its clip, how far into it, and
 *  where its feet stand. */
export interface SteppingCreature {
    entity: Entity;
    clip: string;
    clipSeconds: number;
    feet: Vector3Like;
    /** Seconds into its death, or -1. */
    dying: number;
}

/** One step to play. */
export interface HerdStepPlay {
    url: string;
    at: Vector3;
    volume: number;
    pitch: readonly [number, number];
}

/** One herd's steps across frames: each heard creature's clip and time
 *  last frame, and the file the last step played. */
export interface HerdSteps {
    heard: Map<Entity, { clip: string; clipSeconds: number }>;
    lastFile: number;
}

export const createHerdSteps = (): HerdSteps => ({
    heard: new Map(),
    lastFile: -1,
});

export interface ListenOptions {
    /** The herd, by the file it draws. */
    kind: BakedKind;
    /** Where the player hears from: the camera. */
    listener: Vector3Like;
    /** The cycle of a clip, seconds. */
    readCycleSeconds: (clip: string) => number;
    play: (step: HerdStepPlay) => void;
}

const near = new Vector3();

/** Plays a step for each landing of a stride that the nearest few
 *  creatures of `herd` crossed since the last frame. A creature newly
 *  heard starts counting from where it stands; one whose clip changed,
 *  from its new clip's start, which the herd plays from 0. */
export function listenToHerd(
    steps: HerdSteps,
    herd: Iterable<SteppingCreature>,
    { kind, listener, readCycleSeconds, play }: ListenOptions,
) {
    const kindStrides = strides[kind];
    const heard = new Map<Entity, { clip: string; clipSeconds: number }>();
    if (kindStrides) {
        const movers = [...herd].filter(
            (creature) => creature.dying < 0 && creature.clip in kindStrides,
        );
        const nearest = pickNearest(
            movers,
            ({ feet }) => near.copy(feet).distanceTo(listener),
            herdStepVoices,
            herdStepReach,
        );
        for (const creature of nearest) {
            const { entity, clip, clipSeconds, feet } = creature;
            heard.set(entity, { clip, clipSeconds });
            const last = steps.heard.get(entity);
            if (!last) continue;
            const stride = kindStrides[clip];
            const beats = countBeats(
                last.clip === clip ? last.clipSeconds : -1,
                clipSeconds,
                readCycleSeconds(clip),
                stride.landings,
            );
            if (beats === 0) continue;
            steps.lastFile = pickVariant(steps.lastFile, herdStepFiles.length);
            play({
                url: herdStepFiles[steps.lastFile],
                at: new Vector3().copy(feet),
                volume: stride.volume,
                pitch: [
                    stride.pitch * (1 - pitchSpread),
                    stride.pitch * (1 + pitchSpread),
                ],
            });
        }
    }
    steps.heard = heard;
}
