import { Vector3 } from "three";
import {
    addOrSetTrait,
    defineTrait,
    InteractedEvent,
    PathTrait,
    readEvents,
    readGameSeconds,
    readSecondsSince,
    removeTrait,
    setTrait,
    TransformTrait,
    turnTo,
    walkTo,
    type AuthoritativeStep,
    type Entity,
    type Trait,
    type World,
} from "@spawnite/engine/core";
import {
    FieldAct,
    fieldFrameSeconds,
    measureFieldAct,
    playAct,
} from "../kits/diorama-village";
import { isFarmCleared } from "./areas";
import { AxePulledTrait, AxeStumpTrait } from "./gladeGoals";
import { HoeStandTrait, HoeState, HoeTrait, isHoeTaken } from "./hoe";
import { isActing } from "./plot";

//  Zelda's chests and Stardew Valley's first tools hand the player a key
//  item with a held-up pose before it goes to the bag, so the pull reads
//  as a moment: a step in, a stoop that grips the handle and heaves it out
//  on the rise, then both arms up with the tool over the head. The glade's
//  axe in its stump and the farm's hoe in the soil by the home plot take
//  the same moment.

/** A tool the player pulls free to own it. */
export enum FarmTool {
    Axe = "axe",
    Hoe = "hoe",
}

/** Where a pull stands: the character stepping in to the tool, tugging at
 *  its handle, or holding it up. */
export enum ToolPullStage {
    Stepping = "stepping",
    Tugging = "tugging",
    Raising = "raising",
}

/** On the world while a tool is being pulled: which, who pulls, the stage,
 *  and the game second the stage began. Never saved, so a reload mid-pull
 *  finds the tool where it stood or pulled, as its own trait stood. */
export const ToolPullTrait = defineTrait(
    "toolPull",
    {
        tool: FarmTool.Axe,
        by: null as Entity | null,
        stage: ToolPullStage.Stepping,
        atSeconds: 0,
    },
    //  A character gone mid-pull nulls the field, and the pull drops.
    { entities: ["by"] },
);

const [gripReach, gripHold] = fieldFrameSeconds[FieldAct.Stoop];
const [cheerReach, cheerTop] = fieldFrameSeconds[FieldAct.Cheer];

/** The pull's beats in seconds: the most the step in waits on its walk,
 *  the tool coming free as the stoop's grip ends and its rise begins, the
 *  stoop's whole length, the held-up tool leaving for the character as
 *  the cheer's arms-up frame ends, and the cheer's whole length. */
export const toolPullSeconds = {
    stepWait: 0.5,
    free: gripReach + gripHold,
    tug: measureFieldAct(FieldAct.Stoop).seconds,
    release: cheerReach + cheerTop,
    raise: measureFieldAct(FieldAct.Cheer).seconds,
};

/** Metres past a tool's stand a character may stand and pull with no
 *  step. */
const standSlack = 0.2;

/** Whether the glade's axe stands in its stump on the map shown. */
export function isAxeInStump(world: World) {
    return (
        !!world.queryFirst(AxeStumpTrait) &&
        world.get(AxePulledTrait)?.isPulled === false
    );
}

/** Whether the farm's hoe stands in the soil by the home plot on the map
 *  shown. */
export const isHoeStanding = (world: World) =>
    !!world.queryFirst(HoeStandTrait) && !isHoeTaken(world);

/** What one tool's pull reads and writes. */
interface PulledToolRules {
    /** The trait on the entity a press pulls the tool from. */
    stand: Trait;
    /** Metres from the stand's middle the character stands to pull, so
     *  the stoop's hands meet the handle. */
    standMetres: number;
    /** Whether the tool stands to be pulled on the map shown. */
    isStanding: (world: World) => boolean;
    /** Whether a press pulls it now. */
    isOpen: (world: World) => boolean;
    /** Marks the tool the player's. */
    free: (step: AuthoritativeStep) => void;
}

const pulledTools: Record<FarmTool, PulledToolRules> = {
    //  The stump's 0.45 m and a body's half-width.
    [FarmTool.Axe]: {
        stand: AxeStumpTrait,
        standMetres: 0.85,
        isStanding: isAxeInStump,
        isOpen: isAxeInStump,
        free: (step) =>
            setTrait(step, step.world, AxePulledTrait, { isPulled: true }),
    },
    //  A body's half-width from a handle that stands alone in the soil.
    //  The hoe waits on the farm's fights, as its plots do.
    [FarmTool.Hoe]: {
        stand: HoeStandTrait,
        standMetres: 0.55,
        isStanding: isHoeStanding,
        isOpen: (world) => isHoeStanding(world) && isFarmCleared(world),
        free: (step) =>
            setTrait(step, step.world, HoeTrait, { state: HoeState.Taken }),
    },
};

/** Whether `tool` stands to be pulled on the map shown. */
export const isToolStanding = (world: World, tool: FarmTool) =>
    pulledTools[tool].isStanding(world);

/** The pull of `tool` under way, or undefined while none is. */
export function readToolPull(world: World, tool: FarmTool) {
    const pull = world.get(ToolPullTrait);
    return pull?.tool === tool ? pull : undefined;
}

/** Who pulls, and the stand they pressed. */
interface ToolPullStart {
    stand: Entity;
    by: Entity;
}

const standAt = new Vector3();

/** Starts `by`'s pull of `tool` at a press of `stand`: a step in where it
 *  stands further off than the stoop reaches. */
function startToolPull(
    step: AuthoritativeStep,
    tool: FarmTool,
    { stand, by }: ToolPullStart,
) {
    const at = stand.get(TransformTrait)?.position;
    const from = by.get(TransformTrait)?.position;
    if (!at || !from) return;
    const { standMetres } = pulledTools[tool];
    standAt.set(from.x - at.x, 0, from.z - at.z);
    const reach = standAt.length();
    if (reach > standMetres + standSlack) {
        standAt.multiplyScalar(standMetres / reach).add(at);
        standAt.y = at.y;
        //  ponytail: the room's walk on a player's character, and its
        //  stop in advanceToolPull, are not the predicted walk command, so
        //  in a room the page meets them as a correction, and the
        //  prediction check names this system. The engine's walkTo and
        //  stop from a room step, counted as a grant as teleport is, would
        //  lift it.
        //  A step the player did not ask for draws no click's marker.
        walkTo(step, standAt, by, { marked: false });
    }
    addOrSetTrait(step, step.world, ToolPullTrait, {
        tool,
        by,
        stage: ToolPullStage.Stepping,
        atSeconds: readGameSeconds(step.world),
    });
}

/** Moves the pull under way to `stage` from now. */
function setStage(step: AuthoritativeStep, stage: ToolPullStage) {
    setTrait(step, step.world, ToolPullTrait, {
        stage,
        atSeconds: readGameSeconds(step.world),
    });
}

/** Plays the pull under way on from its stage. */
function advanceToolPull(step: AuthoritativeStep) {
    const { world } = step;
    const pull = world.get(ToolPullTrait);
    if (!pull) return;
    const { tool, by, stage, atSeconds } = pull;
    const rules = pulledTools[tool];
    const at = world.queryFirst(rules.stand)?.get(TransformTrait)?.position;
    if (!by || !at) {
        removeTrait(step, world, ToolPullTrait);
        return;
    }
    const since = readSecondsSince(world, atSeconds);
    if (stage === ToolPullStage.Stepping) {
        const path = by.get(PathTrait);
        const isWalking = !!path && path.corners.length > 0;
        if (isWalking && since < toolPullSeconds.stepWait) return;
        if (isWalking) setTrait(step, by, PathTrait, { corners: [] });
        turnTo(step, by, at, { seconds: 0 });
        playAct(step, by, FieldAct.Stoop);
        setStage(step, ToolPullStage.Tugging);
        return;
    }
    if (stage === ToolPullStage.Tugging) {
        if (since >= toolPullSeconds.free && rules.isStanding(world))
            rules.free(step);
        if (since < toolPullSeconds.tug) return;
        playAct(step, by, FieldAct.Cheer);
        setStage(step, ToolPullStage.Raising);
        return;
    }
    if (since >= toolPullSeconds.raise) removeTrait(step, world, ToolPullTrait);
}

/** The tool whose stand `entity` is, or undefined for none. */
const findStandTool = (entity: Entity) =>
    Object.values(FarmTool).find((tool) => entity.has(pulledTools[tool].stand));

//  ponytail: a pull adds no tool to the bag: the farm's tools are no item
//  yet, and a tool item would lift it.
/** Starts a pull of a tool at a press of its stand, and plays the pull
 *  under way on: the step in, the tug, the tool free at the rise, and the
 *  tool held up. */
export function takeToolPulls(step: AuthoritativeStep) {
    const { world } = step;
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const tool = entity && findStandTool(entity);
        if (!entity || !tool || !record.by) continue;
        if (!pulledTools[tool].isOpen(world) || world.has(ToolPullTrait))
            continue;
        if (isActing(world, record.by)) continue;
        startToolPull(step, tool, { stand: entity, by: record.by });
    }
    advanceToolPull(step);
}
