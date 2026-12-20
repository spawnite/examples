import { Color, type Vector3Like } from "three";
import {
    addGameplayLight,
    createQuery,
    defineTrait,
    findCharacter,
    findEntity,
    GameplayLightEdge,
    PlayerTrait,
    readEach,
    readGameplayLight,
    setGameplayLight,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type PlanarLight,
    type World,
} from "@spawnite/engine/core";
import { readSparksSpent } from "../lantern/sparks";
import type { LampLight } from "./dark";
import type { LanternLight } from "./lanterns";

//  The night's light as the engine's gameplay lights: every lit lantern's
//  claim, the lantern each character carries and the day still held round
//  the Pine, each a light on its entity, so the room's rules, every page's
//  dark and `readLight` read one answer. A placed light
//  reaches every page; a carried lamp follows its character's interest, as
//  the engine's default for a light on a character. The carried lamp
//  lights 3 m around the carrier. Shades notice a player from farther
//  away while the lamp burns.

/** A lantern's warm light on the ground, linear: amber on the lawn, and
 *  tan on timber, which at (1, 0.55, 0.22) read 0.81 saturated. */
const warmth = new Color(1, 0.68, 0.38);

/** How a warm light's pool falls over its disc: its light at the centre,
 *  and the share of it kept at the rim. */
export interface WarmPool {
    intensity: number;
    rimShare: number;
}

//  A planted lantern's pool: the mask's full amber round the post, falling
//  to a warm skirt at its line of about half the centre's light. A pool
//  keeps a third of the moon and the wood past it all of it, so the skirt
//  is what keeps the line, where the creatures stop, a step brighter than
//  the wood: 1.23 times at 0.3, 1.07 at 0.15 (from above, at 22:00). The
//  post's lamp carries the hot centre. Hunt: Showdown's fires and Arc
//  Raiders' work lamps keep warm light hot at its source (the reference
//  library's `lighting` frames).
const claimPool: WarmPool = { intensity: 2.4, rimShare: 0.3 };

/** A claim's light of `radius` metres, as a lantern's pool falls: what a
 *  road post's fixed light draws on the ground. */
export const createClaimLight = (radius: number) =>
    createWarmLight(radius, claimPool);

//  The carried lamp's pool: hot at its foot, falling to none at its 3 m
//  line, so it fades into the lantern's own light round it; a pool kept
//  bright to the line draws an amber ring round the carrier wherever the
//  carrier walks.
const carriedPool: WarmPool = { intensity: 1.3, rimShare: 0 };

/** Metres over which the carried lamp's lit ground turns to the dark,
 *  centred on its 3 m line: from 1.5 m round the carrier to 4.5 m. At the
 *  mask's 0.12 m blend its line drew a hard disc round the carrier, the
 *  sky and the sun stepping down into the band at the rim, plainest at
 *  dusk. The rules' line stays at 3 m. Hunt:
 *  Showdown's and Arc Raiders' carried lamps fall off over metres with no
 *  edge (memory of play). A look value for the play check. */
export const carriedPoolEdgeWidth = 3;

/** A light whose pool falls as `pool` does, at `strength` of its light,
 *  `radius` metres round its entity. */
export const createWarmLight = (
    radius: number,
    pool: WarmPool,
    strength = 1,
): PlanarLight => ({
    radius,
    color: warmth,
    intensity: pool.intensity * strength,
    rimShare: pool.rimShare,
});

/** The day still held round the Pine as the dark pours: lit ground for
 *  the rules, with no pool of its own. */
const dayLight = (radius: number): PlanarLight => ({ radius, intensity: 0 });

/** A light a character carries: its radius in metres, and the strength of
 *  its pool as a share of a lantern's. */
export interface CarriedLightOptions {
    radius: number;
    strength: number;
}

/** The lantern every character carries lights 3 m around the carrier.
 *  The dark stops at the pool, and shades notice the lamp from farther
 *  away. The pool starts at 0.8 of `carriedPool`'s intensity. It follows
 *  the character's position, about half a meter behind the lantern held
 *  out front. Centering it on the lantern would need an entity of its own
 *  streamed every tick. */
export const carriedLantern: CarriedLightOptions = { radius: 3, strength: 0.8 };

/** The light every character carries in a scene that hands one, on the
 *  night's entity: a radius of 0 for none. */
export const NightCarryTrait = defineTrait("nightCarry", {
    radius: 0,
    strength: 0,
});

const carries = createQuery(NightCarryTrait);
const players = createQuery(PlayerTrait);

/** Gives `entity` a warm light of `radius` metres with `rings` inside it,
 *  its edge soft over `edgeWidth` metres where one is given, or changes
 *  the radius and the rings where it holds one: they alone move through the
 *  night, so a tick that changes neither writes and makes nothing. */
function keepLight(
    step: AuthoritativeStep,
    entity: Entity,
    radius: number,
    pool: WarmPool,
    {
        strength = 1,
        rings = 0,
        edgeWidth = 0,
    }: { strength?: number; rings?: number; edgeWidth?: number } = {},
) {
    const held = readGameplayLight(entity);
    if (!held) {
        const light = { ...createWarmLight(radius, pool, strength), rings };
        addGameplayLight(
            step,
            entity,
            edgeWidth > 0
                ? { ...light, edge: GameplayLightEdge.Soft, edgeWidth }
                : light,
        );
    } else if (held.radius !== radius || held.rings !== rings)
        setGameplayLight(step, entity, { radius, rings });
}

/** The day's light: lit ground for the rules, with no pool of its own. */
function keepDay(step: AuthoritativeStep, night: Entity, radius: number) {
    const held = readGameplayLight(night);
    if (!held) addGameplayLight(step, night, dayLight(radius));
    else if (held.radius !== radius) setGameplayLight(step, night, { radius });
}

/** The carried light the scene hands every character, or none. */
export function readCarriedLight(world: World): CarriedLightOptions | null {
    const carry = findEntity(world, carries)?.get(NightCarryTrait);
    return carry && carry.radius > 0 ? carry : null;
}

/** Keeps every gameplay light the night draws on its entity: each
 *  lantern's claim while it burns, put out to a radius of 0 otherwise so
 *  it keeps its place, the day round the Pine, and each character's
 *  carried lantern, which always burns. */
export function keepNightLights(
    step: AuthoritativeStep,
    night: Entity,
    lanterns: readonly LanternLight[],
    isLit: (lantern: LanternLight) => boolean,
    dayRadius: number,
) {
    for (const lantern of lanterns)
        keepLight(
            step,
            lantern.entity,
            isLit(lantern) ? lantern.radius : 0,
            claimPool,
            //  A home's level from outside, B-23: a ring for each spark
            //  its group spent, which the light mask draws on the ground
            //  and the grass alike.
            {
                rings: readSparksSpent(lantern.level),
            },
        );
    keepDay(step, night, dayRadius);
    const carried = readCarriedLight(step.world);
    readEach(step.world, players, (_, player) => {
        const character = findCharacter(step.world, player);
        if (!character) return;
        if (carried)
            keepLight(step, character, carried.radius, carriedPool, {
                strength: carried.strength,
                edgeWidth: carriedPoolEdgeWidth,
            });
        else if (readGameplayLight(character)?.radius)
            setGameplayLight(step, character, { radius: 0 });
    });
}

//  Each lamp's record, kept in place across steps so a step makes none.
const lampPool: LampLight[] = [];

/** Writes each lit carried lamp's position and glow into `into` in place. */
export function readCarriedLamps(world: World, into: LampLight[]) {
    into.length = 0;
    const carried = readCarriedLight(world);
    if (!carried) return;
    forEachLitLamp(world, (_, at) => {
        const lamp = (lampPool[into.length] ??= { x: 0, z: 0, radius: 0 });
        lamp.x = at.x;
        lamp.z = at.z;
        lamp.radius = carried.radius;
        into.push(lamp);
    });
}

/** Calls `each` with every character, whose carried lamp always burns,
 *  and where it stands: the rules' lit land and the watchers' eyes read
 *  the same lamps. None where the scene hands characters no lamp. */
export function forEachLitLamp(
    world: World,
    each: (character: Entity, at: Readonly<Vector3Like>) => void,
) {
    if (!readCarriedLight(world)) return;
    readEach(world, players, (_, player) => {
        const character = findCharacter(world, player);
        const at = character?.get(TransformTrait)?.position;
        if (character && at) each(character, at);
    });
}
