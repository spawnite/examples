import {
    addTrait,
    createQuery,
    removeTrait,
    readTickIndex,
    defineCommand,
    definePlugin,
    defineSystem,
    defineTrait,
    findEntity,
    isRoomKind,
    number,
    oneOf,
    onTraitChange,
    onTraitRemove,
    Phase,
    Reach,
    readCommands,
    setTrait,
    spawn,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { room } from "../room";
import { isPrivateMatch } from "../lobby/matchRoomRecord";
import { isAnyCourtInMatch } from "../rules/matchState";
import {
    findTuningRecordProblems,
    findTuningValueProblem,
    readPresetTuning,
    TuningPreset,
    tuningDefaults,
    tuningEntries,
    tuningKeys,
    TuningGroup,
    type Tuning,
    type TuningEntry,
    type TuningKey,
} from "./defaults";

//  The tuning record: every number of the game, seen by every page, so the
//  room's systems and the page's predicted car read the same values. The
//  room alone writes it, from the creator's commands. It sits on an entity
//  of its own, since a trait of the world entity reaches no page in a room.

/** Every tuning number, by key, on the tuning entity the room spawns. Plain
 *  room state the predicted systems read: a change reaches every page with
 *  the next send. */
export const TuningTrait = defineTrait(
    "courtTuning",
    { ...tuningDefaults },
    { reach: Reach.Everyone },
);

const tuningRecords = createQuery(TuningTrait);

/** The entity that holds the tuning record, or undefined before the room
 *  spawns it or before the page holds it: what `setTrait` writes to. */
export function findTuningEntity(world: World): Entity | undefined {
    return findEntity(world, tuningRecords);
}

/** The world's tuning record, or the defaults before the world holds one,
 *  such as on a page the room has not reached yet. One copy a world until
 *  the record changes, so a reader every frame takes no copy of it. */
export function readTuning(world: World): Readonly<Tuning> {
    const held = snapshots.get(world);
    if (held?.tuning) return held.tuning;
    //  A copy of its own: the record a get hands holds only until the
    //  system that read it returns.
    const record = findTuningEntity(world)?.get(TuningTrait);
    if (!record) return tuningDefaults;
    const tuning = Object.freeze({ ...record });
    if (held) held.tuning = tuning;
    return tuning;
}

/** A world's copies of the tuning record, as read and as applied. */
interface TuningSnapshots {
    tuning?: Readonly<Tuning>;
    applied?: Readonly<Tuning>;
}

//  A koota `get` copies the whole record, about 4 KB, and the page read
//  it about a dozen times a frame (alloc census, 2026-12-03). A change
//  drops the copies: a page lands one outside any system, so it hears it
//  at once, and this file's writers, whose own system would hear it only
//  as it returns, drop them as they write. A world the plugin's setup has
//  not watched keeps no copy.
const snapshots = new WeakMap<World, TuningSnapshots>();

/** Watches `world`'s tuning record for the copies, from the plugin's
 *  setup, which runs again after a reset of the world: returns the call
 *  that stops it. A copy is kept only of a record the world holds, so a
 *  record that arrives later is read as it lands, with no add to hear. */
function watchTuningCopies(world: World) {
    const held: TuningSnapshots = {};
    snapshots.set(world, held);
    const drop = () => dropSnapshots(world);
    const stops = [TuningTrait, AppliedArenaTrait].flatMap((trait) => [
        onTraitRemove(world, trait, drop),
        onTraitChange(world, trait, drop),
    ]);
    return () => {
        for (const stop of stops) stop();
        if (snapshots.get(world) === held) snapshots.delete(world);
    };
}

/** Lets `world`'s copies go, so the next read takes the record again. */
function dropSnapshots(world: World) {
    const held = snapshots.get(world);
    if (!held) return;
    held.tuning = undefined;
    held.applied = undefined;
}

/** How many times the record was written, beside it on the tuning
 *  entity: the hit readout shows it, so two hits are compared under known
 *  numbers. `resetRevision` moves only with a write to a key that resets a
 *  drill, as `isDrillResetKey` names them. The arena's keys are staged
 *  until a rebuild, and `isRebuildPending` asks the arena for one when a
 *  preset changed them. */
export const TuningRevisionTrait = defineTrait(
    "courtTuningRevision",
    { revision: 0, resetRevision: 0, isRebuildPending: false },
    { reach: Reach.Everyone },
);

/** The tuning record's revisions, 0 before the world holds the record. */
export function readTuningRevision(world: World): {
    revision: number;
    resetRevision: number;
} {
    const held = findTuningEntity(world)?.get(TuningRevisionTrait);
    return {
        revision: held?.revision ?? 0,
        resetRevision: held?.resetRevision ?? 0,
    };
}

/** Whether a change to `key` resets a drill as it lands: the ball's
 *  gravity, which a set's flight is solved for. An arena key resets it
 *  through the rebuild that applies it. */
export function isDrillResetKey(key: TuningKey) {
    return key === "ballGravity";
}

/** Whether `key` changes only what a page draws. */
function isViewKey(key: TuningKey) {
    return (tuningEntries[key] as TuningEntry).isView === true;
}

/** Whether `key` is the arena's: staged until a rebuild applies it. */
function isArenaKey(key: TuningKey) {
    return tuningEntries[key].group === TuningGroup.Arena;
}

/** The arena's keys, which the court applies only on a rebuild. */
const arenaKeys = tuningKeys.filter(isArenaKey);

/** The arena's keys of `record`. */
function pickArenaKeys(record: Readonly<Tuning>) {
    return Object.fromEntries(arenaKeys.map((key) => [key, record[key]]));
}

/** The arena's keys as the last rebuild applied them, beside the record
 *  on the tuning entity: the court as it stands, which every reader of a
 *  spawn, a hold or the court's size reads, whatever the panel stages. */
export const AppliedArenaTrait = defineTrait(
    "courtAppliedArena",
    pickArenaKeys(tuningDefaults),
    { reach: Reach.Everyone },
);

/** The tuning record with the arena's keys as the court stands: a staged
 *  key reads as last applied. */
export function readAppliedTuning(world: World): Readonly<Tuning> {
    const held = snapshots.get(world);
    if (held?.applied) return held.applied;
    const tuning = readTuning(world);
    const record = findTuningEntity(world);
    const arena = record?.get(AppliedArenaTrait);
    if (!arena) return tuning;
    const merged = Object.freeze({ ...tuning, ...arena });
    if (held) held.applied = merged;
    return merged;
}

/** One key of the record as the court stands, an arena key as applied,
 *  for a reader every tick that needs no whole record. */
export function readAppliedKey(world: World, key: TuningKey): number {
    return readAppliedTuning(world)[key];
}

/** Applies the record's staged arena keys, on the creator's Rebuild
 *  arena, before the court is built from them. */
export function applyStagedArena(step: AuthoritativeStep) {
    const record = findTuningEntity(step.world);
    const tuning = record?.get(TuningTrait);
    if (!record || !tuning) return;
    setTrait(step, record, AppliedArenaTrait, pickArenaKeys(tuning));
    dropSnapshots(step.world);
}

/** Whether a preset asked the arena for a rebuild it has not made yet. */
export function isArenaRebuildPending(world: World) {
    return (
        findTuningEntity(world)?.get(TuningRevisionTrait)?.isRebuildPending ??
        false
    );
}

/** Marks the preset's rebuild made, on the arena's rebuild. */
export function clearArenaRebuild(step: AuthoritativeStep) {
    const record = findTuningEntity(step.world);
    if (record?.get(TuningRevisionTrait)?.isRebuildPending)
        setTrait(step, record, TuningRevisionTrait, {
            isRebuildPending: false,
        });
}

/** Whether the world is a match room, which takes no creator's tool: the
 *  tuning, the arena's rebuild and the drills are practice's alone. */
export function isMatchRoom(world: World) {
    const match = room.kinds?.match;
    return match !== undefined && isRoomKind(world, match);
}

/** Production contests, including the private match on the lobby's court. */
export function isProductionMatch(world: World): boolean {
    return isMatchRoom(world) || isPrivateMatch(world);
}

/** The trial's values and applied arena survive a private contest and its rematches. */
const PrivateTrialTuningTrait = defineTrait(
    "courtPrivateTrialTuning",
    () => ({
        tuning: { ...tuningDefaults },
        arena: pickArenaKeys(tuningDefaults),
        isRebuildPending: false,
        startTick: 0,
    }),
    { reach: Reach.Authority },
);

export function preparePrivateTuning(step: AuthoritativeStep): boolean {
    const record = findTuningEntity(step.world);
    const tuning = record?.get(TuningTrait);
    const applied = record?.get(AppliedArenaTrait);
    const revision = record?.get(TuningRevisionTrait);
    if (!record || !tuning || !applied || !revision) return false;
    const startTick = readTickIndex(step.tick);
    const prior = record.get(PrivateTrialTuningTrait);
    if (prior) {
        // A rematch keeps the original trial snapshot and waits one tick for the old bots to leave.
        setTrait(step, record, PrivateTrialTuningTrait, {
            ...prior,
            tuning: { ...prior.tuning },
            arena: { ...prior.arena },
            startTick,
        });
        return true;
    }
    addTrait(step, record, PrivateTrialTuningTrait, {
        tuning: { ...tuning },
        arena: { ...applied },
        isRebuildPending: revision.isRebuildPending,
        startTick,
    });
    const stockArena = pickArenaKeys(tuningDefaults);
    const rebuilds =
        revision.isRebuildPending ||
        arenaKeys.some((key) => applied[key] !== stockArena[key]);
    setTrait(step, record, TuningTrait, { ...tuningDefaults });
    setTrait(step, record, AppliedArenaTrait, stockArena);
    setTrait(step, record, TuningRevisionTrait, {
        revision: revision.revision + 1,
        resetRevision: revision.resetRevision + 1,
        isRebuildPending: rebuilds,
    });
    dropSnapshots(step.world);
    return true;
}

export function isPrivateTuningReady(step: AuthoritativeStep): boolean {
    const trial = findTuningEntity(step.world)?.get(PrivateTrialTuningTrait);
    return (
        !!trial &&
        readTickIndex(step.tick) > trial.startTick &&
        !isArenaRebuildPending(step.world)
    );
}

/** Applies the trial's staged and actual values separately, like a preset and arena rebuild. */
export function restorePrivateTuning(step: AuthoritativeStep) {
    const record = findTuningEntity(step.world);
    const prior = record?.get(PrivateTrialTuningTrait);
    const revision = record?.get(TuningRevisionTrait);
    const applied = record?.get(AppliedArenaTrait);
    if (!record || !prior || !revision || !applied) return;
    const rebuilds =
        prior.isRebuildPending ||
        arenaKeys.some((key) => prior.arena[key] !== applied[key]);
    setTrait(step, record, TuningTrait, { ...prior.tuning });
    setTrait(step, record, AppliedArenaTrait, { ...prior.arena });
    setTrait(step, record, TuningRevisionTrait, {
        revision: revision.revision + 1,
        resetRevision: revision.resetRevision + 1,
        isRebuildPending: rebuilds,
    });
    removeTrait(step, record, PrivateTrialTuningTrait);
    dropSnapshots(step.world);
}

/** Spawns the tuning entity at the defaults, on the room's first tick. */
function standTuning(step: AuthoritativeStep) {
    if (findTuningEntity(step.world)) return;
    spawn(step, {
        traits: [TuningTrait, TuningRevisionTrait, AppliedArenaTrait],
    });
}

/** Why the room refused a creator's tuning command. */
export enum TuningRefusal {
    /** The value is outside its key's range, a switch other than 0 or 1,
     *  or a count that is not whole. */
    OutOfRange = "out-of-range",
    /** The record it writes puts a pair of keys out of order, such as the
     *  roll's peak past the strike window's end. */
    OutOfOrder = "out-of-order",
    /** The room has not stood the tuning record yet. */
    NoRecord = "no-record",
    /** The match protects the tuning this command would change. */
    InMatch = "in-match",
}

const refusals = Object.values(TuningRefusal);

/** The widest any key's range runs: the field's own bounds, inside which
 *  the handler checks the key's range and answers `out-of-range`. */
const valueBounds = tuningKeys.reduce(
    ([low, high], key) => [
        Math.min(low, tuningEntries[key].min),
        Math.max(high, tuningEntries[key].max),
    ],
    [0, 0],
);

/** A refusal's detail holds at most 64 characters. */
function shortDetail(text: string) {
    return text.length <= 64 ? text : `${text.slice(0, 63)}…`;
}

/** Answers each creator's tuning command of this step, in the order sent:
 *  a value is checked against its key's range and the whole record against
 *  its ordered pairs before the record is written. */
function takeTuningCommands(step: AuthoritativeStep) {
    const { setTuning, applyTuningPreset } = tuning.commands;
    for (const command of readCommands(step, [setTuning, applyTuningPreset])) {
        if (isProductionMatch(step.world)) {
            command.refuse(TuningRefusal.InMatch);
            continue;
        }
        const record = findTuningEntity(step.world);
        const current = record?.get(TuningTrait);
        if (!record || !current) {
            command.refuse(TuningRefusal.NoRecord);
            continue;
        }
        let next: Tuning;
        //  A direct write of a view's switch keeps the revision: it changes
        //  what a page draws, never a hit. Every other write moves it.
        let isViewWrite = false;
        if (command.key === "setTuning") {
            const { key, value } = command.payload;
            isViewWrite = isViewKey(key);
            const problem = findTuningValueProblem(key, value);
            if (problem) {
                command.refuse(TuningRefusal.OutOfRange, shortDetail(problem));
                continue;
            }
            next = { ...current, [key]: value };
        } else next = readPresetTuning(command.payload.preset);
        const [problem] = findTuningRecordProblems(next);
        if (problem) {
            command.refuse(TuningRefusal.OutOfOrder, shortDetail(problem));
            continue;
        }
        //  A slider's arena key waits for Rebuild arena. A preset's applies
        //  at once, against the court as it stands, so the panel and the
        //  court agree, and a later write of this tick stays staged.
        const applied = record.get(AppliedArenaTrait);
        const rebuilds =
            command.key === "applyTuningPreset" &&
            arenaKeys.some((key) => next[key] !== applied?.[key]);
        if (
            (next.ballRadius !== current.ballRadius || rebuilds) &&
            isAnyCourtInMatch(step.world)
        ) {
            command.refuse(TuningRefusal.InMatch);
            continue;
        }
        const { revision, resetRevision } = readTuningRevision(step.world);
        const resets = tuningKeys.some(
            (key) => isDrillResetKey(key) && next[key] !== current[key],
        );
        setTrait(step, record, TuningTrait, next);
        if (rebuilds)
            setTrait(step, record, AppliedArenaTrait, pickArenaKeys(next));
        dropSnapshots(step.world);
        setTrait(step, record, TuningRevisionTrait, {
            revision: revision + (isViewWrite ? 0 : 1),
            resetRevision: resetRevision + (resets ? 1 : 0),
            ...(rebuilds && { isRebuildPending: true }),
        });
        command.accept();
    }
}

/** The tuning: the record's entity and the creator's commands that write
 *  it. Every page reads a change on the room's next send. */
export const tuning = definePlugin(() => ({
    name: "tuning",
    setup: (world) => watchTuningCopies(world),
    commands: {
        /** Writes one tuning value, checked against its key's range. */
        setTuning: defineCommand(
            {
                key: oneOf(tuningKeys),
                value: number(valueBounds[0], valueBounds[1]),
            },
            //  A slider's drag sends a value as it moves.
            { creator: true, refusals, perSecond: 30, burst: 16 },
        ),
        /** Writes the whole record: the defaults, then the preset's keys. */
        applyTuningPreset: defineCommand(
            { preset: oneOf(TuningPreset) },
            { creator: true, refusals },
        ),
    },
    systems: [
        defineSystem({
            name: "standTuning",
            phase: Phase.Rules,
            run: standTuning,
        }),
        defineSystem({
            name: "tuningCommands",
            phase: Phase.Rules,
            answers: ["setTuning", "applyTuningPreset"],
            run: takeTuningCommands,
        }),
    ],
}));
