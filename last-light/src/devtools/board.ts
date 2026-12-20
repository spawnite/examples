import {
    addOrSetTrait,
    createQuery,
    readGameSeconds,
    readPlayerId,
    readPlayers,
    setTrait,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { BoardColumn, type PlayerTally } from "../board/rules";
import { BoardTallyTrait, type TallyRecord } from "../board/tally";
import {
    destroySiege,
    readSealedAccounts,
    SiegeRosterTrait,
    SiegeTrait,
    type Activity,
} from "../night/siege";
import { standPinePost } from "../pine/bell";
import { callPine, endPine, findPineSiege, isPineRunning } from "../pine/event";
import { PineEnd, PineEventTrait, PinePlazaTrait } from "../pine/eventTrait";
import { markWindow, pineWaves } from "../pine/rules";
import { PlaytestBoard, PlaytestRefusal } from "./playtest";

//  The Play tools' boards, so a person reads each one without fighting
//  for it: the Pine's results at a win or a loss, and the stand-in numbers
//  of a night a play tool ends. Each fills its board with the sender, the
//  players in the room and stand-ins, whose names say they stand in.

const plazas = createQuery(PinePlazaTrait);

/** Stand-ins the Play tools' boards add beside the room's players, so a
 *  creator alone reads a board of 8. */
export const playtestStandIns = 7;

/** Seconds the stand-in fight ran, which the outcome's time reads. */
const foughtSeconds = 6 * 60 + 12;
/** Creatures the stand-in fight downed, which its plate totals. */
const foughtKills = 184;

/** The fight a board reports: every player in the room, the sender
 *  first, then the stand-ins, each with a tally and active windows. */
function composeFight(
    step: AuthoritativeStep,
    sender: PlayerEntity,
    standIns: number,
) {
    const own = readPlayerId(sender);
    const accounts = [
        own,
        ...readPlayers(step.world)
            .map(readPlayerId)
            .filter((account) => account !== own),
    ];
    const tally: TallyRecord = {
        players: {},
        order: [],
        names: {},
        kills: {},
        revives: [],
    };
    const activity: Record<string, Activity> = {};
    const atSeconds = readGameSeconds(step);
    const addPlayer = (account: string, name: string, place: number) => {
        tally.order.push(account);
        if (name) tally.names[account] = name;
        tally.players[account] = readStandInTally(place, atSeconds);
        let windows = 0;
        for (let window = 0; window < 12; window++)
            windows = markWindow(windows, window);
        activity[account] = { wave: 3, waves: windows };
    };
    accounts.forEach((account, index) => addPlayer(account, "", index));
    for (let index = 1; index <= standIns; index++)
        addPlayer(
            `stand-in-${index}`,
            `Stand-in ${index}`,
            accounts.length + index - 1,
        );
    return { tally, activity, counted: tally.order };
}

/** Gives `siege`'s sealed players stand-in numbers where nobody struck a
 *  creature, so a night a play tool ends shows its result plate full: a
 *  tally, creatures downed, and a lowest flame of 41%. A night someone
 *  fought keeps its own. */
export function fillStandInResult(step: AuthoritativeStep, siege: Entity) {
    const record = siege.get(SiegeTrait);
    if (!record || (siege.get(BoardTallyTrait)?.order.length ?? 0) > 0) return;
    const atSeconds = readGameSeconds(step);
    const accounts = readSealedAccounts(siege);
    const tally: TallyRecord = {
        players: {},
        order: [...accounts],
        //  The names the night's start met, so a player who left keeps one.
        names: { ...siege.get(BoardTallyTrait)?.names },
        kills: {},
        revives: [],
    };
    accounts.forEach((account, place) => {
        tally.players[account] = readStandInTally(place, atSeconds);
        tally.kills[account] = Math.max(31 - place * 5, 1);
    });
    addOrSetTrait(step, siege, BoardTallyTrait, tally);
    const kills = Object.values(tally.kills).reduce(
        (sum, count) => sum + count,
        0,
    );
    setTrait(step, siege, SiegeTrait, {
        ...record,
        kills: record.kills + kills,
        lowestFlame: Math.min(record.lowestFlame, 0.41),
    });
}

/** The `place`th player's stand-in tally: the sender second in damage,
 *  first in embers, so each column's line and rank both read. */
function readStandInTally(place: number, atSeconds: number): PlayerTally {
    const damage = place === 0 ? 1600 : 1900 - place * 170;
    const embers = place === 0 ? 9 : Math.max(7 - place, 0);
    const revives = place % 3 === 1 ? 2 : place % 3 === 2 ? 1 : 0;
    return {
        [BoardColumn.Damage]: { value: damage, reachedAtSeconds: atSeconds },
        [BoardColumn.Embers]: { value: embers, reachedAtSeconds: atSeconds },
        [BoardColumn.Revives]: { value: revives, reachedAtSeconds: atSeconds },
    };
}

/** Why a board step did not land. */
type BoardRefusal = PlaytestRefusal.NoPlaza | PlaytestRefusal.PineUnderWay;

/** What `showBoard` shows. */
export interface ShowBoardOptions {
    board: PlaytestBoard;
    /** Stand-ins beside the room's players. */
    standIns: number;
}

/** Shows `board` to `sender`: the Pine's event ended at once with a full
 *  board and its pay. Null where it landed. */
export function showBoard(
    step: AuthoritativeStep,
    sender: PlayerEntity,
    { board: asked, standIns }: ShowBoardOptions,
): BoardRefusal | null {
    const fight = composeFight(step, sender, standIns);
    if (!step.world.queryFirst(plazas)) return PlaytestRefusal.NoPlaza;
    if (isPineRunning(step.world)) return PlaytestRefusal.PineUnderWay;
    const ended = findPineSiege(step.world);
    if (ended) destroySiege(step, ended);
    const post = standPinePost(step);
    const siege = callPine(step, post, sender);
    const pine = siege.get(PineEventTrait);
    if (!pine) return null;
    const isWin = asked === PlaytestBoard.PineWin;
    setTrait(step, siege, PineEventTrait, {
        ...pine,
        //  A young world's clock may stand short of the fight's length.
        firstWaveAtSeconds: Math.max(readGameSeconds(step) - foughtSeconds, 0),
        wavesDone: isWin ? 3 : 2,
    });
    const record = siege.get(SiegeTrait);
    if (record)
        setTrait(step, siege, SiegeTrait, {
            ...record,
            kills: isWin ? foughtKills : Math.round(foughtKills / 2),
            wavesCleared: isWin ? pineWaves : 2,
        });
    const roster = siege.get(SiegeRosterTrait);
    if (roster)
        setTrait(step, siege, SiegeRosterTrait, {
            activity: fight.activity,
            staker: roster.staker,
        });
    addOrSetTrait(step, siege, BoardTallyTrait, fight.tally);
    endPine(
        step,
        siege,
        post,
        isWin ? PineEnd.Held : PineEnd.Lost,
        fight.counted,
    );
    return null;
}
