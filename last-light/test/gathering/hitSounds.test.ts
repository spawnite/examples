// @vitest-environment node
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { axeFell } from "@spawnite/assets/sounds";
import catalog from "../../public/assets/catalog.json";
import {
    chopSounds,
    dryStoneSounds,
    fellingChopSounds,
    oreBreakSounds,
    oreStrikeSounds,
    readHitSound,
    stoneStrikePitch,
    sulfurBreakSounds,
    sulfurStrikeSounds,
} from "../../src/gathering/hitSounds";
import { NodeKind } from "../../src/gathering/resources";
import {
    treeFallImpact,
    treeFallMovement,
} from "../../src/gathering/treeFallSounds";

//  A pick's strike sounds like the stone it strikes: steel ringing on ore,
//  a duller crust on sulfur, and each rock's last blow as the rock giving
//  way. A trunk keeps the axe's chops.

describe("the sound a hit plays", () => {
    it.each([
        [NodeKind.OreOutcrop, false, oreStrikeSounds],
        [NodeKind.OreOutcrop, true, oreBreakSounds],
        [NodeKind.SulfurVein, false, sulfurStrikeSounds],
        [NodeKind.SulfurVein, true, sulfurBreakSounds],
        [NodeKind.MarkedTree, false, chopSounds],
        [NodeKind.MarkedTree, true, fellingChopSounds],
        [NodeKind.Blackwood, false, chopSounds],
        [NodeKind.Heartwood, true, fellingChopSounds],
    ] as const)("%s, last %s", (kind, isLast, sounds) => {
        expect(readHitSound({ kind, isLast }).url).toBe(sounds);
    });

    it("draws each stone strike's pitch anew from a narrow range", () => {
        for (const kind of [NodeKind.OreOutcrop, NodeKind.SulfurVein])
            expect(readHitSound({ kind, isLast: false }).pitch).toBe(
                stoneStrikePitch,
            );
    });

    it("gives ore, sulfur and the bare rock no file of another's", () => {
        const sets = [
            oreStrikeSounds,
            oreBreakSounds,
            sulfurStrikeSounds,
            sulfurBreakSounds,
        ];
        const all = sets.flat();
        expect(new Set(all).size).toBe(all.length);
        //  A pick on scenery rock rings as steel on hard stone, never the
        //  hammer's knock on wood.
        expect(dryStoneSounds).toBe(oreStrikeSounds);
    });
});

describe("the felling blow", () => {
    it("is its own heavier take, never one of the chops", () => {
        expect(fellingChopSounds.length).toBeGreaterThan(0);
        for (const url of fellingChopSounds)
            expect(chopSounds).not.toContain(url);
    });

    it("is the game's built take, not the library's felling take a chop nearly matched", () => {
        expect(fellingChopSounds).not.toContain(axeFell);
        expect(fellingChopSounds).toEqual([
            "/assets/sounds/axe-felling-blow.mp3",
        ]);
    });
});

describe("the game's own hit sounds' files", () => {
    const felling = [...fellingChopSounds, treeFallMovement, treeFallImpact];
    const urls = [
        ...felling,
        ...oreStrikeSounds,
        ...oreBreakSounds,
        ...sulfurStrikeSounds,
        ...sulfurBreakSounds,
    ];
    it.each(urls)("%s ships in the game with a catalog record", (url) => {
        expect(url).toMatch(/^\/assets\/sounds\/[a-z0-9-]+\.mp3$/);
        const path = url.slice("/assets/".length);
        expect(
            existsSync(new URL(`../../public/assets/${path}`, import.meta.url)),
        ).toBe(true);
        const record = (catalog as Record<string, { licence?: string }>)[path];
        expect(record?.licence).toBe(
            felling.includes(url) ? "platform" : "cc0",
        );
    });
});
