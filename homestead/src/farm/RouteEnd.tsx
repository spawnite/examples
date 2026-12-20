import {
    Button,
    ButtonVariant,
    Slot,
    Stack,
    takeInput,
    Text,
    useWorldRead,
    Window,
} from "@spawnite/engine";
import type { World } from "@spawnite/engine/core";
import { useEffect, useRef, useState } from "react";
import {
    closeChapterEnd,
    forgetChapterEnds,
    showChapterEnd,
    useChapterEnd,
} from "./bookStore";
import { CartTrait } from "./cart";
import { GuideTrait, isCelebrating } from "./guide";
import { isBakeryStaffed } from "./harbourRoad";
import { FarmMap, FarmMapTrait } from "./maps";
import { isMineEarned } from "./mineRoad";
import { farmPanelClass } from "./prompt";
import { isChapterBegun, routeMaps } from "./route";
import { RouteCards, routeMapNames } from "./RouteCards";
import { isVillageEarned } from "./travel";
import { moreBelowClass, useMoreBelow } from "./useMoreBelow";

/** A chapter end's title and line: the map it finished, and the map
 *  its road opened, or the route's end after the last. */
function readChapterEndWords(map: FarmMap) {
    const next = routeMaps[routeMaps.indexOf(map) + 1];
    return {
        title: `${routeMapNames[map]} complete`,
        line: next
            ? `Next: the ${routeMapNames[next].toLowerCase()}. The road is open.`
            : "Every map you opened is in its villagers' hands.",
    };
}

/** Whether the hands a chapter's end names still run its map, where a
 *  hire earned the road: a job ended in the cheer's lead leaves the map
 *  not running, so no card says it runs itself. */
const isChapterRunning: Partial<Record<FarmMap, (world: World) => boolean>> = {
    [FarmMap.Farm]: isVillageEarned,
    [FarmMap.Village]: (world) =>
        isBakeryStaffed(world) && !!world.get(CartTrait)?.isHired,
    [FarmMap.Harbour]: isMineEarned,
};

/** The cheer a road's opening plays now: the map whose chapter it ends,
 *  the one before the road's, and the game seconds it began at; or null
 *  while none plays, or while the map it ends no longer runs. */
function readChapterCheer(world: World) {
    const guide = world.get(GuideTrait);
    const to = guide?.cheerTo ?? null;
    const at = guide?.cheerStartsAtSeconds ?? null;
    if (!to || at === null || !isCelebrating(world)) return null;
    const maps = Object.values(FarmMap);
    const ended = maps[maps.indexOf(to) - 1];
    if (!ended || isChapterRunning[ended]?.(world) === false) return null;
    return { ended, at };
}

//  Satisfactory shows the Space Elevator's next phase as one ends, and
//  Stardew Valley's bundle room its plaque: the route shows over the map
//  as a chapter ends, the map handed over and the one next, until the
//  player goes back to the farm or on down a road.
/** The route over the map as a chapter ends, its map running and the
 *  next lit, until "Continue" closes it or the player leaves the map.
 *  The farm's step runs on behind it. */
export function RouteEnd() {
    const map = useChapterEnd((state) => state.map);
    const [cards, setCards] = useState<HTMLDivElement | null>(null);
    const isMoreBelow = useMoreBelow(cards);
    //  Each map's HUD watches the cheer, and the notice outlives the HUD, so
    //  a scene that mounts mid-cheer shows it no second time.
    const cheer = useWorldRead(readChapterCheer);
    useEffect(() => {
        if (cheer) showChapterEnd(cheer.ended, cheer.at);
    }, [cheer]);
    //  A new farm, however it was asked for, takes the guide back before
    //  the chapter, so a notice from the farm before goes with it.
    const isStale = useWorldRead(
        (world) => map !== null && !isChapterBegun(world, map),
    );
    useEffect(() => {
        if (isStale) forgetChapterEnds();
    }, [isStale]);
    //  The farm stands under it, as under the book, so the farmer walks
    //  nowhere until the player continues.
    useEffect(() => (map ? takeInput() : undefined), [map]);
    //  A road moves the map the player stands on before the page switches
    //  scenes, so the notice closes as the player leaves, as the book does.
    const standing = useWorldRead((world) => world.get(FarmMapTrait)?.map);
    const stoodOnRef = useRef(standing);
    useEffect(() => {
        if (stoodOnRef.current !== standing) closeChapterEnd();
        stoodOnRef.current = standing;
    }, [standing]);
    const words = map && readChapterEndWords(map);
    return (
        <Window
            id="route-end"
            title={words ? words.title : ""}
            open={map !== null}
            onClose={closeChapterEnd}
            slot={Slot.Center}
            //  The farm's solid wooden plate, as the book's, so no world shows
            //  through its rows. The menus' pane paints its colour as a
            //  background picture, which would cover the wood, so the plate
            //  turns it off. As tall as the room the window is given on a
            //  phone, as the book is, so the HUD's row never shows at its top
            //  edge and the insets and the corner's rows stay clear.
            className={`${farmPanelClass} w-[44rem] gap-3 px-4 py-3 [background-image:none] max-sm:h-[var(--window-max-height)]`}
        >
            {words && (
                <Text className="text-inherit opacity-80">{words.line}</Text>
            )}
            {/*  The cards scroll on a short screen, and "Continue"
                 stays in sight under them. */}
            <Stack
                ref={setCards}
                align="stretch"
                gap="none"
                className={`min-h-0 w-full flex-1 overflow-y-auto ${isMoreBelow ? moreBelowClass : ""}`}
            >
                <RouteCards isEnd ended={map ?? undefined} />
            </Stack>
            <Button
                variant={ButtonVariant.Plain}
                onPress={closeChapterEnd}
                className="min-h-[44px] shrink-0 self-start rounded-md bg-[#ffe08a] px-4 font-bold text-[#2a1a10]"
            >
                Continue
            </Button>
        </Window>
    );
}
