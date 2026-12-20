import {
    isPlayingAlone,
    readRequestedScene,
    useScenes,
    useTrait,
    useWorld,
    Views,
    type World,
} from "@spawnite/engine";
import { useEffect } from "react";
import { FarmMap, FarmMapTrait } from "../farm/maps";
import { Farm } from "./Farm";
import { Town } from "./Town";

//  A room, a bundle and `spawnite simulate` load this file alone, so it
//  exports the game's plugins, its products, which a room equips the
//  outfit from, and the bench's bot.
export { game } from "../game";
export { products } from "../products";
export { bot } from "../town/bot";

//  The page and the room mount this one root, as package.json names it, so
//  the page's scene paths match the room's and each Entity binds to the one
//  the room streams.
/** Whether the start scene draws the town, in its room, rather than the
 *  farm, alone: what the scene mounts and the page preloads read. */
export const opensTown = (world: World) => !isPlayingAlone(world);

//  ponytail: read from the address here, since the engine keeps its
//  own reader of a profiled page to itself; an export of it lifts this.
/** Whether the perf check opened this page on the farm: `?profile` with
 *  `?scene=farm`. A profiled page saves nothing, so the farm it opens
 *  never becomes a save that skipped the glade. */
const isFarmProfiled = () =>
    readRequestedScene() === FarmMap.Farm &&
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).has("profile");

/** Whether `world` is a new farm's, whose player has stood on no map and
 *  come by no road: one that opens on the glade, unless the perf check
 *  asks for the farm. What the scene mounts and the page preloads read. */
export const isNewFarm = (world: World) => {
    const at = world.get(FarmMapTrait);
    return (
        !!at && at.visited.length === 0 && at.from === null && !isFarmProfiled()
    );
};

//  ponytail: the start scene stays the farm's, which the room's root
//  shares with the town, so a new farm switches to the glade from here;
//  a start scene a game picks per player would take this out.
/** Switches a new farm's page to the glade, where its player wakes. */
function GladeStart() {
    const { go } = useScenes();
    useEffect(() => {
        go(FarmMap.Glade);
    }, [go]);
    return null;
}

/** The game's start scene: the farm alone, or the glade for a new farm,
 *  and the town in its room. */
export function FarmOrTown() {
    const world = useWorld();
    //  Read for its changes: a new farm's start switches as it lands.
    useTrait(world, FarmMapTrait);
    if (opensTown(world)) return <Town />;
    if (isNewFarm(world))
        return (
            <Views>
                <GladeStart />
            </Views>
        );
    return <Farm />;
}
