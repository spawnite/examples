import {
    CharacterTrait,
    ClipSlot,
    createQuery,
    isClipPlaying,
    OneShotClipTrait,
    playClip,
    readGameSecondsAfter,
    roundTo,
    SteerTrait,
    stopClip,
    UpperBodyClipTrait,
    type AuthoritativeStep,
    type Entity,
    type PlayClipOptions,
    type PredictedStep,
    type SystemStep,
    type TraitRecord,
} from "@spawnite/engine/core";
import {
    chopStrikeSeconds,
    isStrokeClip,
    readStrokeOf,
} from "../gathering/resources";

//  A stroke's two plays of one clip. His upper body's is the stroke's one
//  record, which every read of the stroke reads: its order, the swing
//  under way, the hit's timing, the fist and the warp's trunk. The same
//  clip on his whole body, at the same second, gives him the stroke's
//  legs and hip turn when he presses it standing, and lets them go to his
//  gait as he moves, crouches or leaves the ground, eased by its fade. A
//  stroke pressed on the move takes his legs if he comes to a stand in time
//  to have them whole by its strike, so walking up to a node and clicking as he stops swings his
//  whole body. Past the strike his legs stay on the gait to its end, so a
//  late stop ends on his idle legs, never on the stroke's planted feet, as
//  Valheim and Rust swing over a walk. Only the drawn pose and the warp's
//  scale read the whole body's play.
//  ponytail: two plays, until a played clip takes a weight per body part,
//  which deletes this file's system and the second play.

/** Seconds his legs take to come into a stroke carried on from the one it
 *  took over, or leave it: that whole body's play's fade. Legs a press
 *  gives a stroke take the stroke's own fade, `strokeFadeSeconds`, since
 *  the whole body's play lays his arms too and would bring them up ahead
 *  of the stroke's. */
export const strokeLegsEaseSeconds = 0.2;
/** The least seconds his legs take to come into a stroke he stands in
 *  late, so the take is whole at its strike mark rather than snapping in. */
export const strokeLegsLeastEaseSeconds = 0.1;
/** Seconds into a stroke up to which his legs still take it as he comes
 *  to a stand: the latest that leaves `strokeLegsLeastEaseSeconds` before
 *  the strike mark the hatchet's and the pick's strokes share, past the
 *  pick's top at about 0.367 s. A stroke clicked on the tick he let go of
 *  a walk otherwise swung his arms alone for all of it (`gather.test.ts`,
 *  the stops before the strike). */
export const strokeLegsTakeSeconds =
    chopStrikeSeconds - strokeLegsLeastEaseSeconds;
/** Metres a second under which an unsteered body takes a stroke's legs. */
export const strokeStillSpeed = 0.15;
/** Metres a second over which a body holding a stroke's legs lets them
 *  go: a little room above `strokeStillSpeed`, so a body drifting at the
 *  line does not take and drop them on alternate ticks. */
export const strokeMovingSpeed = 0.25;

type ClipRecord = TraitRecord<typeof UpperBodyClipTrait>;

/** What of his body decides whether a stroke takes his legs. */
interface StrokeStance {
    isGrounded: boolean;
    isCrouched: boolean;
    groundSpeed: number;
}

/** Metres a second at or under which a steered body stands for a stroke:
 *  a steer a wall or a rock holds still. The engine's gait stands a
 *  steered character at the same line, so a slow slide along a face,
 *  about 0.12 m/s, keeps the gait. */
export const strokeHeldSpeed = 0.03;

/** `groundSpeed` as the engine's gait reads it: at the 4 places the room's
 *  dump carries, then the 2 its speed streams at, so the legs and the gait
 *  stand him on the same speeds. */
//  ponytail: a copy of the gait's own reading, which the engine keeps out
//  of its entries, until it exports whether a steered character stands.
function readGaitSpeed(groundSpeed: number) {
    return roundTo(roundTo(groundSpeed, 4), 2);
}

/** Whether a body standing as `stance`, steered or not, takes a stroke's
 *  legs: on the ground, uncrouched and slow. `isHolding` says whether it
 *  holds them already, which moves the speed line up for an unsteered
 *  body. A steered body stands only at or under `strokeHeldSpeed`: its
 *  steer and its ground speed are the same move's, since the body moves
 *  in the physics phase after every read of this, so it is a steer a
 *  wall or a rock held, as a player leaning on a walk into the stone he
 *  mines. A steer that moves him lets them go on its first move. */
export function isStandingForStroke(
    stance: StrokeStance,
    isSteered: boolean,
    isHolding: boolean,
) {
    if (!stance.isGrounded || stance.isCrouched) return false;
    if (isSteered) return readGaitSpeed(stance.groundSpeed) <= strokeHeldSpeed;
    return (
        stance.groundSpeed < (isHolding ? strokeMovingSpeed : strokeStillSpeed)
    );
}

/** Whether `character` stands for a stroke now, as `isStandingForStroke`
 *  reads his body. */
export function isCharacterStanding(character: Entity, isHolding: boolean) {
    const body = character.get(CharacterTrait);
    if (!body) return false;
    return isStandingForStroke(
        body,
        (character.get(SteerTrait)?.lengthSq() ?? 0) > 0,
        isHolding,
    );
}

/** Seconds into its clip `record`'s play stands on `step`'s next tick,
 *  where a play made in `step` starts. */
function readNextTickSeconds(step: SystemStep, record: ClipRecord) {
    return (
        record.start +
        (readGameSecondsAfter(step, step.deltaSeconds) - record.atSeconds) *
            record.speed
    );
}

/** Where a stroke's play ends and how long it fades in and out. */
export type StrokePlayOptions = Required<
    Pick<PlayClipOptions, "end" | "fadeSeconds">
>;

/** Plays `clip` as `character`'s stroke: on his upper body, and on his
 *  whole body too where he stands, from the same second, each faded over
 *  `fadeSeconds`, since the whole body's play lays his arms too. */
export function playStroke(
    step: AuthoritativeStep | PredictedStep,
    character: Entity,
    clip: string,
    options: StrokePlayOptions,
) {
    playClip(step, character, clip, { ...options, slot: ClipSlot.UpperBody });
    if (isCharacterStanding(character, false))
        playClip(step, character, clip, options);
}

/** Lets go of `character`'s stroke on his upper body and his legs. */
export function stopStroke(
    step: AuthoritativeStep | PredictedStep,
    character: Entity,
) {
    if (isStrokeClip(character.get(UpperBodyClipTrait)?.name))
        stopClip(step, character, { slot: ClipSlot.UpperBody });
    if (isStrokeClip(character.get(OneShotClipTrait)?.name))
        stopClip(step, character);
}

/** Whether the whole body's play is the legs of the upper body's
 *  stroke `upper`: its clip, started at or after it. */
function isLegsOf(legs: ClipRecord | undefined, upper: ClipRecord) {
    return (
        legs !== undefined &&
        legs.name === upper.name &&
        legs.atSeconds >= upper.atSeconds
    );
}

const strokers = createQuery(UpperBodyClipTrait, CharacterTrait);
//  Scratch, written in place each step.
const due: Entity[] = [];

/** Takes a stroke's legs from him as he moves, gives them to it as he
 *  stands before its strike, and carries legs that hold a stroke onto the
 *  stroke that takes it over, on the room and on the player's own page
 *  from the same state. Past its strike, legs on the gait stay there to its
 *  end. A hold starts at the upper play's own second, so the two never
 *  drift. Within an ease of the stroke's end none starts. */
export function followStrokeLegs(step: PredictedStep) {
    due.length = 0;
    step.readEachPredicted(strokers, (_, character) => {
        due.push(character);
    });
    for (const character of due) followLegs(step, character);
    due.length = 0;
}

function followLegs(step: PredictedStep, character: Entity) {
    const upper = character.get(UpperBodyClipTrait);
    const legs = character.get(OneShotClipTrait);
    const isLegsStroke =
        legs !== undefined &&
        isStrokeClip(legs.name) &&
        isClipPlaying(step, character, legs.plays);
    if (
        !upper ||
        !isStrokeClip(upper.name) ||
        !isClipPlaying(step, character, upper.plays)
    ) {
        if (isLegsStroke) stopClip(step, character);
        return;
    }
    if (!isLegsStroke) {
        //  A whole body's play of its own, such as a landing, keeps them.
        if (legs && isClipPlaying(step, character, legs.plays)) return;
        if (!isCharacterStanding(character, false)) return;
        const start = readNextTickSeconds(step, upper);
        if (start > strokeLegsTakeSeconds) return;
        //  An end of 0 plays to the file's end.
        const end = upper.end > 0 ? upper.end : undefined;
        if (
            end !== undefined &&
            (end - start) / upper.speed <= strokeLegsEaseSeconds
        )
            return;
        //  Whole by the strike, so the hit carries his body.
        playClip(step, character, upper.name, {
            start,
            end,
            speed: upper.speed,
            fadeSeconds: Math.min(
                strokeLegsEaseSeconds,
                (chopStrikeSeconds - start) / upper.speed,
            ),
        });
        return;
    }
    if (!isCharacterStanding(character, true)) {
        stopClip(step, character);
        return;
    }
    //  Legs of another stroke, such as the one a last stroke took over,
    //  are carried onto it at once.
    if (isLegsOf(legs, upper)) return;
    const start = readNextTickSeconds(step, upper);
    if ((upper.end - start) / upper.speed <= strokeLegsEaseSeconds) return;
    playClip(step, character, upper.name, {
        start,
        end: upper.end,
        speed: upper.speed,
        fadeSeconds: strokeLegsEaseSeconds,
    });
}

/** The share of the warp toward the trunk his drawn body takes: `share`,
 *  the stroke's own, by the weight his legs hold of the stroke as the
 *  page draws them, `legs` the whole body's drawn clip. His legs walking
 *  hold none, so the warp turns and slides nothing under the gait. */
export function readLegsWarpShare(
    share: number,
    legs: { clip: string; weight: number } | undefined,
) {
    return legs && isStrokeClip(legs.clip) ? share * legs.weight : 0;
}

/** His legs' hold of a stroke as a page last drew it: the whole body's
 *  play, the stroke it plays, its own drawn weight, the weight the warp
 *  takes, the weight the play it took over still held, and the scale a
 *  fade out keeps, null before one. */
export interface StrokeLegs {
    play: number;
    stroke: string;
    drawn: number;
    weight: number;
    carried: number;
    fadeScale: number | null;
}

/** His legs' hold of a stroke this frame, from `legs`, the whole body's
 *  drawn clip, and `last`, the hold the frame before in the same swing;
 *  null where his legs hold none. A play that carries the same stroke's
 *  legs on, such as the last stroke the room swaps in at the felling hit,
 *  fades in over the one it takes over, and the two together hold what
 *  that one held, so the warp's share does not dip as the new play
 *  starts. Once the legs fade out, such as when he walks off mid-swap,
 *  the hold falls with them from where it stood. */
export function readStrokeLegs(
    last: StrokeLegs | null,
    legs: { clip: string; play: number; weight: number } | undefined,
): StrokeLegs | null {
    if (!legs || !isStrokeClip(legs.clip)) return null;
    const stroke = readStrokeOf(legs.clip);
    const drawn = legs.weight;
    const hold = { play: legs.play, stroke, drawn };
    if (last?.stroke !== stroke)
        return { ...hold, weight: drawn, carried: 0, fadeScale: null };
    if (last.play !== legs.play) {
        const carried = last.weight;
        return {
            ...hold,
            weight: drawn + carried * (1 - drawn),
            carried,
            fadeScale: null,
        };
    }
    const fadeScale =
        last.fadeScale ??
        (drawn < last.drawn && last.drawn > 0
            ? last.weight / last.drawn
            : null);
    if (fadeScale !== null)
        return {
            ...hold,
            weight: Math.min(1, drawn * fadeScale),
            carried: 0,
            fadeScale,
        };
    const carried = drawn < 1 ? last.carried : 0;
    return {
        ...hold,
        weight: drawn + carried * (1 - drawn),
        carried,
        fadeScale: null,
    };
}

/** Whether a clip mark `mark` reached is the stroke's own: one of his
 *  upper body's play, `upper` its record. A standing stroke's whole-body
 *  play crosses the same marks a moment apart, and answers none. */
export function isStrokeMark(
    upper: Pick<ClipRecord, "plays"> | undefined,
    mark: { play: number },
) {
    return upper !== undefined && mark.play === upper.plays;
}
