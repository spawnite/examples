// @vitest-environment node
import { expect } from "vitest";
import {
    applyImpulse,
    findCharacter,
    PickupTrait,
    quaternionToYaw,
    requireAuthority,
    stepSeconds,
    teleport,
    TransformTrait,
    WalletTrait,
    writeCommand,
    yawToQuaternion,
} from "@spawnite/engine/core";
import {
    matches,
    MatchOutcome,
    MatchState,
    MatchTrait,
} from "@spawnite/engine/matches";
import {
    addPlayer,
    it,
    setWorldRole,
    WorldRole,
} from "@spawnite/engine/testing";
import { Vector3 } from "three";
import { RingTrait } from "../../src/entities/Ring";
import { RollMachine } from "../../src/behaviours/Roll";
import { readRunsWon } from "../../src/behaviours/runs.plugin";
import { game } from "../../src/game";
import {
    ballPosition,
    coinPositions,
    Run,
    startPositions,
} from "../../src/scenes/Run";
const { plugins } = game;

it("stands each character back on its own start on Play again in a room, with no score, no coin taken and the wallet as it was", async ({
    createTestWorld,
    scene,
}) => {
    const { world } = createTestWorld({ plugins });
    setWorldRole(world, WorldRole.Room);
    const ada = addPlayer(world, { name: "Ada" });
    //  A friend who stays by the start, so Play again has two to stand.
    const bo = addPlayer(world, { name: "Bo" });
    const mounted = await scene(Run, world);
    const authority = requireAuthority(world);
    const match = world.queryFirst(MatchTrait);
    if (!match) throw new Error("Run has no match.");
    writeCommand(authority, ada, {
        command: matches.commands.start,
        payload: { match, automatic: true },
    });
    stepSeconds(mounted, 0.5);
    const character = findCharacter(world, ada);
    if (!character) throw new Error("Ada has no character.");

    const finishRound = () => {
        for (const [x, , z] of coinPositions) {
            teleport(authority, character, { position: { x, y: 0, z } });
            stepSeconds(mounted, 0.5);
        }
        expect(match.get(MatchTrait)).toMatchObject({
            state: MatchState.Playing,
            score: 0,
        });

        const ball = world.queryFirst(RollMachine.trait);
        if (!ball) throw new Error("Run has no ball.");
        for (const ring of world.query(RingTrait)) {
            expect(ring.get(RingTrait)?.scored).toBe(false);
            const centre = ring.get(TransformTrait)?.position;
            if (!centre) throw new Error("The ring has no position.");
            teleport(authority, ball, {
                position: { x: centre.x, y: centre.y, z: centre.z + 0.5 },
                keepVelocity: false,
            });
            applyImpulse(authority, ball, new Vector3(0, 0, -3));
            stepSeconds(mounted, 0.5);
            expect(ring.get(RingTrait)?.scored).toBe(true);
        }
        expect(match.get(MatchTrait)).toMatchObject({
            score: world.query(RingTrait).length,
            state: MatchState.Ended,
            outcome: MatchOutcome.Victory,
        });
    };
    finishRound();
    expect(readRunsWon(ada)).toBe(1);
    expect(readRunsWon(bo)).toBe(1);
    const coins = ada.get(WalletTrait)?.coins;
    expect(coins).toBe(coinPositions.length);
    //  Looking back up the course as the round ends.
    teleport(authority, character, { rotation: yawToQuaternion(Math.PI) });

    writeCommand(authority, ada, {
        command: matches.commands.reset,
        payload: { match },
    });
    stepSeconds(mounted, 1);
    expect(world.query(PickupTrait)).toHaveLength(coinPositions.length);
    const spot = world
        .queryFirst(RollMachine.is.resting)
        ?.get(TransformTrait)?.position;
    expect(spot?.x).toBeCloseTo(ballPosition[0], 1);
    expect(spot?.z).toBeCloseTo(ballPosition[2], 1);

    expect(findCharacter(world, ada)).toBe(character);
    const rotation = character.get(TransformTrait)?.rotation;
    expect(rotation && quaternionToYaw(rotation)).toBeCloseTo(0);
    expect(match.get(MatchTrait)).toMatchObject({
        state: MatchState.Playing,
        score: 0,
    });
    expect(ada.get(WalletTrait)?.coins).toBe(coins);
    const stands = [ada, bo].map((player) => {
        const position = findCharacter(world, player)?.get(
            TransformTrait,
        )?.position;
        if (!position) throw new Error("A player has no character.");
        //  To the decimetre, with -0 read as 0.
        const round = (metres: number) => Math.round(metres * 10) / 10 || 0;
        return [round(position.x), round(position.z)];
    });
    expect(stands).toEqual(
        expect.arrayContaining(
            startPositions.slice(0, 2).map(([x, , z]) => [x, z]),
        ),
    );
    expect(stands[0]).not.toEqual(stands[1]);

    finishRound();
    expect(readRunsWon(ada)).toBe(2);
    expect(readRunsWon(bo)).toBe(2);
    expect(ada.get(WalletTrait)?.coins).toBe(2 * coinPositions.length);
}, 30_000);
