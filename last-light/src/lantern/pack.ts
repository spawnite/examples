import { homePressTolerance } from "../home/pressTolerance";
import {
    dormantChestSchema,
    dormantKilnSchema,
    dormantTableSchema,
    dormantPieceRecordSchema,
    findDormantHome,
    readDormantEntries,
    type DormantPiece,
} from "../home/dormant";
import {
    box,
    createQuery,
    definePrefab,
    destroy,
    DownedTrait,
    editList,
    findCharacter,
    findCharacterPlayer,
    InteractTrait,
    InteractedEvent,
    isEvery,
    readEach,
    readEvents,
    readPlayerId,
    readPlayers,
    readUnixSeconds,
    Relevance,
    setTrait,
    spawn,
    transact,
    TransformTrait,
    GroundTrait,
    overlapShape,
    RigidBodyType,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { demolishPiece, PieceTrait } from "@spawnite/engine/building";
import { Vector3 } from "three";
import { listHomeEdgeSpots } from "../deep/homeRing";
import { isUnderWaterAt, readGroundHeight } from "../night/ground";
import {
    addStorage,
    openStorage,
    StorageTrait,
    type ItemStack,
    type StorageOpenTest,
} from "@spawnite/engine/inventory";
import { GroupLogKind, GroupRosterTrait, GroupTrait } from "../group/group";
import {
    addGroupLog,
    isGroupCalling,
    isGroupNightLeaving,
} from "../group/membership";
import { emptyChest, readChestStacks } from "../home/chest";
import {
    emptyKilnQueue,
    readKilnStacks,
    readPackedKilnStacks,
    readSavedKilnQueue,
    setKilnStacks,
} from "../home/kiln";
import {
    findFacingRow,
    HomePiece,
    isHomePiece,
    readPieceFacing,
} from "../home/pieces";
import { findLightHolding, listHomePieces } from "../home/rules";
import {
    clearTable,
    emptyTableOrders,
    payTableEmbers,
    readPackedTable,
    readTableRecord,
    type EmbersOwed,
} from "../home/tableWork";
import {
    ChestTrait,
    kilnLanesMost,
    KilnTrait,
    TableRecordTrait,
} from "../home/traits";
import { dropRetiredItems } from "../gathering/kinds";
import { dropRetiredRounds } from "../weapons/arms";
import { OpenRefusal, tellOpenRefused } from "../inventory/openRefused";
import { ChestView } from "../home/PieceViews";
import { needsOpenRule } from "../inventory/storageMirror";
import {
    cleanExitPackSeconds,
    disconnectPackSeconds,
    readPackDueAtSeconds,
} from "./due";
import { isRoomPackHeld, type PackCandidate } from "./packOrder";
import {
    FixtureLevelTrait,
    LanternTrait,
    readEmptyAtSeconds,
    readLanternLight,
    readLanternLights,
    reservationRadius,
    type LanternLight,
} from "./lantern";
import { listLanternPieces } from "./save";
import {
    compactStacks,
    findPackedLantern,
    LanternCrateTrait,
    layStacks,
    PackedLanternTrait,
} from "./packed";

//  The pack (T-1, B-33, N14-09): a home goes into its lantern in one room
//  step, every piece's materials and every chest's and the kiln's items
//  with it, and its group plants it again anywhere free with a full tank.
//  One function packs, whatever the trigger; each trigger names itself, so
//  a new trigger adds a row and never a second pack. The packed lantern is
//  one record, which becomes the take-only crate beside the home planted
//  from it.

/** What packs a home. */
export enum PackTrigger {
    /** The tank ran dry, and its members left the world: 10 min after the
     *  last clean exit and 15 min after a disconnect (K-5). */
    Dry = "dry",
    /** A member of a dry home packed it from the lantern's window. */
    ByHand = "by-hand",
    /** Its one member joined another group, or left it: the home waits,
     *  packed, for that player's return. */
    Left = "left",
    /** A planting left the valley fewer than `freeSpotReserve` free
     *  surveyed spots, and the room packs an absent home in the order of
     *  `listPackOrder`, so a newcomer finds ground. */
    Room = "room",
    /** As `Room`, with the valley under `freeSpotFloor` free and no home
     *  packing for room: a lit home waits only the dry pack's graces. */
    RoomUnderFloor = "room-under-floor",
}

/** Why a home does not pack. */
export enum PackRefusal {
    /** The lantern is no home of a group. */
    NoHome = "no-home",
    /** Its tank holds fuel: a lit home packs only when its one member
     *  joins or leaves. */
    Lit = "lit",
    /** Its night is called or being fought. */
    NightCalled = "night-called",
    /** A member lies knocked out, whose respawn is the home. */
    MemberDowned = "member-downed",
    /** A member is in the world: the room packs no home they stand by. */
    MemberPresent = "member-present",
    /** A member dropped within `disconnectPackSeconds`, and may be back. */
    Disconnected = "disconnected",
    UnreadableHome = "unreadable-home",
    /** It burns, and its last member left within `litPackGraceSeconds`,
     *  or under the floor within the dry pack's graces: the room's pack
     *  for room alone. */
    RecentlyLeft = "recently-left",
}

/** The guards each trigger reads, past the home and its night, which
 *  every one reads. */
const triggerGuards: Readonly<
    Record<
        PackTrigger,
        {
            isLitRefused: boolean;
            isPresenceRefused: boolean;
            isDownRefused: boolean;
        }
    >
> = {
    //  The room's own: never with a member in the world or just dropped.
    [PackTrigger.Dry]: {
        isLitRefused: true,
        isPresenceRefused: true,
        isDownRefused: true,
    },
    //  A member's own choice: the disconnect guard is the room's alone.
    [PackTrigger.ByHand]: {
        isLitRefused: true,
        isPresenceRefused: false,
        isDownRefused: true,
    },
    //  The one member is leaving it: lit or dark, it packs for them.
    [PackTrigger.Left]: {
        isLitRefused: false,
        isPresenceRefused: false,
        isDownRefused: true,
    },
    //  The room's own, lit or dark: a lit home's wait is
    //  `isRoomPackHeld`'s.
    [PackTrigger.Room]: {
        isLitRefused: false,
        isPresenceRefused: true,
        isDownRefused: true,
    },
    [PackTrigger.RoomUnderFloor]: {
        isLitRefused: false,
        isPresenceRefused: true,
        isDownRefused: true,
    },
};

/** A packed lantern, while its group keeps no home: no place and no look. */
export const packedLanternPrefab = definePrefab("packedLantern", {
    traits: [PackedLanternTrait],
});

/** The crate's collider, standing on its foot. */
const crateSize: [number, number, number] = [1.2, 0.8, 0.8];

/** The crate beside a home planted from a packed lantern: the home
 *  chest's look, take-only, opened by its group, gone once empty. */
export const lanternCratePrefab = definePrefab("lanternCrate", {
    traits: [
        PackedLanternTrait,
        LanternCrateTrait,
        InteractTrait({
            prompt: "Open",
            radius: 2,
            distanceTolerance: homePressTolerance,
        }),
    ],
    view: ChestView,
    relevance: Relevance.Nearby,
    collider: {
        shape: box({ size: crateSize }),
        offset: [0, crateSize[1] / 2, 0],
    },
});

/** Metres from the post a crate stands, toward its planter. */
export const crateMetres = 1.6;

/** Metres from a crate its group's member opens it within, a chest's. */
const crateReach = 3;

/** Why `home` does not pack by `trigger` at the clock of `world`, or
 *  null where it packs. */
export function findPackRefusal(
    world: World,
    home: Entity,
    trigger: PackTrigger,
): PackRefusal | null {
    const record = home.isAlive() ? home.get(LanternTrait) : undefined;
    const group = record?.group;
    const members = group?.get(GroupTrait)?.members;
    //  A scene's fixture home is the scene's, never a group's to pack.
    if (!record || !group || !members || home.has(FixtureLevelTrait))
        return PackRefusal.NoHome;
    const guards = triggerGuards[trigger];
    const nowSeconds = readUnixSeconds(world);
    if (
        guards.isLitRefused &&
        readEmptyAtSeconds(record, nowSeconds) > nowSeconds
    )
        return PackRefusal.Lit;
    //  Its night's wall stands at its home's light until its column has
    //  drawn back.
    if (
        isGroupCalling(world, group) ||
        isGroupNightLeaving(world, group, nowSeconds)
    )
        return PackRefusal.NightCalled;
    const seated = readPlayers(world).filter((player) =>
        members.includes(readPlayerId(player)),
    );
    if (
        guards.isDownRefused &&
        seated.some((player) => findCharacter(world, player)?.has(DownedTrait))
    )
        return PackRefusal.MemberDowned;
    if (!guards.isPresenceRefused) return null;
    if (seated.length > 0) return PackRefusal.MemberPresent;
    const dropped = group.get(GroupRosterTrait)?.disconnectAtSeconds ?? -1;
    if (dropped >= 0 && nowSeconds < dropped + disconnectPackSeconds)
        return PackRefusal.Disconnected;
    if (trigger !== PackTrigger.Room && trigger !== PackTrigger.RoomUnderFloor)
        return null;
    const isHeld = isRoomPackHeld(
        readRoomPackFacts(world, home)!,
        nowSeconds,
        trigger === PackTrigger.RoomUnderFloor,
    );
    return isHeld ? PackRefusal.RecentlyLeft : null;
}

//  For each world, the Unix second its room opened: a home with no exit
//  stamp, as after a restart, counts as absent from it.
const openedOn = new WeakMap<World, number>();

/** Notes the second `world`'s room opened, once. */
export function noteRoomOpened(world: World, atSeconds: number) {
    if (!openedOn.has(world)) openedOn.set(world, atSeconds);
}

/** What the pack for room's order reads of `home`, or null for a lantern
 *  that is no group's home. A group whose last exit is unstamped, with no
 *  exit stamp or a member seen in the world since its last before the
 *  room opened, as when a room stops, counts as disconnected at the
 *  room's opening. */
export function readRoomPackFacts(
    world: World,
    home: Entity,
): PackCandidate<Entity> | null {
    const record = home.get(LanternTrait);
    const group = record?.group;
    const level = group?.get(GroupTrait)?.level;
    const roster = group?.get(GroupRosterTrait);
    if (!record || level === undefined || !roster) return null;
    const nowSeconds = readUnixSeconds(world);
    const emptyAt = readEmptyAtSeconds(record, nowSeconds);
    const { cleanExitAtSeconds: clean, disconnectAtSeconds: dropped } = roster;
    const opened = openedOn.get(world) ?? nowSeconds;
    const lastSeen = Math.max(
        -1,
        ...roster.stamps.map(({ activeAtSeconds }) => activeAtSeconds),
    );
    const lastExit = Math.max(clean, dropped);
    //  An exit stamped while this room ran stands: the room may hold a
    //  dropped member's character, which the group stamps as seen after.
    const isStamped =
        lastExit >= 0 && (lastExit >= lastSeen || lastExit >= opened);
    return {
        home,
        //  A tank that empties this second still burns, as the card reads.
        dryAtSeconds: emptyAt >= nowSeconds ? null : emptyAt,
        level,
        absentSinceSeconds: isStamped ? lastExit : opened,
        gracesEndAtSeconds: isStamped
            ? Math.max(
                  clean >= 0 ? clean + cleanExitPackSeconds : -Infinity,
                  dropped >= 0 ? dropped + disconnectPackSeconds : -Infinity,
              )
            : opened + disconnectPackSeconds,
    };
}

/** Every home piece of `home`'s land: each that names it, and each that
 *  stands in its light this step before the link is laid. */
function listPackedPieces(world: World, home: Entity): Entity[] {
    const found = new Set(listLanternPieces(world, home));
    const at = home.get(TransformTrait)?.position;
    if (!at) return [...found];
    //  Read once for the pack: a built home stands dozens of pieces here.
    let lights: LanternLight[] | null = null;
    for (const { entity, placed } of listHomePieces(
        world,
        at.x,
        at.z,
        reservationRadius + 4,
    )) {
        if (found.has(entity)) continue;
        lights ??= readLanternLights(world);
        if (findLightHolding(lights, placed)?.entity === home)
            found.add(entity);
    }
    return [...found];
}

const lanterns = createQuery(LanternTrait);

/** Adds the materials a piece cost to the packed lantern. */
function appendPieceCost(stacks: ItemStack[], piece: string, variant: string) {
    if (!isHomePiece(piece)) return;
    const row = findFacingRow(piece, readPieceFacing(variant));
    for (const [item, count] of Object.entries(row?.cost ?? {}))
        if (count) stacks.push({ item, count });
}

/** Converts a sleeping home directly to its materials and contents. No
 *  piece or collider is made, even if the valley is full. */
function readDormantStacks(
    entries: readonly DormantPiece[],
    nowSeconds: number,
): { stacks: ItemStack[]; owed: EmbersOwed[] } {
    const stacks: ItemStack[] = [];
    const owed: EmbersOwed[] = [];
    for (const entry of entries) {
        if (!isHomePiece(entry.piece)) continue;
        const piece = dormantPieceRecordSchema.parse(entry.parts.pieces.record);
        appendPieceCost(stacks, piece.piece, piece.variant);
        const chest = entry.parts.homeChests;
        if (chest) {
            const contents = dormantChestSchema.parse(chest.record).stacks;
            for (const stack of dropRetiredItems(dropRetiredRounds(contents)))
                if (stack) stacks.push(stack);
        }
        const kiln = entry.parts.homeKilns;
        if (kiln) {
            const kept = dormantKilnSchema.parse(kiln.record);
            const restored = readSavedKilnQueue(kept.queue, kept.stacks);
            const packed = readPackedKilnStacks({
                record: {
                    ...kept,
                    queue: restored.queue,
                    lanes:
                        entry.piece === HomePiece.LargeKiln ? kilnLanesMost : 1,
                },
                stacks: restored.stacks,
                nowSeconds:
                    kept.heldAtSeconds > 0
                        ? Math.min(nowSeconds, kept.heldAtSeconds)
                        : nowSeconds,
            });
            for (const stack of packed) if (stack) stacks.push(stack);
        }
        const table = entry.parts.homeTables;
        if (table) {
            const packed = readPackedTable(
                dormantTableSchema.parse(table.record),
                nowSeconds,
            );
            for (const stack of dropRetiredItems(
                dropRetiredRounds(packed.stacks),
            ))
                if (stack) stacks.push(stack);
            owed.push(...packed.owed);
        }
    }
    return { stacks, owed };
}

/** Packs `home` by `trigger`, in this step and all or nothing: each kiln's
 *  queue settles, every piece goes, and one packed lantern holds every
 *  piece's full materials and every chest's and the kiln's items. The
 *  level and the sparks stay on the group. `by` is the
 *  member who packed it, empty for the room. Answers the packed lantern,
 *  or why not. */
export function packHome(
    step: AuthoritativeStep,
    home: Entity,
    trigger: PackTrigger,
    by = "",
): { packed: Entity } | { refusal: PackRefusal } {
    const refusal = findPackRefusal(step.world, home, trigger);
    if (refusal) return { refusal };
    const record = home.get(LanternTrait)!;
    const group = record.group!;
    const nowSeconds = readUnixSeconds(step);
    const dormant = findDormantHome(step.world, home);
    const entries = dormant ? readDormantEntries(step.world, dormant) : [];
    if (!entries) return { refusal: PackRefusal.UnreadableHome };
    const sleeping = readDormantStacks(entries, nowSeconds);
    const done = transact(step, () => {
        const stacks: ItemStack[] = [...sleeping.stacks];
        payTableEmbers(step, sleeping.owed);
        //  A record that held one already, as a second pack's, keeps it.
        //  So does a crate still standing from the last plant: what its
        //  storage holds travels, as a chest's does.
        const earlier = findPackedLantern(step.world, group);
        for (const stack of earlier?.get(PackedLanternTrait)?.stacks ?? [])
            stacks.push(structuredClone(stack));
        for (const crate of listGroupCrates(step.world, group)) {
            const held =
                crate.get(StorageTrait)?.stacks ??
                crate.get(PackedLanternTrait)?.stacks ??
                [];
            for (const stack of held)
                if (stack) stacks.push(structuredClone(stack));
            clearStorage(step, crate);
            destroy(step, crate);
        }
        for (const piece of listPackedPieces(step.world, home)) {
            const trait = piece.get(PieceTrait);
            if (!trait || !isHomePiece(trait.piece)) continue;
            appendPieceCost(stacks, trait.piece, trait.variant);
            //  Laid first and emptied, so the piece drops no loot as it
            //  goes and its queue's inputs travel too.
            if (piece.has(KilnTrait)) {
                emptyKilnQueue(step, piece, nowSeconds);
                for (const stack of readKilnStacks(piece))
                    if (stack) stacks.push(structuredClone(stack));
                setKilnStacks(step, piece, []);
            } else if (piece.has(ChestTrait)) {
                for (const stack of readChestStacks(piece) ?? [])
                    if (stack) stacks.push(structuredClone(stack));
                emptyChest(step, piece);
            } else if (piece.has(TableRecordTrait)) {
                emptyTableOrders(step, piece, nowSeconds);
                for (const stack of readTableRecord(piece).stacks)
                    if (stack) stacks.push(structuredClone(stack));
                clearTable(step, piece);
            }
            const removed = demolishPiece(step, piece);
            if ("refusal" in removed)
                throw new Error(
                    `packHome: the building kit kept a piece: ${removed.refusal}.`,
                );
        }
        if (dormant) destroy(step, dormant);
        destroy(step, home);
        if (earlier) destroy(step, earlier);
        const packed = spawn(step, packedLanternPrefab, {
            traits: [
                PackedLanternTrait({
                    group,
                    outAtSeconds: Math.min(
                        readEmptyAtSeconds(record, nowSeconds),
                        nowSeconds,
                    ),
                    stacks: compactStacks(stacks),
                }),
            ],
        });
        addGroupLog(step, group, {
            atSeconds: nowSeconds,
            kind: GroupLogKind.HomePacked,
            player: by,
            by,
        });
        return packed;
    });
    if (!done.isApplied) throw done.error;
    return { packed: done.value };
}

/** Packs each dry home whose members left, once its due second passes, as
 *  the room does every few seconds. */
export function packDryHomes(step: AuthoritativeStep) {
    if (!isEvery(step, 2)) return;
    const nowSeconds = readUnixSeconds(step);
    const due: Entity[] = [];
    readEach(step.world, lanterns, (_, lantern) => {
        const at = readPackDueAtSeconds(step.world, lantern);
        //  Past its due second, never on it: the card reads a pack on the
        //  second the light went out as a pack for room.
        if (at !== null && nowSeconds > at) due.push(lantern);
    });
    for (const home of due)
        if (!findPackRefusal(step.world, home, PackTrigger.Dry))
            packHome(step, home, PackTrigger.Dry);
}

/** Turns `group`'s packed lantern into the crate beside `lantern`, just
 *  planted, on the side of `toward`: a record with nothing in it goes. */
export function standCrate(
    step: AuthoritativeStep,
    group: Entity,
    lantern: Entity,
    toward: { x: number; z: number } | null,
): Entity | null {
    const packed = findPackedLantern(step.world, group);
    const record = packed?.get(PackedLanternTrait);
    const post = lantern.get(TransformTrait)?.position;
    if (!packed || !record || !post) return null;
    //  Copied before the destroy, which ends the borrowed record.
    const stacks = record.stacks.map((stack) => structuredClone(stack));
    const outAtSeconds = record.outAtSeconds;
    destroy(step, packed);
    if (stacks.length === 0) return null;
    return spawn(step, lanternCratePrefab, {
        position: readCrateSpot(step.world, lantern, post, toward),
        traits: [PackedLanternTrait({ group, outAtSeconds, stacks })],
    });
}

/** Spots round the post a crate is tried at, a turn apart. */
const crateTurns = 12;

const crateBox = box({ size: crateSize });
const crateTestAt = new Vector3();
const crateBodies = [RigidBodyType.Fixed];

/** Whether a crate at `x`, `z` on the ground of `world` stands dry and
 *  meets nothing fixed but the ground: a piece, a rock or a trunk. */
function isCrateClear(world: World, x: number, z: number) {
    if (isUnderWaterAt(world, x, z)) return false;
    const hits = overlapShape(world, {
        shape: crateBox,
        position: crateTestAt.set(
            x,
            readGroundHeight(world, x, z) + crateSize[1] / 2,
            z,
        ),
        bodyTypes: crateBodies,
    });
    return hits.every(({ entity }) => entity.has(GroundTrait));
}

/** Where a crate stands for `lantern` at `post`: the first clear spot
 *  `crateMetres` from the post, from `toward`'s side round, else a clear
 *  spot at the edge of its light, else toward the planter as it stood. */
function readCrateSpot(
    world: World,
    lantern: Entity,
    post: { x: number; y: number; z: number },
    toward: { x: number; z: number } | null,
): [number, number, number] {
    const start = toward ? Math.atan2(toward.z - post.z, toward.x - post.x) : 0;
    for (let turn = 0; turn < crateTurns; turn++) {
        const theta = start + (turn / crateTurns) * Math.PI * 2;
        const x = post.x + Math.cos(theta) * crateMetres;
        const z = post.z + Math.sin(theta) * crateMetres;
        if (isCrateClear(world, x, z))
            return [x, readGroundHeight(world, x, z), z];
    }
    const light = readLanternLight(world, lantern);
    if (light)
        for (const spot of listHomeEdgeSpots(light, 0))
            if (isCrateClear(world, spot.x, spot.z))
                return [
                    spot.x,
                    readGroundHeight(world, spot.x, spot.z),
                    spot.z,
                ];
    return [
        post.x + Math.cos(start) * crateMetres,
        post.y,
        post.z + Math.sin(start) * crateMetres,
    ];
}

/** Whether the character's player is a member of the crate's group. */
const canOpenCrate: StorageOpenTest = (world, character, crate) => {
    const player = findCharacterPlayer(world, character);
    const members = crate
        .get(PackedLanternTrait)
        ?.group?.get(GroupTrait)?.members;
    return !!player && !!members?.includes(readPlayerId(player));
};

const crates = createQuery(PackedLanternTrait, LanternCrateTrait);

//  Scratch, written in place each step.
const settling: Entity[] = [];

/** Gives each crate its take-only storage from its record, its group's
 *  open rule again after a restore, and keeps the copy of what the storage
 *  holds; an emptied crate goes. */
export function keepCrates(step: AuthoritativeStep) {
    settling.length = 0;
    readEach(step.world, crates, (_traits, crate) => {
        settling.push(crate);
    });
    for (const crate of settling) {
        const record = crate.get(PackedLanternTrait);
        if (!record) continue;
        const storage = crate.get(StorageTrait);
        if (!storage || needsOpenRule(step.world, crate)) {
            const laid = layStacks(record.stacks);
            const slots = storage?.slots ?? Math.max(laid.length, 1);
            addStorage(step, crate, slots, {
                reach: crateReach,
                canOpen: canOpenCrate,
                displayName: "Crate",
                takeOnly: true,
            });
            needsOpenRule(step.world, crate);
            if (!storage) {
                setCrateStorage(step, crate, laid);
                continue;
            }
        }
        const held = crate.get(StorageTrait)?.stacks ?? [];
        if (held.every((stack) => stack === null)) {
            destroy(step, crate);
            continue;
        }
        const kept = compactStacks(held);
        if (JSON.stringify(kept) !== JSON.stringify(record.stacks))
            setTrait(step, crate, PackedLanternTrait, {
                group: record.group,
                outAtSeconds: record.outAtSeconds,
                stacks: kept,
            });
    }
    settling.length = 0;
}

/** Lays `stacks` in `crate`'s storage, one a slot. */
function setCrateStorage(
    step: AuthoritativeStep,
    crate: Entity,
    stacks: readonly ItemStack[],
) {
    const size = crate.get(StorageTrait)?.slots ?? 0;
    const slots: (ItemStack | null)[] = stacks.map((stack) =>
        structuredClone(stack),
    );
    while (slots.length < size) slots.push(null);
    editList(step, crate, StorageTrait.fields.stacks).copyFrom(slots);
}

/** Empties `crate`'s storage, so its destroy drops no loot. */
function clearStorage(step: AuthoritativeStep, crate: Entity) {
    const held = crate.get(StorageTrait)?.stacks;
    if (held)
        editList(step, crate, StorageTrait.fields.stacks).copyFrom(
            held.map(() => null),
        );
}

/** `group`'s crates that stand. */
function listGroupCrates(world: World, group: Entity): Entity[] {
    const found: Entity[] = [];
    readEach(world, crates, ([record], crate) => {
        if (record.group === group) found.push(crate);
    });
    return found;
}

/** Opens each crate a member of its group pressed E on. */
export function openPressedCrates(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent))
        if (
            entity?.has(LanternCrateTrait) &&
            entity.has(StorageTrait) &&
            record.by &&
            !openStorage(step, record.by, entity)
        )
            tellOpenRefused(step, entity, {
                by: record.by,
                reason: canOpenCrate(step.world, record.by, entity)
                    ? OpenRefusal.OutOfRange
                    : OpenRefusal.NotKeeper,
            });
}

const packedLanterns = createQuery(PackedLanternTrait);

/** Takes away each packed lantern or crate whose group is gone, so no
 *  record is left that nobody can plant or open. */
export function dropOrphanedPacks(step: AuthoritativeStep) {
    if (!isEvery(step, 1)) return;
    settling.length = 0;
    readEach(step.world, packedLanterns, ([record], entity) => {
        if (!record.group?.isAlive()) settling.push(entity);
    });
    for (const entity of settling) destroy(step, entity);
    settling.length = 0;
}
