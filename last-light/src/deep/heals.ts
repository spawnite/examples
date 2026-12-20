import {
    CharacterTrait,
    defineSpeedModifier,
    defineTrait,
    readInput,
    readInputChanges,
    readTrait,
    type Entity,
    type InputChange,
    type PredictedStep,
} from "@spawnite/engine/core";
import { characters, isJumpAllowed } from "@spawnite/engine/characters";
import { sprinting } from "@spawnite/engine/sprinting";
import { defineCooldown } from "@spawnite/engine/cooldowns";
import { keeperSpeeds } from "../movement/speeds";
import { LadderStep, requireOpenLevel } from "../lantern/ladder";

//  The two heals as data: the bandage and the tonic, each a use of a few
//  seconds its player holds, that heals some at its finish and the rest over time,
//  with one cooldown both share from the finish. `healing.ts` handles both.
//  The immediate heal stays below the damage of a rifle hit.

/** The items a player heals with, by their registered names. */
export enum HealItem {
    /** From level 1. */
    Bandage = "bandage",
    /** From level 5: the fast one. */
    Tonic = "tonic",
}

/** The tag every heal carries, which the hotbar's heal group accepts. */
export const healTag = "heal";

/** One heal's row. */
export interface HealRow {
    displayName: string;
    /** Seconds of the use, weapon away, before it heals. */
    useSeconds: number;
    /** Health it gives back at the use's finish. */
    atOnce: number;
    /** Health it gives back over `overSeconds` after the finish. */
    overTime: number;
    overSeconds: number;
    /** Seconds from the finish before either heal is used again. */
    cooldownSeconds: number;
    /** The most one slot holds. */
    maxStack: number;
}

/** Timing, recovery and stack size for each heal. */
export const healRows: Readonly<Record<HealItem, HealRow>> = {
    [HealItem.Bandage]: {
        displayName: "Bandage",
        useSeconds: 2.5,
        atOnce: 10,
        overTime: 25,
        overSeconds: 10,
        cooldownSeconds: 4,
        maxStack: 5,
    },
    [HealItem.Tonic]: {
        displayName: "Tonic",
        useSeconds: 2,
        atOnce: 15,
        overTime: 25,
        overSeconds: 5,
        cooldownSeconds: 5,
        maxStack: 3,
    },
};

/** Whether `item` names a heal. */
export function isHealItem(item: string): item is HealItem {
    return Object.hasOwn(healRows, item);
}

/** The most health one use of `item` gives back: its part at once and
 *  its part over time together. */
export function readHealAmount(item: HealItem) {
    const row = healRows[item];
    return row.atOnce + row.overTime;
}

/** The row of the heal `item` names, or undefined for any other item. */
export function readHealRow(item: string): HealRow | undefined {
    return isHealItem(item) ? healRows[item] : undefined;
}

/** A character's heal use: the heal, the seconds left of it and its clip's
 *  play. */
export interface HealUse {
    /** The heal used, empty while none runs. */
    item: HealItem | "";
    secondsLeft: number;
    /** The play of the use's clip, 0 for none. */
    play: number;
    /** A rule on the room ended it, as the playtest's reset does: its next
     *  step ends it as a finish would, spending nothing. */
    isEnded: boolean;
    /** Shift was up at a tick of the use, so Shift held now is a fresh
     *  press, which runs the sprint and ends the use. A Shift held from
     *  before the use waits it out. */
    isSprintReleased: boolean;
    /** The jumps its character had spent since it last stood on a floor,
     *  at the use's last step: one more is a jump, which ends the use. */
    jumpsSeen: number;
    /** The room's clock, in seconds, as the player pressed to use: a press
     *  of Shift after it is fresh. */
    pressedAtSeconds: number;
}

/** What starts a use: the heal, and the room's clock as the player
 *  pressed for it. */
export interface HealStart {
    item: HealItem;
    pressedAtSeconds: number;
}

/** No use: a character's record before its first heal and after each. */
export const readNoHealUse = (): HealUse => ({
    item: "",
    secondsLeft: 0,
    play: 0,
    isEnded: false,
    isSprintReleased: false,
    jumpsSeen: 0,
    pressedAtSeconds: 0,
});

/** The character's heal use. Only the player's own page receives it:
 *  another page draws the use from the clip on the upper body, which the
 *  engine streams to every page. */
export const HealUseTrait = defineTrait("lastLightHealUse", readNoHealUse, {
    predicted: true,
});

/** Each heal's clip on the keeper's upper body during a use, from the
 *  bought packs (Quaternius's UAL, CC0) retargeted onto his rig: UAL2's
 *  `Bandage_Loop`, a wrap round the left forearm replayed through the use,
 *  and UAL1's `Drink`, a bottle to the mouth, played at the use's length.
 *  `seconds` is the clip's own length. */
export const healClips: Readonly<
    Record<HealItem, { name: string; seconds: number; isLooped: boolean }>
> = {
    [HealItem.Bandage]: {
        name: "heal-bandage",
        seconds: 0.667,
        isLooped: true,
    },
    [HealItem.Tonic]: { name: "heal-drink", seconds: 3, isLooped: false },
};

/** The cooldown both heals share. */
export const healCooldown = defineCooldown("lastLightHeal");

/** Metres a second a player moves at during a use: the jog, so a use slows
 *  nobody. */
export const healMoveSpeed = keeperSpeeds.jog;

/** The speed modifier that holds a use's player at `healMoveSpeed`. */
export const healSlow = defineSpeedModifier("lastLightHeal");

/** Whether Shift is pressed afresh during `character`'s heal on the tick
 *  being stepped: it went down after the press that started the use, or
 *  is held after it came up at a tick of the use. It ends the use unspent
 *  whether or not the sprint can run, and a Shift held into the use, or
 *  pressed before the use's press on its first tick, waits it out. */
export function isHealSprintPress(step: PredictedStep, character: Entity) {
    const use = readTrait(character, HealUseTrait);
    if (!use?.item) return false;
    return (
        isPressedAfter(
            readInputChanges(step, character, sprinting.inputs.sprint),
            use.pressedAtSeconds,
        ) ||
        (use.isSprintReleased && readInput(character, sprinting.inputs.sprint))
    );
}

/** Whether `changes`, a button's within one tick, press it after the
 *  room's clock read `seconds`: a press at the same moment is not after. */
export function isPressedAfter(
    changes: readonly Pick<InputChange, "isDown" | "atSeconds">[],
    seconds: number,
) {
    return changes.some(
        (change) => change.isDown && change.atSeconds > seconds,
    );
}

/** The jumps `character` has spent since it last stood on a floor. */
export const readJumpsSpent = (character: Entity) =>
    character.get(CharacterTrait)?.jumpsSinceGrounded ?? 0;

/** Whether `character` jumps during its heal: a press the movement
 *  launches on the tick being stepped, read before the movement runs so a
 *  press on the use's last tick ends it too, or a launch since the use's
 *  last step, such as a buffered press on landing. A jump ends the use
 *  unspent. */
export function isHealJump(step: PredictedStep, character: Entity) {
    const use = readTrait(character, HealUseTrait);
    if (!use?.item) return false;
    return (
        readJumpsSpent(character) > use.jumpsSeen ||
        (readInput(character, characters.inputs.jump) &&
            isJumpAllowed(step, character))
    );
}

/** The heal `character` is using now, or null. */
export function readHealInUse(character: Entity): HealItem | null {
    return readTrait(character, HealUseTrait)?.item || null;
}

/** Why a heal was refused, and why every other action of the hands is
 *  while one runs. */
export enum HealRefusal {
    /** The bag holds none of the heal. */
    NoItem = "no-item",
    /** The character's health is full. */
    FullHealth = "full-health",
    /** A use runs already: it keeps the hands, so every other action of
     *  theirs meets it too until the player lets it go. */
    Using = "using",
}

/** The line for `HealRefusal.Using` under another action of the hands. */
export const usingLine = "Not while you heal";

/** Refuses `order` with `HealRefusal.Using` where `character` is using a
 *  heal, and says whether it did: the one guard each action of the hands
 *  reads before it runs. */
export function refuseWhileHealing(
    order: { refuse(reason: HealRefusal.Using): void },
    character: Entity | null | undefined,
): boolean {
    if (!character || !readHealInUse(character)) return false;
    order.refuse(HealRefusal.Using);
    return true;
}

const thirdHealSlotLevel = requireOpenLevel(LadderStep.HealSlotThree);
const fourthHealSlotLevel = requireOpenLevel(LadderStep.HealSlotFour);

/** The heal slots at a group's `level`, starting with two. */
export function readHealSlots(level: number) {
    return (
        2 +
        (level >= thirdHealSlotLevel ? 1 : 0) +
        (level >= fourthHealSlotLevel ? 1 : 0)
    );
}

/** The most heal slots any level gives. */
export const maxHealSlots = readHealSlots(Number.POSITIVE_INFINITY);
