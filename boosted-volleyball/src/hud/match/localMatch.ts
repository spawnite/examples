import {
    createQuery,
    readControlled,
    readEach,
    readGameSeconds,
    readLocalPlayer,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { findBall, RallyPhase, RallyTrait } from "../../ball/ball";
import { isSideSetSpent, readSetterSide } from "../../ball/set";
import { CarTrait } from "../../car/car";
import {
    findMatchEntity,
    MatchPhase,
    MatchTrait,
    RefereeTrait,
} from "../../rules/matchState";
import { readRefereeRules } from "../../rules/referee";
import { SideTrait, type Side } from "../../rules/sides";
import { readTouchState, type TouchReading } from "../../rules/touchState";
import { readTuning } from "../../tuning/tuning";
import {
    readCourtMarks,
    readPipRow,
    readSetKey,
    type MateMode,
    type PipRow,
    type SetKeyState,
} from "./matchMarks";

//  The match HUD's one read of the world for the local player: its car,
//  side, teammate and opponents, the touch state, and the marks it draws
//  from it.

/** What the match HUD draws for the local player. */
export interface LocalMatch {
    car: Entity;
    side: Side;
    /** The side's other car, null where the car plays alone. */
    teammate: Entity | null;
    /** The cars seated across the net. */
    opponents: Entity[];
    reading: TouchReading<Entity>;
    pips: PipRow | null;
    isBallMarked: boolean;
    mate: MateMode;
    setKey: { state: SetKeyState; left: number };
}

const seatedCars = createQuery(SideTrait, CarTrait);

/** The local player's match, or null with no car, no match or a match
 *  that is not in play. */
export function readLocalMatch(world: World): LocalMatch | null {
    const player = readLocalPlayer(world);
    const [car] = player ? readControlled(world, player, CarTrait) : [];
    const seat = car?.get(SideTrait);
    const match = findMatchEntity(world);
    const record = match?.get(MatchTrait);
    const referee = match?.get(RefereeTrait);
    if (!car || !seat || !record || !referee) return null;
    if (record.phase === MatchPhase.Off || record.phase === MatchPhase.Over)
        return null;
    const tuning = readTuning(world);
    let teammate: Entity | null = null;
    const opponents: Entity[] = [];
    readEach(world, seatedCars, ([place], other) => {
        if (place.side !== seat.side) opponents.push(other);
        else if (other !== car) teammate = other;
    });
    const ball = findBall(world);
    const rally = ball?.get(RallyTrait);
    //  The car the room gave the serve, which passes the seat a held or
    //  missing driver leaves to the side's other car.
    const server = rally?.server ?? null;
    const rules = readRefereeRules(tuning);
    const reading = readTouchState({
        referee,
        car,
        side: seat.side,
        teammate,
        rules,
        isServeHeld:
            record.phase !== MatchPhase.Playing ||
            rally?.phase === RallyPhase.Serving,
        server,
    });
    const marks = readCourtMarks(reading, car);
    const state = car.get(CarTrait);
    //  The room refuses every set until GO!, and every car's but the
    //  server's on the serve.
    const isServeLocked =
        record.phase !== MatchPhase.Playing ||
        (rally?.phase === RallyPhase.Serving && server !== car);
    return {
        car,
        side: seat.side,
        teammate,
        opponents,
        reading,
        pips: readPipRow(reading, seat.side, {
            isOwnLast: rules.doubleTouchFault && referee.toucher === car,
        }),
        isBallMarked: marks.isBallMarked && tuning.touchBallMark === 1,
        mate: marks.mate,
        setKey: readSetKey({
            isSpent: ball ? isSideSetSpent(ball, readSetterSide(car)) : false,
            secondsLeft: state
                ? state.setReadyAtSeconds - readGameSeconds(world)
                : 0,
            cooldownSeconds: tuning.setCooldownSeconds,
            isLockedOut: marks.isBallMarked || isServeLocked,
        }),
    };
}
