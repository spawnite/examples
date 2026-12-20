import { createGameWorld } from "@spawnite/engine";
import {
    requireAuthority,
    spawn,
    type CharacterBotTurn,
} from "@spawnite/engine/core";
import { onTestFinished, vi } from "vitest";
import { game } from "../../src/game";
import { valleySpawn } from "../../src/lantern/valley";

export function makeDayTurn() {
    const world = createGameWorld(game);
    onTestFinished(() => world.destroy());
    const character = spawn(requireAuthority(world), {
        position: valleySpawn.position,
    });
    return {
        world,
        character,
        player: null,
        controlled: [character],
        moveSeconds: 0.05,
        input: { set: () => undefined },
        send: vi.fn<CharacterBotTurn["send"]>(),
    } satisfies CharacterBotTurn;
}
