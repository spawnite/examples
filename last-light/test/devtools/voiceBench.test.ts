// @vitest-environment node
import { expect, vi } from "vitest";
import { addPlayer, it } from "@spawnite/engine/testing";
import { game } from "../../src/game";
import {
    findPlayerGroup,
    GroupRosterTrait,
    GroupTrait,
} from "../../src/group/group";
import { readVoiceGroup, voiceChat } from "../../src/group/voice";
import { readSiegeBench } from "../../src/night/bench";
import {
    readBenchVoice,
    voiceBench,
    voiceBenchChat,
} from "../../src/devtools/voiceBench";

it("seats numbered bots in real groups of up to eight before they can speak", ({
    createTestWorld,
}) => {
    const { world, step } = createTestWorld({
        plugins: [...game.plugins, voiceBench()],
    });
    const players = [8, 10, 4, 9, 1, 6, 2, 5, 7, 3].map((number) =>
        addPlayer(world, {
            name: `Bot ${number}`,
            account: `player-${number}`,
        }),
    );
    step();
    const first = findPlayerGroup(world, "player-1");
    const second = findPlayerGroup(world, "player-9");
    expect(first?.get(GroupTrait)?.members).toHaveLength(8);
    expect(second?.get(GroupTrait)?.members).toHaveLength(2);
    expect(first?.get(GroupRosterTrait)?.stamps).toHaveLength(8);
    expect(second?.get(GroupRosterTrait)?.stamps).toHaveLength(2);
    expect(
        new Set(players.map((player) => readVoiceGroup(world, player))).size,
    ).toBe(2);
    expect(readVoiceGroup(world, players[0])).not.toBe(
        readVoiceGroup(world, players[1]),
    );
    const visitor = addPlayer(world, { name: "Bot 2", account: "visitor" });
    step();
    expect(readVoiceGroup(world, visitor)).toBeUndefined();
});

it("uses the same two audiences on one Talk key in the one-key bench", () => {
    expect(voiceBenchChat.channels.nearby).toEqual(voiceChat.channels.nearby);
    expect(voiceBenchChat.channels.party).toEqual({
        ...voiceChat.channels.party,
        talkAction: "pushToTalk",
    });
});

it.each(["1", "one"])(
    "refuses voice group seeding beside home planting in %s mode",
    (mode) => {
        vi.stubEnv("BENCH_VOICE", mode);
        vi.stubEnv("BENCH_SIEGES", "8");
        vi.stubEnv("BENCH_HOMES", "1");
        try {
            const homeBench = readSiegeBench();
            expect(homeBench?.plantHomes).toBe(true);
            expect(() => readBenchVoice(homeBench)).toThrow("BENCH_HOMES");
        } finally {
            vi.unstubAllEnvs();
        }
    },
);

it.each(["1", "one"])(
    "refuses voice group seeding beside the sweep bench in %s mode",
    (mode) => {
        vi.stubEnv("BENCH_VOICE", mode);
        vi.stubEnv("BENCH_SIEGES", "1");
        vi.stubEnv("BENCH_SWEEP", "300");
        try {
            const sweepBench = readSiegeBench();
            expect(sweepBench?.sweep).toBeDefined();
            expect(() => readBenchVoice(sweepBench)).toThrow("BENCH_SWEEP");
        } finally {
            vi.unstubAllEnvs();
        }
    },
);
