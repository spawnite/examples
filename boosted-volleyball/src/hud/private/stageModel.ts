import { privateWords } from "../../lobby/homeContent";
import {
    privateSideSeats,
    readPrivateSeats,
    type StandingSeat,
} from "../../lobby/lobby";
import {
    PrivateBotSkill,
    PrivateMatchRefusal,
} from "../../lobby/matchRoomRecord";
import { readPlate, type Plate } from "../../lobby/plates";
import type { RankBadge } from "../../lobby/rankDisplay";
import { Side } from "../../rules/sides";
import { MenuPress, type MenuHint } from "../kit/menu";
import { StagePending } from "./stagePending";
import { skillLabels, stageWords } from "./stageWords";

export { StagePending };

//  The private setup's stage as data: each side's two seats, a player or a
//  bot on each, and the bar's controls for this page's role. The room
//  seats the cars; this reads the same seats from where the cars stand.

/** One party member, as the stage reads them. */
export interface StageMember {
    id: string;
    name: string;
    /** The member's chosen side, null before the room gives one. */
    side: Side | null;
    isYou: boolean;
    isLeader: boolean;
    /** The member's public badge, `PublicRankTrait`. */
    badge: RankBadge;
    /** Whether the member's seat waits for a reconnect. */
    isAway: boolean;
    /** Whether the member joined a moment ago. */
    isArriving: boolean;
}

/** What the stage is drawn from. */
export interface StageFacts {
    /** The party in join order. */
    members: readonly StageMember[];
    /** The seat each member's car stands on, by id, as the room parked it. */
    standing: ReadonlyMap<string, StandingSeat>;
    isLeader: boolean;
    leaderName: string;
    /** The bot skill this page shows: the leader's latest pick on the
     *  leader's page, the room's on every other. */
    botSkill: PrivateBotSkill;
    /** A press the room has not answered, whose line shows unless a
     *  refusal stands. The controls stay as they are, so the focus never
     *  jumps. */
    pending: StagePending | null;
    /** The room's answer to this page's last press, null for none. */
    refusal: PrivateMatchRefusal | null;
    /** Whether the party's search is under way. */
    isSearching: boolean;
}

/** One seat on the stage: a member's, or a bot's to fill at Start. */
export interface StageSeat {
    side: Side;
    seat: number;
    /** The member on it, null for a bot. */
    memberId: string | null;
    /** The plate, its name the member's own, with no mark of this page's. */
    plate: Plate;
    /** Whether the seat is this page's own player's, whose plate marks it
     *  beside the name. */
    isYou: boolean;
    /** Whether the member's seat waits for a reconnect. */
    isAway: boolean;
    /** Whether this bot's seat offers Invite: every bot's seat while the
     *  lobby has room. */
    isInviteSeat: boolean;
    /** Whether a friend who joins now takes this seat, whose Invite
     *  carries the key's prompt, so one prompt shows per key. */
    isLandingSeat: boolean;
}

/** One side's heading and its two seats, the front one first. */
export interface StageSide {
    side: Side;
    /** Whether the heading offers Join: the other side, with a seat this
     *  page's player can take. */
    canJoin: boolean;
    seats: readonly StageSeat[];
}

/** A control the bar holds in place, with why it is off. */
export interface StageControl {
    isEnabled: boolean;
    reason: string | null;
}

/** The bar along the bottom. */
export interface StageBar {
    side: {
        /** This page's side, null before the room gives one. */
        mine: Side | null;
        other: Side;
        /** Whether S, the pad's X and the other heading's Join move this
         *  page's player across: a seat there is open. */
        canSwitch: boolean;
    };
    skill: {
        /** Who picks the skill on a member's page, null on the leader's. */
        picker: string | null;
        /** The skill marked: the leader's latest pick, or the room's. */
        shown: PrivateBotSkill;
    };
    /** The leader's Start, null on a member's page. */
    start: StageControl | null;
    /** A member's wait in Start's slot, null for the leader. */
    waiting: StageWait | null;
    /** The way out of the setup for whoever reads the page. */
    leave: StageLeave;
    /** The room's last refusal, or a waiting press's line, or null. */
    status: string | null;
}

/** Where the setup's way out takes the player who presses it. */
export enum StageLeaveWay {
    /** The leader's: the private match ends and the party goes home. */
    EndForParty = "end-for-party",
    /** A member's: the player leaves the game for its page. */
    LeaveParty = "leave-party",
}

/** The setup's way out, for the leader or a member. */
export interface StageLeave {
    way: StageLeaveWay;
    label: string;
    /** The ask's question, shown when `isConfirmed`. */
    ask: string;
    /** The ask's button that goes. */
    askLeave: string;
    /** Whether the press asks first: the leader's with a friend in the
     *  lobby, a member's always. */
    isConfirmed: boolean;
}

/** A member's wait for the leader's Start, drawn as
 *  `privateWords.waiting` with the name cut alone where it runs long. */
export interface StageWait {
    leaderName: string;
}

/** Everything the stage draws. */
export interface Stage {
    sides: readonly StageSide[];
    bar: StageBar;
    hints: readonly MenuHint[];
}

const sides = [Side.Orange, Side.Blue] as const;

function otherSide(side: Side) {
    return side === Side.Orange ? Side.Blue : Side.Orange;
}

/** The side and seat a friend who joins now takes, as the room seats a
 *  newcomer: the side with fewer players, Orange on a tie, and its first
 *  free seat. Null with the lobby full. */
function readInviteSeat(
    members: readonly StageMember[],
    chosen: Readonly<Record<string, Side>>,
    seats: ReadonlyMap<string, number>,
): { side: Side; seat: number } | null {
    if (members.length >= privateSideSeats * sides.length) return null;
    const count = (side: Side) =>
        members.filter((member) => chosen[member.id] === side).length;
    const side =
        count(Side.Blue) < count(Side.Orange) ? Side.Blue : Side.Orange;
    for (let seat = 0; seat < privateSideSeats; seat++)
        if (
            !members.some(
                (member) =>
                    chosen[member.id] === side && seats.get(member.id) === seat,
            )
        )
            return { side, seat };
    return null;
}

/** The stage for `facts`. */
export function readStage(facts: StageFacts): Stage {
    const chosen: Record<string, Side> = Object.create(null);
    for (const member of facts.members)
        if (member.side) chosen[member.id] = member.side;
    const seats = readPrivateSeats(
        facts.members.map((member) => member.id),
        chosen,
        facts.standing,
    );
    const botName = stageWords.botName(skillLabels[facts.botSkill]);
    const invite = readInviteSeat(facts.members, chosen, seats);
    const me = facts.members.find((member) => member.isYou);
    const mine = me?.side ?? null;
    const other = otherSide(mine ?? Side.Blue);
    const isFull = (side: Side) =>
        facts.members.filter((member) => member.side === side).length >=
        privateSideSeats;
    const away = facts.members.find((member) => member.isAway);
    const canSwitch = mine !== null && !isFull(other);
    const stageSides = sides.map((side): StageSide => {
        const row: StageSeat[] = [];
        const onSeat = (seat: number) =>
            facts.members.find(
                (each) =>
                    chosen[each.id] === side && seats.get(each.id) === seat,
            );
        for (let seat = 0; seat < privateSideSeats; seat++) {
            const member = onSeat(seat);
            row.push({
                side,
                seat,
                memberId: member?.id ?? null,
                //  The page's own mark is the plate's to draw beside the
                //  name, so a long name gives way and the mark stays.
                plate: member
                    ? readPlate({
                          ...member,
                          isYou: false,
                          isWaitingForNextSearch: false,
                      })
                    : {
                          name: botName,
                          isLeader: false,
                          line: "",
                          emblem: null,
                          isMarked: false,
                      },
                isYou: member?.isYou ?? false,
                isAway: member?.isAway ?? false,
                isInviteSeat: !member && invite !== null,
                isLandingSeat:
                    !member && invite?.side === side && invite.seat === seat,
            });
        }
        return {
            side,
            canJoin: side === other && canSwitch,
            seats: row,
        };
    });
    const start: StageControl | null = facts.isLeader
        ? {
              isEnabled: !away && !facts.isSearching,
              reason: away
                  ? stageWords.startAway(away.name)
                  : facts.isSearching
                    ? stageWords.refusals[PrivateMatchRefusal.Searching]
                    : null,
          }
        : null;
    const leave: StageLeave = facts.isLeader
        ? {
              way: StageLeaveWay.EndForParty,
              label: privateWords.leave,
              ask: privateWords.leaveAsk,
              askLeave: privateWords.endMatch,
              isConfirmed: facts.members.some((member) => !member.isYou),
          }
        : {
              way: StageLeaveWay.LeaveParty,
              label: privateWords.leaveParty,
              ask: privateWords.leavePartyAsk,
              askLeave: privateWords.leaveParty,
              isConfirmed: true,
          };
    const bar: StageBar = {
        side: { mine, other, canSwitch },
        skill: facts.isLeader
            ? {
                  picker: null,
                  shown: facts.botSkill,
              }
            : {
                  picker: stageWords.picks(facts.leaderName),
                  shown: facts.botSkill,
              },
        start,
        waiting: facts.isLeader ? null : { leaderName: facts.leaderName },
        leave,
        //  A refusal keeps its line while a later press waits.
        status: facts.refusal
            ? stageWords.refusals[facts.refusal]
            : facts.pending
              ? stageWords.pending[facts.pending]
              : null,
    };
    return {
        sides: stageSides,
        bar,
        hints: readStageHints(bar),
    };
}

/** The hint row: only a press no control on the screen prints. The
 *  focused control carries Select's glyph, and the open seat's Invite and
 *  the foot's Back their own. An open seat adds Switch side, which the
 *  screen hides while it cannot take that press. */
function readStageHints(bar: StageBar): MenuHint[] {
    return bar.side.canSwitch
        ? [{ press: MenuPress.SwitchSide, label: privateWords.switchSide }]
        : [];
}
