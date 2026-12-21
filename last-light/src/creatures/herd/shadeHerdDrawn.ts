import type {
    DrawnBoneReader,
    DrawnAnimation,
    Entity,
    World,
} from "@spawnite/engine";
import type { Color, Vector3 } from "three";
import type { Stagger } from "../shadeHits";
import type { ShadeVoice } from "../shadeVoices";
import type { DrawnBody } from "../ashenDraw";

/** One creature as the herd draws it. */
export interface Drawn {
    entity: Entity;
    seed: number;
    feet: Vector3;
    heading: number;
    speed: number;
    clip: string;
    clipSeconds: number;
    fading: string;
    fadingSeconds: number;
    /** The share of the clip it fades from, 1 as the change starts, and
     *  the seconds the fade takes. */
    fade: number;
    fadeOverSeconds: number;
    /** Seconds into its blow's clip, or -1. */
    lunge: number;
    /** Seconds into its wind-up and the blow after it, the clip's wind-up
     *  stretched over the whole of it, or -1: its red and its voices. */
    tell: number;
    /** The first drawn moment of this creature on this page. */
    firstDrawnAtSeconds: number;
    /** The last notice trait start reached by the drawn clock, or -1. */
    noticeAtSeconds: number;
    /** The drawn moment this page started the notice flash, or -1. */
    noticeFlashAtSeconds: number;
    notice: number;
    /** The number of the notice play the records last drew, -1 for none
     *  yet. */
    noticePlay: number;
    /** Seconds into its notice on the drawn clock, or -1 after it ends. */
    noticeClip: number;
    /** Seconds into the feint of a common the tell clock picked next to
     *  plant, at the moment the body draws, or -1. */
    feintElapsedSeconds: number;
    /** Seconds into a hit, or -1, and which clip. */
    hit: number;
    hitClip: string;
    /** The game seconds of the room's last noted stumble this page played,
     *  -1 for none: a heavy's or a guardian's clip follows the note. */
    stumbleAtSeconds: number;
    health: number;
    /** The body can outlast its replica through a lost view or a death. */
    lanternMark: number;
    /** Seconds into its death, or -1. */
    dying: number;
    /** Whether it dies on its knee, as the Pine's Warden does where a won
     *  event finds it kneeling: it comes apart there, since the death clip
     *  starts on its feet. */
    isDyingKnelt: boolean;
    /** When the local player's kill of it sounds, on `readCueSeconds`'
     *  clock: its ash, its voice, its unravel and the kill's sound wait for
     *  it together, the creature holding the pose it last drew; -1 once
     *  they have played, or with no kill of the local player's. */
    killAtSeconds: number;
    isGone: boolean;
    /** The entity left its world. Its packed handle can be reused. */
    wasReleased: boolean;
    /** Seconds since its view went with no death heard, or -1: the room's
     *  death event can land a frame after the view goes. */
    gone: number;
    /** A hit began this step, so its clip restarts even when the last
     *  hit played the same one. */
    isHitNew: boolean;
    /** Radians its head turns from its heading, and the character it
     *  watches with the seconds it has held it: a watcher's. */
    lookRadians: number;
    watched: Entity | null;
    watchedSeconds: number;
    /** Where the room stands its feet, before any stagger draws it off
     *  them: its pace reads from these, never from a knock. */
    roomFeet: Vector3;
    /** The last hit's stagger and the seconds into it, or -1. */
    stagger: Stagger | null;
    /** Whether its knock follows its hits' knocks at the pace the room's
     *  slow leaves, as the heavy's and a guardian's do (`followKnock`),
     *  rather than standing where they throw it. */
    isKnockFollowed: boolean;
    /** Metres along x and z the frame of `shovedAtSeconds` drew it off its
     *  entity's pose by its stagger, 0 without one. */
    shoveX: number;
    shoveZ: number;
    /** The frame's clock it was last drawn at. */
    shovedAtSeconds: number;
    staggered: number;
    /** Seconds into a hit's flare of its spark, or -1, how long it lasts,
     *  how strong, and whether it flares gold, on a weak spot. */
    flare: number;
    flareSeconds: number;
    flareStrength: number;
    isFlareGold: boolean;
    /** Seconds since a hit a thrower's throw went on through, or -1, and
     *  that cast's request: the flare of that cast's brand alone. */
    shrug: number;
    shrugRequest: number;
    /** How hurt it reads, 0 to 1, blending to its tier's share. */
    wound: number;
    /** Seconds to its next drip of embers. */
    drip: number;
    /** Where the last hit struck, and the seconds since, or -1: its death
     *  unravels from there. */
    struck: Vector3;
    struckSeconds: number;
    /** The voice it asks to say this frame, the weightiest it met, or
     *  null. */
    voice: ShadeVoice | null;
    /** Seconds to its next breath. */
    breath: number;
    /** Whether the herd draws it from the room's records, at the clip,
     *  moment and flinch the engine judges a shot against: a common Ashen
     *  wearing its model. */
    isRecorded: boolean;
    /** The colour its death's embers burn in, for a kind whose fire burns
     *  another colour than the ember's, such as the runner's green; its
     *  burst's own where null. */
    deathColor: Color | null;
    /** Seconds into its swell at the lantern, -1 outside it. */
    swell: number;
    /** Seconds until a runner bursts as the page last read the room's
     *  clock, -1 while it runs. */
    untilBurstSeconds: number;
    /** The step of its swell's rising tone last played, -1 before it. */
    toneStep: number;
}

/** What the herd reads a creature wearing its model from: the engine's
 *  clock at the drawn moment, and the body the hit zones probe reads its
 *  drawn bones from. */
export interface Recorded {
    world: World;
    clock: DrawnAnimation;
    body: DrawnBody;
    readBone: DrawnBoneReader;
}
