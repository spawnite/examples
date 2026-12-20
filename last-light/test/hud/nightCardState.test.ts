// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    addOrSetTrait,
    readGameSeconds,
    readPlayerId,
    requireAuthority,
    spawn,
} from "@spawnite/engine/core";
import { LessonsSeenTrait } from "../../src/hud/lessons";
import type { LanternLevel } from "../../src/lantern/lantern";
import {
    isNightCardLead,
    nightCardWords,
    readNightCardState,
} from "../../src/hud/nightCardState";
import {
    nightCardBeats,
    nightCardLeadSeconds,
    nightCardMark,
} from "../../src/night/nightCard";
import {
    SiegeStage,
    SiegeTrait,
    spawnSealedRoster,
} from "../../src/night/siege";
import { spawnTestLantern } from "../group/fixtures";
import { joinKeeper } from "../join";
import { openNight } from "../night/scene";

//  The card before a first night's first wave, as a defender's page reads
//  it from the night's clock: its title, its lines one after another, its
//  going out, and nothing for a player who saw it or a later night.

const timeout = 30_000;

/** A newcomer on a first night's roster, its lead just begun, at a home
 *  `home` leads at `groupLevel`, the newcomer's own without it. */
async function openLead(
    level = 2,
    { home, groupLevel = 1 }: { home?: string; groupLevel?: LanternLevel } = {},
) {
    const night = await openNight({ second: 300, lanterns: [[80, 80]] });
    const { player } = joinKeeper(night.world, { name: "ada" });
    const authority = requireAuthority(night.world);
    const account = readPlayerId(player);
    const lantern = spawnTestLantern(night.world, {
        leader: home ?? account,
        level: groupLevel,
    });
    spawn(authority, {
        traits: [
            SiegeTrait({
                lantern,
                level,
                stage: SiegeStage.Ready,
                sealedRoster: spawnSealedRoster(authority, [account], "first"),
                stageEndAtSeconds:
                    readGameSeconds(night.world) + nightCardLeadSeconds,
            }),
        ],
    });
    return { night, player, authority };
}

describe("the first night's card on a page", () => {
    it(
        "names the night, brings its lines in one after another, and goes before the wave",
        { timeout },
        async () => {
            const { night } = await openLead();
            const read = () => readNightCardState(night.world);
            const isLead = () => isNightCardLead(night.world);
            //  Before the title, the card already holds the lead.
            expect(read()).toBeNull();
            expect(isLead()).toBe(true);
            night.step(1.5);
            expect(read()).toMatchObject({ lines: 0, isLeaving: false });
            expect(read()?.words).toEqual(nightCardWords.lines);
            night.step(5.5);
            expect(read()).toMatchObject({ lines: 2, isLeaving: false });
            night.step(6);
            expect(read()).toMatchObject({ lines: 4, isLeaving: false });
            night.step(5.5);
            expect(read()).toMatchObject({ lines: 4, isLeaving: true });
            night.step(0.9);
            //  Gone, and still holding the lead until the first wave.
            expect(read()).toBeNull();
            expect(isLead()).toBe(true);
            expect(nightCardWords.title).toBe("The Long Night");
            expect(nightCardWords.lines.at(-1)).toBe(
                "Keep it burning until the night lifts, and your lantern reaches level 2.",
            );
        },
    );

    it("gives each line time to be read before the next comes in, and the last before the card goes", () => {
        const { lines, outFrom, outTo } = nightCardBeats;
        expect(nightCardWords.lines).toHaveLength(lines.length);
        nightCardWords.lines.forEach((line, index) => {
            const words = line.split(" ").length;
            const isLast = index === lines.length - 1;
            const alone = (lines[index + 1] ?? outFrom) - lines[index];
            expect(alone, line).toBeGreaterThanOrEqual(0.5 + 0.25 * words);
            //  Every line stands longer again, the last alone.
            expect(outFrom - lines[index], line).toBeGreaterThanOrEqual(
                1.5 + 0.35 * words - 1e-9,
            );
            if (isLast) expect(outTo).toBeLessThan(nightCardLeadSeconds);
        });
    });

    it(
        "promises a rise only at the player's own home's rise, and names another group's home as this one",
        { timeout },
        async () => {
            const helper = await openLead(2, { home: "ben" });
            helper.night.step(13);
            expect(readNightCardState(helper.night.world)?.words).toEqual([
                ...nightCardWords.elsewhere,
                nightCardWords.lines[2],
                nightCardWords.noRise,
            ]);
            const replay = await openLead(2, { groupLevel: 2 });
            replay.night.step(13);
            expect(readNightCardState(replay.night.world)?.words).toEqual([
                ...nightCardWords.lines.slice(0, 3),
                nightCardWords.noRise,
            ]);
        },
    );

    it(
        "shows nothing to a player who saw it, nor on a later night",
        { timeout },
        async () => {
            const seen = await openLead();
            addOrSetTrait(seen.authority, seen.player, LessonsSeenTrait, {
                seen: [nightCardMark],
            });
            seen.night.step(5);
            expect(readNightCardState(seen.night.world)).toBeNull();
            expect(isNightCardLead(seen.night.world)).toBe(false);
            const later = await openLead(3);
            later.night.step(5);
            expect(readNightCardState(later.night.world)).toBeNull();
            expect(isNightCardLead(later.night.world)).toBe(false);
        },
    );
});
