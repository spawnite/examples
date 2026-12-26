import {
    Hud,
    Views,
    Landscape,
    SpawnPoints,
    type Position,
} from "@spawnite/engine";
import { Match } from "@spawnite/engine/matches";
import { noon } from "@spawnite/engine/looks/noon";
import { Ball } from "../entities/Ball";
import { Coin } from "../entities/Coin";
import { Ring } from "../entities/Ring";
import { RunScore } from "../hud/RunScore";
import { BackToLobby } from "../hud/BackToLobby";
import { RunFeedback } from "../views/RunFeedback";
import { Tree } from "../entities/Tree";
import { Robot } from "../entities/Robot";
import { MeadowControls } from "../hud/CameraHint";
import { StillDay } from "../behaviours/StillDay";
import { RunCamera } from "../views/RunCamera";

//  A room and `spawnite simulate` load this file alone, so it exports the
//  game's plugins and its save.
export { game } from "../game";

/** Where the match stands its players as each run starts: a row across the
 *  start, so players in a room never share one spot. The first is where the
 *  player's character starts. */
export const startPositions: Position[] = [
    [2, 0, 0],
    [0.5, 0, 0],
    [3.5, 0, 0],
    [-1, 0, 0],
    [5, 0, 0],
    [-2.5, 0, 0],
    [6.5, 0, 0],
    [-4, 0, 0],
];
/** The way each run starts the player and the camera: 0 looks down -z, at
 *  the ball and the rings behind it. */
const startFacing = 0;
/** One coin on the approach and two clear of the shots. */
export const coinPositions: Position[] = [
    [1.25, 0.8, -3.2],
    [-2.5, 1, -5.5],
    [6.5, 1, -5.5],
];
//  Start just above the ground so the returning sphere settles cleanly.
export const ballPosition: Position = [2, 0.55, -5.5];
const treePosition: Position = [6.5, 0, -4];
const ringPositions: Position[] = [
    [2, 1.1, -8.5],
    [-1.4, 1.1, -8.5],
    [5.4, 1.1, -8.5],
];

export function Run() {
    return (
        <Landscape map="meadow" look={noon}>
            {/*  The day stands still at the hour it opens on. Take StillDay out to
                let the day run, night included. */}
            <StillDay />
            <Robot position={startPositions[0]} />
            <Match scoreCoins={false} scoreToWin={ringPositions.length}>
                {/*  Play again resets only the pieces inside Match and
                    returns the players to their starting spots, facing the
                    goal, the camera behind them. */}
                <SpawnPoints points={startPositions} facing={startFacing} />
                {coinPositions.map((position) => (
                    <Coin key={position.join()} position={position} />
                ))}
                <Ball position={ballPosition} />
                {ringPositions.map((position) => (
                    <Ring key={position.join()} position={position} />
                ))}
            </Match>
            <Tree position={treePosition} />
            {/*  What draws the scene: the page mounts it, a room never. */}
            <Views>
                <RunCamera facing={startFacing} />
                <RunFeedback />
                <RunScore />
                <BackToLobby />
                <Hud>
                    <MeadowControls run />
                </Hud>
            </Views>
        </Landscape>
    );
}
