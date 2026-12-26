import { expect, onTestFinished } from "vitest";
import {
    bindSaveSession,
    createSaveSession,
    defaultAloneTickRate,
    requireAuthority,
    ControlledTrait,
    CharacterTrait,
    holdInput,
    stepSeconds,
    TransformTrait,
    TriggerEnteredEvent,
} from "@spawnite/engine/core";
import {
    addPlayer,
    drainEvents,
    readHeldEvents,
    test,
} from "@spawnite/engine/testing";
import {
    lastPlatformX,
    platformTops,
    Platforms,
    startPosition,
} from "../../src/scenes/Platforms";
import { game } from "../../src/game";
import { characters } from "@spawnite/engine/characters";
const { plugins: gamePlugins } = game;

//  The game's own plugins, which every world of these cases runs.
const it = test.extend("plugins", () => gamePlugins);

it("opens at the position the creator chose to try the last jump", async ({
    world,
    scene,
}) => {
    const previous = window.location.href;
    onTestFinished(() => window.history.replaceState(null, "", previous));
    window.history.replaceState(null, "", "?profile&position=3,3.6,0");
    await scene(Platforms, world);
    const robot = world.queryFirst(ControlledTrait);
    const position = robot?.get(TransformTrait)?.position;
    expect(position?.x).toBeCloseTo(3);
    expect(position?.y).toBeCloseTo(3.6);
    expect(position?.z).toBeCloseTo(0);
});

it("climbs from the ground to the last platform on jumps alone", async ({
    world,
    scene,
}) => {
    const save = createSaveSession(world, {
        account: () => ({ id: "player" }),
    });
    bindSaveSession(world, save);
    save.load(null);
    save.attachPlayer(
        addPlayer(world, { name: "Ada" }),
        requireAuthority(world),
    );
    const game = await scene(Platforms, world, { name: "platforms" });
    const character = game.world.queryFirst(ControlledTrait);
    if (!character) throw new Error("no character");

    //  A walk right alone stops at the first platform, which stands higher
    //  than the character's step.
    holdInput(game, characters.inputs.move, { x: 0.4, y: 0 });
    stepSeconds(game, 2);
    expect(character.get(TransformTrait)?.position.y).toBeLessThan(0.1);

    //  Then a press each time the character stands, until
    //  over the last one.
    let enteredAt: number | undefined;
    const step = () => {
        stepSeconds(game, 1 / defaultAloneTickRate);
        if (readHeldEvents(game.world, TriggerEnteredEvent).length > 0)
            enteredAt ??= character.get(TransformTrait)?.position.y;
    };
    for (let tick = 0; tick < 600; tick++) {
        const x = character.get(TransformTrait)?.position.x ?? 0;
        if (x > lastPlatformX) break;
        if (character.get(CharacterTrait)?.isGrounded)
            holdInput(game, characters.inputs.jump, true);
        step();
    }
    holdInput(game, characters.inputs.move, { x: 0, y: 0 });
    for (let tick = 0; tick < 2 * defaultAloneTickRate; tick++) step();

    expect(enteredAt).toBeGreaterThanOrEqual(
        platformTops[platformTops.length - 1] - 0.05,
    );
    expect(platformTops.length).toBeGreaterThanOrEqual(4);
    expect(character.get(CharacterTrait)?.isGrounded).toBe(true);
    expect(character.get(TransformTrait)?.position.y).toBeCloseTo(
        platformTops[platformTops.length - 1],
        1,
    );

    //  Again reloads the same scene with the player's save still attached.
    drainEvents(world);
    if (!game.reload) throw new Error("The climb needs a reloadable scene.");
    await game.reload();
    stepSeconds(game, 0.1);
    const start = world.queryFirst(ControlledTrait)?.get(TransformTrait);
    const [startX, startY, startZ] = startPosition;
    expect(start?.position.x).toBeCloseTo(startX);
    expect(start?.position.y).toBeCloseTo(startY);
    expect(start?.position.z).toBeCloseTo(startZ);
    expect(readHeldEvents(world, TriggerEnteredEvent)).toHaveLength(0);
}, 30_000);
