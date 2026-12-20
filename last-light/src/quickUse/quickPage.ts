import {
    commandRefusalLines,
    CommandStatus,
    hasTrait,
    readLocalCharacter,
    sendCommand,
    type World,
} from "@spawnite/engine";
import {
    readGameSeconds,
    Refusal,
    type Entity,
    type RefusalOf,
} from "@spawnite/engine/core";
import { readCooldownRemainingSeconds } from "@spawnite/engine/cooldowns";
import { create } from "zustand";
import { refusalLineSeconds } from "../night/NightRefusalLine";
import { downedLine } from "../deep/downed";
import { healCooldown, HealRefusal, healRows, isHealItem } from "../deep/heals";
import { usePlantTool } from "../lantern/toolStore";
import {
    QuickHandTrait,
    quickItems,
    QuickRefusal,
    readQuickItemInHand,
    readSelectedQuickItem,
    type QuickItem,
} from "./quickHand";
import {
    countQuickItem,
    findTakeRefusal,
    findUseRefusal,
    type QuickRefusalReason,
} from "./quickRules";
import { quickUse } from "./quickUse.plugin";

//  The player's page's hand on quick use: what a tap, a wheel's choice and
//  the mouse's hold send for their character, each judged on the page
//  first, so a press the room would refuse says why at once and sends
//  nothing.

/** Every reason a press is refused, the room's own among them. */
type PressRefusal =
    QuickRefusalReason | RefusalOf<typeof quickUse.commands.use>;

/** A refused press: its reason, the item, and the game second it came. */
export interface RefusedPress {
    reason: PressRefusal;
    item: QuickItem;
    atSeconds: number;
    /** The game second the cooldown that refused it ends, null where none
     *  did. */
    cooldownEndsAtSeconds: number | null;
}

/** The newest refused press on the page, or null. */
export const useRefusedPress = create<{ refused: RefusedPress | null }>(() => ({
    refused: null,
}));

/** What each item is called. */
export function readQuickItemName(item: QuickItem) {
    return isHealItem(item) ? healRows[item].displayName : "Flare";
}

/** A running clock's `seconds` left to a tenth, rounded up, so its last
 *  tick reads 0.1 s rather than 0.0 s. */
export function formatSecondsLeft(seconds: number) {
    //  The nudge keeps a tenth that floats a hair over, such as
    //  2.2000000000000006 s, from rounding up a whole tenth.
    return (Math.ceil(seconds * 10 - 1e-9) / 10).toFixed(1);
}

/** The line a refused press shows, `cooldownSeconds` the heals' shared
 *  cooldown's time left; null for none, as a use already running has its
 *  ring on screen. */
export function readRefusalLine(
    reason: PressRefusal,
    item: QuickItem,
    cooldownSeconds: number,
): string | null {
    switch (reason) {
        case HealRefusal.NoItem:
            return `No ${readQuickItemName(item).toLowerCase()} in your bag`;
        case HealRefusal.FullHealth:
            return "Your health is full";
        case HealRefusal.Using:
            return null;
        case QuickRefusal.NoFlares:
            return "No flare: your home's night gives them, in its light";
        case Refusal.CoolingDown:
            return cooldownSeconds > 0
                ? `Heal ready in ${formatSecondsLeft(cooldownSeconds)} s`
                : null;
        case Refusal.Downed:
            return downedLine;
        case Refusal.NotHeld:
            return "You cannot use that now";
        default:
            return commandRefusalLines[reason];
    }
}

/** The heals' shared cooldown's seconds left on `character`. */
export function readHealCooldownSeconds(character: Entity) {
    return readCooldownRemainingSeconds(character, healCooldown);
}

/** The line `refused` shows at `nowSeconds`, or null: a cooldown's counts
 *  down to that cooldown's own end, and any other goes after
 *  `refusalLineSeconds`. `cooldownSeconds` is the heals' cooldown's time
 *  left now. */
export function readRefusedLine(
    refused: RefusedPress,
    {
        nowSeconds,
        cooldownSeconds,
    }: { nowSeconds: number; cooldownSeconds: number },
) {
    const { reason, item, atSeconds, cooldownEndsAtSeconds: end } = refused;
    const isShown =
        end === null
            ? nowSeconds - atSeconds < refusalLineSeconds
            : //  A later heal's cooldown ends after this one does.
              nowSeconds + cooldownSeconds <= end + cooldownSlackSeconds;
    return isShown ? readRefusalLine(reason, item, cooldownSeconds) : null;
}

/** Seconds a correction may move a running cooldown's end. */
const cooldownSlackSeconds = 0.5;

/** Shows `reason` for `item`, in place of an older line. */
function showRefusal(
    world: World,
    character: Entity,
    item: QuickItem,
    reason: PressRefusal,
) {
    const atSeconds = readGameSeconds(world);
    useRefusedPress.setState({
        refused: {
            reason,
            item,
            atSeconds,
            cooldownEndsAtSeconds:
                reason === Refusal.CoolingDown
                    ? atSeconds + readHealCooldownSeconds(character)
                    : null,
        },
    });
}

/** The player's character where it holds quick use, or null. */
function findHolder(world: World) {
    const character = readLocalCharacter(world);
    return character && hasTrait(character, QuickHandTrait) ? character : null;
}

/** How many of each item `character` has at hand. */
export function countQuickItems(world: World, character: Entity) {
    return Object.fromEntries(
        quickItems.map((item) => [
            item,
            countQuickItem(world, character, item),
        ]),
    ) as Record<QuickItem, number>;
}

/** Takes `item` in hand, the lantern's plant tool put away, or says why
 *  not. */
export function takeQuickItem(world: World, item: QuickItem) {
    const character = findHolder(world);
    if (!character) return;
    const refusal = findTakeRefusal(world, character, item);
    if (refusal) {
        showRefusal(world, character, item, refusal);
        return;
    }
    useRefusedPress.setState({ refused: null });
    usePlantTool.setState({ isHolding: false });
    void sendCommand(
        world,
        quickUse.commands.take,
        { item },
        { entity: character },
    );
}

/** Puts the quick item in hand away, where one is. */
export function putQuickItemAway(world: World) {
    const character = findHolder(world);
    if (!character || !readQuickItemInHand(character)) return;
    void sendCommand(
        world,
        quickUse.commands.putAway,
        {},
        { entity: character },
    );
}

/** What a tap of Q does: puts the item in hand away, or takes the selected
 *  one. */
export function tapQuickItem(world: World) {
    const character = findHolder(world);
    if (!character) return;
    if (readQuickItemInHand(character)) {
        putQuickItemAway(world);
        return;
    }
    takeQuickItem(world, readSelectedQuickItem(character));
}

/** Starts the use of the item in hand and answers whether it sent one. */
export function startQuickUse(world: World): boolean {
    const character = findHolder(world);
    const item = character && readQuickItemInHand(character);
    if (!item) return false;
    const refusal = findUseRefusal(world, character, item);
    if (refusal) {
        showRefusal(world, character, item, refusal);
        return false;
    }
    useRefusedPress.setState({ refused: null });
    void sendCommand(
        world,
        quickUse.commands.use,
        { item },
        { entity: character },
    ).then((result) => {
        if (result.status === CommandStatus.Refused)
            showRefusal(world, character, item, result.reason);
    });
    return true;
}

/** Lets the use go. */
export function stopQuickUse(world: World) {
    const character = findHolder(world);
    if (!character) return;
    void sendCommand(
        world,
        quickUse.commands.stopUse,
        {},
        { entity: character },
    );
}
