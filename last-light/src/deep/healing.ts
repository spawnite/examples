import {
    addStatModifier,
    addSpeedModifier,
    CharacterTrait,
    ClipSlot,
    isClipPlayCurrent,
    playClip,
    stopClip,
    ControlledTrait,
    createQuery,
    dealHealing,
    DownedTrait,
    hasTrait,
    HealthTrait,
    measureLength,
    readEach,
    readInput,
    ReadOnly,
    readSecondsUntil,
    readTrait,
    Refusal,
    removeSpeedModifier,
    removeStatModifiers,
    setStatBase,
    setTrait,
    StatsTrait,
    TransformTrait,
    grantPredicted,
    type AuthoritativeStep,
    type Entity,
    type PredictedEntity,
    type PredictedStep,
    type TickSource,
    type World,
} from "@spawnite/engine/core";
import {
    CooldownsTrait,
    isCoolingDown,
    startCooldown,
} from "@spawnite/engine/cooldowns";
import { countItem, removeItem } from "@spawnite/engine/inventory";
import { sprinting } from "@spawnite/engine/sprinting";
import { keeperSpeeds } from "../movement/speeds";
import { arms } from "../weapons/arms.plugin";
import {
    HealRefusal,
    healClips,
    healCooldown,
    healMoveSpeed,
    healRows,
    healSlow,
    HealItem,
    isHealItem,
    readHealAmount,
    readJumpsSpent,
    HealUseTrait,
    readHealInUse,
    readNoHealUse,
    type HealStart,
} from "./heals";
import { readLanternLight } from "../lantern/lantern";
import { readNightKnobs } from "../night/knobs";
import { SiegeStage, SiegeTrait } from "../night/siege";
import { arenaPastRim, NightLightHeal, startingKnobs } from "../night/table";
import { gameValley } from "../lantern/valley";
import { PineEventTrait } from "../pine/eventTrait";
import { pineDarkRadius } from "../pine/rules";
import { readClaimLights, type ClaimLight } from "../pvp/light";

//  How a player's health comes back: at 2 a second inside a claim's light
//  and nowhere else, and from a heal's use, the bandage or the tonic, of
//  `heals.ts`, anywhere. Light healing stops inside the Pine's active
//  dark and the columns of home nights being fought. The light and a
//  heal's part over time ride the
//  engine's health regeneration through the character's `healthRegen`
//  stat, so the room heals with no event a step and the health bar moves
//  as the regeneration writes it.

/** The engine's stat that sets how fast a character's health returns, a
 *  second, in place of the game's registered rate. */
export const healthRegenStat = "healthRegen";

/** Health a second inside a claim's light. */
export const lightHealPerSecond = 2;

/** Every reason a heal is refused: the game's, and the engine's down,
 *  cooldown and a character with no heal record. */
export type HealRefusalReason =
    | HealRefusal
    | typeof Refusal.Downed
    | typeof Refusal.CoolingDown
    | typeof Refusal.NotHeld;

/** Whether `x`, `z` stands inside one of `lights`, the claims' lights
 *  `readClaimLights` lists: a burning lantern's or a road post's. For
 *  healing, the design's "what counts as light" is a claim's light, and a
 *  carried lamp never counts. */
export function isInClaimLight(
    lights: readonly ClaimLight[],
    x: number,
    z: number,
) {
    return lights.some(
        (light) => measureLength(x - light.x, z - light.z) <= light.radius,
    );
}

const characters = createQuery(
    CharacterTrait,
    ControlledTrait,
    HealthTrait,
    TransformTrait,
);

const sieges = createQuery(ReadOnly(SiegeTrait));

/** Each world's lights and the columns of its home nights fought now, as
 *  claims' lights with the column's wall for a radius, written in place
 *  each step: a world of its own, so a listener that steps another world
 *  mid-pass reads its own. */
interface Scratch {
    lights: ClaimLight[];
    /** The columns this step, each one of `pool`'s. */
    columns: ClaimLight[];
    pool: ClaimLight[];
}
const scratches = new WeakMap<World, Scratch>();

function readScratch(world: World) {
    let scratch = scratches.get(world);
    if (!scratch) {
        scratch = { lights: [], columns: [], pool: [] };
        scratches.set(world, scratch);
    }
    return scratch;
}

/** Whether a home night at `stage` keeps the light from healing in its
 *  column, by the room's knob. */
function isHealHeld(stage: SiegeStage, heal: NightLightHeal) {
    if (heal === NightLightHeal.Heals) return false;
    if (stage === SiegeStage.Wave) return true;
    return (
        heal === NightLightHeal.Off &&
        (stage === SiegeStage.Ready || stage === SiegeStage.Gap)
    );
}

/** Writes the column where `siege` stops light healing into `into`.
 *  Home nights use their arena and light-heal knob. The Pine uses the
 *  whole column from its first wave to its end. */
function readHeldColumn(
    source: TickSource,
    siege: Entity,
    lightHeal: NightLightHeal,
    into: ClaimLight,
) {
    const pine = siege.get(PineEventTrait);
    if (pine) {
        if (pine.firstWaveAtSeconds < 0 || pine.end !== "") return false;
        into.x = gameValley.pine.x;
        into.z = gameValley.pine.z;
        into.radius = pineDarkRadius;
        return true;
    }
    const record = siege.get(SiegeTrait);
    if (!record?.lantern || !isHealHeld(record.stage, lightHeal)) return false;
    const light = readLanternLight(source, record.lantern);
    if (!light) return false;
    into.x = light.position.x;
    into.z = light.position.z;
    into.radius = light.radius + arenaPastRim;
    return true;
}

const pageColumn: ClaimLight = { x: 0, z: 0, radius: 0 };

/** Whether `x`, `z` stands in the column of `siege`'s night whose light
 *  heals nobody until it ends, by the game's own rule on either end: a
 *  bench case alone sets the knob elsewhere, with no page to teach. */
export function isInHeldColumn(
    world: World,
    siege: Entity,
    x: number,
    z: number,
) {
    const { lightHeal } = startingKnobs;
    return (
        readHeldColumn(world, siege, lightHeal, pageColumn) &&
        measureLength(x - pageColumn.x, z - pageColumn.z) <= pageColumn.radius
    );
}

/** The columns whose light heals nobody this step, in
 *  `scratch.columns`. */
function readHeldColumns(step: AuthoritativeStep, scratch: Scratch) {
    scratch.columns.length = 0;
    const { lightHeal } = readNightKnobs(step.world);
    readEach(step.world, sieges, (_traits, siege) => {
        const column = (scratch.pool[scratch.columns.length] ??= {
            x: 0,
            z: 0,
            radius: 0,
        });
        if (readHeldColumn(step, siege, lightHeal, column))
            scratch.columns.push(column);
    });
}

/** Sets each player's character's `healthRegen` to the light's rate inside
 *  a claim's light outside every column fought now, and to
 *  none elsewhere, writing only a change. */
export function healInLight(step: AuthoritativeStep) {
    const world = step.world;
    const scratch = readScratch(world);
    const burning = readClaimLights(step, scratch.lights);
    readHeldColumns(step, scratch);
    readEach(world, characters, ([, , , { position }], character) => {
        const rate =
            isInClaimLight(burning, position.x, position.z) &&
            !isInClaimLight(scratch.columns, position.x, position.z)
                ? lightHealPerSecond
                : 0;
        if (readRegenBase(character) !== rate)
            setStatBase(step, character, healthRegenStat, rate);
    });
}

/** The base of `character`'s `healthRegen`, 0 where it has none. */
function readRegenBase(character: Entity) {
    const stats = character.get(StatsTrait);
    return stats && Object.hasOwn(stats, healthRegenStat)
        ? stats[healthRegenStat].base
        : 0;
}

/** Whether `character` stands in a claim's light, as the room's last step
 *  set its `healthRegen` to the light's rate: what a page reads to warm the
 *  frame and show the healing, with no light of its own to judge. */
export function isInHealingLight(character: Entity) {
    return readRegenBase(character) === lightHealPerSecond;
}

//  A heal's use: while its player holds it, for the heal's use time, at
//  `healMoveSpeed`. At its finish the room spends the item, gives back the
//  heal's part at once, starts its part over time and starts the shared
//  cooldown. A hit ends nothing: neither the use nor a heal over time
//  reads damage. What ends a use unspent, and the hand it runs in, are
//  `quickUse/`'s, which steps it in a predicted system, so the player's
//  page answers the press at once.

/** Why `character` may not start using `item` now, or null, on either end. */
export function findHealRefusal(
    character: Entity,
    item: HealItem,
): HealRefusalReason | null {
    if (!hasTrait(character, HealUseTrait)) return Refusal.NotHeld;
    if (character.has(DownedTrait)) return Refusal.Downed;
    if (readHealInUse(character)) return HealRefusal.Using;
    if (countItem(character, item) < 1) return HealRefusal.NoItem;
    const health = character.get(HealthTrait);
    if (!health || health.current >= health.maximum)
        return HealRefusal.FullHealth;
    if (isCoolingDown(character, healCooldown)) return Refusal.CoolingDown;
    return null;
}

/** Starts `character`'s use of `start.item`, refused first as
 *  `findHealRefusal` says. A sprint held into it waits out the use, as
 *  `canKeeperSprint` holds it, and comes back at its end while Shift stays
 *  down: a fresh press of Shift during the use ends the use. Answers the
 *  refusal, or null. */
export function startHeal(
    step: PredictedStep,
    character: PredictedEntity,
    { item, pressedAtSeconds }: HealStart,
): HealRefusalReason | null {
    const refusal = findHealRefusal(character, item);
    if (refusal) return refusal;
    setTrait(step, character, HealUseTrait, {
        item,
        secondsLeft: healRows[item].useSeconds,
        play: 0,
        isEnded: false,
        isSprintReleased: !readInput(character, sprinting.inputs.sprint),
        jumpsSeen: readJumpsSpent(character),
        pressedAtSeconds,
    });
    slowUse(step, character);
    return null;
}

/** Holds a use's player at `healMoveSpeed`, or at the aimed walk under a
 *  held aim, which slows them by itself: the two never multiply. */
function slowUse(step: PredictedStep, character: PredictedEntity) {
    addSpeedModifier(step, character, {
        key: healSlow,
        more: readInput(character, arms.inputs.aiming) ? 0 : healSlowMore,
    });
}

/** The share of the jog a use leaves, as a speed modifier's `more`. */
const healSlowMore = healMoveSpeed / keeperSpeeds.jog - 1;

/** Steps `character`'s use and answers whether it finished on this step,
 *  with the heal given. The bag still holds the item, as the caller
 *  reads. */
export function stepHeal(
    step: PredictedStep,
    character: PredictedEntity,
): boolean {
    const use = readTrait(character, HealUseTrait);
    if (!use?.item) return false;
    const { item } = use;
    const secondsLeft = use.secondsLeft - step.deltaSeconds;
    if (secondsLeft > 0) {
        slowUse(step, character);
        setTrait(step, character, HealUseTrait, {
            ...use,
            isSprintReleased:
                use.isSprintReleased ||
                !readInput(character, sprinting.inputs.sprint),
            jumpsSeen: readJumpsSpent(character),
            secondsLeft,
            play: keepClip(step, character, item, {
                secondsLeft,
                play: use.play,
            }),
        });
        return false;
    }
    endHeal(step, character);
    startCooldown(step, character, {
        key: healCooldown,
        seconds: healRows[item].cooldownSeconds,
    });
    if (step.authoritative) finishHeal(step, character, item);
    return true;
}

/** Ends `character`'s use where one runs, spending nothing: the slow off
 *  and the clip faded out. */
export function endHeal(step: PredictedStep, character: PredictedEntity) {
    const use = readTrait(character, HealUseTrait);
    if (!use?.item) return;
    if (use.play) stopClip(step, character, { play: use.play });
    setTrait(step, character, HealUseTrait, readNoHealUse());
    removeSpeedModifier(step, character, healSlow);
}

/** Ends `character`'s heal from a rule on the room, such as the
 *  playtest's reset: the use is marked ended, so quick use's own step ends
 *  it on its next tick as a finish would, slow and clip with it, and draws
 *  again only the slot put away for it, and the shared cooldown ends now.
 *  Each is the room's grant, which the player's page replays. */
export function resetHeal(step: AuthoritativeStep, character: Entity) {
    const use = readTrait(character, HealUseTrait);
    if (use?.item)
        grantPredicted(step, character, HealUseTrait, {
            ...use,
            isEnded: true,
        });
    const cooldowns = character.get(CooldownsTrait);
    if (!cooldowns || !(healCooldown in cooldowns)) return;
    //  ponytail: the cooldowns plugin has no verb that ends a cooldown, so
    //  this writes the record without the heal's key; an engine
    //  `endCooldown` would lift it.
    const { [healCooldown]: _ended, ...running } = cooldowns;
    grantPredicted(step, character, CooldownsTrait, running);
}

/** Plays `item`'s clip on the upper body at the use's start, again each
 *  time the bandage's wrap ends, read from the clip's own length, and where
 *  another clip of the upper body, such as the gun's stow, took the slot.
 *  The drink plays once at the use's length. Answers the play. */
function keepClip(
    step: PredictedStep,
    character: PredictedEntity,
    item: HealItem,
    use: { secondsLeft: number; play: number },
) {
    const clip = healClips[item];
    const elapsed = healRows[item].useSeconds - use.secondsLeft;
    const isNewWrap =
        clip.isLooped &&
        Math.floor(elapsed / clip.seconds) !==
            Math.floor((elapsed - step.deltaSeconds) / clip.seconds);
    if (use.play && !isNewWrap && isClipPlayCurrent(character, use.play))
        return use.play;
    const speed = clip.isLooped ? 1 : clip.seconds / healRows[item].useSeconds;
    return playClip(step, character, clip.name, {
        slot: ClipSlot.UpperBody,
        start: clip.isLooped ? elapsed % clip.seconds : elapsed * speed,
        speed,
    });
}

/** The room's part of a finish: the item spent, the heal's part at once
 *  given back and its part over time started beside the other heal's. A
 *  part over time of the same heal still running ends first, its rest
 *  lost, so two of one kind restart its timer and never add up. */
function finishHeal(
    step: AuthoritativeStep,
    character: Entity,
    item: HealItem,
) {
    removeItem(step, character, { item, count: 1 });
    const row = healRows[item];
    dealHealing(step, character, { amount: row.atOnce });
    removeStatModifiers(step, character, item);
    addStatModifier(step, character, healthRegenStat, {
        source: item,
        flat: row.overTime / row.overSeconds,
        seconds: row.overSeconds,
    });
}

/** The health a use of `item` adds to what `character` ends with anyway,
 *  the use in hand or one about to start: the health the heals' parts over
 *  time bring, with the use and without it, each capped at the full bar.
 *  The use adds its whole amount and ends the rest of the same heal's
 *  part over time at its finish. What the health bar hatches. */
export function readHealGain(character: Entity, item: HealItem) {
    const health = character.get(HealthTrait);
    if (!health) return 0;
    const use = readTrait(character, HealUseTrait);
    const untilFinish =
        use?.item === item ? use.secondsLeft : healRows[item].useSeconds;
    let coming = 0;
    let lost = 0;
    const running = character.get(StatsTrait)?.[healthRegenStat]?.modifiers;
    for (const modifier of running ?? []) {
        if (!isHealItem(modifier.source) || modifier.endAtSeconds === undefined)
            continue;
        const left = readSecondsUntil(
            character,
            StatsTrait,
            modifier.endAtSeconds,
        );
        const flat = modifier.flat ?? 0;
        coming += flat * left;
        if (modifier.source === item)
            lost += flat * Math.max(0, left - untilFinish);
    }
    const cap = (amount: number) =>
        Math.min(health.current + amount, health.maximum);
    return Math.max(0, cap(coming - lost + readHealAmount(item)) - cap(coming));
}

const healKinds = Object.values(HealItem);

const downedCharacters = createQuery(CharacterTrait, DownedTrait, StatsTrait);

/** Ends each downed character's heals over time, both kinds, so a get-up
 *  starts from what the down left. A character stood again in the step
 *  it went down, such as by the night's end, had them ended by `revive`. */
export function endDownedHeals(step: AuthoritativeStep) {
    readEach(step.world, downedCharacters, (_traits, character) =>
        endHealsOverTime(step, character),
    );
}

/** Ends both heals' parts over time on `character`. */
export function endHealsOverTime(step: AuthoritativeStep, character: Entity) {
    for (const source of healKinds)
        removeStatModifiers(step, character, source);
}
