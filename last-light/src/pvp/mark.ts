import {
    addOrSetTrait,
    CharacterTrait,
    ControlledTrait,
    createQuery,
    DamagedEvent,
    defineSave,
    DownedTrait,
    findCharacterPlayer,
    findEntity,
    PlayerTrait,
    readEach,
    readEvents,
    ReadOnly,
    readUnixSeconds,
    removeTrait,
    teleport,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type EntityAuthority,
    type PlayerEntity,
    type PredictedStep,
    type World,
} from "@spawnite/engine/core";
import { z } from "@spawnite/schema";
import { CombatMarkTrait, readCombatMarkSeconds } from "./combatMark";
import {
    findHoldPoint,
    isInLights,
    measureToSegment,
    readClaimLights,
    type ClaimLight,
    type GroundPoint,
} from "./light";

//  The combat mark: a landing hit between two players marks both for 30 s,
//  and each landing hit starts both again. A marked player is hot past the
//  home line, so the hit rule lets another hot player fight them there,
//  and the light is never a hop-in, hop-out shield: a marked character
//  cannot cross into a claim's light until it clears. The player's record in the world keeps it, as the design page's
//  "What the save keeps" lists it.

/** Seconds a mark lasts from the last landing hit its player dealt or
 *  took. */
export const combatMarkSeconds = 30;

/** Metres past the light's rim the hold stands a marked character. */
const rimMargin = 0.02;

export { CombatMarkTrait, readCombatMarkSeconds } from "./combatMark";

/** Marks `player` for `combatMarkSeconds` from now. */
function mark(step: AuthoritativeStep, player: PlayerEntity) {
    addOrSetTrait(step, player, CombatMarkTrait, {
        untilSeconds: readUnixSeconds(step) + combatMarkSeconds,
    });
}

const marked = createQuery(PlayerTrait, CombatMarkTrait);

//  Scratch, written in place each step.
const cleared: Entity[] = [];

/** Marks both players of each hit between two players that landed this
 *  step, and clears each mark whose time is over. */
export function keepCombatMarks(step: AuthoritativeStep) {
    const world = step.world;
    for (const { entity, record } of readEvents(step, DamagedEvent)) {
        const dealer = record.instigatorPlayer;
        if (!entity || !dealer) continue;
        const hit = findCharacterPlayer(world, entity);
        if (!hit || hit === dealer) continue;
        mark(step, dealer);
        mark(step, hit);
    }
    const now = readUnixSeconds(step);
    cleared.length = 0;
    readEach(world, marked, ([, { untilSeconds }], player) => {
        if (untilSeconds <= now) cleared.push(player);
    });
    for (const player of cleared) removeTrait(step, player, CombatMarkTrait);
}

//  The character's record stays writable: the hold's pass writes it back
//  over a stop's teleport, which keeps a jump's rise.
const walkers = createQuery(
    CharacterTrait,
    ReadOnly(ControlledTrait, TransformTrait),
);

//  The lights near a held character, written in place.
const lights: ClaimLight[] = [];
const near: ClaimLight[] = [];

/** Where each marked character stood as the characters' move began, by
 *  world: written by `noteMarkedStarts` and read by the hold in the same
 *  pass, on the room and in each re-run on the player's page alike. */
const starts = new WeakMap<World, Map<Entity, GroundPoint>>();

/** Whether `character` is a standing player's character `player` marked
 *  at `source`'s tick. */
function isHeld(source: PredictedStep, character: Entity) {
    if (character.has(DownedTrait)) return false;
    const player = findCharacterPlayer(source.world, character);
    return player !== null && readCombatMarkSeconds(source, player) > 0;
}

/** Notes where each marked character stands before the characters' move,
 *  whatever moves it then: its steer, a push, a platform or the recovery
 *  out of a wall. A predicted system just before the move. */
export function noteMarkedStarts(step: PredictedStep) {
    let noted = starts.get(step.world);
    noted?.clear();
    if (!findEntity(step.world, marked)) return;
    if (!noted) {
        noted = new Map();
        starts.set(step.world, noted);
    }
    const into = noted;
    step.readEachPredicted(walkers, ([, , { position }], character) => {
        if (isHeld(step, character))
            into.set(character, { x: position.x, z: position.z });
    });
}

/** Stands each marked character that crossed into a claim's light this
 *  tick back out on the side it came in by, as `findHoldPoint` places it, on the player's page
 *  as the move is predicted and on the room alike. A predicted system
 *  after the characters' move, so the move and the hold land on the same
 *  tick. A character whose place before the move was lit already, such as
 *  one round a lantern lit beside it, crossed nothing and stays. */
export function holdMarkedOutsideLight(step: PredictedStep) {
    const noted = starts.get(step.world);
    if (!noted?.size) return;
    step.updateEachPredicted(walkers, ([, , { position }], character) => {
        const from = noted.get(character);
        if (!from || !isHeld(step, character)) return;
        readClaimLights(step, lights);
        //  Only a light near enough the move to hold its way out matters:
        //  the way out lies within two of the widest radii of the move.
        let widest = 0;
        for (const light of lights) widest = Math.max(widest, light.radius);
        near.length = 0;
        for (const light of lights)
            if (
                measureToSegment(light, from, position) <
                3 * widest + rimMargin
            )
                near.push(light);
        if (isInLights(near, from.x, from.z)) return;
        const out = findHoldPoint(near, from, position, rimMargin);
        if (!out) return;
        //  A stop spends the move's sideways speed, so a shove carries it no
        //  further; a slide keeps the walk's. The teleport's reset leaves a
        //  jump's rise and a fall's drop to the next move, which the
        //  corner-jump case in `test/pvp/mark.test.ts` guards.
        teleport(step, character, {
            position: { x: out.x, y: position.y, z: out.z },
            keepVelocity: !out.isStop,
        });
    });
}

/** Clears `player`'s mark as the player stands again at home after a
 *  knockout, inside the home's light: the plugin's `onCharacterRespawn`.
 *  A touch that gets the player up where they lie keeps it. */
export function clearCombatMark(
    writer: EntityAuthority,
    player: PlayerEntity | null,
) {
    if (player?.has(CombatMarkTrait))
        removeTrait(writer, player, CombatMarkTrait);
}

/** The mark in the player's record in the world, so leaving and coming
 *  back before it clears keeps it. The game's plugin lists it. */
export const combatMarkSave = defineSave({
    scopes: ["player"],
    perWorld: true,
    version: 1,
    schema: z.object({ untilSeconds: z.number() }),
    read: ({ player }) => ({
        untilSeconds: player.get(CombatMarkTrait)?.untilSeconds ?? 0,
    }),
    restore: ({ world, writer, player }, saved) => {
        const now = readUnixSeconds(world);
        //  No mark outlasts its whole length from now, whatever a skewed
        //  clock or a bad record kept.
        const untilSeconds = Math.min(
            saved.untilSeconds,
            now + combatMarkSeconds,
        );
        if (untilSeconds > now)
            addOrSetTrait(writer, player, CombatMarkTrait, { untilSeconds });
    },
});
