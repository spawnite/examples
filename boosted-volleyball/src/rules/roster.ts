import { BotRole } from "../bots/roles";
import { Side } from "./sides";

//  Who sits where when a match opens. A match room reads its arrivals
//  through `readRoster` alone: the teleport's arrivals now, each tagged
//  with the lobby it came from, and the queue's match record once the
//  queue lands, so the seating rule never changes with the source.

/** Each side's seats. */
export const seatsPerSide = 2;

/** One player arriving for a match, and the party the player came with:
 *  any value that tells two parties apart, such as the lobby's room id. A
 *  player is any value that tells two players apart. */
export interface RosterArrival<Player = unknown> {
    player: Player;
    party: string;
}

/** A player's place in the match: a side and a seat on it, 0 or 1. */
export interface RosterSeat<Player = unknown> {
    player: Player;
    side: Side;
    seat: number;
}

/** The side with more free seats in `used`, orange on a tie. */
function findRoomierSide(used: Record<Side, number>): Side {
    return used[Side.Blue] < used[Side.Orange] ? Side.Blue : Side.Orange;
}

/** The match's seats for `arrivals`. Each party sits on one side where it
 *  fits, on the side with more free seats, the larger party first and the
 *  earlier on a tie. A party larger than a side spreads, each member in
 *  arrival order to the side with more free seats, so a party of four
 *  plays two against two. Seats left over are the fillers', and an
 *  arrival past the four seats is left out. */
export function readRoster<Player>(
    arrivals: readonly RosterArrival<Player>[],
): RosterSeat<Player>[] {
    const parties = new Map<string, Player[]>();
    for (const { player, party } of arrivals) {
        const members = parties.get(party);
        if (members) members.push(player);
        else parties.set(party, [player]);
    }
    //  A Map keeps first-arrival order, and the sort is stable.
    const ordered = [...parties.values()].sort((a, b) => b.length - a.length);
    const used: Record<Side, number> = { [Side.Orange]: 0, [Side.Blue]: 0 };
    const roster: RosterSeat<Player>[] = [];
    const sit = (player: Player, side: Side) => {
        roster.push({ player, side, seat: used[side] });
        used[side] += 1;
    };
    for (const members of ordered) {
        const side = findRoomierSide(used);
        if (seatsPerSide - used[side] >= members.length) {
            for (const player of members) sit(player, side);
            continue;
        }
        for (const player of members) {
            const roomier = findRoomierSide(used);
            if (used[roomier] < seatsPerSide) sit(player, roomier);
        }
    }
    return roster;
}

/** One player arriving for a match the queue put on teams, and the team
 *  it named, or null for none. */
export interface TeamArrival<Player = unknown> {
    player: Player;
    team: string | null;
}

/** The match's seats for `arrivals` the queue put on teams: each player
 *  on the side its team names, `orange` or `blue`, in arrival order. A
 *  player on no team or another, or past a side's seats, is left out. */
export function readTeamRoster<Player>(
    arrivals: readonly TeamArrival<Player>[],
): RosterSeat<Player>[] {
    const used: Record<Side, number> = { [Side.Orange]: 0, [Side.Blue]: 0 };
    const roster: RosterSeat<Player>[] = [];
    for (const { player, team } of arrivals) {
        const side =
            team === Side.Orange || team === Side.Blue ? team : undefined;
        if (side === undefined || used[side] >= seatsPerSide) continue;
        roster.push({ player, side, seat: used[side] });
        used[side] += 1;
    }
    return roster;
}

/** A queue's match as its lineup reads it: its groups in the queue's
 *  order, and whether it put the players on teams. */
export interface QueueLineup {
    groups: readonly {
        ticketId: string;
        members: readonly { playerId: string; declaredTeam: string | null }[];
    }[];
    teams: readonly unknown[] | null;
}

/** The seats of the queue's match for `playerIds`, in the queue's member
 *  order whatever order they came in: each party on one side, or each
 *  player on the side the queue's team names. The parked lineup and the
 *  assembly both read it, so a player starts in the spot it waited in.
 *  Players the match's groups do not name sit after them, as one party. */
export function readQueueSeats(
    match: QueueLineup,
    playerIds: readonly string[],
): RosterSeat<string>[] {
    const order = match.groups.flatMap((group) =>
        group.members.map((member) => ({
            player: member.playerId,
            party: group.ticketId,
            team: member.declaredTeam,
        })),
    );
    const arrivals = playerIds
        .map(
            (id) =>
                order.find((entry) => entry.player === id) ?? {
                    player: id,
                    party: "",
                    team: null,
                },
        )
        .sort((left, right) => rank(left.player) - rank(right.player));
    function rank(id: string) {
        const index = order.findIndex((entry) => entry.player === id);
        return index < 0 ? order.length : index;
    }
    return match.teams ? readTeamRoster(arrivals) : readRoster(arrivals);
}

/** A seat `readRoster` left over, and the role of the bot that takes it. */
export interface BotSeat {
    side: Side;
    seat: number;
    role: BotRole;
}

/** The role of the bot in `seat`, where `hasPerson` says whether a person
 *  plays on its side: the person's partner, otherwise the returning
 *  pair's front in the first seat and its back in the second. */
export function readBotRole(seat: number, hasPerson: boolean): BotRole {
    if (hasPerson) return BotRole.Partner;
    return seat === 0 ? BotRole.Front : BotRole.Back;
}

/** The seats `roster` leaves over, orange then blue by seat, as
 *  `startMatch` seats them, each with its bot's role. */
export function readBotSeats<Player>(
    roster: readonly RosterSeat<Player>[],
): BotSeat[] {
    const found: BotSeat[] = [];
    for (const side of [Side.Orange, Side.Blue]) {
        const taken = roster.filter((each) => each.side === side);
        for (let seat = 0; seat < seatsPerSide; seat++)
            if (!taken.some((each) => each.seat === seat))
                found.push({
                    side,
                    seat,
                    role: readBotRole(seat, taken.length > 0),
                });
    }
    return found;
}

/** The bots that leave their seats for the people `waiting` for one. Each
 *  person is given by the side they played on, null for a newcomer. A
 *  person who comes back takes an open seat of their own side, or else a
 *  bot there leaves. Where their side has neither, and for a newcomer, any
 *  seat still open does, or else a bot on the side with fewer people
 *  leaves, the first of `bots` on a tie. */
export function readLeavingBots<Bot>({
    bots,
    waiting,
    open,
    peopleOn,
}: {
    bots: readonly { bot: Bot; side: Side }[];
    waiting: readonly (Side | null)[];
    /** Each side's seats with an idle car or none. */
    open: Readonly<Record<Side, number>>;
    /** Each side's seated people. */
    peopleOn: Readonly<Record<Side, number>>;
}): Bot[] {
    const free = { ...open };
    const staying = [...bots];
    const leaving: Bot[] = [];
    let unplaced = 0;
    for (const side of waiting) {
        if (side && free[side] > 0) {
            free[side]--;
            continue;
        }
        const own = staying.findIndex((each) => each.side === side);
        if (own < 0) unplaced++;
        else leaving.push(...staying.splice(own, 1).map(({ bot }) => bot));
    }
    const short = unplaced - free[Side.Orange] - free[Side.Blue];
    if (short > 0)
        leaving.push(
            ...staying
                .sort((a, b) => peopleOn[a.side] - peopleOn[b.side])
                .slice(0, short)
                .map(({ bot }) => bot),
        );
    return leaving;
}
