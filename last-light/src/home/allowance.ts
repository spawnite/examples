import {
    BuildRefusal,
    buildRefusalLines,
    PieceTrait,
    readPieceCount,
    rescopePieces,
    type BuildRefusalResult,
    type PieceScopeContext,
} from "@spawnite/engine/building";
import {
    addOrSetTrait,
    CommandRefusal,
    createQuery,
    defineTrait,
    isAuthoritative,
    isEvery,
    isPlayer,
    isTransactionAborting,
    onTraitAdd,
    onTraitChange,
    onTraitRemove,
    PlayerTrait,
    Reach,
    readEach,
    readLocalPlayer,
    readPlayerId,
    type Authority,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
    type SetupWriter,
    type World,
} from "@spawnite/engine/core";
import { GroupTrait } from "../group/group";
import { LanternTrait } from "../lantern/lantern";
import { LanternPieceTrait } from "../lantern/save";
import { worldPlayerCap } from "../room";
import { readPlacedRecord, type PlacedPiece } from "./layout";
import { rejoinReserveHomes } from "./room";
import { findHomeLantern } from "./rules";
import { findPieceLantern } from "./settle";
import { isHomeReturning } from "./returning";

//  The home's cap, counted by the room: each lantern's pieces, standing,
//  held by the night or stored, against the most a home holds, and the
//  valley's pieces against the most the room's tick holds. Every seat
//  keeps room for a home's first pieces, so the floor is funded before a
//  player arrives or leaves a group: each seat reserves the whole floor,
//  a group's home credits its first pieces against one of its seated
//  members' floors, and a home past its floor builds only where the free room
//  is more than that reserve. The room sends each player their home's count
//  and what the next piece would meet; the page shows that, never what it
//  holds of the world.

/** The most pieces a home holds. */
export const homePieceMost = 150;

/** The pieces each seat keeps room for, a first cabin with its yard. */
export const homePieceFloor = 40;

/** The most pieces the valley holds: a measured row of the room's tick,
 *  and the building kit's own wall, so the two read one number. */
export const valleyPieceMost = 8_000;

/** What a home's next piece meets on the cap. */
export enum HomeRoom {
    /** The piece may stand. */
    Open = "open",
    /** The home holds its most. */
    HomeFull = "home-full",
    /** The home is past its floor and the valley's free room is no more
     *  than the seats reserve. */
    NearlyFull = "nearly-full",
    /** The home is past its floor and the valley holds its most. */
    ValleyFull = "valley-full",
    /** The home is under its floor and the valley holds its most, which
     *  only players who left and whose homes still stand bring about. */
    NoRoomYet = "no-room-yet",
    /** The home is past its floor while a home whose member returned
     *  still waits to stand. */
    Returning = "returning",
}

/** The line a player reads for each refusal of the cap, each at most the
 *  64 characters a command's refusal detail holds. */
export const homeRoomLines: Readonly<
    Record<Exclude<HomeRoom, HomeRoom.Open>, string>
> = {
    [HomeRoom.HomeFull]: `Your home is full: ${homePieceMost} of ${homePieceMost}. Take one down to place another.`,
    [HomeRoom.NearlyFull]: `The valley is nearly full. Homes past ${homePieceFloor} pieces wait for room.`,
    [HomeRoom.ValleyFull]: "The valley is full. New homes build as room frees.",
    [HomeRoom.NoRoomYet]: `The valley has no room yet. Your first ${homePieceFloor} pieces wait for room.`,
    [HomeRoom.Returning]: "A returning home is still standing. Wait for room.",
};

/** What the room sends each player: their home's count, and what its
 *  next piece meets. */
export const HomeAllowanceTrait = defineTrait(
    "homeAllowance",
    () => ({ placed: 0, room: HomeRoom.Open as HomeRoom }),
    { reach: Reach.Owner, types: { placed: "uint16" } },
);

/** The valley's free room and what its seats reserve of it. */
export interface ValleyRoom {
    free: number;
    reserve: number;
    /** Whether a home a member returned to still waits to stand. */
    isHomeReturning?: boolean;
}

/** What a home's next piece meets, at `placed` pieces in a valley with
 *  `valley`'s room. A home under its floor builds while anything is
 *  free, whatever the reserve, since its own lack is part of it; past it,
 *  a home waits while a returning home has pieces still to stand. */
export function judgeHomeRoom(placed: number, valley: ValleyRoom): HomeRoom {
    if (placed >= homePieceMost) return HomeRoom.HomeFull;
    if (placed >= homePieceFloor && valley.isHomeReturning)
        return HomeRoom.Returning;
    if (valley.free <= 0)
        return placed < homePieceFloor
            ? HomeRoom.NoRoomYet
            : HomeRoom.ValleyFull;
    if (placed >= homePieceFloor && valley.free <= valley.reserve)
        return HomeRoom.NearlyFull;
    return HomeRoom.Open;
}

/** The building kit's `scopeOf`: the lantern a home piece counts toward,
 *  standing, held by the night or stored. That is the lantern it is
 *  linked to, or, before the home's settle links it, the lantern whose
 *  land it stands on. A stored piece with no link never stood, so it
 *  counts toward none. A lantern's members never move a piece's scope:
 *  only its link does, and a write of the link rescopes the piece. Before
 *  the first room step, saved piece traits can load before their links.
 *  Wait for those links before looking for any still-unlinked claim. */
export function readHomePieceScope({
    world,
    entity,
    record,
}: PieceScopeContext): Entity | null {
    const linked = entity.get(LanternPieceTrait)?.lantern;
    if (linked) return linked;
    if (record.isStored || shownOn.get(world)?.isRescoped === false)
        return null;
    const placed = readPlacedRecord(record);
    return placed && findPieceLantern(world, placed, record.placedBy);
}

/** What the players were last shown from, and whether it moved since. */
interface Shown {
    /** Whether a piece, a lantern link, a lantern, a group or a seat
     *  changed since the players' counts were written. */
    isStale: boolean;
    /** Whether every piece was rescoped since the world's setup, as a
     *  restore lays the pieces and their links in its own order. */
    isRescoped: boolean;
    /** Pieces whose lantern link changed or went since the last write. */
    pending: Set<Entity>;
    /** Changes that could affect the pressure scan. */
    revision: number;
    /** Steps on every piece that arrives, changes or leaves. */
    piecesVersion: number;
}

const lanterns = createQuery(LanternTrait);
const groups = createQuery(GroupTrait);
const shownOn = new WeakMap<World, Shown>();

/** Marks the players' counts for a write whenever anything they read
 *  changes on `world`, and rescopes a piece whose lantern link changes,
 *  until the return is called. */
export function watchPieceAllowance(world: World, writer: SetupWriter) {
    const shown: Shown = {
        isStale: true,
        isRescoped: false,
        pending: new Set(),
        revision: 0,
        piecesVersion: 0,
    };
    shownOn.set(world, shown);
    const mark = () => {
        shown.isStale = true;
        shown.revision++;
    };
    //  A link laid, moved or taken moves the piece's count with it. The
    //  put-back of a refused transaction is skipped: the building kit's
    //  own journal puts its count back.
    //  A link laid is rescoped at once by the authority the notice hands
    //  over. A change or a removal hands none, so the piece waits for the
    //  next count's write.
    const rescope = (entity: Entity, authority: Authority | null) => {
        mark();
        if (!authority || isTransactionAborting(world)) return;
        if (entity.isAlive() && entity.has(PieceTrait))
            rescopePieces(authority, [entity]);
    };
    const later = (entity: Entity) => {
        mark();
        if (isAuthoritative(world) && !isTransactionAborting(world))
            shown.pending.add(entity);
    };
    const markPiece = () => {
        shown.piecesVersion++;
        mark();
    };
    const stops = [
        ...[PieceTrait, LanternTrait, GroupTrait].flatMap((trait) => {
            const note = trait === PieceTrait ? markPiece : mark;
            return [
                onTraitAdd(writer, trait, note),
                onTraitChange(world, trait, note),
                onTraitRemove(world, trait, note),
            ];
        }),
        onTraitAdd(writer, LanternPieceTrait, rescope),
        onTraitChange(world, LanternPieceTrait, later),
        onTraitRemove(world, LanternPieceTrait, later),
    ];
    return () => {
        for (const stop of stops) stop();
        shownOn.delete(world);
    };
}

/** Marks the players' counts on `world` for a write, as a seat changes
 *  hands: a player joins or leaves. */
export function markHomeAllowance(world: World) {
    const shown = shownOn.get(world);
    if (shown) {
        shown.isStale = true;
        shown.revision++;
    }
}

/** Whether the pressure scan's inputs might have changed. */
export function readAllowanceRevision(world: World): number | undefined {
    return shownOn.get(world)?.revision;
}

/** The reserve cannot exceed a whole floor for each seat and each
 *  returning-home margin. A valley above this amount needs no scan. */
export const reserveMost =
    homePieceFloor * (worldPlayerCap + rejoinReserveHomes);

/** The pieces `lantern`'s home holds, as the room counts them. */
export function readHomeCount(world: World, lantern: Entity): number {
    return readPieceCount(world, { scope: lantern });
}

//  The roster the reserve reads, cleared and filled again by each read,
//  so a placement's cap check allocates nothing: each group's pieces, its
//  seated members, and each member's group.
const placedOf = new Map<Entity, number>();
const seatedOf = new Map<Entity, number>();
const groupOf = new Map<string, Entity>();
const players = createQuery(PlayerTrait);

/** The valley's free room and what its seats reserve, on the room. Reads
 *  who is seated in which group, and each group's pieces, into the
 *  roster on the way.
 *  Every seat reserves a home's first pieces: one that leaves its group
 *  leaves the home with the group, and plants again from nothing. A
 *  group's home credits its first pieces against one seat's floor, so a
 *  member who stays keeps the home's start and each other member keeps a
 *  whole floor. */
export function readValleyRoom(world: World): ValleyRoom {
    placedOf.clear();
    seatedOf.clear();
    groupOf.clear();
    //  A group keeps one home.
    readEach(world, lanterns, ([record], lantern) => {
        if (!record.group) return;
        placedOf.set(
            record.group,
            (placedOf.get(record.group) ?? 0) + readHomeCount(world, lantern),
        );
    });
    readEach(world, groups, ([record], group) => {
        for (const member of record.members) groupOf.set(member, group);
    });
    let seats = 0;
    let reserve = 0;
    readEach(world, players, (_, player) => {
        if (!isPlayer(player)) return;
        seats++;
        const group = groupOf.get(readPlayerId(player));
        if (group) seatedOf.set(group, (seatedOf.get(group) ?? 0) + 1);
        else reserve += readGroupReserve(1, 0);
    });
    for (const [group, seated] of seatedOf)
        reserve += readGroupReserve(seated, placedOf.get(group) ?? 0);
    reserve += readGroupReserve(1, 0) * Math.max(0, worldPlayerCap - seats);
    //  Room for members who left and come back while their homes sleep.
    reserve += readGroupReserve(1, 0) * rejoinReserveHomes;
    //  Every piece of the kit is a home piece.
    return {
        free: valleyPieceMost - readPieceCount(world),
        reserve,
        isHomeReturning: isHomeReturning(world),
    };
}

/** What a group of `seated` members online, whose home holds `placed`,
 *  reserves of the valley: the reserve's one rule. Each seat keeps a
 *  whole floor, and the home's first pieces stand for one seat's. A
 *  player in no group, and an empty seat, count as a group of one with
 *  no home. */
export function readGroupReserve(seated: number, placed: number): number {
    return Math.max(
        0,
        seated * homePieceFloor - Math.min(placed, homePieceFloor),
    );
}

/** The refusal a player reads for `room`, or null where it is open. */
export function readHomeRoomRefusal(room: HomeRoom): BuildRefusalResult | null {
    switch (room) {
        case HomeRoom.Open:
            return null;
        case HomeRoom.HomeFull:
            return {
                refusal: BuildRefusal.PlayerFull,
                detail: homeRoomLines[room],
            };
        default:
            return {
                refusal: BuildRefusal.Invalid,
                detail: homeRoomLines[room],
            };
    }
}

/** The line a full valley reads for a home of `placed`, as the room last
 *  sent its count. The building kit's wall is the valley's most and
 *  refuses before the cap, `world-full` with no detail, so the hammer
 *  words that refusal here, with the cap's own order: a full home first.
 *  Before the room's first count it reads the kit's own line. */
export function readFullValleyLine(placed: number | undefined): string {
    if (placed === undefined)
        return buildRefusalLines[CommandRefusal.WorldFull];
    if (placed >= homePieceMost) return homeRoomLines[HomeRoom.HomeFull];
    return homeRoomLines[
        placed < homePieceFloor ? HomeRoom.NoRoomYet : HomeRoom.ValleyFull
    ];
}

/** What a player's placement asks of the cap. */
export interface HomeCapRequest {
    player: PlayerEntity;
    placed: PlacedPiece;
}

/** Why the cap refuses `request` on `world`, or null where it allows it.
 *  The room judges its own counts; a page judges what the room last sent
 *  its player, for the ghost. A piece outside every lantern's light the
 *  home's rules refuse, so the cap lets it by. */
export function judgeHomeCap(
    world: World,
    { player, placed }: HomeCapRequest,
): BuildRefusalResult | null {
    if (!isAuthoritative(world))
        return readHomeRoomRefusal(
            player.get(HomeAllowanceTrait)?.room ?? HomeRoom.Open,
        );
    const land = findHomeLantern(world, placed, readPlayerId(player), true);
    if (!land) return null;
    return readHomeRoomRefusal(
        judgeHomeRoom(readHomeCount(world, land.entity), readValleyRoom(world)),
    );
}

/** Seconds between two writes of the players' counts while nothing they
 *  read changed. */
const showEverySeconds = 1;

/** Brings the count's scopes current before any sleep or allowance read.
 *  A restore lays the pieces and their links in its own order. */
export function prepareHomeCounts(step: AuthoritativeStep) {
    const shown = shownOn.get(step.world);
    if (!shown) return;
    if (!shown.isRescoped) {
        shown.isRescoped = true;
        rescopePieces(step);
    } else if (shown.pending.size > 0) {
        const pieces = [...shown.pending].filter((entity) => entity.isAlive());
        rescopePieces(step, pieces);
    }
    shown.pending.clear();
}

/** Writes each seated player's home count and what its next piece meets,
 *  where they changed: in the step a piece, a lantern, a group or a seat
 *  changed, and once a second otherwise. */
export function showHomeAllowance(step: AuthoritativeStep) {
    const world = step.world;
    const shown = shownOn.get(world);
    if (shown && !shown.isStale && !isEvery(step, showEverySeconds)) return;
    prepareHomeCounts(step);
    if (shown) shown.isStale = false;
    const valley = readValleyRoom(world);
    readEach(world, players, (_, player) => {
        if (!isPlayer(player)) return;
        const group = groupOf.get(readPlayerId(player));
        const placed = (group && placedOf.get(group)) ?? 0;
        const room = judgeHomeRoom(placed, valley);
        const sent = player.get(HomeAllowanceTrait);
        if (sent?.placed !== placed || sent.room !== room)
            addOrSetTrait(step, player, HomeAllowanceTrait, { placed, room });
    });
}

/** The local player's home count against the most a home holds, and what
 *  its next piece meets, as the room last sent them. */
export interface PieceAllowance {
    placed: number;
    most: number;
    room: HomeRoom;
}

//  The last answer, kept while the room's numbers stand, so a view that
//  reads it each frame renders again only when they change.
let lastAllowance: PieceAllowance | null = null;

/** The local player's home count, as the room sent it, or null on a page
 *  with no player or before the room's first word. The same answer comes
 *  back while the count stands. */
export function readPieceAllowance(world: World): PieceAllowance | null {
    const player = readLocalPlayer(world);
    const sent = player?.get(HomeAllowanceTrait);
    if (!sent) return null;
    if (
        lastAllowance?.placed !== sent.placed ||
        lastAllowance.room !== sent.room
    )
        lastAllowance = {
            placed: sent.placed,
            most: homePieceMost,
            room: sent.room,
        };
    return lastAllowance;
}

/** A number that steps whenever a piece arrives, changes or leaves on
 *  `world`, for a refusal that stands until the pieces change, or 0 on a
 *  world with no watch.
 *  ponytail: the building kit keeps its own pieces version unexported; a
 *  public read of it replaces this. */
export function readPiecesVersion(world: World): number {
    return shownOn.get(world)?.piecesVersion ?? 0;
}

/** The home's count against its most, as the hammer shows it. */
export function describeAllowance({ placed, most }: PieceAllowance) {
    return `Home pieces ${placed} / ${most}`;
}

/** The share of the most from which the count reads amber: 120 of 150. */
const nearShare = 0.8;

/** Whether the count is near enough the most to read amber. */
export function isAllowanceNear({
    placed,
    most,
}: Pick<PieceAllowance, "placed" | "most">) {
    return placed >= most * nearShare;
}
