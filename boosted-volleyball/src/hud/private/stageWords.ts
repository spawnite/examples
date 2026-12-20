import {
    PrivateBotSkill,
    PrivateMatchRefusal,
} from "../../lobby/matchRoomRecord";
import { StagePending } from "./stagePending";

//  The private setup stage's words that the copy deck does not hold, each
//  provisional until the copy pass. The deck's own lines stay in the
//  home's `privateWords`.

/** Each bot skill's label: the room's `standard` reads Casual. */
export const skillLabels: Readonly<Record<PrivateBotSkill, string>> = {
    [PrivateBotSkill.Rookie]: "Rookie",
    [PrivateBotSkill.Standard]: "Casual",
    [PrivateBotSkill.Pro]: "Pro",
};

/** The skills in the bar's order, weakest first. */
export const skillOrder = [
    PrivateBotSkill.Rookie,
    PrivateBotSkill.Standard,
    PrivateBotSkill.Pro,
] as const;

export const stageWords = {
    /** A bot's plate, with the room's skill. */
    botName: (skill: string) => `Bot · ${skill}`,
    /** The other side's heading's press, which moves the player across. */
    join: "Join",
    /** Join's spoken name, which says the side it joins. */
    joinSide: (side: string) => `Join ${side}`,
    settings: "Settings",
    back: "Back",
    /** A member's read-only skill: who sets it. */
    picks: (name: string) => `${name} picks`,
    startAway: (name: string) => `Start opens once ${name} is back`,
    joinedSide: (name: string, side: string) => `${name} joined ${side}.`,
    pending: {
        [StagePending.Side]: "Switching side…",
        [StagePending.Skill]: "Changing bot skill…",
        [StagePending.Start]: "Starting the match…",
        [StagePending.Back]: "Leaving…",
    } satisfies Record<StagePending, string>,
    refusals: {
        [PrivateMatchRefusal.NotLeader]: "Only the leader can do that.",
        [PrivateMatchRefusal.NotMember]: "You are no longer in this lobby.",
        [PrivateMatchRefusal.NotSetup]: "The setup has closed.",
        [PrivateMatchRefusal.Busy]: "The court is busy. Try again.",
        [PrivateMatchRefusal.Searching]: "Cancel the search to start.",
        [PrivateMatchRefusal.MemberAway]: "Start opens once everyone is back.",
        [PrivateMatchRefusal.SideFull]: "That seat was just taken.",
        [PrivateMatchRefusal.StaleEpoch]: "The setup changed. Try again.",
        [PrivateMatchRefusal.NoContest]: "No match is running.",
    } satisfies Record<PrivateMatchRefusal, string>,
};
