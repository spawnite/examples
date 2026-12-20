// @vitest-environment node
import { characters } from "@spawnite/engine/characters";
import {
    BobTrait,
    box,
    createHeadlessGame,
    dumpState,
    holdInput,
    PickupTrait,
    placeCharacter,
    requireAuthority,
    RigidBodyType,
    spawn,
    sphere,
    SpinTrait,
    stepSeconds,
    TransformTrait,
    WalletTrait,
    type Entity,
} from "@spawnite/engine/core";
import { addPlayer, type WritableWorld } from "@spawnite/engine/testing";
import { Vector3 } from "three";
import { expect, it } from "vitest";
import { game } from "../src/game";
import { ballPosition, coinPositions } from "../src/scenes/Run";

const { plugins: gamePlugins } = game;

//  The run's first coin, as the headless scene spawns it: the traits its
//  Spin, Bob, Pickup and collider fill.
function spawnCoin(world: WritableWorld): Entity {
    return spawn(requireAuthority(world), {
        position: coinPositions[0],
        traits: [
            SpinTrait({ speed: 2 }),
            BobTrait({ height: 0.2 }),
            PickupTrait({ reward: 1 }),
        ],
        body: { bodyType: RigidBodyType.Kinematic },
        collider: { shape: box({ size: [0.8, 0.8, 0.1] }) },
    });
}

/** The run's ball, as the headless scene spawns it. */
function spawnBall(world: WritableWorld): Entity {
    return spawn(requireAuthority(world), {
        position: ballPosition,
        body: { bodyType: RigidBodyType.Dynamic },
        collider: { shape: sphere({ radius: 0.5 }) },
    });
}

it("rolls the ball away when the character walks into it, and leaves the coin where it sits", async () => {
    let ball: Entity | undefined;
    const game = await createHeadlessGame({
        plugins: gamePlugins,
        scene: (world) => {
            spawnCoin(world);
            ball = spawnBall(world);
        },
    });
    if (!ball) throw new Error("no ball");
    const coin = game.world.queryFirst(PickupTrait);
    const [x, y, z] = ballPosition;
    placeCharacter(game, new Vector3(x, 0, z + 2));
    //  Forward on the stick is toward negative z at heading zero.
    holdInput(game, characters.inputs.move, { x: 0, y: 1 });

    stepSeconds(game, 4);

    const rolled = ball.get(TransformTrait)?.position;
    if (!rolled) throw new Error("no ball");
    expect(rolled.z).toBeLessThan(z - 2);
    //  Still on the ground: neither through it nor lifted by the push.
    expect(rolled.y).toBeGreaterThan(y - 0.1);
    expect(rolled.y).toBeLessThan(y + 0.5);
    //  The coin bobs on the spot: a kinematic body neither falls nor drifts.
    const rested = coin?.get(TransformTrait)?.position;
    expect(rested?.x).toBeCloseTo(coinPositions[0][0], 5);
    expect(rested?.z).toBeCloseTo(coinPositions[0][2], 5);
    game.world.destroy();
});

it("credits the first coin to the player beside it within five seconds", async () => {
    const game = await createHeadlessGame({
        plugins: gamePlugins,
        scene: spawnCoin,
    });
    const coin = game.world.queryFirst(PickupTrait);
    const [x, , z] = coinPositions[0];
    const player = placeCharacter(game, new Vector3(x, 0, z));
    //  The player controls the character, and the coin goes to the
    //  wallet behind the character: the player's.
    const seated = addPlayer(game.world, { name: "Ada", controlled: player });

    stepSeconds(game, 5);

    expect(seated.get(WalletTrait)?.coins).toBe(1);
    expect(coin?.isAlive()).toBe(false);
    game.world.destroy();
});

it("hashes the same seed alike and another seed apart", async () => {
    const run = async (seed: number) => {
        const game = await createHeadlessGame({
            plugins: gamePlugins,
            scene: spawnCoin,
            seed,
        });
        //  Out on the hills, where the seed shapes
        //  the character's ground.
        placeCharacter(game, new Vector3(30, 0, 0));
        stepSeconds(game, 1);
        const dump = dumpState(game.world);
        game.world.destroy();
        return dump;
    };
    const [first, second, other] = await Promise.all([run(1), run(1), run(2)]);

    expect(first.hash).toBe(second.hash);
    expect(other.hash).not.toBe(first.hash);
});
