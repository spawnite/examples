// @vitest-environment node
import { addPlayer, it, removePlayer } from "@spawnite/engine/testing";
import { readPlayerId, type PlayerId } from "@spawnite/engine";
import { expect } from "vitest";
import { readCrewColour } from "../../../src/hud/crew";
import {
    playerColours,
    readMarketColour,
} from "../../../src/market/controls/marketColour";

it("gives a full crew a colour each, and one more a shared one", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const crew = playerColours.map((_, index) =>
        readPlayerId(addPlayer(world, { name: `Friend ${index}` })),
    );
    const colours = crew.map((player) => readMarketColour(world, player));
    expect(new Set(colours).size).toBe(playerColours.length);
    const late = readPlayerId(addPlayer(world, { name: "Late" }));
    expect(playerColours).toContain(readMarketColour(world, late));
});

it("keeps everyone's colour as others join and leave", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const join = (name: string) => addPlayer(world, { name });
    const read = (ids: PlayerId[]) =>
        ids.map((id) => readMarketColour(world, id));
    const [ada, ben] = [join("Ada"), join("Ben")];
    const pair = [ada, ben].map(readPlayerId);
    const first = read(pair);
    // Ids sort every way round against the pair's.
    const others = Array.from({ length: 5 }, (_, index) =>
        join(`Friend ${index}`),
    );
    expect(read(pair)).toEqual(first);
    const last = others.slice(1).map(readPlayerId);
    const before = read(last);
    removePlayer(world, others[0]);
    removePlayer(world, ben);
    expect(read(last)).toEqual(before);
    expect(read([pair[0]])).toEqual([first[0]]);
});

it("leaves a lone player's colour as it was", ({ createTestWorld }) => {
    const { world } = createTestWorld();
    const ada = readPlayerId(addPlayer(world, { name: "Ada" }));
    expect(readMarketColour(world, ada)).toBe(readCrewColour(ada));
    addPlayer(world, { name: "Ben" });
    expect(playerColours).toContain(readMarketColour(world, ada));
});
