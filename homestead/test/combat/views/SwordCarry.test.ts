import { holdTestTempo } from "../tempo";
import type { SpriteClip } from "@spawnite/engine/2d";
import { describe, expect, it, onTestFinished } from "vitest";
import { requireAppearanceSheet } from "../../../src/kits/diorama-village/appearance";
import {
    CharacterPreset,
    readWalkClips,
} from "../../../src/combat/kits/diorama-village/characters";
import { walkCycleSeconds } from "../../../src/kits/diorama-village/painters/figure";
import { footstepMark } from "../../../src/combat/kits/diorama-village/strides";
import { readShownClips } from "../../../src/combat/views/Characters";
import { comboColors } from "../../../src/combat/combo";
import {
    readSlashTint,
    scabbardDrawnLayer,
    scabbardLayer,
    swordCarryClips,
    swordLayer,
} from "../../../src/combat/views/Swordplay";
import { comboStacks } from "../../../src/combat/swordplay";
import { WeaponName } from "../../../src/combat/weapons";
import { combatSwitches } from "../../../src/farm/combat";
import { swordLooks, SwordTier } from "../../../src/farm/swordLook";

holdTestTempo();

const body = requireAppearanceSheet({
    kind: CharacterPreset.Adventurer,
    seed: 7,
});
const readClip = (name: string) => body.clips[name as keyof typeof body.clips];
const ways = [
    "down",
    "down-right",
    "right",
    "up-right",
    "up",
    "up-left",
    "left",
    "down-left",
] as const;

//  A weapon gets its own body rows, never a fist drawn over the body's
//  hand. The drawn sword's stand closes
//  the hand round the hilt.
describe("the drawn sword's stand", () => {
    it("plays the body's own sword rows, not the bare idle, each way", () => {
        for (const way of ways) {
            const name = `${swordCarryClips.idle}-${way}`;
            const held = readClip(name);
            expect(held, name).toBeDefined();
            expect(held.loop, name).toBe(readClip(`idle-${way}`).loop);
            const bare = new Set(
                readClip(`idle-${way}`).frames.map(({ frame }) => frame),
            );
            expect(
                held.frames.some(({ frame }) => bare.has(frame)),
                name,
            ).toBe(false);
        }
    });

    //  A player runs between swings, so the drawn sword's run keeps the
    //  bare run's stride, frames and footsteps: the swap shows no pop.
    it("runs on the body's own sword rows at the bare run's stride and footsteps, each way", () => {
        const readMarks = (name: string) =>
            readClip(name).frames.map(({ marks }) => marks);
        for (const way of ways) {
            const name = `${swordCarryClips.run}-${way}`;
            const held = readClip(name);
            const bare = readClip(`run-${way}`);
            expect(held, name).toBeDefined();
            expect(held.frames.length, name).toBe(bare.frames.length);
            expect(held.loop, name).toBe(bare.loop);
            expect(held.strideSpeed, name).toBe(bare.strideSpeed);
            expect(readMarks(name), name).toEqual(readMarks(`run-${way}`));
            const bareFrames = new Set(bare.frames.map(({ frame }) => frame));
            expect(
                held.frames.some(({ frame }) => bareFrames.has(frame)),
                name,
            ).toBe(false);
        }
    });

    //  A player walks while R charges and on a pad's half tilt, so the
    //  drawn sword's walk keeps the bare walk's pace and footsteps too.
    it("loops a held thing's walk row at the walk's pace, stride and footsteps", () => {
        const frames = Object.fromEntries(
            Array.from({ length: 8 }, (_, pose) => [
                `sword-walk-down-${pose}`,
                { duration: 125 },
            ]),
        );
        const clips: Readonly<Record<string, unknown>> = readWalkClips(
            { frames },
            1.1,
        );
        const walk = clips["sword-walk-down"];
        expect(walk).toMatchObject({
            durationSeconds: walkCycleSeconds.walk / 8,
            marks: { [footstepMark]: [0, 4] },
            strideSpeed: 1.1 / walkCycleSeconds.walk,
        });
    });

    it("plays only while the sword is held and drawn", () => {
        expect(readShownClips(WeaponName.Sword, true)).toBe(swordCarryClips);
        expect(readShownClips(WeaponName.Sword, false)).toBeUndefined();
        expect(readShownClips(WeaponName.Staff, false)).toBe(
            readShownClips(WeaponName.Staff, true),
        );
    });
});

it("tints every sword's cuts the combo's level, and its own shades while no combo is counted", () => {
    const silver = swordLooks[SwordTier.Silver].slashTints;
    const readString = (level: number) =>
        [1, 2, 3, 4].map((swing) => readSlashTint(level, swing, silver));
    onTestFinished(() => {
        comboStacks.isOn = combatSwitches.comboCount;
    });
    comboStacks.isOn = true;
    expect(readString(0)).toEqual(Array(4).fill(comboColors[0]));
    expect(readString(2)).toEqual(Array(4).fill(comboColors[2]));
    comboStacks.isOn = false;
    expect(new Set(silver).size).toBe(3);
    expect(readString(0)).toEqual([...silver, silver[0]]);
    //  The wooden sword the farm hands first keeps one plain white.
    expect(swordLooks[SwordTier.Wood].slashTints).toEqual([comboColors[0]]);
});

//  The body raises each footstep: a layer the views draw over it that
//  raised it too would count each one twice on the adventurer.
it.for([
    { name: "the drawn sword", layer: swordLayer },
    { name: "the scabbard", layer: scabbardLayer },
    { name: "the empty scabbard", layer: scabbardDrawnLayer },
])("raises no footstep from $name drawn over the body", ({ layer }) => {
    const marks = Object.values<SpriteClip>(layer.clips).flatMap(({ frames }) =>
        frames.flatMap(({ marks }) => marks),
    );
    expect(marks.length).toBeGreaterThan(0);
    expect(marks).not.toContain(footstepMark);
});
