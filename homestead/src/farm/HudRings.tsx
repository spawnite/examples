import {
    readGameSeconds,
    useMenu,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import type { World } from "@spawnite/engine/core";
import { useEffect, useRef } from "react";
import { isEnemyFallen } from "../combat/enemyGroups";
import { dashSlotClass } from "../combat/views/SkillBar";
import { farmAreas, FarmArea } from "./areas";
import { useIsBagOpen } from "./BagPanel";
import { useBook } from "./bookStore";
import { isDodgeOn } from "./dodgeLesson";
import { findDueFightLesson, lessonCardLeaveSeconds } from "./FightLessonCoach";
import { HudHighlight } from "./HudHighlight";
import { HudPiece, useIsHudPieceShown } from "./hudPieces";
import { FarmMap, FarmMapTrait } from "./maps";
import { chainPlateRef, isOakGoalRung } from "./oakGoalRing";
import { GuideMoment, isMomentDone } from "./moments";
import { minimapPlateRef } from "./prompt";
import { useWorldMapOpen } from "./worldMap/hud/worldMapOpen";

/** The farm's enemies that fall before the minimap is ringed: the first
 *  fights keep the player's eye on the dash and on what stands in front
 *  of them, and the map then shows where the rest stand. */
export const minimapLessonFalls = 2;

/** Game seconds the minimap's ring stands once it shows, unless a press
 *  opens the map first. */
export const minimapHighlightSeconds = 6;

/** The HUD's rings, one at a time. */
export enum HudRing {
    Minimap = "minimap",
    Dash = "dash",
    GoalPlate = "goal-plate",
}

/** What `pickHudRing` weighs. */
export interface HudRingOptions {
    /** A fight lesson's card stands, or still leaves. */
    isCardUp: boolean;
    isMinimapDue: boolean;
    isDashDue: boolean;
    /** The glade's goal plate asks for the oaks after the axe. */
    isGoalPlateDue: boolean;
}

/** The one ring the HUD shows: none while a lesson's card stands, since
 *  the card rings its own button, then the minimap's, whose seconds are
 *  short, then the dash's, which waits for the first dash, then the
 *  glade's goal plate, which waits for the first swing at an oak. */
export function pickHudRing({
    isCardUp,
    isMinimapDue,
    isDashDue,
    isGoalPlateDue,
}: HudRingOptions): HudRing | null {
    if (isCardUp) return null;
    if (isMinimapDue) return HudRing.Minimap;
    if (isDashDue) return HudRing.Dash;
    if (isGoalPlateDue) return HudRing.GoalPlate;
    return null;
}

/** The minimap's plate, found again each frame. */
const findMinimap = () => minimapPlateRef.current;

/** The chain's goal plate, found again each frame. */
const findGoalPlate = () => chainPlateRef.current;

/** The dash's button on the bar, found again each frame. */
const findDashSlot = () => document.querySelector(`.${dashSlotClass}`);

const areas = Object.values(FarmArea);

/** How many of the farm's enemies have fallen on `world`, now or in a
 *  save. */
export function countFarmFalls(world: World) {
    let falls = 0;
    for (const area of areas)
        for (const { id } of farmAreas[area].enemies)
            if (isEnemyFallen(world, area, id)) falls += 1;
    return falls;
}

/** Whether the dash's button wants its ring on `world`: the dash can be
 *  pressed there and the player has never dashed, which the dodge's
 *  lesson keeps once a farm. */
const isDashDue = (world: World) =>
    isDodgeOn(world) && !isMomentDone(world, GuideMoment.Dodge);

/** What the rings remember between reads, in game seconds, so a paused
 *  menu holds them with the world. */
interface RingMemory {
    /** The falls last read on the farm, or null off it, where the next
     *  read on the farm is the baseline a load starts from. */
    falls: number | null;
    /** The fall count crossed the mark, and the ring waits for a card. */
    isMinimapWaiting: boolean;
    /** When the minimap's ring started to show. */
    minimapAt: number | null;
    /** When a lesson's card last stood. */
    cardAt: number | null;
}

//  ponytail: kept in memory, not the save, so a reload while the
//  minimap's ring waits or stands drops it. A guide moment would keep it,
//  and needs a new value in the saved lessons.
/** The ring round the dash's button from the bar's first showing until
 *  the player's first dash, and the ring round the minimap as the farm's
 *  `minimapLessonFalls`th enemy falls, once a farm, where the enemies'
 *  red marks show the way on. `pickHudRing` shows one at a time, after a
 *  lesson's card has left. The minimap's stands `minimapHighlightSeconds`
 *  from its showing, or until a press opens the map. A count already past
 *  the mark as the farm loads rings nothing. Both hide while a panel is
 *  open. */
export function HudRings() {
    const world = useWorld();
    const isBagOpen = useIsBagOpen();
    const isBookOpen = useBook((state) => state.isOpen);
    const isMenuOpen = useMenu((state) => state.open);
    const isPanelOpen = isBagOpen || isBookOpen || isMenuOpen;
    const isMinimapShown = useIsHudPieceShown(HudPiece.Minimap);
    const isMapOpen = useWorldMapOpen((state) => state.isOpen);
    const memoryRef = useRef<RingMemory>({
        falls: null,
        isMinimapWaiting: false,
        minimapAt: null,
        cardAt: null,
    });
    const ring = useWorldRead(() => {
        const memory = memoryRef.current;
        const now = readGameSeconds(world);
        if (world.get(FarmMapTrait)?.map === FarmMap.Farm) {
            const falls = countFarmFalls(world);
            //  A crossing, not a count: one swing can fell two at once.
            if (
                memory.falls !== null &&
                memory.falls < minimapLessonFalls &&
                falls >= minimapLessonFalls
            )
                memory.isMinimapWaiting = true;
            memory.falls = falls;
        } else memory.falls = null;
        if (findDueFightLesson(world) !== null) memory.cardAt = now;
        const isCardUp =
            memory.cardAt !== null &&
            now - memory.cardAt < lessonCardLeaveSeconds;
        if (memory.isMinimapWaiting && !isCardUp) {
            memory.isMinimapWaiting = false;
            memory.minimapAt = now;
        }
        return pickHudRing({
            isCardUp,
            isMinimapDue:
                memory.minimapAt !== null &&
                now - memory.minimapAt < minimapHighlightSeconds,
            isDashDue: isDashDue(world),
            isGoalPlateDue: isOakGoalRung(world),
        });
    });
    useEffect(() => {
        if (!isMapOpen) return;
        memoryRef.current.isMinimapWaiting = false;
        memoryRef.current.minimapAt = null;
    }, [isMapOpen]);
    const isRingShown = (shown: HudRing) => ring === shown && !isPanelOpen;
    return (
        <>
            <HudHighlight
                findTarget={findMinimap}
                isShown={
                    isRingShown(HudRing.Minimap) && isMinimapShown && !isMapOpen
                }
            />
            <HudHighlight
                findTarget={findDashSlot}
                isShown={isRingShown(HudRing.Dash)}
            />
            <HudHighlight
                findTarget={findGoalPlate}
                isShown={isRingShown(HudRing.GoalPlate)}
            />
        </>
    );
}
