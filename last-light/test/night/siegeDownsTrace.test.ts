// @vitest-environment node
//  A level 6 ward night for four, its stream quickened, stepped tick by
//  tick through its first wave and into its second: the oldest hunter
//  killed while six stand, their embers lying, landing and touched, a
//  defender downed and got up at the wave's end, then downed again, the
//  throwers the second wave brings, a defender penned out of every
//  thrower's sight and a player in the room on no roster. Each tick's
//  creatures, players, drops and flame are compared with
//  `siegeDownsTrace.base.txt.gz`, which this file's loop wrote, gzipped
//  as its 40 s are 2 MB of text. So a cut to the downs, the throwers'
//  sight, the anchors or the embers keeps every rule's outcome, tick for
//  tick. A change to the night's counts writes it again.
//  `siegeTrace.test.ts` holds the first wave's hunters and a ledge no
//  route reaches.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { expect, it, vi } from "vitest";
import {
    box,
    ChaseTrait,
    createQuery,
    dealDamage,
    definePrefab,
    DownedTrait,
    findCharacter,
    HealthTrait,
    readEach,
    readGameSeconds,
    readTickRate,
    RespawningTrait,
    spawn,
    stepUntil,
    teleport,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import {
    runAuthoritativeSystemForTest,
    setTraitForTest,
} from "@spawnite/engine/testing";
import { CastingTrait, hasLineOfSight } from "@spawnite/engine/abilities";
import { CommonHuntTrait, CommonWaitTrait } from "../../src/night/beat";
import { EmberDropTrait } from "../../src/night/embers";
import { setNightKnobs } from "../../src/night/knobs";
import {
    isHeavyBodied,
    measureStrikeReach,
    ShadeKind,
    ShadeTrait,
    TellClockTrait,
} from "../../src/night/shades";
import { SiegeShadeTrait, SiegeStage, SiegeTrait } from "../../src/night/siege";
import { joinPlayer, openWardNight, tick } from "./wardNight";

//  The base trace was written on a level 5 light of 17 m, which a first
//  light of 13 m gives on today's ladder to 20 m at level 8: a cut to the
//  rules is what the trace guards, not the light's size.
vi.mock("../../src/lantern/land", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/lantern/land")>()),
    firstLightRadius: 13,
}));

const creatures = createQuery(
    SiegeShadeTrait,
    ShadeTrait,
    ChaseTrait,
    TransformTrait,
);
const sieges = createQuery(SiegeTrait);
const drops = createQuery(EmberDropTrait, TransformTrait);

const round = (value: number) => Math.round(value * 1e4) / 1e4;

/** Where the penned defender stands, and the pen's four walls round it,
 *  8 m high, which no thrower sees over. */
const pen = { x: 0, z: -8 };
const penWalls = [
    { x: 0, z: -1.3, width: 2.9, depth: 0.3 },
    { x: 0, z: 1.3, width: 2.9, depth: 0.3 },
    { x: -1.3, z: 0, width: 0.3, depth: 2.9 },
    { x: 1.3, z: 0, width: 0.3, depth: 2.9 },
].map(({ x, z, width, depth }, index) => ({
    prefab: definePrefab(`siegeDownsTracePen${index}`, {
        collider: { shape: box({ size: [width, 8, depth] }) },
    }),
    at: { x: pen.x + x, z: pen.z + z },
}));

/** Ticks between two kills, the hunters standing that a kill waits for,
 *  and how many ticks the walker holds over a landed drop. */
const killEvery = 10;
const killFrom = 6;
const touchEvery = 40;
const touchTicks = 3;

it("steps a level 6 ward night's downs, throwers and embers as the base trace does, tick for tick", async () => {
    const { night, players } = await openWardNight(4, [[0, 0]], {
        level: 5,
    });
    //  On no roster: the downs and the defenders walk past it.
    const stranger = joinPlayer(night, "p4", 3, 3);
    const characters = [...players, stranger].map((player) => {
        const character = findCharacter(night.world, player);
        if (!character) throw new Error("No character.");
        return character;
    });
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => tick(night) },
        (step) => {
            for (const { prefab, at } of penWalls)
                spawn(step, prefab, { position: [at.x, 4, at.z] });
            teleport(step, characters[2], {
                position: { x: pen.x, y: 0, z: pen.z },
                keepVelocity: false,
            });
            teleport(step, characters[3], {
                position: { x: -4, y: 0, z: 4 },
                keepVelocity: false,
            });
            //  A crowd soon, its threats close behind.
            setNightKnobs(step, {
                stream: {
                    opening: 6,
                    cadenceSeconds: 1,
                    threatGapSeconds: 2,
                },
            });
        },
    );
    stepUntil(night, () => night.world.query(creatures).length > 0, {
        maxSeconds: 30,
    });
    const siege = night.world.queryFirst(sieges);
    if (!siege) throw new Error("No siege.");
    //  Below full, so a touched ember heals.
    setTraitForTest(siege, SiegeTrait, (record) => ({
        ...record,
        flame: record.fullFlame * 0.6,
    }));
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
    const brandRange = measureStrikeReach(ShadeKind.Caster);
    let seen = 0;
    let unseen = 0;
    let downs = 0;
    let ups = 0;
    let secondWaveAt = -1;
    const lines: string[] = [];
    for (let at = 0; at < 40 * rate; at++) {
        const record = siege.get(SiegeTrait);
        const isWave = record?.stage === SiegeStage.Wave;
        if (record && record.wave >= 2 && isWave && secondWaveAt < 0)
            secondWaveAt = at;
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) => {
                //  p1 runs a 6 m circle round the post. It waits under a
                //  drop still in the air, which it must not take before it
                //  lands, and every `touchEvery` ticks holds over the
                //  oldest landed drop a few ticks, so its touch heals the
                //  flame.
                const now = readGameSeconds(step);
                let over: { x: number; z: number } | null = null;
                let landed: { x: number; z: number } | null = null;
                readEach(night.world, drops, ([drop, { position }]) => {
                    if (drop.landsAtSeconds > now)
                        over = { x: position.x, z: position.z };
                    else if (!landed) landed = { x: position.x, z: position.z };
                });
                if (!over && at % touchEvery < touchTicks) over = landed;
                const turn = (at / rate) * 0.8;
                const walk: { x: number; z: number } = over ?? {
                    x: 6 * Math.cos(turn),
                    z: 6 * Math.sin(turn),
                };
                teleport(step, characters[1], {
                    position: { x: walk.x, y: 0, z: walk.z },
                    keepVelocity: false,
                });
                //  p0 goes down 4 s into the first wave, and again 3 s
                //  into the second.
                const isDownTick =
                    isWave &&
                    (at === 4 * rate ||
                        (secondWaveAt >= 0 && at === secondWaveAt + 3 * rate));
                if (isDownTick && !characters[0].has(DownedTrait))
                    dealDamage(step, characters[0], { amount: 10_000 });
                //  The oldest hunter falls every `killEvery` ticks while
                //  six stand, or once the first wave has none left to
                //  send; the throwers and the heavies stand.
                if (isWave && at % killEvery === 0) {
                    let oldest: Entity | null = null;
                    let hunters = 0;
                    readEach(night.world, creatures, ([, shade], entity) => {
                        if (
                            shade.kind === ShadeKind.Caster ||
                            isHeavyBodied(shade.kind)
                        )
                            return;
                        hunters++;
                        if (!oldest || entity.id() < oldest.id())
                            oldest = entity;
                    });
                    if (
                        oldest &&
                        (hunters >= killFrom ||
                            (record?.wave === 1 && record.shadesLeft === 0))
                    )
                        dealDamage(step, oldest, { amount: 10_000 });
                }
            },
        );
        const parts: string[] = [`T${at}`];
        readEach(night.world, sieges, ([each]) =>
            parts.push(
                `siege ${each.stage}/${each.wave} flame=${round(each.flame)} left=${each.shadesLeft}/${each.castersLeft}/${each.breakersLeft}`,
            ),
        );
        const now = readGameSeconds(night.world);
        const shades: Entity[] = [];
        readEach(night.world, creatures, (_records, entity) => {
            shades.push(entity);
        });
        shades.sort((a, b) => a.id() - b.id());
        for (const entity of shades) {
            const chase = entity.get(ChaseTrait);
            const feet = entity.get(TransformTrait)?.position;
            const kind = entity.get(ShadeTrait)?.kind;
            const wait = entity.get(CommonWaitTrait);
            parts.push(
                [
                    name(entity),
                    kind,
                    `hp=${round(entity.get(HealthTrait)?.current ?? -1)}`,
                    `chase=${name(chase?.target)}/${round(chase?.reach ?? -1)}/${chase?.mode}`,
                    `hunt=${name(entity.get(CommonHuntTrait)?.quarry)}`,
                    `wait=${wait ? `${wait.slot}/${wait.way}/${wait.isThere}/${name(wait.point)}` : "-"}`,
                    `cast=${entity.get(CastingTrait)?.ability ?? "-"}`,
                    `at=${round(feet?.x ?? 0)},${round(feet?.z ?? 0)}`,
                ].join(" "),
            );
            //  Both sides of a thrower's sight walked: defenders in its
            //  brand's range it sees and ones the pen hides.
            if (kind === ShadeKind.Caster && feet)
                for (const character of characters.slice(0, 4)) {
                    const to = character.get(TransformTrait)?.position;
                    if (!to || character.has(DownedTrait)) continue;
                    if (Math.hypot(to.x - feet.x, to.z - feet.z) > brandRange)
                        continue;
                    if (hasLineOfSight(night.world, entity, character)) seen++;
                    else unseen++;
                }
        }
        for (const character of characters) {
            const clock = character.get(TellClockTrait);
            const wait = character.get(RespawningTrait);
            const isDown = character.has(DownedTrait);
            const feet = character.get(TransformTrait)?.position;
            parts.push(
                `${name(character)} hp=${round(character.get(HealthTrait)?.current ?? -1)} down=${isDown} wait=${wait ? round(wait.respawnAtSeconds - now) : "-"} at=${round(feet?.x ?? 0)},${round(feet?.z ?? 0)} turns=${clock ? `${name(clock.turn)},${name(clock.turn2)},${name(clock.turn3)}` : "-"}`,
            );
        }
        const lying: string[] = [];
        readEach(night.world, drops, ([drop, { position }], entity) =>
            lying.push(
                `${name(entity)}${drop.landsAtSeconds <= now ? "" : "~"}@${round(position.x)},${round(position.z)}`,
            ),
        );
        parts.push(`drops=${lying.join(",")}`);
        lines.push(parts.join(" | "));
    }
    const base = gunzipSync(
        readFileSync(new URL("siegeDownsTrace.base.txt.gz", import.meta.url)),
    )
        .toString("utf8")
        .trimEnd()
        .split("\n");
    //  Line by line, so a failure names the first tick that moved.
    for (let index = 0; index < Math.max(base.length, lines.length); index++)
        expect(lines[index], `tick ${index}`).toBe(base[index]);
    //  Each path the trace is for, walked.
    for (let index = 1; index < lines.length; index++) {
        const was = /p0 [^|]*down=true/.test(lines[index - 1]);
        const is = /p0 [^|]*down=true/.test(lines[index]);
        if (!was && is) downs++;
        if (was && !is) ups++;
    }
    expect(secondWaveAt).toBeGreaterThan(0);
    expect(downs).toBe(2);
    expect(ups).toBeGreaterThanOrEqual(1);
    expect(seen).toBeGreaterThan(0);
    expect(unseen).toBeGreaterThan(0);
    expect(lines.some((line) => /drops=[^|]*~/.test(line))).toBe(true);
}, 480_000);
