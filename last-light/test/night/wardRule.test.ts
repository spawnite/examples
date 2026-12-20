// @vitest-environment node
import { describe, expect } from "vitest";
import {
    requireAuthority,
    spawn,
    type HitContext,
} from "@spawnite/engine/core";
import { addPlayer, it as worldIt } from "@spawnite/engine/testing";
import { gameValley } from "../../src/lantern/valley";
import {
    heavyClaw,
    commonBite,
    pineBossSlam,
    throwerBrand,
} from "../../src/night/claw";
import { ShadeKind, ShadeTrait } from "../../src/night/shades";
import { SiegeShadeTrait, SiegeStage, SiegeTrait } from "../../src/night/siege";
import { WardRefusal, wardHitRule } from "../../src/night/wardRule";
import { PineBossTrait, PineEventTrait } from "../../src/pine/eventTrait";
import { pineDarkRadius } from "../../src/pine/rules";

//  The ward rule's one decision on a Pine creature's blow, for every kind
//  of blow its creatures strike: it lands on a player 1 m inside the dark
//  and is refused on one 1 m outside it. The fights that reach the rule
//  through a real cast are in test/pine/ward.test.ts.

const blows = [
    ["a common's bite", ShadeKind.Shade, commonBite.name],
    ["a heavy's claw", ShadeKind.Breaker, heavyClaw.name],
    ["the boss's slam", ShadeKind.Guardian, pineBossSlam.name],
    ["a thrower's brand", ShadeKind.Caster, throwerBrand.name],
] as const;

const stands = [
    ["1 m inside the dark", pineDarkRadius - 1, null],
    ["1 m outside the dark", pineDarkRadius + 1, WardRefusal.OffNight],
] as const;

describe("a Pine creature's blow", () => {
    for (const [blow, kind, weapon] of blows)
        for (const [stand, metres, refusal] of stands)
            worldIt(
                `${blow} on a player ${stand} is ${refusal ?? "landed"}`,
                ({ createTestWorld }) => {
                    const { world } = createTestWorld({ plugins: [] });
                    const authority = requireAuthority(world);
                    const siege = spawn(authority, {
                        traits: [
                            SiegeTrait({ stage: SiegeStage.Wave, wave: 1 }),
                            PineEventTrait({}),
                        ],
                    });
                    const { x, z } = gameValley.pine;
                    const creature = spawn(authority, {
                        position: [x, 0, z + metres - 3],
                        traits: [
                            SiegeShadeTrait({ siege }),
                            ShadeTrait({ kind }),
                            ...(kind === ShadeKind.Guardian
                                ? [PineBossTrait({})]
                                : []),
                        ],
                    });
                    const character = spawn(authority, {
                        position: [x, 0, z + metres],
                    });
                    const player = addPlayer(world, {
                        name: "ada",
                        account: "ada",
                        controlled: character,
                    });
                    const hit: HitContext = {
                        world,
                        target: character,
                        targetPlayer: player,
                        instigator: {
                            entity: creature,
                            player: null,
                            team: null,
                            match: null,
                            matchNumber: 0,
                        },
                        isSelf: false,
                        damage: {
                            amount: 20,
                            source: creature,
                            weapon,
                            zone: null,
                            baseAmount: 20,
                            appliedZoneScale: 1,
                        },
                    };
                    expect(wardHitRule.findRefusal?.(hit)).toBe(refusal);
                },
            );
});
