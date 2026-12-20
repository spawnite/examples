import {
    Hud,
    Text,
    useActionHeld,
    usePlayer,
    useQueryFirst,
    useTrait,
    useWorldRead,
} from "@spawnite/engine";
import {
    isPlayer,
    readPlayerId,
    readPlayers,
    type World,
} from "@spawnite/engine/core";
import { MatchRoomTrait } from "../../lobby/matchRoom";
import { MatchMode, PrivateMatchTrait } from "../../lobby/matchRoomRecord";
import { drills } from "../../practice/drills";
import {
    findMatchEntity,
    MatchTrait,
    RefereeTrait,
} from "../../rules/matchState";
import { Side } from "../../rules/sides";
import { MatchStatsTrait } from "../../rules/stats";
import { readTuning } from "../../tuning/tuning";
import { useHudClass } from "../hudClass";
import { Scoreboard } from "../results/ResultsBoard";
import { readScoreSides } from "../scoreboard";
import { readLiveBoard } from "./liveBoard";
import "./heldBoard.css";

//  The scoreboard while Tab or the pad's View is held during a match, as
//  Rocket League's: the end board's table with live counts and the score.
//  It draws over the court only while held, takes no input and no focus,
//  and moves no camera. Unheld, only the key's listener stands.

/** The score as the top centre counts it, or null with no match. */
function readBoardScores(world: World): Record<Side, number> | null {
    const match = findMatchEntity(world);
    const record = match?.get(MatchTrait);
    if (!match || !record) return null;
    const sides = readScoreSides(
        record,
        match.get(RefereeTrait) ?? null,
        readTuning(world),
    );
    return {
        [Side.Orange]: sides[Side.Orange].points,
        [Side.Blue]: sides[Side.Blue].points,
    };
}

/** The ids of the players in the room. */
function readPresentIds(world: World): string[] {
    return readPlayers(world).map(readPlayerId);
}

/** No rank emblem on a row while the match plays, as Rocket League's
 *  board shows none until the end. */
function renderNoBadge() {
    return null;
}

/** The board itself, mounted only while the key is held, so its reads
 *  cost nothing the rest of the match. */
function LiveBoard() {
    const hudClass = useHudClass();
    const match = useQueryFirst(MatchTrait);
    const stats = useTrait(match, MatchStatsTrait);
    const me = usePlayer() ?? null;
    const presentIds = useWorldRead(readPresentIds);
    const room = useTrait(useQueryFirst(MatchRoomTrait), MatchRoomTrait);
    const privateMatch = useTrait(
        useQueryFirst(PrivateMatchTrait),
        PrivateMatchTrait,
    );
    const scores = useWorldRead(readBoardScores);
    if (!stats || !scores) return null;
    const teams = readLiveBoard({
        stats,
        localId: me && isPlayer(me) ? readPlayerId(me) : null,
        presentIds,
        //  As the end board names them (MatchEnd.tsx).
        leftIds:
            room?.mode === MatchMode.Private
                ? (privateMatch?.leftPlayerIds ?? [])
                : [],
    });
    return (
        <Hud>
            <Text as="div" className={`${hudClass} ss-held-board`}>
                <Text as="div" className="ss-held-board-plate">
                    <Scoreboard
                        teams={teams}
                        scores={scores}
                        renderBadge={renderNoBadge}
                    />
                </Text>
            </Text>
        </Hud>
    );
}

/** The scoreboard while its key is held. The match's HUD mounts it. */
export function HeldBoard() {
    const isHeld = useActionHeld(drills.actions.lessonMenu);
    return isHeld ? <LiveBoard /> : null;
}
