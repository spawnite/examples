import {
    ClipSlot,
    createQuery,
    defineTrait,
    DownedTrait,
    isClipPlayCurrent,
    ItemInHandTrait,
    playClip,
    Reach,
    setTrait,
    addTrait,
    stopClip,
    UpperBodyClipTrait,
    readEach,
    type AuthoritativeStep,
    type Entity,
    type TraitRecord,
} from "@spawnite/engine/core";
import type { CurrentClipTimeResult } from "@spawnite/engine";
import { countItem } from "@spawnite/engine/inventory";
import {
    findToolTier,
    isStrokeClip,
    type ToolTier,
} from "../gathering/resources";
import { Tool } from "../gathering/tool";
import { GunAction, gunClip, gunClips } from "../weapons/gunClips";
import { readPlaySeconds } from "./playSeconds";
import { readHealInUse } from "../deep/heals";
import {
    toolClips,
    toolEquipSeconds,
    toolLetGoSeconds,
    toolTakenSeconds,
} from "./toolPose";

//  The tool in the keeper's hand as the player equips it, as Rust's belt
//  does: the hotbar's item in hand names the tool, and the room plays its
//  equip on his upper body once the hand is free, the gun's stow first,
//  and its unequip once the hotbar names anything else, before the next
//  item comes to hand. The record streams to every page, which draws the
//  tool from it.

/** Where the tool in his hand stands. */
export enum ToolCarryAction {
    /** Its equip plays: from his belt, or raised from his hanging hand. */
    Equip = "equip",
    /** Carried, swung by the click. */
    Carry = "carry",
    /** Its unequip plays: back to his belt, or lowered. */
    Unequip = "unequip",
}

/** On a keeper: the tool his hand holds or is taking or putting away,
 *  the step it stands at, and its clip's play. */
export const ToolCarryTrait = defineTrait(
    "toolCarry",
    {
        tool: null as Tool | null,
        action: ToolCarryAction.Carry,
        play: 0,
    },
    { reach: Reach.Everyone },
);

type ToolCarry = TraitRecord<typeof ToolCarryTrait>;

const idle: ToolCarry = { tool: null, action: ToolCarryAction.Carry, play: 0 };

/** `character`'s tool carry, an empty hand where it has none. */
export function readToolCarry(character: Entity): ToolCarry {
    return character.get(ToolCarryTrait) ?? idle;
}

/** The tool tier the hotbar holds in `holder`'s right hand, while the
 *  bag still holds it; undefined for none. */
export function readToolInHand(holder: Entity): ToolTier | undefined {
    const item = holder.get(ItemInHandTrait)?.right;
    const tier = item ? findToolTier(item) : undefined;
    return tier && countItem(holder, tier.item) > 0 ? tier : undefined;
}

/** The tool `character`'s hotbar holds in his right hand, while his bag
 *  holds it; null for none. */
export function readWantedTool(character: Entity): Tool | null {
    return readToolInHand(character)?.tool ?? null;
}

/** Whether `character` carries `tool` ready to swing: its equip done. */
export function isToolCarried(character: Entity, tool: Tool) {
    const carry = readToolCarry(character);
    return carry.tool === tool && carry.action === ToolCarryAction.Carry;
}

//  Each gun's stow, which a tool's equip waits out.
const gunStows = new Set(
    gunClips
        .filter((clip) => clip.action === GunAction.Stow)
        .map((clip) => gunClip(clip.gun, clip.action)),
);

/** Whether a gun's stow holds `character`'s upper body: the weapons put
 *  it away there and stop it at its stowed mark. */
function isGunStowing(character: Entity) {
    return gunStows.has(character.get(UpperBodyClipTrait)?.name ?? "");
}

function writeCarry(
    step: AuthoritativeStep,
    character: Entity,
    carry: ToolCarry,
) {
    if (character.has(ToolCarryTrait))
        setTrait(step, character, ToolCarryTrait, carry);
    else addTrait(step, character, ToolCarryTrait, carry);
}

const holders = createQuery(ItemInHandTrait);
//  Scratch, written in place each step.
const due: Entity[] = [];

/** Moves each keeper's tool a step toward the hotbar's item in hand: puts
 *  away a tool the hand no longer names, then takes the named one once
 *  his hand is free, and lets the upper body go to the carry as an equip
 *  ends. A knockout holds the tool where it stands. */
export function advanceToolCarries(step: AuthoritativeStep) {
    due.length = 0;
    readEach(step.world, holders, (_, character) => {
        due.push(character);
    });
    for (const character of due) advanceToolCarry(step, character);
}

function advanceToolCarry(step: AuthoritativeStep, character: Entity) {
    if (character.has(DownedTrait)) return;
    const wanted = readWantedTool(character);
    const carry = readToolCarry(character);
    //  Each change reads where its play stands, not the marks one tick
    //  crossed, so one that ran on while a knockout held this system
    //  still ends when he wakes.
    const seconds = readCarryPlaySeconds(step, character, carry.play);
    //  An unequip under way ends before the next item comes, even where
    //  the hotbar names the same tool again, as a second press does.
    if (carry.action === ToolCarryAction.Unequip) {
        const letGo = carry.tool === null ? 0 : toolLetGoSeconds[carry.tool];
        if (seconds !== null && seconds < letGo) return;
        stopClip(step, character, { play: carry.play });
        writeCarry(step, character, idle);
        return;
    }
    //  A tool still at his belt, its equip short of the grab or cut,
    //  stays there with no return.
    if (
        carry.action === ToolCarryAction.Equip &&
        carry.tool !== null &&
        carry.tool !== wanted &&
        (seconds === null || seconds < toolTakenSeconds[carry.tool])
    ) {
        stopClip(step, character, { play: carry.play });
        writeCarry(step, character, idle);
        return;
    }
    //  A heal's use takes the hands at once, its own clip in place of the
    //  unequip, as a tool taking the hand lets a gun go: the tool goes
    //  back to his belt with no clip over the use's.
    if (
        carry.tool !== null &&
        carry.tool !== wanted &&
        readHealInUse(character)
    ) {
        writeCarry(step, character, idle);
        return;
    }
    if (carry.tool !== null && carry.tool !== wanted) {
        const play = playClip(step, character, toolClips[carry.tool].unequip, {
            slot: ClipSlot.UpperBody,
            hold: true,
        });
        writeCarry(step, character, {
            tool: carry.tool,
            action: ToolCarryAction.Unequip,
            play,
        });
        return;
    }
    if (wanted !== null && carry.tool === null) {
        if (isGunStowing(character)) return;
        const play = playClip(step, character, toolClips[wanted].equip, {
            slot: ClipSlot.UpperBody,
            hold: true,
        });
        writeCarry(step, character, {
            tool: wanted,
            action: ToolCarryAction.Equip,
            play,
        });
        return;
    }
    if (carry.action !== ToolCarryAction.Equip) return;
    //  An equip another clip cut short counts for nothing: the tool goes
    //  back to his belt, and the next step takes it again.
    if (seconds === null || carry.tool === null) {
        writeCarry(step, character, idle);
        return;
    }
    if (seconds >= toolEquipSeconds[carry.tool]) {
        stopClip(step, character, { play: carry.play });
        writeCarry(step, character, {
            tool: carry.tool,
            action: ToolCarryAction.Carry,
            play: 0,
        });
    }
}

/** Seconds into his upper body's play `play` on `step`'s tick, or null
 *  where another play has taken his upper body. */
function readCarryPlaySeconds(
    step: AuthoritativeStep,
    character: Entity,
    play: number,
) {
    const upper = character.get(UpperBodyClipTrait);
    if (!upper || upper.plays !== play || !isClipPlayCurrent(character, play))
        return null;
    return readPlaySeconds(step, upper);
}

/** Whether the tool `carry` names is in his hand this frame, by the clip
 *  his upper body draws: from its equip's `taken` second, through the
 *  carry and every stroke, to its unequip's let-go. Another page draws
 *  the room's record of the tool a frame or two before the clip, so the
 *  tool stays where it was until the clip that moves it is drawn: at the
 *  belt before the equip, in the hand before the unequip. */
export function isToolShownInHand(
    carry: Pick<ToolCarry, "tool" | "action" | "play">,
    upper:
        | Pick<CurrentClipTimeResult, "clip" | "timeSeconds" | "play">
        | undefined,
) {
    const { tool, action } = carry;
    if (tool === null) return false;
    const clips = toolClips[tool];
    //  Its own play: an earlier play of the same clip, fading out under
    //  it, is not this change.
    if (action === ToolCarryAction.Equip)
        return (
            upper?.clip === clips.equip &&
            upper.play === carry.play &&
            upper.timeSeconds >= toolTakenSeconds[tool]
        );
    //  Until the page draws the return, the tool stays where the clip it
    //  still draws holds it: in hand through the carry and a stroke, and
    //  through its equip from the grab.
    if (action === ToolCarryAction.Unequip) {
        if (upper === undefined) return true;
        if (upper.clip === clips.unequip)
            return (
                upper.play === carry.play &&
                upper.timeSeconds < toolLetGoSeconds[tool]
            );
        if (upper.clip === clips.equip)
            return upper.timeSeconds >= toolTakenSeconds[tool];
        return upper.clip === clips.carry || isStrokeClip(upper.clip);
    }
    return true;
}

type DrawnClip = Pick<CurrentClipTimeResult, "clip" | "timeSeconds" | "play">;

/** A return of a tool that a page follows past the room's record: the
 *  room clears the record at the return's let-go, while a page drawing
 *  the keeper behind the room still draws the return short of it. */
export interface ToolReturn {
    readonly tool: Tool;
    readonly play: number;
    /** Whether the page has drawn this return's own play yet. */
    readonly drawn: boolean;
}

/** A tool the page drew in the keeper's hand, and the play of the
 *  room's record it drew it under. */
export interface DrawnTool {
    readonly tool: Tool;
    readonly play: number;
}

/** The tool whose hold the keeper's view mounts in his right hand: the
 *  one the page last drew there, `drawn`, while the room's record `carry`
 *  or the return the page follows still names it. A record cleared with
 *  no return followed lets it go in the same render. An equip mounts only
 *  the play the page drew it under, so the same tool equipped again waits
 *  for its new grab. */
export function readMountedTool(
    drawn: DrawnTool | null,
    carry: Pick<ToolCarry, "tool" | "action" | "play"> | undefined,
    follow: ToolReturn | null,
): Tool | null {
    if (drawn === null) return null;
    if (follow?.tool === drawn.tool) return drawn.tool;
    if (carry?.tool !== drawn.tool) return null;
    return carry.action !== ToolCarryAction.Equip || carry.play === drawn.play
        ? drawn.tool
        : null;
}

/** Whether the tool the page drew in the keeper's hand, `drawn`, is on
 *  its way back to his belt: the return the page follows past the room's
 *  record, a record that names another tool or its unequip, or an equip
 *  of a later play than the one the page drew, which the same tool taken
 *  again while the page still draws its return gives. */
export function isReturnInHand(
    drawn: DrawnTool,
    carry: Pick<ToolCarry, "tool" | "action" | "play"> | undefined,
    follow: ToolReturn | null,
): boolean {
    if (follow?.tool === drawn.tool && follow.play === drawn.play) return true;
    if (carry?.tool !== drawn.tool) return true;
    if (carry.action === ToolCarryAction.Unequip) return true;
    return carry.action === ToolCarryAction.Equip && carry.play !== drawn.play;
}

/** The tool a page draws in the keeper's hand this frame, from the
 *  room's record `carry` and his drawn upper-body clip, the play that put
 *  it there, and the return it follows into the next frame. Pass back
 *  `follow` each frame. */
export function readToolInView(
    carry: Pick<ToolCarry, "tool" | "action" | "play">,
    upper: DrawnClip | undefined,
    follow: ToolReturn | null,
): { shown: Tool | null; play: number; follow: ToolReturn | null } {
    if (carry.action === ToolCarryAction.Unequip && carry.tool !== null) {
        const same = follow?.tool === carry.tool && follow.play === carry.play;
        return {
            shown: isToolShownInHand(carry, upper) ? carry.tool : null,
            play: carry.play,
            follow: {
                tool: carry.tool,
                play: carry.play,
                drawn:
                    (same && follow.drawn) ||
                    isReturnDrawn(carry.tool, carry.play, upper),
            },
        };
    }
    if (isToolShownInHand(carry, upper))
        return { shown: carry.tool, play: carry.play, follow: null };
    //  The room has ended the return: a return the page draws short of
    //  its let-go still holds its tool, the one it followed from the
    //  record by its play, or, where a stall hid that record, the return
    //  it draws. ponytail: a return recovered after a stall mounts its
    //  tool where the gun may have taken the hand already, so the hand
    //  holds two for the return's frames; one owner of a hand decided
    //  before either view mounts lifts it.
    const held = readReturnInHand(upper);
    if (follow === null)
        return held
            ? {
                  shown: held.tool,
                  play: held.play,
                  follow: { ...held, drawn: true },
              }
            : { shown: null, play: 0, follow: null };
    if (held?.play === follow.play)
        return {
            shown: follow.tool,
            play: follow.play,
            follow: { ...follow, drawn: true },
        };
    //  Before the page draws the followed return, the clip it still
    //  draws holds the tool in hand. Once it has drawn the return, or
    //  draws nothing after a stall past it, the return is over.
    if (
        !follow.drawn &&
        upper !== undefined &&
        held === null &&
        isToolShownInHand({ ...follow, action: ToolCarryAction.Unequip }, upper)
    )
        return { shown: follow.tool, play: follow.play, follow };
    return { shown: null, play: 0, follow: null };
}

/** The tool and play of the return `upper` draws short of its let-go,
 *  or null where it draws none. */
function readReturnInHand(upper: DrawnClip | undefined) {
    if (upper === undefined) return null;
    for (const tool of Object.values(Tool))
        if (
            upper.clip === toolClips[tool].unequip &&
            upper.timeSeconds < toolLetGoSeconds[tool]
        )
            return { tool, play: upper.play };
    return null;
}

function isReturnDrawn(tool: Tool, play: number, upper: DrawnClip | undefined) {
    return upper?.clip === toolClips[tool].unequip && upper.play === play;
}
