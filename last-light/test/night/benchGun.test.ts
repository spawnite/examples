// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import {
    HealthTrait,
    requireAuthority,
    setTrait,
    writeCommand,
    type BotTurn,
} from "@spawnite/engine/core";
import { addPlayer, spawnBareCharacter } from "@spawnite/engine/testing";
import { findItemInHand } from "@spawnite/engine/inventory";
import { weapons } from "@spawnite/engine/weapons";
import {
    bot,
    nightBench,
    readNightBenchStart,
    readNightDefenders,
} from "../../src/night/bench";
import { cycleSeconds, duskSeconds, nightSeconds } from "../../src/night/clock";
import {
    benchTiers,
    loadedBench,
    readBenchGun,
    readBenchLoaded,
    readBenchTiers,
    readBenchWeapons,
    readShotTally,
    tierBench,
} from "../../src/night/benchGun";
import { MagazineTrait } from "../../src/weapons/rules";
import { RoundKind, weaponData, WeaponId } from "../../src/weapons/arms";
import { drawSeconds } from "../../src/weapons/gunClips";
import { openNight } from "./scene";
import { ShadeKind } from "../../src/night/shades";
import { spawnDeepShade, readDeepCell } from "../../src/deep/population";
import { Band } from "../../src/gathering/bands";

//  The bench's gun: the bot that fires a revolver at the night's creatures
//  through the room's own shot, the gun the bench puts in each bot's hand,
//  its reload as a page's quick hand sends it, and the shots the room
//  judged, which a bench row reads.

const gun = WeaponId.BlackwoodRevolver;

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("the bench's gun setting", () => {
    it("names the revolver where BENCH_GUN is left out", () => {
        const revolver = WeaponId.Revolver;
        expect(readBenchGun()).toBe(revolver);
        expect(bot.weapons).toEqual([
            { name: revolver, settings: weaponData[revolver].weapon },
        ]);
    });

    it.each(["BENCH_IDLE", "BENCH_TIERS"])(
        "names no gun with %s=1, whose bots it hands none",
        (name) => {
            vi.stubEnv(name, "1");
            expect(readBenchGun()).toBeUndefined();
            expect(bot.weapons).toBeUndefined();
        },
    );

    it("names the gun BENCH_GUN gives, which the bot fires at its registered settings", () => {
        vi.stubEnv("BENCH_GUN", gun);
        expect(readBenchGun()).toBe(gun);
        expect(bot.weapons).toEqual([
            { name: gun, settings: weaponData[gun].weapon },
        ]);
    });

    it.each(["shotgun", "musket"])(
        "refuses BENCH_GUN=%s, a name no bench gun fires",
        (name) => {
            vi.stubEnv("BENCH_GUN", name);
            expect(() => readBenchGun()).toThrow("BENCH_GUN");
        },
    );
});

/** A bot's character beside the middle and its turn, its sends kept. */
async function joinGunBot() {
    const night = await openNight({
        second: 600,
        plugins: [nightBench({ gun })],
    });
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(5, 0, 5),
        facing: 0,
        health: HealthTrait.schema,
    });
    const player = addPlayer(night.world, {
        name: "Bot 1",
        account: "bot-1",
        controlled: character,
    });
    night.step(0.1);
    //  The bench puts the gun in hand on that step; the room refuses a
    //  shot inside its draw.
    night.step(drawSeconds);
    const sent: { name: string; payload: unknown }[] = [];
    const turn: BotTurn = {
        world: night.world,
        player,
        controlled: [character],
        character,
        input: { set: () => undefined },
        send: (name, payload) => sent.push({ name, payload }),
        moveSeconds: 0.05,
    };
    return { night, character, player, turn, sent };
}

describe("the bench's gun in a bot's hand", () => {
    it("puts the gun in each player's character's hand, loaded", async () => {
        vi.stubEnv("BENCH_GUN", gun);
        const { night, character } = await joinGunBot();
        night.step(0.1);
        expect(findItemInHand(character)?.item).toBe(gun);
        expect(character.get(MagazineTrait)?.loaded[gun]).toBe(
            weaponData[gun].rounds.magazine,
        );
    }, 30_000);

    it("starts a reload once its gun is empty, and loads it once the speedloader's seconds have passed", async () => {
        vi.stubEnv("BENCH_GUN", gun);
        const { night, character, turn, sent } = await joinGunBot();
        night.step(0.1);
        const held = character.get(MagazineTrait);
        setTrait(requireAuthority(night.world), character, MagazineTrait, {
            ...held,
            loaded: { ...held?.loaded, [gun]: 0 },
        });
        bot.play?.(turn);
        expect(sent.map(({ name }) => name)).toEqual(["arms.reload"]);
        const rounds = weaponData[gun].rounds;
        const loaderSeconds =
            "loaderSeconds" in rounds ? rounds.loaderSeconds : 0;
        //  Short of the speedloader's seconds it waits.
        for (let moved = 0.05; moved < loaderSeconds - 0.05; moved += 0.05)
            bot.play?.(turn);
        expect(sent.map(({ name }) => name)).toEqual(["arms.reload"]);
        for (let moves = 0; moves < 6; moves++) bot.play?.(turn);
        const loads = sent.filter(({ name }) => name === "arms.load");
        expect(loads).toHaveLength(1);
        expect(loads[0]?.payload).toEqual({
            gun,
            count: rounds.magazine,
            id: expect.any(Number),
            kind: RoundKind.Plain,
        });
    }, 30_000);
});

describe("the bench's bots fire as before, with BENCH_DRY_FIRE=1", () => {
    it("gives the engine's bot no fire check, so it fires through a reload", () => {
        vi.stubEnv("BENCH_GUN", gun);
        vi.stubEnv("BENCH_DRY_FIRE", "1");
        expect(bot.canFire).toBeUndefined();
    });

    it("gives no fire check to an idle bot, which fires nothing", () => {
        vi.stubEnv("BENCH_IDLE", "1");
        expect(bot.canFire).toBeUndefined();
    });
});

describe("the bench's bots hold their fire on an empty gun", () => {
    it("fires while the room counts a round in the gun, and holds while it counts none", async () => {
        vi.stubEnv("BENCH_GUN", gun);
        const { night, character, turn } = await joinGunBot();
        night.step(0.1);
        const weapon = readBenchWeapons(gun)[0];
        const canFire = bot.canFire;
        if (!canFire || !weapon) throw new Error("No fire check.");
        expect(canFire({ ...turn, character }, weapon)).toBe(true);
        const held = character.get(MagazineTrait);
        setTrait(requireAuthority(night.world), character, MagazineTrait, {
            ...held,
            loaded: { ...held?.loaded, [gun]: 0 },
        });
        expect(canFire({ ...turn, character }, weapon)).toBe(false);
        //  Once the reload lands, it fires again.
        setTrait(requireAuthority(night.world), character, MagazineTrait, {
            ...held,
            loaded: { ...held?.loaded, [gun]: 1 },
        });
        expect(canFire({ ...turn, character }, weapon)).toBe(true);
    }, 30_000);

    it("holds a gun the room counts no magazine for, as the room refuses its shot", async () => {
        vi.stubEnv("BENCH_GUN", gun);
        const { character, turn } = await joinGunBot();
        const weapon = readBenchWeapons(WeaponId.HeartwoodRevolver)[0];
        const canFire = bot.canFire;
        if (!canFire || !weapon) throw new Error("No fire check.");
        expect(canFire({ ...turn, character }, weapon)).toBe(false);
    }, 30_000);

    it("refuses a BENCH_DRY_FIRE other than 1, naming the setting", () => {
        vi.stubEnv("BENCH_GUN", gun);
        vi.stubEnv("BENCH_DRY_FIRE", "yes");
        expect(() => bot.canFire).toThrow("BENCH_DRY_FIRE");
    });
});

describe("the shots the bench counts", () => {
    it("counts each shot the step judged, and its hits", async () => {
        vi.stubEnv("BENCH_GUN", gun);
        const { night, character, player } = await joinGunBot();
        night.step(0.1);
        expect(readShotTally(night.world)).toEqual({
            shots: 0,
            hits: 0,
            weakSpotHits: 0,
        });
        const from = new Vector3(5, 1.6, 5);
        writeCommand(requireAuthority(night.world), player, {
            command: weapons.commands.fire,
            payload: {
                weapon: gun,
                from,
                toward: new Vector3(0, 1, 0),
                throughCrosshair: true,
                resolved: false,
            },
            entity: character,
        });
        night.step(weaponData[gun].cycleSeconds);
        expect(readShotTally(night.world)).toEqual({
            shots: 1,
            hits: 0,
            weakSpotHits: 0,
        });
    }, 30_000);
});

describe("the weak spot hits the bench counts", () => {
    it("counts a shot at a creature's head as a hit on its weak spot", async () => {
        vi.stubEnv("BENCH_GUN", gun);
        const { night, character, player } = await joinGunBot();
        //  A common 5 m ahead of the bot at (5, 0, 5), side on, its head
        //  at the height the shot flies: above its hunched shoulder,
        //  which a side shot lower meets first.
        const at = { x: 10, y: 0, z: 5 };
        spawnDeepShade(requireAuthority(night.world), {
            kind: ShadeKind.Shade,
            band: Band.First,
            cell: readDeepCell(at.x, at.z),
            at,
        });
        night.step(0.1);
        writeCommand(requireAuthority(night.world), player, {
            command: weapons.commands.fire,
            payload: {
                weapon: gun,
                from: new Vector3(5, 1.6, 5),
                toward: new Vector3(1, 0, 0),
                throughCrosshair: true,
                resolved: false,
            },
            entity: character,
        });
        night.step(weaponData[gun].cycleSeconds);
        expect(readShotTally(night.world)).toEqual({
            shots: 1,
            hits: 1,
            weakSpotHits: 1,
        });
    }, 30_000);
});

describe("the night bench's opening second", () => {
    it("opens at the dusk where NIGHT_START is left out", () => {
        expect(readNightBenchStart()).toBe(
            cycleSeconds - nightSeconds - duskSeconds,
        );
    });

    //  So a room slowed far below the wall still reaches its waves inside
    //  a bench's window: the first comes the bell's lead after.
    it("opens at the night's start, its bells open, where NIGHT_START=night", () => {
        vi.stubEnv("NIGHT_START", "night");
        expect(readNightBenchStart()).toBe(cycleSeconds - nightSeconds);
    });

    it("refuses a NIGHT_START it does not know", () => {
        vi.stubEnv("NIGHT_START", "noon");
        expect(() => readNightBenchStart()).toThrow("NIGHT_START");
    });
});

describe("the bots the night bench's held bells wait for", () => {
    it("waits for none where NIGHT_START opens at the dusk", () => {
        vi.stubEnv("NIGHT_DEFENDERS", "20");
        expect(readNightDefenders()).toBeUndefined();
    });

    it("waits for NIGHT_DEFENDERS bots where NIGHT_START=night", () => {
        vi.stubEnv("NIGHT_START", "night");
        vi.stubEnv("NIGHT_DEFENDERS", "100");
        expect(readNightDefenders()).toBe(100);
    });

    it.each(["", "abc", "0", "-3", "2.5"])(
        "refuses NIGHT_DEFENDERS=%s, no whole count from 1",
        (value) => {
            vi.stubEnv("NIGHT_START", "night");
            vi.stubEnv("NIGHT_DEFENDERS", value);
            expect(() => readNightDefenders()).toThrow("NIGHT_DEFENDERS");
        },
    );

    it("refuses NIGHT_START=night with no NIGHT_DEFENDERS", () => {
        vi.stubEnv("NIGHT_START", "night");
        expect(() => readNightDefenders()).toThrow("NIGHT_DEFENDERS");
    });
});

describe("the bench's loaded guns", () => {
    it("keeps no gun loaded where BENCH_LOADED is left out, and refuses another value", () => {
        expect(readBenchLoaded()).toBe(false);
        vi.stubEnv("BENCH_LOADED", "yes");
        expect(() => readBenchLoaded()).toThrow("BENCH_LOADED");
    });

    it("fills the gun a character holds once a shot spent it, so a crowd that sends no reload fires on", async () => {
        vi.stubEnv("BENCH_GUN", gun);
        const night = await openNight({
            second: 600,
            plugins: [nightBench({ gun }), loadedBench()],
        });
        const character = spawnBareCharacter(night.world, {
            position: new Vector3(5, 0, 5),
            facing: 0,
            health: HealthTrait.schema,
        });
        addPlayer(night.world, {
            name: "Crowd 1",
            account: "crowd-1",
            controlled: character,
        });
        night.step(0.1);
        const held = character.get(MagazineTrait);
        setTrait(requireAuthority(night.world), character, MagazineTrait, {
            ...held,
            loaded: { ...held?.loaded, [gun]: 0 },
        });

        night.step(0.1);

        expect(character.get(MagazineTrait)?.loaded[gun]).toBe(
            weaponData[gun].rounds.magazine,
        );
    }, 30_000);
});

describe("the bench's mixed tiers", () => {
    it("arms no player where BENCH_TIERS is left out, and refuses another value", () => {
        expect(readBenchTiers()).toBe(false);
        vi.stubEnv("BENCH_TIERS", "yes");
        expect(() => readBenchTiers()).toThrow("BENCH_TIERS");
    });

    it("puts every revolver and long gun tier in a hand among as many players, so a crowd's row holds a match's mixed guns", async () => {
        const night = await openNight({ second: 600, plugins: [tierBench()] });
        const characters = benchTiers.map((_, index) => {
            const character = spawnBareCharacter(night.world, {
                position: new Vector3(index * 2, 0, 5),
                facing: 0,
                health: HealthTrait.schema,
            });
            addPlayer(night.world, {
                name: `Crowd ${index + 1}`,
                account: `crowd-${index + 1}`,
                controlled: character,
            });
            return character;
        });
        night.step(0.1);
        night.step(0.1);
        const held = characters.map((each) => findItemInHand(each)?.item);
        expect(new Set(held)).toEqual(new Set(benchTiers));
        expect(benchTiers).toContain(WeaponId.Revolver);
        expect(benchTiers).toContain(WeaponId.HeartwoodRifle);
    }, 30_000);
});
