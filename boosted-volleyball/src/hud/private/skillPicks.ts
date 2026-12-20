import { PrivateBotSkill } from "../../lobby/matchRoomRecord";

//  The leader's bot skill picks on their way to the room, one lane of
//  `pressGate`: a slow reply never drops the latest pick, and Start,
//  which the room takes its own skill from, carries the one on screen.

/** Where the leader's picks stand. */
export interface SkillPicks {
    /** The pick the room has not answered yet, or null. */
    inFlight: PrivateBotSkill | null;
    /** The leader's latest pick, sent once the one in flight is answered,
     *  or null. */
    wanted: PrivateBotSkill | null;
    /** A pick the room accepted that the page has not drawn yet, or null. */
    accepted: PrivateBotSkill | null;
}

export const noPicks: SkillPicks = {
    inFlight: null,
    wanted: null,
    accepted: null,
};

/** The picks, and the skill to send now or null. */
export interface SkillPickResult {
    picks: SkillPicks;
    send: PrivateBotSkill | null;
}

/** The leader picks `skill` with the room at `room`. */
export function pickSkill(
    picks: SkillPicks,
    skill: PrivateBotSkill,
    room: PrivateBotSkill,
): SkillPickResult {
    if (picks.inFlight === null)
        //  An accepted pick the page has not drawn yet holds over the
        //  room's skill as drawn.
        return skill === (picks.accepted ?? room)
            ? { picks: { ...picks, wanted: null }, send: null }
            : {
                  picks: { ...picks, inFlight: skill, wanted: null },
                  send: skill,
              };
    return {
        picks: {
            ...picks,
            wanted: skill === picks.inFlight ? null : skill,
        },
        send: null,
    };
}

/** The room answers the pick in flight, accepted or not, with the room
 *  at `room` before the answer is drawn. */
export function answerSkill(
    picks: SkillPicks,
    isAccepted: boolean,
    room: PrivateBotSkill,
): SkillPickResult {
    const accepted = isAccepted ? picks.inFlight : picks.accepted;
    const holds = accepted ?? room;
    const next = picks.wanted;
    if (next === null || next === holds)
        return {
            picks: { inFlight: null, wanted: null, accepted },
            send: null,
        };
    return { picks: { inFlight: next, wanted: null, accepted }, send: next };
}

/** The skill Start carries: the leader's latest pick, else the room's.
 *  The room refuses Start itself where the leader may not start, so the
 *  page never starts on a skill the leader did not see picked. */
export function readStartSkill(
    picks: SkillPicks,
    room: PrivateBotSkill,
): PrivateBotSkill {
    return picks.wanted ?? picks.inFlight ?? picks.accepted ?? room;
}

/** The page drew the room at `room`: an accepted pick it shows is done. */
export function seeRoomSkill(
    picks: SkillPicks,
    room: PrivateBotSkill,
): SkillPicks {
    return picks.accepted === room ? { ...picks, accepted: null } : picks;
}
