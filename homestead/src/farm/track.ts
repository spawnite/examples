import {
    readGameSeconds,
    setTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { readBarnWaitWords } from "./barn";
import { findPipSpan, type GoalWords } from "./goalPlate";
import {
    findGuideWaypoint,
    findPlayersCharacter,
    isStepHoldingMarker,
    isTrackLeading,
    TrackedGoodTrait,
    TrackedStepTrait,
    trackedStepDoneSeconds,
    type GuideStep,
} from "./guide";
import { coinsNeed } from "./guide/buildCosts";
import { houseRules, VillageHouse } from "./houses";
import { FarmItem, itemNames } from "./items";
import { JobCrateTrait } from "./jobs";
import { PlotTrait } from "./plot";
import { isRouteStepDone } from "./route";
import { WorkshopTrait } from "../kits/diorama-village";

/** What a press on a track icon asks: the good, and how many the bag
 *  must hold before the guide's own goal comes back, such as a site's
 *  whole count of stone. */
export interface TrackOptions {
    item: FarmItem;
    until: number;
}

/** No pressed Route step. */
const noStep = { from: null, end: null, doneAtSeconds: null };

/** Tracks `item` for `character`, or clears it where it is the good
 *  tracked already. It holds until the bag has `until`, and at least one
 *  more than it holds now, so a track from a bag row ends at the next
 *  one gathered. A good tracked takes the place of a pressed Route step:
 *  one ask leads at a time, the latest. */
export function trackGood(
    step: AuthoritativeStep,
    character: Entity,
    { item, until }: TrackOptions,
) {
    const tracked = step.world.get(TrackedGoodTrait);
    if (tracked?.item === item) {
        setTrait(step, step.world, TrackedGoodTrait, { item: null, until: 0 });
        return;
    }
    const held = countItem(character, item);
    setTrait(step, step.world, TrackedGoodTrait, {
        item,
        until: Math.max(until, held + 1),
    });
    setTrait(step, step.world, TrackedStepTrait, noStep);
}

/** Clears the track once the player's bag holds enough of its good. */
export function endHeldTrack(step: AuthoritativeStep) {
    const tracked = step.world.get(TrackedGoodTrait);
    if (!tracked?.item) return;
    const character = findPlayersCharacter(step.world);
    if (!character || countItem(character, tracked.item) < tracked.until)
        return;
    setTrait(step, step.world, TrackedGoodTrait, { item: null, until: 0 });
}

/** Why a press on a Route step is refused: no Route step ends at it, or
 *  each of its steps is done. */
export type TrackStepRefusal = "no-step" | "step-done";

/** Leads the guide to the Route step that ends at `end`, in place of the
 *  chain's goal and of a tracked good, or stops where it leads already.
 *  Returns the refusal where nothing is led. */
export function trackStep(
    step: AuthoritativeStep,
    end: GuideStep,
): TrackStepRefusal | undefined {
    const tracked = step.world.get(TrackedStepTrait);
    if (tracked?.end === end && tracked.doneAtSeconds === null) {
        setTrait(step, step.world, TrackedStepTrait, noStep);
        return undefined;
    }
    const span = findPipSpan(end);
    if (!span) return "no-step";
    if (isRouteStepDone(step.world, end)) return "step-done";
    setTrait(step, step.world, TrackedStepTrait, {
        ...span,
        doneAtSeconds: null,
    });
    setTrait(step, step.world, TrackedGoodTrait, { item: null, until: 0 });
    return undefined;
}

/** Marks the pressed Route step done once the book marks it done, and
 *  clears it once the plate has marked it done its seconds. */
export function endDoneStepTrack(step: AuthoritativeStep) {
    const tracked = step.world.get(TrackedStepTrait);
    if (!tracked?.from || !tracked.end) return;
    if (tracked.doneAtSeconds !== null) {
        const shown = readGameSeconds(step) - tracked.doneAtSeconds;
        if (shown >= trackedStepDoneSeconds)
            setTrait(step, step.world, TrackedStepTrait, noStep);
        return;
    }
    if (!isRouteStepDone(step.world, tracked.end)) return;
    setTrait(step, step.world, TrackedStepTrait, {
        doneAtSeconds: readGameSeconds(step),
    });
}

//  No marker stands anywhere then, so the plate keeps a track from going
//  silent: when the good comes, and that it is tracked.
/** The plate's words while the tracked good's every source gives only
 *  later, such as "Milk at dawn" at a fed barn, "Wheat grows" where an
 *  unfed barn's feed grows, or "Apples grow back" at a bare orchard, or
 *  null while one gives now or nothing is tracked. */
export function readTrackWaitWords(world: World): GoalWords | null {
    const waypoint = findGuideWaypoint(world);
    const item = world.get(TrackedGoodTrait)?.item;
    if (!waypoint?.isWaiting || !item) return null;
    const { one } = itemNames[item];
    //  The lead may wait on another good than the one tracked, such as
    //  the wheat an unfed barn's milk waits on.
    const { need } = waypoint;
    const waited = need && need !== coinsNeed ? need : item;
    return {
        title: readWaitTitle(world, waypoint.entity, waited),
        gain: `${one} tracked`,
    };
}

/** The plate's second line while the goal's own lead waits on time,
 *  such as "Flour is being made" at a grinding mill, or null while it
 *  leads or a tracked good holds the plate. */
export function readGoalWaitWords(world: World): string | null {
    if (world.get(TrackedGoodTrait)?.item) return null;
    const waypoint = findGuideWaypoint(world);
    if (!waypoint?.isWaiting) return null;
    const { need } = waypoint;
    return need && need !== coinsNeed
        ? readWaitTitle(world, waypoint.entity, need)
        : "Under way";
}

/** What `source` of `item` waits on, in a few words: the barn's dawn, a
 *  crate or a workshop's batch, a crop growing, or a tree, a patch or a
 *  node growing back, or that no map gives it now where the guide waits
 *  at the player. */
function readWaitTitle(world: World, source: Entity, item: FarmItem) {
    if (item === FarmItem.Egg || item === FarmItem.Milk)
        return readBarnWaitWords(item);
    const { one, many } = itemNames[item];
    const isOne = many === one;
    //  The guide waits at the player where no map gives the good.
    if (source === findPlayersCharacter(world))
        return `No ${many.toLowerCase()} to get now`;
    //  Elsie bakes from the larder in the order she chooses, so her
    //  crate's wait names who bakes it, not a batch under way.
    if (source.has(JobCrateTrait))
        return `${houseRules[VillageHouse.Baker].villager} bakes ${many.toLowerCase()}`;
    if (source.has(WorkshopTrait))
        return `${many} ${isOne ? "is" : "are"} being made`;
    if (source.has(PlotTrait)) return `${many} ${isOne ? "grows" : "grow"}`;
    return `${many} ${isOne ? "grows" : "grow"} back`;
}

/** Whether the player's own ask holds the plate from a lesson: a pressed
 *  Route step, through its done beat, or a tracked good that waits. */
export const isAskOnPlate = (world: World) =>
    !!world.get(TrackedStepTrait)?.end || readTrackWaitWords(world) !== null;

/** Whether the player's own ask holds the marker from a lesson: a tracked
 *  good that leads, or a pressed Route step, through its done beat. */
export const isAskMarking = (world: World) =>
    isTrackLeading(world) || isStepHoldingMarker(world);
