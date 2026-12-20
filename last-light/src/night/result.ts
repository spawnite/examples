import {
    addOrSetTrait,
    addTrait,
    createQuery,
    defineTrait,
    destroy,
    Reach,
    readAudience,
    readEach,
    readPlayerId,
    readPlayerName,
    readPlayers,
    setAudience,
    setTrait,
    spawnAudience,
    type AudienceEntity,
    type AuthoritativeStep,
    type DeepReadonly,
    type Entity,
} from "@spawnite/engine/core";
import { isRoomScanDue } from "../rules/roomCadences";
import { readPlayersByAccount } from "../board/results";
import { boardColumns, BoardColumn, composeBoard } from "../board/rules";
import {
    BoardTallyTrait,
    orderBoardEntries,
    type TallyRecord,
} from "../board/tally";
import { keepMembers } from "../group/positions";
import { NightRole, type NightListed } from "./record";
import { SealedRosterTrait } from "./siege";

//  A night's result as its plate lists it, written at its settlement on
//  its sealed roster: one row a listed player and the night's four totals.
//  It reaches the listed players' pages alone, the roster's audience, and
//  each player's pay stays the player's own.

/** One listed player's part in a night. */
export interface ResultRow {
    account: string;
    /** The name the fight met the player by, or "" for one it never met
     *  who has left. */
    name: string;
    role: NightRole;
    /** The creatures the player's hits downed. */
    creatures: number;
    /** Health the player's hits took from the night's creatures,
     *  rounded. */
    damage: number;
    /** Embers the player banked that restored the flame. */
    flame: number;
    revives: number;
    /** The board's columns the player ranks first in, as the board ranks
     *  them: a tie to who reached the value first. */
    leads: BoardColumn[];
}

/** A night's result: its rows in the list's order and its totals. */
export interface NightResultRecord {
    rows: ResultRow[];
    /** The waves the night held, of `waves`. */
    wavesHeld: number;
    waves: number;
    /** The creatures the night downed, whoever downed them. */
    kills: number;
    /** The lowest its flame fell, as a share of the full flame. */
    lowestFlame: number;
    /** Seconds from its start to its end. */
    seconds: number;
    /** What a held night paid each member, which every member saw before
     *  its start; a helper wins a quarter. 0 for a night not held. */
    potEach: number;
}

/** A settled night's result, on its sealed roster. */
export const NightResultTrait = defineTrait(
    "nightResult",
    {
        rows: () => [] as ResultRow[],
        wavesHeld: 0,
        waves: 0,
        kills: 0,
        lowestFlame: 1,
        seconds: 0,
        potEach: 0,
    },
    { reach: Reach.Audience },
);

/** On the audience a night's result reaches, the room's alone: the sealed
 *  roster it stands for, so it goes with the roster. */
const ResultAudienceTrait = defineTrait(
    "nightResultAudience",
    { roster: null as Entity | null },
    { reach: Reach.Authority, entities: ["roster"] },
);

/** `result` as plain copies, to write again. */
export const copyNightResult = (
    result: DeepReadonly<NightResultRecord>,
): NightResultRecord => ({
    ...result,
    rows: result.rows.map((row) => ({ ...row, leads: [...row.leads] })),
});

/** What a settled night hands `writeNightResult`. */
export interface NightEnd {
    list: readonly NightListed[];
    isHeld: boolean;
    /** The waves the night cleared before its end, and its count. */
    wavesCleared: number;
    waves: number;
    kills: number;
    lowestFlame: number;
    seconds: number;
    potEach: number;
}

/** What `composeNightResult` reads: the settled night, the fight's
 *  tally, and the names of the players in the room, which come first. */
export interface NightResultFacts extends NightEnd {
    tally: DeepReadonly<
        Pick<TallyRecord, "players" | "order" | "kills" | "names">
    >;
    names: Readonly<Record<string, string>>;
}

/** A night's result from its list, its tally and its end. A held night
 *  held every wave, and a lost one the waves it cleared. */
export function composeNightResult(input: NightResultFacts): NightResultRecord {
    const { list, tally, names } = input;
    const board = composeBoard(
        orderBoardEntries(
            tally,
            list.map(({ account }) => account),
        ),
    );
    return {
        rows: list.map(({ account, role }) => {
            const columns = tally.players[account];
            const ranking = board.rankings.get(account);
            return {
                account,
                name: names[account] || tally.names[account] || "",
                role,
                creatures: tally.kills[account] ?? 0,
                damage: Math.round(columns?.[BoardColumn.Damage].value ?? 0),
                flame: columns?.[BoardColumn.Embers].value ?? 0,
                revives: columns?.[BoardColumn.Revives].value ?? 0,
                leads: boardColumns.filter(
                    (column) => ranking?.[column].rank === 1,
                ),
            };
        }),
        wavesHeld: input.isHeld ? input.waves : input.wavesCleared,
        waves: input.waves,
        kills: input.kills,
        lowestFlame: input.lowestFlame,
        seconds: input.seconds,
        potEach: input.isHeld ? input.potEach : 0,
    };
}

/** `rows` ranked as the plate lists them: the most creatures first, then
 *  the most damage, then the list's order. */
export const rankResultRows = <
    Row extends Pick<ResultRow, "creatures" | "damage">,
>(
    rows: readonly Row[],
): Row[] =>
    rows
        .map((row, index) => ({ row, index }))
        .sort(
            (first, second) =>
                second.row.creatures - first.row.creatures ||
                second.row.damage - first.row.damage ||
                first.index - second.index,
        )
        .map(({ row }) => row);

/** Writes `siege`'s result on `roster`, its sealed roster, from its tally
 *  and `end`. */
export function writeNightResult(
    step: AuthoritativeStep,
    siege: Entity,
    roster: Entity,
    end: NightEnd,
) {
    const tally = siege.get(BoardTallyTrait);
    const names: Record<string, string> = {};
    for (const player of readPlayers(step.world))
        names[readPlayerId(player)] = readPlayerName(player);
    const sealed = roster.get(SealedRosterTrait);
    if (sealed)
        setTrait(step, roster, SealedRosterTrait, {
            ...sealed,
            accounts: [...sealed.accounts],
            isResultKept: true,
        });
    addOrSetTrait(
        step,
        roster,
        NightResultTrait,
        composeNightResult({
            ...end,
            tally: {
                players: tally?.players ?? {},
                order: tally?.order ?? [],
                kills: tally?.kills ?? {},
                names: tally?.names ?? {},
            },
            names,
        }),
    );
}

const results = createQuery(NightResultTrait);
const resultAudiences = createQuery(ResultAudienceTrait);

/** Keeps each night result's audience to the listed players in the room:
 *  made in the step its result is written, so the plate reaches them at
 *  once, its members kept four times a second after,
 *  and ended once its roster goes. */
export function keepResultAudiences(step: AuthoritativeStep) {
    const world = step.world;
    const isMembersStep = isRoomScanDue(step, "keepResultAudiences");
    rosters.length = 0;
    readEach(world, results, (_, roster) => {
        if (isMembersStep || !readResultAudience(world, roster))
            rosters.push(roster);
    });
    gone.length = 0;
    readEach(world, resultAudiences, ([{ roster }], audience) => {
        if (!roster?.isAlive()) gone.push(audience);
    });
    for (const audience of gone) destroy(step, audience);
    if (rosters.length === 0) return;
    const players = readPlayersByAccount(world);
    for (const roster of rosters) {
        const members = (roster.get(NightResultTrait)?.rows ?? []).flatMap(
            ({ account }) => players.get(account) ?? [],
        );
        const audience = readResultAudience(world, roster);
        if (audience) {
            keepMembers(step, audience, members);
            continue;
        }
        const made = spawnAudience(step, { members });
        addTrait(step, made, ResultAudienceTrait, { roster });
        setAudience(step, roster, made);
    }
}

//  This step's rosters to keep, and audiences to end.
const rosters: Entity[] = [];
const gone: Entity[] = [];

/** The audience `roster`'s result reaches, or null before it has one. */
function readResultAudience(
    world: AuthoritativeStep["world"],
    roster: Entity,
): AudienceEntity | null {
    const kept = readAudience(world, roster);
    //  Only this system names an audience here, one it marked as the
    //  roster's.
    return typeof kept !== "string" &&
        kept.isAlive() &&
        kept.has(ResultAudienceTrait)
        ? (kept as AudienceEntity)
        : null;
}
