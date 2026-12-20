// @vitest-environment node
//  A ward night's creatures, stepped tick by tick: each creature's target,
//  chase, place, cast and feet, each player's turns and health, and the
//  siege's flame and stage, logged every tick and compared with
//  `siegeTrace.base.txt`, which this file's loop wrote on the night's
//  rules, the group's first night eased as `firstNightRow` sets it. So a
//  cut to the step keeps every rule's outcome, tick for tick; a change to
//  a rule writes the base again. One player paces a ledge no route reaches for a stretch, so
//  the hunters' give-up and the lantern's turn are in the trace too.
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import {
    ChaseTrait,
    createQuery,
    DownedTrait,
    findCharacter,
    HealthTrait,
    readEach,
    readTickRate,
    stepUntil,
    teleport,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import { CastingTrait } from "@spawnite/engine/abilities";
import { CommonHuntTrait, CommonWaitTrait } from "../../src/night/beat";
import { ShadeTrait, TellClockTrait } from "../../src/night/shades";
import { SiegeShadeTrait, SiegeTrait } from "../../src/night/siege";
import { openWardNight, seeNightCard, tick } from "./wardNight";

//  The base trace was written on a level-1 light of 12 m, so it stays 12 m
//  here: a cut to the rules is what the trace guards, not the light's size.
vi.mock("../../src/lantern/land", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/lantern/land")>()),
    firstLightRadius: 12,
}));

const creatures = createQuery(
    SiegeShadeTrait,
    ShadeTrait,
    ChaseTrait,
    TransformTrait,
);
const sieges = createQuery(SiegeTrait);

const round = (value: number) => Math.round(value * 1e4) / 1e4;

it("steps the ward night's creatures as the base trace does, tick for tick", async () => {
    //  Keepers past the first night's card, so the bell's own lead opens
    //  the wave on the base trace's tick.
    const { night, players } = await openWardNight(3, undefined, {
        beforeStart: seeNightCard,
    });
    const characters = players.map((player) => {
        const character = findCharacter(night.world, player);
        if (!character) throw new Error("No character.");
        return character;
    });
    stepUntil(night, () => night.world.query(creatures).length > 0, {
        maxSeconds: 30,
    });
    //  Entities by first appearance, so ids the world gave out before the
    //  trace move nothing it compares.
    const names = new Map<Entity, string>();
    characters.forEach((character, index) => names.set(character, `p${index}`));
    const name = (entity: Entity | null | undefined) => {
        if (!entity) return "-";
        if (!names.has(entity)) names.set(entity, `#${names.size}`);
        return names.get(entity) ?? "-";
    };
    const rate = readTickRate(night.world);
    const lines: string[] = [];
    for (let at = 0; at < 20 * rate; at++) {
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) => {
                //  p1 runs a 6 m circle round the post; p0 paces a ledge
                //  5 m up from 4 s to 12 s, then stands on the ground.
                const turn = (at / rate) * 0.8;
                teleport(step, characters[1], {
                    position: {
                        x: 6 * Math.cos(turn),
                        y: 0,
                        z: 6 * Math.sin(turn),
                    },
                    keepVelocity: false,
                });
                if (at >= 4 * rate && at < 12 * rate) {
                    const leg = (at / rate) % 6;
                    teleport(step, characters[0], {
                        position: {
                            x: -10 + (leg < 3 ? leg : 6 - leg) * 2,
                            y: 5,
                            z: 6,
                        },
                        keepVelocity: false,
                    });
                } else if (at === 12 * rate)
                    teleport(step, characters[0], {
                        position: { x: -3, y: 0, z: 3 },
                        keepVelocity: false,
                    });
            },
        );
        const parts: string[] = [`T${at}`];
        readEach(night.world, sieges, ([siege]) =>
            parts.push(
                `siege ${siege.stage}/${siege.wave} flame=${round(siege.flame)}`,
            ),
        );
        const seen: Entity[] = [];
        readEach(night.world, creatures, (_records, entity) => {
            seen.push(entity);
        });
        seen.sort((a, b) => a.id() - b.id());
        for (const entity of seen) {
            const chase = entity.get(ChaseTrait);
            const feet = entity.get(TransformTrait)?.position;
            const wait = entity.get(CommonWaitTrait);
            parts.push(
                [
                    name(entity),
                    entity.get(ShadeTrait)?.kind,
                    `hp=${round(entity.get(HealthTrait)?.current ?? -1)}`,
                    `chase=${name(chase?.target)}/${round(chase?.reach ?? -1)}/${round(chase?.speed ?? -1)}/${chase?.mode}/${chase?.approachSlots}`,
                    `hunt=${name(entity.get(CommonHuntTrait)?.quarry)}`,
                    `wait=${wait ? `${wait.slot}/${wait.way}/${wait.isThere}/${name(wait.point)}` : "-"}`,
                    `cast=${entity.get(CastingTrait)?.ability ?? "-"}`,
                    `at=${round(feet?.x ?? 0)},${round(feet?.z ?? 0)}`,
                ].join(" "),
            );
        }
        for (const character of characters) {
            const clock = character.get(TellClockTrait);
            parts.push(
                `${name(character)} hp=${round(character.get(HealthTrait)?.current ?? -1)} down=${character.has(DownedTrait)} turns=${clock ? `${name(clock.turn)},${name(clock.turn2)},${name(clock.turn3)}` : "-"}`,
            );
        }
        lines.push(parts.join(" | "));
    }
    const base = readFileSync(
        new URL("siegeTrace.base.txt", import.meta.url),
        "utf8",
    )
        .trimEnd()
        .split("\n");
    //  Line by line, so a failure names the first tick that moved.
    for (let index = 0; index < Math.max(base.length, lines.length); index++)
        expect(lines[index], `tick ${index}`).toBe(base[index]);
}, 240_000);
