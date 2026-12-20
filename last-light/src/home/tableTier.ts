import {
    createQuery,
    onTraitAdd,
    onTraitChange,
    onTraitRemove,
    readEach,
    ReadOnly,
    setTrait,
    type AuthoritativeStep,
    type Entity,
    type SetupWriter,
    type World,
} from "@spawnite/engine/core";
import { PieceTrait } from "@spawnite/engine/building";
import { GroupTrait } from "../group/group";
import {
    LanternTrait,
    readLanternLights,
    type LanternLight,
} from "../lantern/lantern";
import { isHomePiece } from "./pieces";
import { findLightHolding } from "./rules";
import { readTableTier, TableTier } from "./table";
import { TableTierTrait } from "./traits";

//  The crafting table's tier, kept on the table entity itself so piece rows
//  read only the table entity without querying lanterns. Never saved: restored
//  on the room from `PieceTrait` and `LanternTrait`, mirroring `RoofOwnerTrait`
//  and `TableShelterTrait`.

function readTableTierFromLights(
    lights: readonly LanternLight[],
    piece: Entity,
): TableTier {
    if (!piece.isAlive()) return TableTier.One;
    const record = piece.get(PieceTrait);
    if (!record || !isHomePiece(record.piece)) return TableTier.One;
    const land = findLightHolding(
        lights,
        {
            piece: record.piece,
            cell: [record.x, record.y, record.z],
            quarterTurns: record.quarterTurns,
        },
        false,
    );
    return readTableTier(land?.level ?? 0) ?? TableTier.One;
}

/** The crafting tier `piece` wears: its home lantern's tier when standing in
 *  a lantern's circle, else tier I. */
export function readTableTierForPiece(world: World, piece: Entity): TableTier {
    if (!piece.isAlive()) return TableTier.One;
    return readTableTierFromLights(readLanternLights(world), piece);
}

/** Worlds whose crafting tables wait to have `TableTierTrait` synced.
 *  Constraint: planted lanterns keep fixed `TransformTrait` poses in gameplay
 *  (moving a lantern packs and replants it, which fires `LanternTrait` remove
 *  and add). Watching `TransformTrait` globally would fire every tick for
 *  moving characters and creatures, so any playtest or test tool that moves a
 *  standing lantern's `TransformTrait` in place must call
 *  `invalidateTableTiers(world)`. */
const changed = new WeakSet<World>();

/** Marks `world` so the next `settleTableTiers` pass re-evaluates crafting
 *  table tiers. Call from playtest or test tools that mutate a planted
 *  lantern's `TransformTrait` in place without packing and replanting it. */
export function invalidateTableTiers(world: World) {
    changed.add(world);
}

const lanternsQuery = createQuery(ReadOnly(LanternTrait));
const groupsQuery = createQuery(ReadOnly(GroupTrait));

/** Marks `world` to refresh `TableTierTrait` only on changes that can move a
 *  table's tier: a table placed, moved, or removed, a lantern planted, packed,
 *  or reassigned to another group, or a group's level changing. Fuel burns,
 *  bell pauses, and non-level group writes leave the cache clean. */
export function watchTableTiers(world: World, writer: SetupWriter) {
    const groupLevels = new Map<Entity, number>();
    const lanternGroups = new Map<Entity, Entity | null>();
    readEach(world, groupsQuery, ([group], entity) => {
        groupLevels.set(entity, group.level);
    });
    readEach(world, lanternsQuery, ([lantern], entity) => {
        lanternGroups.set(entity, lantern.group);
    });
    const markAll = () => {
        changed.add(world);
    };
    const markPiece = (entity: Entity) => {
        if (entity.isAlive() && entity.has(TableTierTrait)) changed.add(world);
    };
    const onLanternAdd = (entity: Entity) => {
        lanternGroups.set(entity, entity.get(LanternTrait)?.group ?? null);
        markAll();
    };
    const onLanternChange = (entity: Entity) => {
        const nextGroup = entity.get(LanternTrait)?.group ?? null;
        if (lanternGroups.get(entity) === nextGroup) return;
        lanternGroups.set(entity, nextGroup);
        markAll();
    };
    const onLanternRemove = (entity: Entity) => {
        lanternGroups.delete(entity);
        markAll();
    };
    const onGroupAdd = (entity: Entity) => {
        groupLevels.set(entity, entity.get(GroupTrait)?.level ?? 0);
        markAll();
    };
    const onGroupChange = (entity: Entity) => {
        const nextLevel = entity.get(GroupTrait)?.level ?? 0;
        if (groupLevels.get(entity) === nextLevel) return;
        groupLevels.set(entity, nextLevel);
        markAll();
    };
    const onGroupRemove = (entity: Entity) => {
        groupLevels.delete(entity);
        markAll();
    };
    markAll();
    const stops = [
        onTraitAdd(writer, PieceTrait, markPiece),
        onTraitChange(world, PieceTrait, markPiece),
        onTraitRemove(world, PieceTrait, markPiece),
        onTraitAdd(writer, LanternTrait, onLanternAdd),
        onTraitChange(world, LanternTrait, onLanternChange),
        onTraitRemove(world, LanternTrait, onLanternRemove),
        onTraitAdd(writer, GroupTrait, onGroupAdd),
        onTraitChange(world, GroupTrait, onGroupChange),
        onTraitRemove(world, GroupTrait, onGroupRemove),
    ];
    return () => {
        for (const stop of stops) stop();
        groupLevels.clear();
        lanternGroups.clear();
        changed.delete(world);
    };
}

const tables = createQuery(ReadOnly(PieceTrait), TableTierTrait);
const reading: Entity[] = [];

/** Syncs `TableTierTrait` on every crafting table in `step.world` when any
 *  tier-relevant input changed since the last sync, reading the lantern list
 *  once per settlement and writing only tables whose tier moved. */
export function settleTableTiers(step: AuthoritativeStep) {
    if (!changed.has(step.world)) return;
    changed.delete(step.world);
    reading.length = 0;
    readEach(step.world, tables, (_traits, entity) => {
        reading.push(entity);
    });
    if (reading.length === 0) return;
    const lights = readLanternLights(step.world);
    for (const table of reading) {
        const tier = readTableTierFromLights(lights, table);
        if (table.get(TableTierTrait)?.tier !== tier) {
            setTrait(step, table, TableTierTrait, { tier });
        }
    }
}
