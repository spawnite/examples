import {
    readGameSeconds,
    readSecondsUntil,
    addTrait,
    createQuery,
    defineEvent,
    defineTrait,
    emitEvent,
    DownedTrait,
    isAuthoritative,
    isWithinInteractReach,
    measureLength,
    readEach,
    readGameSecondsAfter,
    readSecondsSince,
    readTickIndex,
    readTickRate,
    readWorldTick,
    Reach,
    setTrait,
    TransformTrait,
    tickRates,
    type AuthoritativeStep,
    type Entity,
    type PredictedEntity,
    type PredictedStep,
    type SystemStep,
    type Tick,
    type TickRate,
    type TraitRecord,
    type World,
    WhenAbsent,
    UpperBodyClipTrait,
} from "@spawnite/engine/core";
import { isStruckStone } from "./bite";
import { playStroke, stopStroke } from "../woodsman/strokeLegs";
import { isToolCarried, readToolInHand } from "../woodsman/toolCarry";
import { addItem, countItem } from "@spawnite/engine/inventory";
import {
    continueAsLastStroke,
    readNextStroke,
    stopDownedStrokes,
} from "../woodsman/axeCarry";
import { dropStrokeChunk, readHarvest, scheduleChunks } from "./chunks";
import {
    findNodeEntity,
    GatherNodeTrait,
    isListedFelledTree,
    writeNodeState,
} from "./nodes";
import {
    findKeptPageScatter,
    findSite,
    isSiteAimable,
    readRuleScatter,
    readWorldScatter,
} from "./scatter";
import { isClearedOn } from "./clearing";
import { isStrikeInReach } from "./strike";
import {
    chopSeconds,
    strokeFadeSeconds,
    isStrokeClip,
    NodeKind,
    nodeGathers,
    nodeHealth,
    readHitDamage,
    readHitsLeft,
    readStrokePay,
    Tool,
    toolTiers,
    type ToolTier,
    type NodeGather,
} from "./resources";
import { readStrokeRoll } from "./yieldDraws";

//  A gather, one swing at a time, as Rust and Valheim gather: a press of a
//  node's prompt or a click on it through the crosshair swings once, and
//  the room lands the swing's hit at the clip's strike mark while the
//  player stands within the node's reach. A press while a swing is under
//  way is dropped, so nothing repeats on its own and nothing is held. Each
//  hit puts its share of the node's yield in the bag, as Rust pays every
//  hit, and the last fells a tree or breaks a rock and gives the rest;
//  what the bag has no room for lies on the ground as chunks.

/** Metres past a stone's reach by the bearing struck the room allows its
 *  copy of a walking body, a move or two behind the player's page: the
 *  slack the engine's Interact allows every press. The page sends no
 *  stroke past the reach itself. */
const strokeSlack = 1;

/** Whether `presser` stands within a stroke's reach of `node`: the
 *  Interact's reach the room judges every press by, and for a struck
 *  stone, its face along the bearing struck, so the point meets the stone
 *  from wherever the room takes a stroke (`isStrikeInReach`). */
function isWithinStrokeReach(
    step: Pick<AuthoritativeStep | PredictedStep, "world" | "authoritative">,
    node: Entity,
    presser: Entity,
) {
    const { world } = step;
    if (!isWithinInteractReach(world, node, presser)) return false;
    const record = node.get(GatherNodeTrait);
    if (!record || !isStruckStone(record.kind)) return true;
    //  The room reads its own sites, and the page's guess the scatter its
    //  gathering keeps, since the sites' trait is the room's alone.
    const scatter = step.authoritative
        ? readWorldScatter(world)
        : findKeptPageScatter(world);
    const site = scatter && findSite(scatter, record.siteId);
    const feet = presser.get(TransformTrait)?.position;
    if (!site || !feet) return true;
    return isStrikeInReach(site, record.health, feet, strokeSlack);
}

/** Why a swing did not start, or landed nothing. */
export enum GatherRefusal {
    /** A young tree, a sapling or a low snapped stub is too small to
     *  fell: the swinger's own page says so at its free stroke's strike,
     *  since the room takes the swing as one at the air. */
    SmallGrowth = "small-growth",
    /** His hand holds no tool: the click swings nothing. */
    NoTool = "no-tool",
    /** His hand holds the other tool: the swing plays and gathers
     *  nothing, as the pick at a tree. */
    WrongTool = "wrong-tool",
    /** The node is spent until a dawn. */
    Spent = "spent",
    /** The bag has no room for a coal's ember. */
    BagFull = "bag-full",
    /** The bag had no room for all a stroke paid: the rest lies on the
     *  ground by the node. */
    Dropped = "dropped",
    /** The player's body stands past the node's reach. */
    OutOfReach = "out-of-reach",
    /** What was clicked is no gathering node. */
    NotANode = "not-a-node",
    /** A swing is under way: the press is dropped. */
    Swinging = "swinging",
}

/** The refusals the player's readout shows a line for; the rest, such as
 *  a press dropped mid-swing, show nothing. */
export const shownRefusals = [
    GatherRefusal.SmallGrowth,
    GatherRefusal.OutOfReach,
    GatherRefusal.NoTool,
    GatherRefusal.WrongTool,
    GatherRefusal.Spent,
    GatherRefusal.BagFull,
    GatherRefusal.Dropped,
] as const;

/** On a character: the node its swing is at, the swing's timing, and the
 *  last refusal with its game seconds, for the player's own page to show. */
export const GatherTrait = defineTrait(
    "gather",
    {
        node: null as Entity | null,
        /** The swing's identity: the game seconds it started at, -1 while idle. */
        swingStartAtSeconds: -1,
        /** Game seconds its hit lands at; null once landed or idle. */
        strikeAtSeconds: null as number | null,
        /** Game seconds its swing ends at; null while idle. */
        swingEndAtSeconds: null as number | null,
        // eslint-disable-next-line typescript/no-unnecessary-type-assertion -- the cast widens what the trait infers
        refusal: "" as GatherRefusal | "",
        refusedAtSeconds: null as number | null,
    },
    { reach: Reach.Owner, entities: ["node"] },
);

/** On a character: the site of the node his latest stroke bites, empty
 *  for a stroke at nothing, the game seconds its swing started at, which
 *  pairs it with the stroke's play, and the press's number on the
 *  presser's page, which tells a late acceptance of one press from the
 *  next press. The chop's warp turns his drawn body toward it, as Unreal's
 *  motion warping turns a strike to its warp target. Predicted, so his own
 *  page names the node from the press, and streamed to every page, so
 *  each turns him to the node he struck. */
export const StrokeTargetTrait = defineTrait(
    "strokeTarget",
    { siteId: "", swingStartAtSeconds: -1, pressId: -1 },
    { predicted: true, reach: Reach.Everyone },
);

/** A stroke's target as its press names it: the node it swings at, null
 *  for the air, and the press's number on the presser's page. */
export interface StrokeTargetOptions {
    stroke: { kind: NodeKind; siteId: string } | null;
    pressId: number;
}

/** Names the node `presser`'s stroke that starts this step bites: the
 *  site `siteId` of `kind` where the tool in his hand strikes it, and
 *  nothing for a swing at the air or with the other tool. His own page
 *  predicts it on the press, and the room writes it from the same press
 *  on the tick that accepts the swing. Each reads the site the press
 *  asks for and whether the tool in hand strikes it, so the two agree
 *  wherever they agree on the tool in his hand. */
export function setStrokeTarget(
    step: PredictedStep,
    presser: PredictedEntity,
    { stroke, pressId }: StrokeTargetOptions,
) {
    const gather = stroke ? nodeGathers[stroke.kind] : null;
    const isStruck =
        gather !== null && readToolInHand(presser)?.tool === gather.tool;
    const target = {
        siteId: isStruck && stroke ? stroke.siteId : "",
        //  The tick the stroke's play stands on, its first frame's, as
        //  `playClip` stamps it, so the two match to the stream's rounding.
        swingStartAtSeconds: readGameSecondsAfter(step, step.deltaSeconds),
        pressId,
    };
    setTrait(step, presser, StrokeTargetTrait, target);
}

/** On a node, as each hit lands: the character who struck it, the hits
 *  it has left, 0 for the one that fells it, and the way it falls on the
 *  ground, a unit vector away from him. A page shakes the tree, throws its
 *  chips and plays the knock as it hears one; the striker names whose
 *  swing it was, as `DamagedEvent` names its source, so the striker's own
 *  page knows the hit it answered at his strike mark. A page that does not
 *  hold him reads null. */
export const NodeHitEvent = defineEvent(
    "nodeHit",
    () => ({
        by: null as Entity | null,
        /** The swing's starting game seconds, matching its early visual response. */
        swingStartAtSeconds: -1,
        health: 0,
        fallX: 0,
        fallZ: 1,
    }),
    { entities: { by: WhenAbsent.Null } },
);

/** Where an accepted take came from, so each page answers it in its own
 *  voice. */
export enum TakeSource {
    /** An ember coal on the ground, taken with E. */
    Coal = "coal",
    /** A stroke's share of a swing node, the axe's or the pick's. */
    Stroke = "stroke",
    /** A home piece's cost back in the bag as it is taken down. */
    Refund = "refund",
}

/** On what was taken from, a coal or a struck node, as the room puts a
 *  take in a bag: the item and how many went in, a partial take's share
 *  where the bag had room for part, who took it, and where it stood, since
 *  an emptied coal is gone from the page by the time the event lands.
 *  A page pops it and shows the amount, so the answer is always the
 *  room's accepted take. A refused take emits none. */
export const ItemsTakenEvent = defineEvent(
    "itemsTaken",
    () => ({
        item: "",
        count: 0,
        by: null as Entity | null,
        source: TakeSource.Coal as TakeSource,
        /** A stroke's swing's starting game seconds, as its `NodeHitEvent`
         *  names them, so the striker's page knows its own stroke's take, or
         *  -1 for a take that is no stroke. */
        swingStartAtSeconds: -1,
        x: 0,
        y: 0,
        z: 0,
    }),
    { entities: { by: WhenAbsent.Null } },
);

/** Announces `count` of `item` put in `by`'s bag from `from`, standing at
 *  `at`. */
export function emitItemsTaken(
    step: AuthoritativeStep,
    from: Entity,
    record: {
        item: string;
        count: number;
        by: Entity;
        source: TakeSource;
        swingStartAtSeconds?: number;
        at: { x: number; y: number; z: number };
    },
) {
    const { at, swingStartAtSeconds = -1, ...rest } = record;
    emitEvent(
        step,
        ItemsTakenEvent,
        { ...rest, swingStartAtSeconds, x: at.x, y: at.y, z: at.z },
        { entity: from },
    );
}

type GatherRecord = ReturnType<typeof readGather>;

function readGather(presser: Entity) {
    return {
        node: null as Entity | null,
        swingStartAtSeconds: -1,
        strikeAtSeconds: null as number | null,
        swingEndAtSeconds: null as number | null,
        refusal: "" as GatherRefusal | "",
        refusedAtSeconds: null as number | null,
        ...presser.get(GatherTrait),
    };
}

function writeGather(
    step: AuthoritativeStep,
    presser: Entity,
    record: GatherRecord,
) {
    if (presser.has(GatherTrait)) setTrait(step, presser, GatherTrait, record);
    else addTrait(step, presser, GatherTrait, record);
}

/** The refusal each player's own page answered alone, and the game
 *  second it did, by the page's world and the player's own character. */
const ownRefusals = new WeakMap<
    World,
    Map<Entity, { refusal: GatherRefusal; atSeconds: number }>
>();

/** Notes `refusal` on `character`'s own page for its readout to show, a
 *  refusal no room's record carries, such as small growth's. */
export function noteOwnRefusal(
    world: World,
    character: Entity,
    refusal: GatherRefusal,
) {
    const noted = ownRefusals.get(world) ?? new Map();
    noted.set(character, { refusal, atSeconds: readGameSeconds(world) });
    ownRefusals.set(world, noted);
}

/** The refusal `character`'s own page noted last and its age in seconds,
 *  or null. */
export function readOwnRefusalNote(
    world: World,
    character: Entity,
): { refusal: GatherRefusal; ageSeconds: number } | null {
    const own = ownRefusals.get(world)?.get(character);
    return own
        ? {
              refusal: own.refusal,
              ageSeconds: readGameSeconds(world) - own.atSeconds,
          }
        : null;
}

/** The refusal `character`'s own page noted within the last `seconds`, or
 *  null. */
export function readOwnRefusal(
    world: World,
    character: Entity,
    seconds = Infinity,
): GatherRefusal | null {
    const own = ownRefusals.get(world)?.get(character);
    return own && readGameSeconds(world) - own.atSeconds < seconds
        ? own.refusal
        : null;
}

/** Writes `refusal` on `presser`'s gather for its page's readout to show,
 *  and answers it: a node's, or an ember coal's full bag. */
export function setGatherRefusal(
    step: AuthoritativeStep,
    presser: Entity,
    refusal: GatherRefusal,
): GatherRefusal {
    writeGather(step, presser, {
        ...readGather(presser),
        refusal,
        refusedAtSeconds: readGameSeconds(step),
    });
    return refusal;
}

/** Whether `holder`'s bag holds a tier of `tool`, in hand or not. */
export function hasToolInBag(holder: Entity, tool: Tool) {
    return toolTiers.some(
        (tier) => tier.tool === tool && countItem(holder, tier.item) > 0,
    );
}

/** How many times a first-tier swing `holder` gathers `gather` at: the
 *  tier of its tool in his hand, and 0 where his hand holds no tier of the
 *  tool, as Rust gathers with the tool in hand. */
export function readGatherRate(holder: Entity, gather: NodeGather): number {
    const tier = readToolInHand(holder);
    return tier?.tool === gather.tool ? tier.gatherRate : 0;
}

/** The tier of `gather`'s tool in `holder`'s hand, or the tool's first
 *  tier where his hand holds none, for a hit `advanceGather` let land. */
export function readStrokeTier(holder: Entity, gather: NodeGather): ToolTier {
    const tier = readToolInHand(holder);
    if (tier?.tool === gather.tool) return tier;
    return toolTiers.find(({ tool }) => tool === gather.tool) ?? toolTiers[0];
}

/** Whether `presser`'s hand holds a tier of the tool `gather` asks for. */
function hasTool(presser: Entity, gather: NodeGather) {
    return readGatherRate(presser, gather) > 0;
}

/** What a click with the crosshair on a stone of `kind` past the reach
 *  tells a player holding `held`: the reach where that tool mines it once
 *  the player steps up, and the right tool first otherwise, since stepping
 *  up would not help. */
export function readPastReachRefusal(held: Tool | undefined, kind: NodeKind) {
    if (!held) return GatherRefusal.NoTool;
    return nodeGathers[kind].tool === held
        ? GatherRefusal.OutOfReach
        : GatherRefusal.WrongTool;
}

/** Each tool's swing at nothing: the timing and strokes of a node it
 *  gathers, the same 1.2 s beat for both. */
const freeSwings: Record<Tool, NodeGather> = {
    [Tool.Axe]: nodeGathers[NodeKind.MarkedTree],
    [Tool.Pick]: nodeGathers[NodeKind.OreOutcrop],
};

/** Starts `presser`'s swing of the tool in his hand at `node`, or at
 *  nothing for null, and plays its stroke. */
function startSwing(
    step: AuthoritativeStep,
    presser: Entity,
    node: Entity | null,
    gather: NodeGather,
    health: number | null,
) {
    writeGather(step, presser, {
        ...readGather(presser),
        node,
        swingStartAtSeconds: readGameSeconds(step),
        strikeAtSeconds: node
            ? readGameSecondsAfter(step, gather.strikeSeconds)
            : null,
        swingEndAtSeconds: readGameSecondsAfter(step, gather.swingSeconds),
    });
    playSwingStroke(step, presser, gather, health);
}

/** Whether a swing `presser` started stands this step, so a click in it
 *  is dropped. */
function isSwinging(
    source: SystemStep | World,
    presser: Entity,
    startedBefore = Infinity,
) {
    const held = readGather(presser);
    return (
        held.swingEndAtSeconds !== null &&
        held.swingStartAtSeconds < startedBefore &&
        readSecondsUntil(source, held.swingEndAtSeconds) > 0
    );
}

/** Swings the tool in `presser`'s hand at nothing, as a click with no
 *  node in reach does, as Rust's swing at the air: the stroke plays and
 *  lands nothing. Refused `no-tool` with no tool in his hand, and
 *  `swinging` while a swing stands. The room's, and the swinger's own
 *  page's guess on the press, which writes nothing but the clip. */
export function swingFree(
    step: PredictedStep,
    presser: Entity,
): GatherRefusal | null {
    const tier = readToolInHand(presser);
    if (!tier) return GatherRefusal.NoTool;
    if (!isToolCarried(presser, tier.tool)) return GatherRefusal.Swinging;
    const gather = freeSwings[tier.tool];
    if (!step.authoritative) {
        if (isSwingUnderWay(step, presser, readGameSeconds(step)))
            return GatherRefusal.Swinging;
        playSwingStroke(step, presser, gather, null);
        return null;
    }
    if (isSwinging(step, presser)) return GatherRefusal.Swinging;
    startSwing(step, presser, null, gather, null);
    return null;
}

/** Swings `presser` once at `node`, as a press of its prompt or a click
 *  on it does: refused where a swing is under way, the player is out of
 *  reach, the node is spent, or the bag lacks its tool. A downed player's
 *  press and click are refused `downed` before they reach it, by the
 *  engine's Interact and by the click's read. A swing's hit lands at its
 *  strike, and none lands for a swinger downed before it. */
export function swingAt(
    step: AuthoritativeStep,
    presser: Entity,
    node: Entity,
): GatherRefusal | null {
    const record = node.get(GatherNodeTrait);
    if (!record) return GatherRefusal.NotANode;
    if (isSwinging(step, presser)) return GatherRefusal.Swinging;
    //  The reach before the state, so a click from past it reads nothing
    //  of the node: `findOrSpawnNode` lends a spent node the Interact the
    //  reach reads.
    if (!isWithinStrokeReach(step, node, presser))
        return GatherRefusal.OutOfReach;
    if (record.health <= 0)
        return setGatherRefusal(step, presser, GatherRefusal.Spent);
    const gather = nodeGathers[record.kind];
    const tier = readToolInHand(presser);
    if (!tier) return setGatherRefusal(step, presser, GatherRefusal.NoTool);
    //  A tool still coming to hand swings nothing yet, as Rust's deploy.
    if (!isToolCarried(presser, tier.tool)) return GatherRefusal.Swinging;
    //  The other tool swings at the air beside the node and gathers
    //  nothing, and the readout names the tool the node takes.
    if (tier.tool !== gather.tool) {
        startSwing(step, presser, null, freeSwings[tier.tool], null);
        setGatherRefusal(step, presser, GatherRefusal.WrongTool);
        return null;
    }
    startSwing(step, presser, node, gather, record.health);
    return null;
}

/** Plays the stroke of `presser`'s swing at a node of `gather` with
 *  `health` left, or at nothing for null, from the predicted clip
 *  records and the node alone, so the room and the swinger's own page
 *  play the same stroke on the same tick. It plays on past the swing's
 *  end through the hold the next swing takes over, `chainSeconds`, and
 *  the tool's carry then takes the arm back. The strokes in turn, the
 *  tool already in his hand; the swing that spends the node plays its
 *  last stroke through its file's `recoverySeconds`, into the carry. */
function playSwingStroke(
    step: AuthoritativeStep | PredictedStep,
    presser: Entity,
    gather: NodeGather,
    health: number | null,
) {
    const stroke = readNextStroke(step, presser, gather.swingClips);
    const isLastHit =
        health !== null &&
        readHitsLeft(
            health,
            readHitDamage(gather, readGatherRate(presser, gather)),
        ) === 1;
    const last = stroke && isLastHit ? gather.lastClips[stroke] : undefined;
    const clip = last ?? stroke;
    if (clip)
        playStroke(step, presser, clip, {
            end:
                gather.swingSeconds +
                (last ? gather.recoverySeconds : gather.chainSeconds),
            fadeSeconds: strokeFadeSeconds,
        });
}

/** Whether the page's stroke clip or the room's timer still prevents a
 *  swing. Prediction passes the current tick's time as `startedBefore`,
 *  since a correction can replay a press on the tick its own timer
 *  started. The clip still catches any earlier press on the same tick. */
export function isSwingUnderWay(
    source: SystemStep | World,
    presser: Entity,
    startedBefore?: number,
) {
    if (isSwinging(source, presser, startedBefore)) return true;
    const clip = readSwingClip(presser);
    return (
        clip !== undefined &&
        readSecondsUntil(source, readClipRecoveryAt(clip)) > 0
    );
}

function readSwingClip(presser: Entity) {
    const clip = presser.get(UpperBodyClipTrait);
    return clip && isStrokeClip(clip.name) ? clip : undefined;
}

function readClipRecoveryAt(clip: TraitRecord<typeof UpperBodyClipTrait>) {
    return clip.atSeconds + (chopSeconds - clip.start) / clip.speed;
}

/** Lets a click in the last step reach the room's swing check. The clip
 *  starts a step after the swing's timer. */
export function canSendSwingClick(world: World, presser: Entity): boolean {
    const tickRate = readTickRate(world);
    const stepSeconds = 1 / tickRate;
    const end = presser.get(GatherTrait)?.swingEndAtSeconds;
    if (end != null && readSecondsUntil(world, end) > stepSeconds) return false;
    const clip = readSwingClip(presser);
    if (!clip) return true;
    // A strike that switches to the last-hit clip keeps its original time.
    const clipStartedAt = clip.atSeconds - clip.start / clip.speed;
    return (
        readSecondsUntil(world, readClipRecoveryAt(clip)) <=
        stepSeconds + readClipLeadSeconds(world, tickRate, clipStartedAt)
    );
}

/** The step between gameplay starting and the clip's first frame.
 *  Check the estimated tick against the room's clock. Across a rate
 *  change the estimate can miss, so allow the longest possible step. */
function readClipLeadSeconds(
    world: World,
    tickRate: TickRate,
    clipStartedAt: number,
) {
    const longestStep = 1 / tickRates[0];
    if (tickRate === tickRates[0]) return longestStep;
    const elapsed = readSecondsSince(world, clipStartedAt);
    const openedOn =
        readTickIndex(readWorldTick(world)) -
        Math.round(elapsed * tickRate) -
        1;
    if (openedOn < 0) return longestStep;
    // The public clock has no constructor for a tick index. This index
    // names a whole past step, verified below against the clip timestamp.
    const opening = { world, tick: openedOn as unknown as Tick };
    const openingStep = 1 / readTickRate(opening);
    // The elapsed span uses the clock's precision, including when the
    // finishing clip inherits a rounded start and an elapsed offset.
    return readSecondsUntil(opening, clipStartedAt) === openingStep
        ? openingStep
        : longestStep;
}

/** The swinger's own page's guess at `swingAt`, in the predicted step on
 *  the press, from what the page holds: the node the room sent it, its
 *  reach and health, and the bag. It plays the stroke the room will play
 *  on the same tick, so the page draws the swing from its first frame, as
 *  Unreal predicts a montage on the autonomous proxy. It writes nothing
 *  but the clip records, which a refusal of the room's takes back. A tree
 *  with no entity before the first strike is guessed from its site,
 *  as the room spawns its node for the stroke. Any other node the room
 *  has not sent the page refuses the guess, and the stroke then reaches
 *  the page with the room's answer. */
export function guessSwing(
    step: PredictedStep,
    presser: Entity,
    siteId: string,
): GatherRefusal | null {
    const node = findNodeEntity(step.world, siteId);
    const record = node?.get(GatherNodeTrait);
    if (!node || !record) return guessSiteSwing(step, presser, siteId);
    if (isSwingUnderWay(step, presser, readGameSeconds(step)))
        return GatherRefusal.Swinging;
    if (!isWithinStrokeReach(step, node, presser))
        return GatherRefusal.OutOfReach;
    if (record.health <= 0) return GatherRefusal.Spent;
    return guessStroke(step, presser, record.kind, record.health);
}

/** `guessSwing` at a tree that stands as no entity, from
 *  the page's scatter: its site's reach, as the page's aim reads it, and
 *  whether it is felled. */
function guessSiteSwing(
    step: PredictedStep,
    presser: Entity,
    siteId: string,
): GatherRefusal | null {
    //  The page's own list alone: the sites' trait is the room's, and a
    //  page that has not listed them yet guesses nothing.
    const scatter = findKeptPageScatter(step.world);
    const site = scatter && findSite(scatter, siteId);
    const feet = presser.get(TransformTrait)?.position;
    if (!site?.struckFirst || isClearedOn(step.world, site))
        return GatherRefusal.NotANode;
    if (isSwingUnderWay(step, presser, readGameSeconds(step)))
        return GatherRefusal.Swinging;
    if (!feet || !isSiteAimable(feet, site)) return GatherRefusal.OutOfReach;
    //  A struck tree's node stands on the page; one with none is whole
    //  or felled, which the felled ledger every page holds says.
    if (isListedFelledTree(step.world, siteId)) return GatherRefusal.Spent;
    return guessStroke(step, presser, site.kind, nodeHealth);
}

/** Plays the stroke `presser`'s tool in hand swings at a node of `kind`
 *  with `health` left, on the page's guess. */
function guessStroke(
    step: PredictedStep,
    presser: Entity,
    kind: NodeKind,
    health: number,
): GatherRefusal | null {
    const gather = nodeGathers[kind];
    const tier = readToolInHand(presser);
    if (!tier) return GatherRefusal.NoTool;
    if (!isToolCarried(presser, tier.tool)) return GatherRefusal.Swinging;
    if (tier.tool === gather.tool)
        playSwingStroke(step, presser, gather, health);
    else playSwingStroke(step, presser, freeSwings[tier.tool], null);
    return null;
}

/** The way on the ground from `from` to `to`, a unit vector; +z where
 *  they stand on one spot. */
function readWay(from: Entity, to: Entity) {
    const a = from.get(TransformTrait)?.position;
    const b = to.get(TransformTrait)?.position;
    const length = a && b ? measureLength(b.x - a.x, b.z - a.z) : 0;
    return a && b && length > 1e-6
        ? { x: (b.x - a.x) / length, z: (b.z - a.z) / length }
        : { x: 0, z: 1 };
}

/** Puts what a stroke from `presser` at `node` paid, `count`, in his bag
 *  and announces it, and lays what the bag has no room for as chunks: along
 *  the fall for the stroke that spends it, at its foot for another. */
function payStroke(
    step: AuthoritativeStep,
    presser: Entity,
    node: Entity,
    count: number,
    fall: { x: number; z: number },
    isLast: boolean,
) {
    const record = node.get(GatherNodeTrait);
    if (!record || count <= 0) return;
    const gather = nodeGathers[record.kind];
    const kept = addItem(step, presser, { item: gather.item, count });
    if (kept > 0) {
        emitItemsTaken(step, node, {
            item: gather.item,
            count: kept,
            by: presser,
            source: TakeSource.Stroke,
            swingStartAtSeconds: readGather(presser).swingStartAtSeconds,
            at: node.get(TransformTrait)?.position ?? { x: 0, y: 0, z: 0 },
        });
    }
    const left = count - kept;
    if (left <= 0) return;
    setGatherRefusal(step, presser, GatherRefusal.Dropped);
    if (isLast) scheduleChunks(step, node, gather, fall, left);
    else dropStrokeChunk(step, node, fall, left);
}

/** One hit on `node` by `presser`, at the best tier of the tool the bag
 *  holds: its damage off the node's health, the event every page answers,
 *  its share of the yield, and, on the last, the node spent until its
 *  dawns. */
function landHit(step: AuthoritativeStep, presser: Entity, node: Entity) {
    const record = node.get(GatherNodeTrait);
    if (!record) return;
    const gather = nodeGathers[record.kind];
    //  The tool's tier as the hit lands; a first-tier hit where the bag
    //  lost the tool, which `advanceGather` refuses before this.
    const tier = readStrokeTier(presser, gather);
    const health = Math.max(
        record.health - readHitDamage(gather, tier.gatherRate),
        0,
    );
    const fall = readWay(presser, node);
    const harvest = readHarvest(
        step.world,
        record,
        node.get(TransformTrait)?.position ?? { x: 0, z: 0 },
    );
    const paid = record.keptYield > 0 ? record.paidYield : 0;
    const pay = readStrokePay(
        gather,
        harvest.total,
        tier,
        paid,
        health,
        readStrokeRoll(record.siteId, health),
    );
    writeNodeState(step, step.world, node, {
        health,
        dawnsLeft: health > 0 ? 0 : gather.renewDawns,
        keptYield: harvest.total,
        paidYield: paid + pay,
        isKeptRich: harvest.isRich,
    });
    emitEvent(
        step,
        NodeHitEvent,
        {
            by: presser,
            swingStartAtSeconds: readGather(presser).swingStartAtSeconds,
            health: health,
            fallX: fall.x,
            fallZ: fall.z,
        },
        { entity: node },
    );
    payStroke(step, presser, node, pay, fall, health === 0);
    if (health === 0) {
        continueAsLastStroke(
            step,
            presser,
            gather.lastClips,
            gather.swingSeconds + gather.recoverySeconds,
        );
    }
}

const gatherers = createQuery(GatherTrait);
//  Scratch, written in place each step.
const due: Entity[] = [];

/** Advances every swing a step: stops one whose node went or was spent,
 *  whose player went down, walked out of reach or lost the tool before the
 *  strike, lands each hit whose strike has come, and ends each swing whose
 *  last tick has come. Then lets go of each stroke's recovery something
 *  ended. */
export function advanceGathers(step: AuthoritativeStep) {
    due.length = 0;
    readEach(step.world, gatherers, ([gather], presser) => {
        if (gather.swingEndAtSeconds !== null) due.push(presser);
    });
    for (const presser of due) advanceGather(step, presser);
    stopDownedStrokes(step);
}

/** Whether a home's land cleared the node at `siteId`, by the room's
 *  own sites, as a swing's acceptance reads them, or on a page by the
 *  scatter its gathering keeps. */
function isClearedNode(world: World, siteId: string) {
    const scatter = readRuleScatter(world);
    const site = scatter && findSite(scatter, siteId);
    return site !== undefined && isClearedOn(world, site);
}

/** Whether `presser`'s stroke at `node` lands as its blade meets the
 *  wood, by what `world` holds of the room's strike gate: the node
 *  standing with health left, the presser up with the tool in hand and in
 *  a stroke's reach, and no home's land cleared over it. A page reads it
 *  of its own stroke, ahead of the room's word. */
export function isStrikeOpen(world: World, presser: Entity, node: Entity) {
    const record = node.isAlive() ? node.get(GatherNodeTrait) : undefined;
    return (
        record !== undefined &&
        record.health > 0 &&
        !presser.has(DownedTrait) &&
        hasTool(presser, nodeGathers[record.kind]) &&
        isWithinStrokeReach(
            { world, authoritative: isAuthoritative(world) },
            node,
            presser,
        ) &&
        !isClearedNode(world, record.siteId)
    );
}

function advanceGather(step: AuthoritativeStep, presser: Entity) {
    const held = readGather(presser);
    if (held.swingEndAtSeconds === null) return;
    const ended = {
        node: null,
        swingStartAtSeconds: -1,
        strikeAtSeconds: null as number | null,
        swingEndAtSeconds: null as number | null,
    };
    const idle = { ...held, ...ended };
    //  A swing whose node was destroyed holds null, which the trait's
    //  entity field writes, before its strike.
    if (!held.node && held.strikeAtSeconds !== null) {
        writeGather(step, presser, idle);
        return stopStroke(step, presser);
    }
    if (held.node) {
        const node = held.node;
        const record = node.isAlive() ? node.get(GatherNodeTrait) : undefined;
        if (!record || presser.has(DownedTrait)) {
            writeGather(step, presser, idle);
            return stopStroke(step, presser);
        }
        if (held.strikeAtSeconds !== null) {
            //  The tool stays in the bag and the player in reach until the
            //  blade meets the wood, so a tool handed on or a step away
            //  mid-swing lands nothing.
            if (!hasTool(presser, nodeGathers[record.kind])) {
                writeGather(step, presser, {
                    ...idle,
                    refusal: GatherRefusal.NoTool,
                    refusedAtSeconds: readGameSeconds(step),
                });
                return stopStroke(step, presser);
            }
            if (record.health <= 0) {
                writeGather(step, presser, idle);
                return stopStroke(step, presser);
            }
            //  A body that left the reach before the strike, such as one
            //  still pressing on round a rock's face, is told so.
            if (!isWithinStrokeReach(step, node, presser)) {
                writeGather(step, presser, {
                    ...idle,
                    refusal: GatherRefusal.OutOfReach,
                    refusedAtSeconds: readGameSeconds(step),
                });
                return stopStroke(step, presser);
            }
            if (readSecondsUntil(step, held.strikeAtSeconds) > 0) return;
            //  A home planted mid-swing clears a small tree before the
            //  room's next pass lets its node go.
            if (isClearedNode(step.world, record.siteId)) {
                writeGather(step, presser, idle);
                return stopStroke(step, presser);
            }
            landHit(step, presser, node);
            //  Read again, since the hit may have written a refusal, such
            //  as a full bag's.
            if (readSecondsUntil(step, held.swingEndAtSeconds) > 0) {
                writeGather(step, presser, {
                    ...readGather(presser),
                    strikeAtSeconds: null,
                });
                return;
            }
        }
    }
    if (readSecondsUntil(step, held.swingEndAtSeconds) > 0) return;
    //  Read again, since a strike on this step may have written a refusal.
    writeGather(step, presser, { ...readGather(presser), ...ended });
}
