import { refused } from "@spawnite/assets/sounds";
import {
    RefusalNotice,
    showRefusalNotice,
    useCharacter,
    useEvent,
    useWorld,
    type RefusalNoticeProps,
} from "@spawnite/engine";
import { TeleportRefusal } from "@spawnite/engine/core";
import { useEffect, useState } from "react";
import {
    useOneShots,
    usePulse,
    BuildStageRefusedEvent,
} from "../kits/diorama-village";
import { HarbourOrderRefusedEvent } from "./harbourRoad";
import { refusedRideLine, useRefusedRide } from "./HorseRefusal";
import { PressRefusedEvent } from "./plot";
import { farmPromptClass } from "./prompt";
import { TownTripRefusedEvent } from "./signposts";

//  Hay Day shakes a button it cannot take and Stardew Valley's shop buzzes
//  a purchase short of gold. A press here short of a price shakes its
//  prompt where it was pressed, plays the refusal once and pulses the
//  coins in the corner, so the player sees what is missing and where it
//  is counted. The harbour merchant's order says how many more at its
//  own prompt.

/** Calls `onRefused` for each press of the page's own character turned
 *  away, at a sign, the seed bin, a workshop's site, a cache or a shelf,
 *  or a trip to the town, with whether the coins were short. */
function useOwnRefusals(onRefused: (isCoinsShort: boolean) => void) {
    const character = useCharacter();
    //  A press refused for no coins, such as a full bag at a cache or a
    //  shelf pressed with no fossil, plays the refusal but leaves the
    //  coins alone.
    useEvent(PressRefusedEvent, ({ record: { by, coins } }) => {
        if (by === character) onRefused(coins > 0);
    });
    useEvent(BuildStageRefusedEvent, ({ record: { by, coins } }) => {
        if (by === character) onRefused(coins > 0);
    });
    useEvent(HarbourOrderRefusedEvent, ({ record: { by } }) => {
        if (by === character) onRefused(false);
    });
    useEvent(TownTripRefusedEvent, ({ record: { by } }) => {
        if (by === character) onRefused(false);
    });
}

/** The refusal's sound for the page's own character's refused presses.
 *  A view. */
export function RefusalSound() {
    const [play, sounds] = useOneShots();
    useOwnRefusals(() => play(refused));
    return sounds;
}

/** Seconds the corner's coin count reads short after a refused press. */
const shortSeconds = 0.9;

/** A ref for the corner's coin count and whether it reads short now: it
 *  pulses, as a landing pulses the bag, and reads short a moment on each
 *  refused press short of coins. */
export function useCoinPulse() {
    const [refusals, setRefusals] = useState(0);
    const [isShort, setIsShort] = useState(false);
    const ref = usePulse(refusals);
    useOwnRefusals((isCoinsShort) => {
        if (!isCoinsShort) return;
        setRefusals((count) => count + 1);
        setIsShort(true);
    });
    useEffect(() => {
        if (!isShort) return;
        const timer = setTimeout(() => setIsShort(false), shortSeconds * 1000);
        return () => clearTimeout(timer);
    }, [isShort, refusals]);
    return { ref, isShort };
}

const outOfReach = "The town is out of reach. Try again soon.";

//  Roblox's own teleport prompt names a full server or a failed teleport;
//  here the farm says it in its own words, one line for each reason.
/** What the screen says when the platform refuses a trip to the town. */
const townRefusalLines: Record<TeleportRefusal, string> = {
    [TeleportRefusal.Full]: "The town is full. Try again soon.",
    [TeleportRefusal.SaveFailed]: "Your farm didn't save. Try again.",
    [TeleportRefusal.Flooded]: "Too many trips. Wait a moment.",
    [TeleportRefusal.NotAllowed]: "You can't visit this town.",
    [TeleportRefusal.AlreadyMoving]: "You're already on your way.",
    [TeleportRefusal.NoPlace]: outOfReach,
    [TeleportRefusal.Closing]: outOfReach,
    [TeleportRefusal.NotInRoom]: outOfReach,
    [TeleportRefusal.ReservationEnded]: outOfReach,
    [TeleportRefusal.NotReserved]: outOfReach,
    [TeleportRefusal.LeaderNotSent]: outOfReach,
    [TeleportRefusal.Unavailable]: outOfReach,
};

/** How long a town refusal's line shows, for the lines the engine's
 *  2.5 s would cut short: a failed save asks the player to act, so its
 *  line stays until it can be read whole. */
const townRefusalSeconds: Partial<Record<TeleportRefusal, number>> = {
    [TeleportRefusal.SaveFailed]: 6,
};

//  Stardew Valley's farmer leaves the horse at a building's door, and the
//  game says nothing; here the horse is called by a button and the town
//  by a card, so a press that brings nothing says why.
/** Shows the engine's refusal notice for a ride inside the mine and for
 *  a refused trip to the town. A view. */
export function RefusalNotices() {
    const world = useWorld();
    const character = useCharacter();
    useRefusedRide(() => showRefusalNotice(world, refusedRideLine));
    useEvent(TownTripRefusedEvent, ({ record: { by, reason } }) => {
        if (by === character)
            showRefusalNotice(world, townRefusalLines[reason], {
                reason,
                seconds: townRefusalSeconds[reason],
            });
    });
    return null;
}

/** The engine's refusal notice in the farm's prompt plate, for `<Game
 *  refusalNotice>`. */
export function FarmRefusalNotice(props: RefusalNoticeProps) {
    return <RefusalNotice {...props} className={farmPromptClass} />;
}
