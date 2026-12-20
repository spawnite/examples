import {
    addOrSetTrait,
    createQuery,
    definePlugin,
    defineSave,
    defineSystem,
    defineEvent,
    defineTrait,
    DiedEvent,
    DownedTrait,
    emitEvent,
    EventScope,
    Phase,
    readEach,
    readEvents,
    readTrait,
    type Authority,
    type AuthoritativeStep,
    type World,
} from "@spawnite/engine/core";
import { z } from "@spawnite/schema";

//  The farm's monsters stand in a fixed set and never come back once
//  felled, so nobody grinds to unlock a map. A map names each enemy's group,
//  and the group's last fall opens its area, as Diablo's and Zelda's rooms
//  open once their monsters are down (from memory).

/** Which group an enemy belongs to, and its id within it, which the
 *  group's save keeps once it falls. */
export const EnemyTrait = defineTrait("enemy", { group: "", id: "" });

/** One group the world has seen fall: its name, the ids of its fallen
 *  enemies, and whether its last one has fallen. */
export interface EnemyGroupRecord {
    readonly name: string;
    readonly fallen: readonly string[];
    readonly isCleared: boolean;
}

/** On the world: every group with a fallen enemy. */
export const EnemyGroupsTrait = defineTrait(
    "enemyGroups",
    (): { groups: EnemyGroupRecord[] } => ({ groups: [] }),
);

/** A group's last enemy fell: the event a map listens for to open the
 *  group's area. */
export const EnemyGroupClearedEvent = defineEvent(
    "enemyGroupCleared",
    { group: "" },
    { scope: EventScope.Global },
);

/** An enemy by its group and its id. */
export interface EnemyName {
    group: string;
    id: string;
}

const readGroup = (world: World, group: string) =>
    world.get(EnemyGroupsTrait)?.groups.find((each) => each.name === group);

/** Whether the enemy `id` of `group` has fallen, now or in a save the
 *  world loaded. */
export const isEnemyFallen = (world: World, group: string, id: string) =>
    readGroup(world, group)?.fallen.includes(id) ?? false;

/** Whether `group`'s last enemy has fallen: what a map reads as it loads
 *  to open the group's area. */
export const isEnemyGroupCleared = (world: World, group: string) =>
    readGroup(world, group)?.isCleared ?? false;

/** The groups with `change` made to `group`'s record, a new one where the
 *  world has none. */
function writeGroup(
    writer: Authority,
    world: World,
    group: string,
    change: (record: EnemyGroupRecord) => EnemyGroupRecord,
) {
    const groups = world.get(EnemyGroupsTrait)?.groups ?? [];
    const held = groups.find((each) => each.name === group) ?? {
        name: group,
        fallen: [],
        isCleared: false,
    };
    addOrSetTrait(writer, world, EnemyGroupsTrait, {
        groups: [...groups.filter((each) => each.name !== group), change(held)],
    });
}

/** Marks `enemy` fallen in its group. */
export function markEnemyFallen(
    writer: Authority,
    world: World,
    enemy: EnemyName,
) {
    if (isEnemyFallen(world, enemy.group, enemy.id)) return;
    writeGroup(writer, world, enemy.group, (record) => ({
        ...record,
        fallen: [...record.fallen, enemy.id],
    }));
}

/** Marks `group` cleared, as its last enemy's fall does. */
export function markEnemyGroupCleared(
    writer: Authority,
    world: World,
    group: string,
) {
    writeGroup(writer, world, group, (record) => ({
        ...record,
        isCleared: true,
    }));
}

/** Stands every group whole again, none fallen and none cleared: a new
 *  farm's start. */
export function resetEnemyGroups(writer: Authority, world: World) {
    addOrSetTrait(writer, world, EnemyGroupsTrait, { groups: [] });
}

const names = z.string().check(z.minLength(1), z.maxLength(64));

/** Throws where an enemy's group or id would not save, naming which and
 *  the fix, so a bad name fails where it is placed, not at its first fall. */
export function requireEnemyName(name: EnemyName) {
    for (const part of ["group", "id"] as const)
        if (!names.safeParse(name[part]).success)
            throw new Error(
                `An enemy's ${part} "${name[part]}" would not save: give it 1 to 64 characters.`,
            );
}

//  ponytail: the groups ride in the world's record beside the farm's
//  land, a map's part of it keyed by group name; a group named alike on
//  two maps shares one record, so a map names its groups apart.
/** The fallen and the cleared, in the world's record. */
export const enemyGroupsSave = defineSave({
    scopes: ["world"],
    version: 1,
    schema: z.object({
        groups: z
            .array(
                z.object({
                    name: names,
                    fallen: z.array(names).check(z.maxLength(256)),
                    isCleared: z.boolean(),
                }),
            )
            .check(z.maxLength(256)),
    }),
    read: ({ world }) => ({
        groups: (world.get(EnemyGroupsTrait)?.groups ?? []).map((group) => ({
            ...group,
            fallen: [...group.fallen],
        })),
    }),
    restore: ({ world, writer }, saved) => {
        addOrSetTrait(writer, world, EnemyGroupsTrait, {
            groups: saved.groups.map((group) => ({
                ...group,
                fallen: [...group.fallen],
            })),
        });
    },
});

const enemies = createQuery(EnemyTrait);

/** Marks each enemy that died fallen, and clears its group with one event
 *  once no enemy of it stands. */
function countFalls(step: AuthoritativeStep) {
    for (const died of readEvents(step, DiedEvent)) {
        const enemy = died.entity && readTrait(died.entity, EnemyTrait);
        if (!enemy) continue;
        markEnemyFallen(step, step.world, enemy);
        if (isEnemyGroupCleared(step.world, enemy.group)) continue;
        let isStanding = false;
        readEach(step.world, enemies, ([other], entity) => {
            if (other.group === enemy.group && !entity.has(DownedTrait))
                isStanding = true;
        });
        if (isStanding) continue;
        markEnemyGroupCleared(step, step.world, enemy.group);
        emitEvent(step, EnemyGroupClearedEvent, { group: enemy.group });
    }
}

/** The farm's groups of enemies: each fall kept, and one event as a
 *  group's last falls. */
export const enemyGroups = definePlugin(() => ({
    name: "enemy-groups",
    saves: { groups: enemyGroupsSave },
    systems: [
        defineSystem({ name: "falls", phase: Phase.Rules, run: countFalls }),
    ],
}));
