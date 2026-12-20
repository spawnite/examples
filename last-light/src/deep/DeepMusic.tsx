import { useRef } from "react";
import {
    Music,
    readLocalCharacter,
    readRoomSeconds,
    useInspect,
    useWorldRead,
    type MusicStates,
} from "@spawnite/engine";
import {
    ChaseTrait,
    createQuery,
    HealthTrait,
    readEach,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { dreadDrone, dreadPulse } from "@spawnite/assets/sounds";
import { CommonHuntTrait } from "../night/beat";
import { ShadeNoticeTrait } from "../night/shades";

//  The Deep's threat layer on the player's own page: while a shade of the
//  Deep hunts the local player, a low drone comes in and a heartbeat pulse
//  rises over it as the shade closes, then falls once it gives up and goes
//  quiet after a hold. Silence otherwise, as Rust's and Hunt's nights are
//  (from memory): the music means a hunter, never the place.

/** The Deep's music states. */
export enum DeepMusicState {
    /** A shade hunts the local player, or did a moment ago. */
    Hunted = "hunted",
}

/** The pulse's level when full, and the drone's under it, on the Music
 *  bus: provisional, for the Deep's play check. */
const states = {
    [DeepMusicState.Hunted]: {
        url: dreadDrone,
        volume: 0.35,
        fadeInSeconds: 1,
        fadeOutSeconds: 4,
        layers: [{ url: dreadPulse, intensity: [0, 1], volume: 0.8 }],
    },
} satisfies MusicStates<DeepMusicState>;

/** Metres within which a hunter holds the pulse whole, and past which it
 *  holds it at its floor. */
const fullMetres = 6;
const floorMetres = 35;
/** The pulse's share while any shade hunts the player, however far. */
const threatFloor = 0.3;
/** Seconds the state holds after the last hunt ends, while the pulse
 *  falls, before the drone fades out. */
export const threatHoldSeconds = 5;
/** Seconds the pulse takes to cross its whole range, up or down. */
const intensitySeconds = 2;
/** The step the intensity is rounded to, so the page hands the music a
 *  new value only as the threat moves. */
const intensityStep = 0.05;

/** What the Deep's music plays, from the nearest hunter's metres from the
 *  player, null for none, and the seconds since a shade last hunted the
 *  player. */
export function readDeepMusic({
    hunterMetres,
    secondsSinceHunt,
}: {
    hunterMetres: number | null;
    secondsSinceHunt: number;
}): { state: DeepMusicState | null; intensity: number } {
    if (hunterMetres === null)
        return {
            state:
                secondsSinceHunt <= threatHoldSeconds
                    ? DeepMusicState.Hunted
                    : null,
            intensity: 0,
        };
    const near =
        1 -
        Math.min(
            1,
            Math.max(
                0,
                (hunterMetres - fullMetres) / (floorMetres - fullMetres),
            ),
        );
    const threat = threatFloor + (1 - threatFloor) * near;
    return {
        state: DeepMusicState.Hunted,
        intensity: Math.round(threat / intensityStep) * intensityStep,
    };
}

const hunters = createQuery(ShadeNoticeTrait, ChaseTrait, TransformTrait);

/** Metres from `character` to the nearest standing shade of the Deep that
 *  hunts it, or null for none. Only the Deep's shades carry a notice, and
 *  one walking home chases its den, which no page holds. A common on the
 *  beat hunts the player its hunt names, wherever its chase leads. */
export function findHunterMetres(world: World, character: Entity) {
    const at = character.get(TransformTrait)?.position;
    if (!at) return null;
    let nearest: number | null = null;
    readEach(world, hunters, ([, chase, { position }], shade) => {
        if ((shade.get(HealthTrait)?.current ?? 0) <= 0) return;
        const hunt = shade.get(CommonHuntTrait);
        const quarry = hunt ? hunt.quarry : chase.target;
        if (quarry !== character) return;
        const metres = Math.hypot(position.x - at.x, position.z - at.z);
        if (nearest === null || metres < nearest) nearest = metres;
    });
    return nearest;
}

/** What the music last read: the character it read the hunt for, and the
 *  room's second a shade last hunted it. */
interface HuntMemory {
    character: Entity | undefined;
    lastHuntSeconds: number;
}

/** The Deep's music on the player's page, which `<Music>` keeps off a
 *  room. */
export function DeepMusic() {
    const huntRef = useRef<HuntMemory>({
        character: undefined,
        lastHuntSeconds: Number.NEGATIVE_INFINITY,
    });
    const { state, intensity } = useWorldRead((world) => {
        const character = readLocalCharacter(world);
        const seen = huntRef.current;
        //  A hunt ends with its character: the next one has heard none.
        if (character !== seen.character) {
            seen.character = character;
            seen.lastHuntSeconds = Number.NEGATIVE_INFINITY;
        }
        const metres = character ? findHunterMetres(world, character) : null;
        const now = readRoomSeconds(world);
        if (metres !== null) seen.lastHuntSeconds = now;
        return readDeepMusic({
            hunterMetres: metres,
            secondsSinceHunt: now - seen.lastHuntSeconds,
        });
    });
    //  What it asks the music for, for a tool's read: a playtest has no
    //  audio stand-in to hear it.
    useInspect("deep music", () => ({ state, intensity }));
    return (
        <Music
            states={states}
            state={state}
            intensity={intensity}
            intensitySeconds={intensitySeconds}
        />
    );
}
