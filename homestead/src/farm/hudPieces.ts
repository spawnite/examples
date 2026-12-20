import { useWorld, useWorldRead } from "@spawnite/engine";
import type { World } from "@spawnite/engine/core";
import { AxePulledTrait } from "./gladeGoals";
import { FarmMap, FarmMapTrait, mapShownHours } from "./maps";

/** The pieces of the farm's HUD a map can hold back until it needs them. */
export enum HudPiece {
    GoalPlate = "goal-plate",
    Coins = "coins",
    Book = "book",
    Wardrobe = "wardrobe",
    Minimap = "minimap",
    Clock = "clock",
    /** The player's own health over the character's head. */
    HealthBar = "health-bar",
}

//  HUD pieces are introduced as needed. The
//  player wakes to a clean screen. A piece comes back on the step that
//  first needs it by leaving this list.
//  The health bar first shows on the map whose enemies can hurt the
//  player: the farm, whose lane they hold.
/** The pieces each map holds back; a map not listed shows every piece. */
const hiddenOnMap: Partial<Record<FarmMap, readonly HudPiece[]>> = {
    [FarmMap.Glade]: Object.values(HudPiece),
    [FarmMap.Village]: [HudPiece.HealthBar],
    [FarmMap.Harbour]: [HudPiece.HealthBar],
    [FarmMap.Mine]: [HudPiece.HealthBar],
    [FarmMap.MineInside]: [HudPiece.HealthBar],
};

/** Whether `map` shows `piece`. */
export function isHudPieceShownOn(map: FarmMap, piece: HudPiece) {
    //  A map with an hour of its own hides the clock, which would read an
    //  hour its sky does not show.
    if (piece === HudPiece.Clock && mapShownHours[map] !== undefined)
        return false;
    return !hiddenOnMap[map]?.includes(piece);
}

//  The glade's first goal a player needs named is the oaks', so its
//  goal plate comes back as the axe is pulled.
/** Whether the map the player stands on shows `piece` now: the glade's
 *  goal plate once the axe is pulled. */
export function isHudPieceShown(world: World, piece: HudPiece) {
    const map = world.get(FarmMapTrait)?.map ?? FarmMap.Farm;
    if (map === FarmMap.Glade && piece === HudPiece.GoalPlate)
        return !!world.get(AxePulledTrait)?.isPulled;
    return isHudPieceShownOn(map, piece);
}

/** Whether the map the player stands on shows `piece`. */
export function useIsHudPieceShown(piece: HudPiece) {
    const world = useWorld();
    return useWorldRead(() => isHudPieceShown(world, piece));
}
