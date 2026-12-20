import { homePressTolerance } from "./pressTolerance";
import {
    addTrait,
    BodyTrait,
    CharacterTrait,
    ColliderTrait,
    createAdded,
    createChanged,
    createQuery,
    createRemoved,
    destroy,
    Faction,
    GroundTrait,
    InteractTrait,
    isCharacterClearAt,
    isEvery,
    measureLength,
    Or,
    readCharacterCapsule,
    readEach,
    readEvents,
    readTickIndex,
    readTrait,
    readUnixSeconds,
    readWorldTick,
    Relevance,
    removeTrait,
    setBody,
    setCollider,
    setTrait,
    spawn,
    TargetableTrait,
    teleport,
    TransformTrait,
    type AuthoritativeStep,
    type CharacterCapsuleSize,
    type GroundSurface,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { PiecePlacedEvent, PieceTrait } from "@spawnite/engine/building";
import { MathUtils, Vector3 } from "three";
import { LanternPieceTrait } from "../lantern/save";
import { keeperCapsule } from "../movement/keeperBody";
import { dawnSeconds, nightSeconds } from "../night/clock";
import {
    columnLeaveSeconds,
    firstDuskReach,
    readColumnRim,
} from "../night/firstDusk";
import {
    readBellAtSeconds,
    isRunning,
    SiegeTrait,
    type SiegeRecord,
} from "../night/siege";
import { isPineSiege } from "../pine/eventTrait";
import { HomeWallTrait } from "../night/shades";
import { DoorTrait, doorPrompts } from "./doors";
import { readHomeColliders, type HomeCollider } from "./kit";
import { isHomePiece } from "./pieces";
import {
    isCapsuleOverlappingBox,
    measureAxisToBox,
    placeBoxes,
    readCapsuleNow,
    readInside,
    type PlacedBox,
} from "./boxClearance";
import { holdKiln } from "./kiln";
import { holdTable } from "./tableWork";
import { setHomeNightReader } from "./swept";
import { linkPieceLantern } from "./settle";
import { arrival, departure, readDeparture } from "../night/arrival";
import {
    HomeFadeTrait,
    homeFadeAfterSeconds,
    homeFadeSeconds,
    HomeGoneTrait,
    HomeHeldTrait,
} from "./traits";

export { HomeFadeTrait, homeFadeAfterSeconds, homeFadeSeconds };

//  The bell's sweep: a rung night takes its home for the night. From the
//  bell an edge runs out from the lantern's foot to the column's reach,
//  and each piece it passes goes, so the night is fought on open ground.
//  When the night ends, held or lost, the edge runs back in and each piece
//  returns as it passes. A piece that has gone draws nothing, meets
//  nothing and takes no press; nothing in it changes, and a kiln's burn
//  waits. Only the ringing lantern's pieces go: a neighbour's home inside
//  the column stands.

/** A sweep's record, the fields the edge's reach reads. */
export interface HomeFade {
    lantern: Entity | null;
    x: number;
    z: number;
    radius: number;
    outAtSeconds: number;
    backAtSeconds: number;
    backForSeconds: number;
}

/** 0 at 0, 1 at 1, easing in and out, so the edge leaves the lantern
 *  slowly and settles at the column's wall. */
export function easeSweep(share: number): number {
    return MathUtils.smoothstep(share, 0, 1);
}

/** The share of `fade`'s draw back done at `seconds`: 0 while the night
 *  runs, 1 once its column has gone. */
export function readBackShare(fade: HomeFade, seconds: number): number {
    if (fade.backAtSeconds < 0) return 0;
    //  A sweep back of no length, a dawn seen after its column went, is
    //  back at once.
    if (fade.backForSeconds <= 0) return 1;
    return Math.min(
        Math.max((seconds - fade.backAtSeconds) / fade.backForSeconds, 0),
        1,
    );
}

/** Metres from its lantern inside which `fade` has taken the home at
 *  `seconds`: growing from 0 to its radius over the home's beat of the
 *  night's arrival, `homeFadeAfterSeconds` after the bell, and shrinking
 *  back to 0 over the first half of its column's draw back, before its
 *  wall and its ground. A sweep back that starts before the sweep out ends runs
 *  back from where the edge stood then. */
export function readFadeEdge(fade: HomeFade, seconds: number): number {
    return readEdge(fade, seconds, arrival.home, "home");
}

/** Metres from its lantern the night's ground of `fade`'s night reaches at
 *  `seconds`, spreading before the home goes and drawing back last, after
 *  the home returns, by the arrival's and the departure's ground beats. Drawn only:
 *  the rules read the home's edge. */
export function readGroundEdge(fade: HomeFade, seconds: number): number {
    return readEdge(fade, seconds, arrival.ground, "ground");
}

function readEdge(
    fade: HomeFade,
    seconds: number,
    out: { from: number; to: number },
    beat: keyof typeof departure,
) {
    const outTo =
        fade.backAtSeconds < 0
            ? seconds
            : Math.min(seconds, fade.backAtSeconds);
    const since = outTo - fade.outAtSeconds;
    const share = easeSweep((since - out.from) / (out.to - out.from));
    const left = readDeparture(readBackShare(fade, seconds))[beat];
    return fade.radius * share * left;
}

/** Unix seconds `siege`'s night ended at, its end's stamp, or `now` where
 *  it carries none, as a siege a room's restart rebuilt in an end stage
 *  does. */
function readEndSeconds(siege: Entity | null, now: number) {
    const ended = siege?.isAlive() ? siege.get(SiegeTrait)?.endedAtSeconds : -1;
    return ended !== undefined && ended >= 0 ? ended : now;
}

/** Seconds the sweep back of a night ended as `record` stands takes: its
 *  column's draw back, as `readFirstDusks` draws the column back, from the
 *  night's end whatever end it met: `columnLeaveSeconds`, or what is left
 *  of a first dusk's dawn where that is less, as its column goes then. */
export function readBackSeconds(
    record: Pick<SiegeRecord, "stage" | "duskAtSeconds" | "endedAtSeconds">,
): number {
    if (record.duskAtSeconds < 0 || record.endedAtSeconds < 0)
        return columnLeaveSeconds;
    const dawnEnd = record.duskAtSeconds + nightSeconds + dawnSeconds;
    const left = Math.max(0, dawnEnd - record.endedAtSeconds);
    return Math.min(columnLeaveSeconds, left);
}

/** The seconds `siege`'s bell fell at, as its clock and its wall read
 *  them: its own dusk's, else its ring's. */
function readBellSeconds(siege: Entity): number | undefined {
    const record = siege.get(SiegeTrait);
    if (!record) return undefined;
    return readBellAtSeconds(record);
}

/** Whether the point at `x`, `z` is taken by `fade` at `seconds`. */
export function isTakenBy(
    fade: HomeFade,
    x: number,
    z: number,
    seconds: number,
): boolean {
    return measureLength(x - fade.x, z - fade.z) < readFadeEdge(fade, seconds);
}

/** The lantern whose land `piece` stands on, or null for none. */
export function readPieceLantern(piece: Entity): Entity | null {
    return piece.get(LanternPieceTrait)?.lantern ?? null;
}

/** Metres the sweep of `siege`'s night reaches: its column's, read as
 *  the column reads its own, so the ground and the wall meet at one
 *  radius at every level. */
export function readFadeRadius(world: World, siege: Entity): number {
    const record = siege.get(SiegeTrait);
    if (!record) return 0;
    return readColumnRim(world, record.lantern) + firstDuskReach;
}

const sieges = createQuery(SiegeTrait, TransformTrait);
const fades = createQuery(HomeFadeTrait);
const pieces = createQuery(PieceTrait, TransformTrait);
const gone = createQuery(HomeGoneTrait, PieceTrait);
const heldGone = createQuery(HomeHeldTrait);
const characters = createQuery(CharacterTrait, TransformTrait);

/** Whether the room holds any piece gone for a character inside it. */
function isAnyHeld(world: World) {
    let isHeld = false;
    readEach(world, heldGone, () => {
        isHeld = true;
    });
    return isHeld;
}

/** Every sweep standing on `world`, written into `into` in place. */
export function readHomeFades(world: World, into: HomeFade[] = []) {
    let count = 0;
    readEach(world, fades, ([fade]) => {
        const held = (into[count++] ??= { ...fade });
        held.lantern = fade.lantern;
        held.x = fade.x;
        held.z = fade.z;
        held.radius = fade.radius;
        held.outAtSeconds = fade.outAtSeconds;
        held.backAtSeconds = fade.backAtSeconds;
        held.backForSeconds = fade.backForSeconds;
    });
    into.length = count;
    return into;
}

//  The sweeps one step reads, written in place.
const standing: HomeFade[] = [];
//  The sieges that hold a sweep, refilled each step.
const swept = new Set<Entity>();

/** Seconds between two passes over the pieces while no sweep stands and
 *  none is held, for a gone piece a room's restart kept with no sweep to
 *  hold it. A held piece is passed every tick, so it returns the tick its
 *  character steps out. */
const restPassSeconds = 1;

/** Whether a running night holds `lantern`'s home, as `sweepHomes`
 *  sweeps one: each running night but the Pine's. */
function isNightHolding(world: World, lantern: Entity) {
    let isHeld = false;
    readEach(world, sieges, ([record], siege) => {
        if (
            record.lantern === lantern &&
            !isPineSiege(siege) &&
            isRunning(siege)
        )
            isHeld = true;
    });
    return isHeld;
}
setHomeNightReader(isNightHolding);

/** Advances every home's sweep a step: starts one at each night's bell,
 *  sends it back as the night ends, held or lost, takes it away once
 *  back, and takes each piece its edge has passed and returns each it
 *  has left. */
export function sweepHomes(step: AuthoritativeStep) {
    const world = step.world;
    const now = readUnixSeconds(step);
    swept.clear();
    let isEnded = false;
    readEach(world, fades, ([fade], entity) => {
        const siege = fade.siege;
        if (siege) swept.add(siege);
        //  A home packed away takes its sweep with it, ash and all.
        if (!fade.lantern?.isAlive()) {
            destroy(step, entity);
            isEnded = true;
            return;
        }
        if (fade.backAtSeconds < 0) {
            if (!siege?.isAlive() || !isRunning(siege)) {
                const record = siege?.isAlive()
                    ? siege.get(SiegeTrait)
                    : undefined;
                const backAt = readEndSeconds(siege, now);
                const backFor = record
                    ? readBackSeconds(record)
                    : columnLeaveSeconds;
                //  An end the room sees after its sweep back would be over,
                //  as a late dawn's, gives the pieces back this pass.
                if (now >= backAt + backFor) {
                    destroy(step, entity);
                    isEnded = true;
                    return;
                }
                setTrait(step, entity, HomeFadeTrait, {
                    backAtSeconds: backAt,
                    backForSeconds: backFor,
                });
            }
        } else if (now >= fade.backAtSeconds + fade.backForSeconds) {
            destroy(step, entity);
            isEnded = true;
        }
    });
    readEach(world, sieges, ([, { position }], siege) => {
        if (swept.has(siege) || isPineSiege(siege) || !isRunning(siege)) return;
        spawn(step, {
            position: [position.x, position.y, position.z],
            relevance: Relevance.Always,
            traits: [
                HomeFadeTrait({
                    siege,
                    lantern: siege.get(SiegeTrait)?.lantern ?? null,
                    x: position.x,
                    y: position.y,
                    z: position.z,
                    radius: readFadeRadius(world, siege),
                    outAtSeconds: readBellSeconds(siege) ?? now,
                    backAtSeconds: -1,
                    backForSeconds: columnLeaveSeconds,
                }),
            ],
        });
    });
    readHomeFades(world, standing);
    //  Take pieces before the presses. Mark the physics pass while a sweep
    //  stands so it can also hear changes made by later rules.
    if (
        standing.length === 0 &&
        !isEnded &&
        !isAnyHeld(world) &&
        !isEvery(step, restPassSeconds)
    )
        return;
    takeLeaving(step, now);
    returnDue.add(world);
}

/** The worlds whose return is due this step, as `sweepHomes` found. */
const returnDue = new WeakSet<World>();

/** Returns each gone piece no standing sweep holds, in the physics phase
 *  of a step `sweepHomes` marked, after every rule's respawn and teleport
 *  and before the characters move, so a character that arrived this step
 *  is moved clear of what returns, or holds it. */
export function returnHomes(step: AuthoritativeStep) {
    const world = step.world;
    if (!returnDue.has(world)) return;
    returnDue.delete(world);
    const now = readUnixSeconds(step);
    readHomeFades(world, standing);
    if (!isReturnPossible(world, now)) return;
    returning.length = 0;
    readEach(world, gone, (_traits, piece) => {
        const at = piece.get(TransformTrait)?.position;
        if (!at || !isTaken(piece, at.x, at.z, now)) returning.push(piece);
    });
    for (const piece of clearReturns(step, returning)) returnPiece(step, piece);
    //  What stays gone past its sweep's edge is marked, so every page
    //  draws it gone.
    for (const piece of returning)
        if (piece.has(HomeGoneTrait) && !piece.has(HomeHeldTrait))
            addTrait(step, piece, HomeHeldTrait);
}

//  These changes can free a gone piece without its sweep moving. Read
//  them in physics, after later rules can change its link or gone state.
//  ponytail: the home kit refuses moves. An in-place pose write on a gone
//  piece would go unheard here. Moving home pieces needs the engine to
//  expose in-place pose writes to a game's change tracker.
const ReturnAdded = createAdded();
const ReturnChanged = createChanged();
const ReturnRemoved = createRemoved();
const changedGone = createQuery(
    Or(
        ReturnAdded(
            HomeGoneTrait,
            PieceTrait,
            LanternPieceTrait,
            TransformTrait,
        ),
        ReturnChanged(LanternPieceTrait),
        ReturnRemoved(LanternPieceTrait, TransformTrait, HomeHeldTrait),
    ),
    HomeGoneTrait,
    PieceTrait,
);

interface ReturnEdge extends Pick<
    HomeFade,
    "lantern" | "x" | "z" | "outAtSeconds"
> {
    edge: number;
}

interface ReturnEdges {
    tick: number;
    edges: ReturnEdge[];
}
const returnEdgesByWorld = new WeakMap<World, ReturnEdges>();

/** Whether a sweep stopped holding a place since the last physics pass.
 *  A new set of sweeps or a checkpoint restore can change which places
 *  are held, so read the gone pieces again in either case. */
function isReturnPossible(world: World, now: number) {
    if (standing.length === 0) {
        // eslint-disable-next-line replay/module-state -- the next sweep starts with a full gone walk, including after a continue.
        returnEdgesByWorld.delete(world);
        return true;
    }
    const tick = readTickIndex(readWorldTick(world));
    let previous = returnEdgesByWorld.get(world);
    if (!previous) {
        previous = { tick, edges: [] };
        // eslint-disable-next-line replay/module-state -- a missing cache forces the original world walk.
        returnEdgesByWorld.set(world, previous);
    }
    const { edges } = previous;
    // eslint-disable-next-line engine/tick-count -- this checks cache continuity, not a deadline.
    let isDue = tick !== previous.tick + 1 || edges.length !== standing.length;
    for (let index = 0; index < standing.length; index++) {
        const { lantern, x, z, outAtSeconds } = standing[index];
        const edge = readFadeEdge(standing[index], now);
        const last = edges[index];
        if (
            !last ||
            last.lantern !== lantern ||
            last.outAtSeconds !== outAtSeconds ||
            last.x !== x ||
            last.z !== z ||
            edge < last.edge
        )
            isDue = true;
        const next = (edges[index] ??= { lantern, x, z, outAtSeconds, edge });
        next.lantern = lantern;
        next.x = x;
        next.z = z;
        next.outAtSeconds = outAtSeconds;
        next.edge = edge;
    }
    edges.length = standing.length;
    previous.tick = tick;
    if (!isDue) isDue = isAnyHeld(world);
    // Drain the changes even when a full return pass is already due.
    readEach(world, changedGone, (_traits, piece) => {
        if (isDue) return;
        const at = piece.get(TransformTrait)?.position;
        if (!at || !isTaken(piece, at.x, at.z, now)) isDue = true;
    });
    return isDue;
}

/** Takes each home piece placed this step inside a standing sweep of its
 *  lantern's, whatever placed it: a hammer, a play tool or a night's
 *  restoration. It links a piece placed after the home's settle to its
 *  lantern first, as that settle would. */
export function takePlacedPieces(step: AuthoritativeStep) {
    readHomeFades(step.world, standing);
    if (standing.length === 0) return;
    const now = readUnixSeconds(step);
    for (const { record } of readEvents(step, PiecePlacedEvent)) {
        const piece = record.piece;
        const trait = piece?.get(PieceTrait);
        const at = piece?.get(TransformTrait)?.position;
        if (
            !piece ||
            !trait ||
            !at ||
            trait.isStored ||
            !isHomePiece(trait.piece) ||
            piece.has(HomeGoneTrait)
        )
            continue;
        linkPieceLantern(step, piece);
        if (isTaken(piece, at.x, at.z, now)) takePiece(step, piece);
    }
}

//  The pieces one pass changes, gathered before it writes.
const leaving: Entity[] = [];
const returning: Entity[] = [];

/** Takes each home piece an edge has passed, of the standing sweeps'
 *  lanterns' own lists. `returnHomes` returns each gone piece no edge
 *  holds any more, such as one a room's restart kept gone. */
function takeLeaving(step: AuthoritativeStep, now: number) {
    leaving.length = 0;
    if (standing.length > 0)
        for (const [lantern, list] of readLanternLists(step))
            for (const piece of list) {
                //  A return or a link back lists the piece again.
                if (
                    !piece.isAlive() ||
                    piece.has(HomeGoneTrait) ||
                    readPieceLantern(piece) !== lantern
                ) {
                    list.delete(piece);
                    continue;
                }
                const record = piece.get(PieceTrait);
                const at = piece.get(TransformTrait)?.position;
                if (
                    !record ||
                    !at ||
                    record.isStored ||
                    !isHomePiece(record.piece)
                )
                    continue;
                if (isTaken(piece, at.x, at.z, now)) leaving.push(piece);
            }
    if (leaving.length > 1) sortByWalk(step.world, leaving);
    for (const piece of leaving) takePiece(step, piece);
}

//  The pieces one pass takes, by membership, for the walk that orders them.
const leavingNow = new Set<Entity>();

/** Puts `list`, pieces of `world`, in the order the world's walk of its
 *  pieces meets them, the order the gone pieces' walk then returns them
 *  in. The return meets their boxes in that order, so where two return
 *  into one character, it decides where the character goes. A tick that
 *  takes one piece walks nothing. */
function sortByWalk(world: World, list: Entity[]) {
    leavingNow.clear();
    for (const piece of list) leavingNow.add(piece);
    list.length = 0;
    readEach(world, pieces, (_traits, piece) => {
        if (leavingNow.has(piece)) list.push(piece);
    });
    leavingNow.clear();
}

const Added = createAdded();
const Changed = createChanged();
const Removed = createRemoved();
//  Each piece linked to a lantern, linked anew, or returned since the last read.
const linked = createQuery(
    Or(
        Added(LanternPieceTrait),
        Changed(LanternPieceTrait),
        Removed(HomeGoneTrait),
    ),
    LanternPieceTrait,
);
//  A build of the lists drops the links the query heard.
const dropLink = () => undefined;

/** The pieces of each standing sweep's lantern on one world, and what
 *  they were read for. Reading every piece in the world each tick of a
 *  night cost the room a steady walk of every home's pieces. */
interface LanternLists {
    /** Each lantern's standing pieces: those linked when the lists were
     *  built, then each linked or returned since. */
    byLantern: Map<Entity, Set<Entity>>;
    /** The sweeps they were built for, by lantern and bell. */
    sweeps: { lantern: Entity | null; outAtSeconds: number }[];
    /** The world's tick at their last read. */
    tick: number;
}
const listsByWorld = new WeakMap<World, LanternLists>();

/** The standing sweeps' lanterns' pieces on `step`'s world. They are built
 *  by one walk of the world's pieces for each set of sweeps, and a piece
 *  linked or returned since is added as its change is heard.
 *  A world whose tick is not the next one, as after a checkpoint restore
 *  or a gap between sweeps, builds them again, as a fresh world does. */
function readLanternLists(step: AuthoritativeStep) {
    const world = step.world;
    const tick = readTickIndex(readWorldTick(world));
    const held = listsByWorld.get(world);
    const lists =
        // eslint-disable-next-line engine/tick-count -- rebuild a cache after a discontinuous step.
        held && tick === held.tick + 1 && isListedFor(held, standing)
            ? held
            : buildLanternLists(world, tick);
    if (lists === held)
        readEach(world, linked, ([link], piece) => {
            if (link.lantern && !piece.has(HomeGoneTrait))
                lists.byLantern.get(link.lantern)?.add(piece);
        });
    lists.tick = tick;
    return lists.byLantern;
}

/** The standing sweeps' lanterns' lists of `world`'s pieces, by one walk
 *  of them all, kept for the world. */
function buildLanternLists(world: World, tick: number): LanternLists {
    //  The walk reads each link the query heard.
    readEach(world, linked, dropLink);
    const byLantern = new Map<Entity, Set<Entity>>();
    for (const { lantern } of standing)
        if (lantern) byLantern.set(lantern, new Set());
    readEach(world, pieces, (_traits, piece) => {
        if (piece.has(HomeGoneTrait)) return;
        const lantern = readPieceLantern(piece);
        if (lantern) byLantern.get(lantern)?.add(piece);
    });
    const lists: LanternLists = {
        byLantern,
        sweeps: standing.map(({ lantern, outAtSeconds }) => ({
            lantern,
            outAtSeconds,
        })),
        tick,
    };
    listsByWorld.set(world, lists);
    return lists;
}

/** Whether `lists` were built for `fades`, the same sweeps in the same
 *  order. */
function isListedFor(lists: LanternLists, fades: readonly HomeFade[]) {
    return (
        lists.sweeps.length === fades.length &&
        lists.sweeps.every(
            (sweep, index) =>
                sweep.lantern === fades[index].lantern &&
                sweep.outAtSeconds === fades[index].outAtSeconds,
        )
    );
}

/** Whether a standing sweep of `piece`'s own lantern has taken it, at
 *  `x`, `z`. */
function isTaken(piece: Entity, x: number, z: number, now: number) {
    const lantern = readPieceLantern(piece);
    if (!lantern) return false;
    for (const fade of standing)
        if (fade.lantern === lantern && isTakenBy(fade, x, z, now)) return true;
    return false;
}

const noColliders: readonly HomeCollider[] = [];

/** `piece`'s colliders as its kit declares them. */
function readDeclaredColliders(piece: Entity): readonly HomeCollider[] {
    const name = piece.get(PieceTrait)?.piece ?? "";
    return isHomePiece(name) ? readHomeColliders(name) : noColliders;
}

/** The layers a home piece's body meets as its kit declares it: every
 *  one, which a return gives back. `kit.test.ts` holds the kit to it. */
const declaredBodyMask = null;

/** Takes `piece` for the night: its body meets nothing, one write for all
 *  its colliders, and its press and its creatures' aim go, kept on its
 *  `HomeGoneTrait` for its return. Its wall mark stays, which the night's
 *  route reads past a gone piece. The engine's press and aim read no gone
 *  mark, so those two traits go. */
export function takePiece(step: AuthoritativeStep, piece: Entity) {
    const lantern = readPieceLantern(piece);
    if (lantern)
        listsByWorld.get(step.world)?.byLantern.get(lantern)?.delete(piece);
    setBody(step, piece, { collisionMask: [] });
    const interact = piece.get(InteractTrait);
    const targetable = piece.get(TargetableTrait);
    addTrait(step, piece, HomeGoneTrait, {
        hadInteract: interact !== undefined,
        prompt: interact?.prompt ?? "",
        radius: interact?.radius ?? 0,
        targets: interact?.targets ?? "controlled-characters",
        hadTargetable: targetable !== undefined,
        faction: targetable?.faction ?? Faction.Friendly,
        hadWall: piece.has(HomeWallTrait),
    });
    holdKiln(step, piece, readUnixSeconds(step));
    holdTable(step, piece, readUnixSeconds(step));
    if (interact) removeTrait(step, piece, InteractTrait);
    if (targetable) removeTrait(step, piece, TargetableTrait);
}

/** Returns `piece` as it went: its body meeting what its kit declares,
 *  its colliders as declared with a door's leaf open or shut as it stood,
 *  its press and its aim. `clearReturns` moves the characters it would
 *  meet first. */
export function returnPiece(step: AuthoritativeStep, piece: Entity) {
    const held = piece.get(HomeGoneTrait);
    if (!held) return;
    //  Copied: the record ends with the trait.
    const kept = { ...held };
    const doorRecord = piece.get(DoorTrait);
    const door = doorRecord && { ...doorRecord };
    if (readTrait(piece, BodyTrait)?.collisionMask !== declaredBodyMask)
        setBody(step, piece, { collisionMask: declaredBodyMask });
    //  A collider is written only where it stands otherwise, as one a
    //  sweep before the body's write turned to a trigger does.
    const live = readTrait(piece, ColliderTrait)?.colliders;
    readDeclaredColliders(piece).forEach((collider, index) => {
        const trigger =
            door && index === door.leaf
                ? door.isOpen
                : (collider.trigger ?? false);
        const collisionMask = collider.collisionMask ?? null;
        const current = live?.[index];
        if (
            current &&
            current.trigger === trigger &&
            current.collisionMask === collisionMask
        )
            return;
        setCollider(step, piece, { trigger, collisionMask }, { index });
    });
    removeTrait(step, piece, HomeGoneTrait);
    if (piece.has(HomeHeldTrait)) removeTrait(step, piece, HomeHeldTrait);
    if (kept.hadInteract)
        addTrait(step, piece, InteractTrait, {
            prompt: door
                ? door.isOpen
                    ? doorPrompts.open
                    : doorPrompts.shut
                : kept.prompt,
            radius: kept.radius,
            targets: kept.targets,
            distanceTolerance: homePressTolerance,
        });
    if (kept.hadTargetable)
        addTrait(step, piece, TargetableTrait, { faction: kept.faction });
    if (kept.hadWall && !piece.has(HomeWallTrait))
        addTrait(step, piece, HomeWallTrait);
}

/** Metres a moved character stands clear of a returned piece's face. */
const clearMargin = 0.05;
/** Metres at most a returning piece moves a character: a place further
 *  is past something the search did not know of, such as another wall. */
const maxReturnDisplacement = 1.5;

/** The index of `piece`'s collider that meets no character when it
 *  returns, a door's open leaf, or -1. */
function readOpenLeaf(piece: Entity): number {
    const door = piece.get(DoorTrait);
    return door?.isOpen ? door.leaf : -1;
}

//  What one return pass reads and keeps, reused from pass to pass.
const returnable: Entity[] = [];
const returningBoxes: PlacedBox[] = [];
const heldPieces = new Set<Entity>();
const startFeet = new Vector3();
const landedFeet = new Vector3();

/** Of `returning`, the pieces that may return this pass, each character,
 *  a player's or a creature's, whose capsule one would meet first moved
 *  once to the nearest place clear of them all and of the world. Where no
 *  place is clear, the pieces that character stands in stay gone until it
 *  steps out, so a return never shuts anyone in, and the character is
 *  left as it was. */
function clearReturns(step: AuthoritativeStep, returning: readonly Entity[]) {
    returnable.length = 0;
    if (returning.length === 0) return returnable;
    const boxes = returningBoxes;
    boxes.length = 0;
    for (const piece of returning) {
        const transform = piece.get(TransformTrait);
        if (!transform) continue;
        placeBoxes(
            transform.position,
            transform.rotation,
            readDeclaredColliders(piece),
            piece,
            boxes,
            boxPool,
            readOpenLeaf(piece),
        );
    }
    const held = heldPieces;
    held.clear();
    //  Every character, a player's or a creature's, which the engine's
    //  recovery would leave inside a wall with a returning chest behind it.
    readEach(step.world, characters, ([, { position: at }], character) => {
        const feet = startFeet.set(at.x, at.y, at.z);
        const capsule = readCapsuleNow(character);
        if (!holdsAny(boxes, feet, capsule, held, false)) return;
        const place = findClearAmong(feet, boxes, capsule).find((each) =>
            isPlaceClear(step, character, feet, each, boxes, capsule),
        );
        if (!place) {
            holdsAny(boxes, feet, capsule, held, true);
            return;
        }
        //  Its speed kept, as a nudge out of a wall's way should.
        teleport(step, character, { position: place });
        //  The preview reads the teleport's own placing, so this holds
        //  only what a change to that placing would leave it in.
        const landed = character.get(TransformTrait)?.position;
        if (landed)
            holdsAny(boxes, landedFeet.copy(landed), capsule, held, true);
    });
    for (const piece of returning) if (!held.has(piece)) returnable.push(piece);
    returningBoxes.length = 0;
    return returnable;
}

/** Whether a capsule from `feet` meets any of `boxes`, adding each piece
 *  it meets to `held` where `isHolding`. */
function holdsAny(
    boxes: readonly PlacedBox[],
    feet: Vector3,
    capsule: CharacterCapsuleSize,
    held: Set<Entity>,
    isHolding: boolean,
) {
    let isMet = false;
    for (const box of boxes) {
        if (!isCapsuleOverlappingBox(feet, box, capsule)) continue;
        isMet = true;
        if (!isHolding) return true;
        if (box.piece) held.add(box.piece);
    }
    return isMet;
}

//  Where a teleport to a place stands the feet, written in place.
const placedFeet = new Vector3();

/** Whether a teleport of `character` from `feet` to `place` would stand
 *  its `capsule` clear, read before anything moves. The feet go where the
 *  teleport puts them: inside the ground's edge by the body's radius,
 *  and onto the ground where the place is under it. Those feet must stand
 *  within `maxReturnDisplacement` of `feet` and meet none of `boxes`, the
 *  returning pieces, whose bodies still meet nothing, and the
 *  teleport's own test of the world, the ground's baked rocks and trees
 *  included, must find them clear. */
function isPlaceClear(
    step: AuthoritativeStep,
    character: Entity,
    feet: Vector3,
    place: Vector3,
    boxes: readonly PlacedBox[],
    capsule: CharacterCapsuleSize,
) {
    readPlacedFeet(step.world, character, place, placedFeet);
    return (
        placedFeet.distanceTo(feet) <= maxReturnDisplacement &&
        boxes.every(
            (box) => !isCapsuleOverlappingBox(placedFeet, box, capsule),
        ) &&
        isCharacterClearAt(step.world, character, place)
    );
}

//  The world's ground, the first, as a teleport stands a character on it.
const grounds = createQuery(GroundTrait);

/** Where `teleport` stands `character`'s feet for `place`, into `out`:
 *  inside the ground's edge by its body's radius, and on the ground where
 *  `place` is under it, as the engine's placement does.
 *  ponytail: a copy of the engine's placement, which no export previews;
 *  a teleport preview that answers the feet would replace it. */
function readPlacedFeet(
    world: World,
    character: Entity,
    place: Vector3,
    out: Vector3,
) {
    out.copy(place);
    let surface: GroundSurface | undefined;
    //  The read hands the store's live surface typed read-only, as the
    //  engine's own walk of the grounds casts it.
    readEach(world, grounds, ([ground]) => {
        surface ??= (ground.surface ?? undefined) as GroundSurface | undefined;
    });
    if (!surface) return out;
    const { radius } = readCharacterCapsule(character);
    const edgeX = surface.width / 2 - radius;
    const edgeZ = surface.depth / 2 - radius;
    out.x = MathUtils.clamp(out.x, -edgeX, edgeX);
    out.z = MathUtils.clamp(out.z, -edgeZ, edgeZ);
    if (surface.isGroundAt(out))
        out.y = Math.max(out.y, surface.readHeightAt(out));
    return out;
}

const boxPool: PlacedBox[] = [];
const along = new Vector3();
const nearest = new Vector3();
const exit = new Vector3();

/** Each way out of `box` for a capsule whose axis stands at `inside`, in
 *  the box's frame: its four sides, its top and its bottom, the metres
 *  each needs to clear the box by the capsule's size. */
function listWays(
    inside: Vector3,
    { half }: PlacedBox,
    capsule: CharacterCapsuleSize,
) {
    const x = half.x + capsule.radius;
    const y = half.y + capsule.height / 2;
    const z = half.z + capsule.radius;
    return [
        { size: x - inside.x, axis: 0, sign: 1 },
        { size: x + inside.x, axis: 0, sign: -1 },
        { size: z - inside.z, axis: 2, sign: 1 },
        { size: z + inside.z, axis: 2, sign: -1 },
        { size: y - inside.y, axis: 1, sign: 1 },
        { size: y + inside.y, axis: 1, sign: -1 },
    ];
}

/** `place` moved out of `box` by `way`, past it by the margin. */
function moveOut(
    place: Vector3,
    box: PlacedBox,
    way: { size: number; axis: number; sign: number },
) {
    exit.set(0, 0, 0).setComponent(
        way.axis,
        way.sign * (way.size + clearMargin),
    );
    return place.clone().add(exit.applyQuaternion(box.turn));
}

/** `place` moved straight away from `box` along the normal where the
 *  capsule's axis comes nearest it, past it by the margin, as a corner's
 *  shortest way out runs: undefined where the axis runs through the box,
 *  which has no such normal. */
function moveAlongNormal(
    place: Vector3,
    box: PlacedBox,
    capsule: CharacterCapsuleSize,
) {
    const distance = measureAxisToBox(place, box, capsule, along);
    if (distance <= 1e-6) return undefined;
    nearest.set(
        MathUtils.clamp(along.x, -box.half.x, box.half.x),
        MathUtils.clamp(along.y, -box.half.y, box.half.y),
        MathUtils.clamp(along.z, -box.half.z, box.half.z),
    );
    exit.subVectors(along, nearest)
        .normalize()
        .multiplyScalar(capsule.radius + clearMargin - distance)
        .applyQuaternion(box.turn);
    return place.clone().add(exit);
}

/** `place` moved by the shortest way out of each box it meets, three
 *  passes over, so a way out of one box into another is found again, or
 *  undefined where it still meets one. */
function settleClear(
    place: Vector3,
    boxes: readonly PlacedBox[],
    capsule: CharacterCapsuleSize,
) {
    let at = place;
    for (let pass = 0; pass < 3; pass++) {
        let isMoved = false;
        for (const box of boxes) {
            const inside = readInside(at, box, capsule);
            if (!inside) continue;
            const way = listWays(inside, box, capsule).reduce((best, each) =>
                each.size < best.size ? each : best,
            );
            at = moveOut(at, box, way);
            isMoved = true;
        }
        if (!isMoved) return at;
    }
    return undefined;
}

/** A box's own axes that may lie along the ground once it turns. */
const groundAxes = [new Vector3(1, 0, 0), new Vector3(0, 0, 1)];
const flat = new Vector3();
const up = new Vector3();
/** Metres between two tries of a walk out along the ground. */
const walkStep = 0.05;

/** `place` fallen onto what holds it, the margin over a box's top, or
 *  no lower than `start`, the height the feet stood at: undefined where
 *  the feet would meet a box there. A place at or under `start` stays as
 *  its way out put it, as a step down from under a floor does. */
function dropClear(
    place: Vector3,
    start: Vector3,
    boxes: readonly PlacedBox[],
    capsule: CharacterCapsuleSize,
) {
    const isClear = (at: Vector3) =>
        boxes.every((box) => !isCapsuleOverlappingBox(at, box, capsule));
    if (!isClear(place)) return undefined;
    const landed = place.clone();
    while (landed.y > start.y) {
        const was = landed.y;
        landed.y = Math.max(start.y, was - walkStep);
        if (isClear(landed)) continue;
        //  The top it meets, found to a millimetre, and the margin over it.
        let clear = was;
        let met = landed.y;
        while (clear - met > 1e-3) {
            landed.y = (clear + met) / 2;
            if (isClear(landed)) clear = landed.y;
            else met = landed.y;
        }
        landed.y = Math.min(place.y, clear + clearMargin);
        if (!isClear(landed)) landed.y = clear;
        break;
    }
    return landed;
}

//  A walk's probe, written in place: only a clear place is copied out.
const probe = new Vector3();

/** `start` walked along the ground by `direction` times `sign`, in steps,
 *  to the first place clear of every box, and the margin past it where
 *  that stays clear and within the farthest a return moves anyone, or
 *  undefined within that farthest. */
function walkClear(
    start: Vector3,
    direction: Vector3,
    sign: number,
    boxes: readonly PlacedBox[],
    capsule: CharacterCapsuleSize,
) {
    const isClear = (at: Vector3) =>
        boxes.every((box) => !isCapsuleOverlappingBox(at, box, capsule));
    //  By step count, so the last probe stands at the cap, not a sum's
    //  rounding past it. Where a world position's rounding still puts it
    //  past, it stands a nanometre in.
    const steps = Math.ceil(maxReturnDisplacement / walkStep - 1e-9);
    for (let index = 1; index <= steps; index++) {
        const distance = Math.min(index * walkStep, maxReturnDisplacement);
        probe.copy(start).addScaledVector(direction, sign * distance);
        if (probe.distanceTo(start) > maxReturnDisplacement)
            probe
                .copy(start)
                .addScaledVector(direction, sign * (distance - 1e-9));
        if (!isClear(probe)) continue;
        const place = probe.clone();
        if (distance + clearMargin > maxReturnDisplacement) return place;
        probe.addScaledVector(direction, sign * clearMargin);
        return isClear(probe) ? place.copy(probe) : place;
    }
    return undefined;
}

/** Where feet at `start` may move for `capsule` to stand clear of every
 *  box of `boxes`, the nearest first: empty where it stands clear already.
 *  Each starts by one way out of the first box the capsule meets: along
 *  its nearest normal, by a side, the top or the bottom. */
function findClearAmong(
    start: Vector3,
    boxes: readonly PlacedBox[],
    capsule: CharacterCapsuleSize,
): Vector3[] {
    let met: PlacedBox | undefined;
    let inside: Vector3 | undefined;
    for (const box of boxes) {
        inside = readInside(start, box, capsule);
        met = box;
        if (inside) break;
    }
    if (!met || !inside) return [];
    const starts = listWays(inside, met, capsule).map((way) =>
        moveOut(start, met, way),
    );
    const normal = moveAlongNormal(start, met, capsule);
    if (normal) starts.push(normal);
    const candidates: Vector3[] = [];
    for (const each of starts) {
        const place = settleClear(each, boxes, capsule);
        if (place) candidates.push(place);
    }
    //  The ways out of a tilted box lead off the ground, as from under a
    //  ramp: walking out along the ground is offered beside them, for each
    //  tilted box the feet meet, whichever the search met first.
    for (const box of boxes) {
        if (Math.abs(up.set(0, 1, 0).applyQuaternion(box.turn).y) >= 0.9999)
            continue;
        if (!isCapsuleOverlappingBox(start, box, capsule)) continue;
        for (const axis of groundAxes) {
            flat.copy(axis).applyQuaternion(box.turn).setY(0);
            if (flat.lengthSq() < 1e-6) continue;
            flat.normalize();
            for (const sign of [1, -1]) {
                const place = walkClear(start, flat, sign, boxes, capsule);
                if (place) candidates.push(place);
            }
        }
    }
    //  Each where its feet come to rest, so a way out that leaves them in
    //  the air ranks where they fall, or goes where they fall back in.
    const places: Vector3[] = [];
    for (const each of candidates) {
        const landed = dropClear(each, start, boxes, capsule);
        if (landed) places.push(landed);
    }
    return places.sort(
        (a, b) => a.distanceToSquared(start) - b.distanceToSquared(start),
    );
}

/** Where feet standing at `feet` may move for `capsule` to stand clear of
 *  each box of `colliders`, placed at `at` turned by `rotation`, the
 *  nearest first: empty where it stands clear already. */
export function findClearPlaces(
    feet: { x: number; y: number; z: number },
    at: { x: number; y: number; z: number },
    rotation: { x: number; y: number; z: number; w: number },
    colliders: readonly HomeCollider[],
    capsule: CharacterCapsuleSize = keeperCapsule,
): Vector3[] {
    return findClearAmong(
        new Vector3(feet.x, feet.y, feet.z),
        placeBoxes(at, rotation, colliders),
        capsule,
    );
}
