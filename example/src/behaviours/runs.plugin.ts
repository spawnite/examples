import {
    addOrSetTrait,
    boolean,
    core,
    createQuery,
    defineCommand,
    defineEvent,
    definePlugin,
    defineTrait,
    emitEvent,
    GamepadButton,
    measureLength,
    pageAction,
    PreviousTransformTrait,
    Reach,
    readCommands,
    requireMatch,
    setTrait,
    teleport,
    trait,
    TransformTrait,
    readEach,
    readPlayers,
    type Authority,
    type Entity,
    type JoinStep,
    type World,
    defineSystem,
    Phase,
} from "@spawnite/engine/core";
import {
    addMatchScore,
    MatchOutcome,
    MatchTrait,
} from "@spawnite/engine/matches";
import { Vector3 } from "three";
import { RingTrait, ringRadius } from "../entities/Ring";
import { RollMachine } from "./Roll";

export const RingScoredEvent = defineEvent("ringScored", { at: new Vector3() });

//  The live player survives a reload. A new seat starts in the lobby
//  even when its player has a save or the room is mid-round.
export const RunSceneTrait = defineTrait(
    "runScene",
    { isPlaying: false },
    { reach: Reach.Owner },
);

const rings = createQuery(RingTrait, TransformTrait);
/** Metres from the ball's spot. Even the outside rings are closer. */
const returnDistance = 6;

function checkShot(authority: Authority, world: World) {
    const ball = world.queryFirst(RollMachine.trait);
    const home = ball?.get(RollMachine.trait);
    const from = ball?.get(PreviousTransformTrait)?.position;
    const to = ball?.get(TransformTrait)?.position;
    if (!ball || !home || !from || !to || !world.queryFirst(MatchTrait)) return;

    let scored = false;
    readEach(world, rings, ([ring, { position: centre }], entity) => {
        if (scored || ring.scored) return;
        //  Interpolate to the plane so a fast ball can cross in one step,
        //  from either side. The centre must pass through the opening.
        const wasBehind = from.z < centre.z;
        const isBehind = to.z < centre.z;
        if (wasBehind === isBehind) return;
        const fraction = (centre.z - from.z) / (to.z - from.z);
        const x = from.x + fraction * (to.x - from.x);
        const y = from.y + fraction * (to.y - from.y);
        if (measureLength(x - centre.x, y - centre.y) > ringRadius) return;
        if (!addMatchScore(authority, requireMatch(world, entity), 1)) return;
        scored = true;
        setTrait(authority, entity, RingTrait, { scored: true });
        emitEvent(authority, RingScoredEvent, { at: centre }, { entity });
    });

    if (
        scored ||
        measureLength(to.x - home.spotX, to.z - home.spotZ) > returnDistance
    )
        teleport(authority, ball, {
            position: { x: home.spotX, y: home.spotY, z: home.spotZ },
            keepVelocity: false,
        });
}

/** The runs the player has won. */
export const RunsWonTrait = trait({ runs: 0 });

//  A reset keeps the match entity but starts a new contest.
export const CountedTrait = trait({ matchNumber: 0 });

const contests = createQuery(MatchTrait);

/** The runs `player` has won: 0 before the player's first win. */
export function readRunsWon(player: Entity): number {
    return player.get(RunsWonTrait)?.runs ?? 0;
}

/** Sets the runs `player` has won. */
export function setRunsWon(
    writer: Authority | JoinStep,
    player: Entity,
    runs: number,
) {
    addOrSetTrait(writer, player, RunsWonTrait, { runs });
}

/** Counts each match newly won, once, for every player: a room's players
 *  in a room, the local player's own on a page that plays alone. */
export function countRunsWon(authority: Authority, world: World) {
    readEach(world, contests, ([match], entity) => {
        if (match.outcome !== MatchOutcome.Victory) return;
        if (entity.get(CountedTrait)?.matchNumber === match.matchNumber) return;
        addOrSetTrait(authority, entity, CountedTrait, {
            matchNumber: match.matchNumber,
        });
        for (const player of readPlayers(world))
            //  At most the largest whole number a save holds.
            setRunsWon(
                authority,
                player,
                Math.min(readRunsWon(player) + 1, Number.MAX_SAFE_INTEGER),
            );
    });
}

/** Check the shot after physics has moved the ball. */
export const runs = definePlugin(() => ({
    name: "runs",
    description: "Scores each ring and counts each run the player wins.",
    commands: {
        setPlaying: defineCommand({ isPlaying: boolean() }),
    },
    actions: {
        play: pageAction({
            keys: ["Digit1"],
            gamepad: [GamepadButton.North],
            description: "Play the three rings course.",
        }),
        platforms: pageAction({
            keys: ["Digit2"],
            gamepad: [GamepadButton.RightShoulder],
            description: "Climb the platforms when playing alone.",
        }),
    },
    systems: [
        defineSystem({
            name: "rememberScene",
            phase: Phase.Rules,
            answers: ["setPlaying"],
            description:
                "Keeps the sender's scene while the room holds their seat.",
            run: (step) => {
                for (const command of readCommands(
                    step,
                    runs.commands.setPlaying,
                )) {
                    addOrSetTrait(
                        step,
                        command.player,
                        RunSceneTrait,
                        command.payload,
                    );
                    command.accept();
                }
            },
        }),
        defineSystem({
            name: "scoreRun",
            phase: Phase.Physics,
            after: [core.systems.physics],
            description:
                "Returns the ball after a goal or wide shot and saves each player's wins.",
            run: (step) => {
                checkShot(step, step.world);
                countRunsWon(step, step.world);
            },
        }),
    ],
}));
