import { useEffect, useRef, type RefObject } from "react";
import {
    courseFinish,
    invite,
    purchase,
    upgrade,
} from "@spawnite/assets/sounds";
import {
    usePlayer,
    playSound,
    preloadSound,
    useQueryFirst,
    useTrait,
} from "@spawnite/engine";
import { IslandUpgrade } from "../juice/recipes";
import { IslandAction, IslandLogTrait } from "../records/islandRecord";

preloadSound([invite, courseFinish, purchase, upgrade], {
    afterLoadingScreen: true,
});

// PressUpgradeMoment and LandForSale already chime for press and site
// purchases. Only the recipes have no view of their own.
const recipes = new Set<string>([
    IslandUpgrade.CitrusTwist,
    IslandUpgrade.SunrisePunch,
    IslandUpgrade.MangoTango,
]);

interface PurchaseSoundsProps {
    isPastOpening: RefObject<boolean>;
}

/** The crew hears a purchase when it lands, even if a crewmate paid. */
export function PurchaseSounds({ isPastOpening }: PurchaseSoundsProps) {
    // The island can load its record well after the scene mounts.
    // Take the joining player's copy of the log as the starting point.
    const player = usePlayer();
    return player === undefined ? null : (
        <CrewPurchases isPastOpening={isPastOpening} />
    );
}

function CrewPurchases({ isPastOpening }: PurchaseSoundsProps) {
    const log = useQueryFirst(IslandLogTrait);
    const entries = useTrait(log, IslandLogTrait)?.entries;
    const newest = entries?.at(-1)?.id ?? -1;
    const seen = useRef(newest);
    useEffect(() => {
        const previous = seen.current;
        seen.current = newest;
        if (!isPastOpening.current || !entries || newest <= previous) return;
        for (const { id, action, thing } of entries) {
            if (id <= previous) continue;
            if (action === IslandAction.Hired)
                playSound(invite, { volume: 0.9, pitch: 1.12 });
            else if (action === IslandAction.Leveled)
                playSound(courseFinish, { volume: 3.8 });
            else if (
                action === IslandAction.Trained ||
                action === IslandAction.Placed ||
                (action === IslandAction.Bought && recipes.has(thing))
            )
                playSound(purchase, { volume: 0.44 });
        }
    }, [entries, newest, isPastOpening]);
    return null;
}
