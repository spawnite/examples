import {
    definePlugin,
    defineSystem,
    Phase,
    readPlayerId,
    readPlayerName,
    readPlayers,
    readUnixSeconds,
    type PlayerEntity,
    type AuthoritativeStep,
    type World,
} from "@spawnite/engine/core";
import { findPlayerGroup } from "../group/group";
import { foundGroup, joinGroup } from "../group/membership";
import { groupCap } from "../group/roster";
import type { NightBenchOptions } from "../night/bench";
import { createLastLightVoiceChat } from "../group/voice";

export enum BenchVoice {
    TwoKeys = "1",
    OneKey = "one",
}

/** The speaking bench alone sets BENCH_VOICE; an ordinary room has no override. */
export function readBenchVoice(
    nightBench?: Pick<NightBenchOptions, "plantHomes" | "sweep">,
): BenchVoice | undefined {
    const setting =
        typeof process === "undefined" ? undefined : process.env.BENCH_VOICE;
    if (setting === undefined) return undefined;
    if (nightBench?.plantHomes || nightBench?.sweep)
        throw new Error(
            "Last Light's BENCH_VOICE seeds its own groups: unset BENCH_HOMES and BENCH_SWEEP before measuring speech.",
        );
    if (setting === BenchVoice.TwoKeys || setting === BenchVoice.OneKey)
        return setting;
    throw new Error(
        "Last Light's BENCH_VOICE takes 1 (two keys) or one (one key).",
    );
}

/** Both audiences feed the same key, so changing the key count leaves the
 *  proximity rule and group records unchanged. */
export const voiceBenchChat = createLastLightVoiceChat("pushToTalk");

/** A stand-in's numbered seat, not a player who happens to use a bot name. */
function readBenchCohort(player: PlayerEntity): number | undefined {
    const digits = /^player-([1-9]\d*)$/.exec(readPlayerId(player))?.[1];
    if (!digits || readPlayerName(player) !== `Bot ${digits}`) return undefined;
    return Math.floor((Number(digits) - 1) / groupCap);
}

const pending = new WeakMap<World, PlayerEntity[]>();

function seatVoiceBot(step: AuthoritativeStep, player: PlayerEntity) {
    const cohort = readBenchCohort(player);
    if (cohort === undefined) return;
    const id = readPlayerId(player);
    if (findPlayerGroup(step.world, id)) return;
    const member = { player: id, name: readPlayerName(player) };
    const now = readUnixSeconds(step.world);
    for (const peer of readPlayers(step.world)) {
        if (peer === player || readBenchCohort(peer) !== cohort) continue;
        const group = findPlayerGroup(step.world, readPlayerId(peer));
        if (!group) continue;
        const refused = joinGroup(step, group, member, now);
        if (refused !== null)
            throw new Error(
                `Voice bench could not seat ${member.name} in its group: ${refused}.`,
            );
        return;
    }
    foundGroup(step, member, now);
}

/** The stand-in's seats join a real roster on the first step after their
 *  join, before the speaking bench's measurement window. Consecutive blocks
 *  of eight keep their groups whatever order seats join. */
export const voiceBench = definePlugin(() => ({
    name: "voice-bench",
    onPlayerReady: ({ step, player }) => {
        if (readBenchCohort(player) === undefined) return;
        const players = pending.get(step.world) ?? [];
        players.push(player);
        pending.set(step.world, players);
    },
    systems: [
        defineSystem({
            name: "seatVoiceBots",
            phase: Phase.Rules,
            description:
                "Seats the speaking bench's bots in real groups of eight.",
            run: (step) => {
                const players = pending.get(step.world);
                if (!players) return;
                pending.delete(step.world);
                for (const player of players)
                    if (player.isAlive()) seatVoiceBot(step, player);
            },
        }),
    ],
}));
