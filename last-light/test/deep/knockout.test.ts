// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
    box,
    CommandStatus,
    destroy,
    DownedTrait,
    findAvatarClipLength,
    HealthTrait,
    ItemInHandTrait,
    measureLength,
    OneShotClipTrait,
    readPlayerId,
    readTickRate,
    readTrait,
    readUnixSeconds,
    requireAuthority,
    RespawningTrait,
    RespawnPointTrait,
    spawn,
    StuckTrait,
    TransformTrait,
    writeCommand,
    type Entity,
    readGameSeconds,
} from "@spawnite/engine/core";
import {
    downedClip,
    downedSeconds,
    getUpClip,
    getUpSeconds,
    GiveUpRefusal,
    knockoutSeconds,
    readPineStand,
    reviveReach,
    ReviveRefusal,
} from "../../src/deep/knockout";
import { HotbarTrait, inventory } from "@spawnite/engine/inventory";
import { readWritableWorld, setUnixSeconds } from "@spawnite/engine/testing";
import "../../src/woodsman/forestAvatars";
import { Tool } from "../../src/gathering/resources";
import { WeaponId } from "../../src/weapons/arms";
import { isOnHomeStrip } from "./edge";
import { openDeep, spawnPoint } from "./scene";

/** Seconds the one clip of the VRMA at `path` runs: its longest key. A
 *  GLB's JSON chunk follows its 20-byte header. */
function readVrmaSeconds(path: string) {
    const bytes = readFileSync(new URL(path, import.meta.url));
    const length = bytes.readUInt32LE(12);
    const json = JSON.parse(bytes.subarray(20, 20 + length).toString()) as {
        accessors: { max?: number[] }[];
        animations: { samplers: { input: number }[] }[];
    };
    const [clip] = json.animations;
    if (!clip) throw new Error(`${path} holds no clip.`);
    return Math.max(
        ...clip.samplers.map(
            ({ input }) => json.accessors[input]?.max?.[0] ?? 0,
        ),
    );
}

/** Metres on the ground from `character`'s feet to `x`, `z`. */
function readAway(character: Entity, x: number, z: number) {
    const feet = character.get(TransformTrait)?.position;
    if (!feet) throw new Error("The character has no place.");
    return measureLength(feet.x - x, feet.z - z);
}

describe("the knockout", () => {
    it("starts a woodsman on the engine's 100 health", async () => {
        const deepScene = await openDeep();
        const { character } = deepScene.join("ada", 0, 0);
        expect(character.get(HealthTrait)).toMatchObject({
            current: 100,
            maximum: 100,
        });
    });

    it("lays a player down for three minutes, then stands them at the edge of their home's light at full health", async () => {
        const deepScene = await openDeep();
        const { player, character } = deepScene.join("ada", 20, 0);
        deepScene.plant(10, 10, readPlayerId(player));
        //  A stranger's lantern nearer the fall is no home of hers.
        deepScene.plant(25, 0, "bo");
        deepScene.knockOut(character);
        expect(character.has(DownedTrait)).toBe(true);
        //  The design's three minutes.
        expect(knockoutSeconds).toBe(3 * 60);
        expect(character.get(RespawningTrait)?.seconds).toBe(knockoutSeconds);
        deepScene.step(knockoutSeconds - 2);
        expect(character.has(DownedTrait)).toBe(true);
        expect(readAway(character, 20, 0)).toBeLessThan(1);
        deepScene.step(3);
        expect(character.has(DownedTrait)).toBe(false);
        expect(character.get(HealthTrait)?.current).toBe(100);
        expect(isOnHomeStrip(deepScene.world, character, 10, 10)).toBe(true);
        expect(character.has(StuckTrait)).toBe(false);
        //  The point served its knockout alone.
        expect(player.has(RespawnPointTrait)).toBe(false);
        //  Steps the whole three minutes: 64 to 77 s at a load of 50
        //  (2026-11-19), so more than twice that.
    }, 180_000);

    it("stands a knocked-out player again with the revolver drawn, whatever was in hand", async () => {
        const deepScene = await openDeep();
        const { player, character } = deepScene.join("ada", 20, 0);
        //  The axe on 3 in hand as the keeper falls.
        writeCommand(requireAuthority(deepScene.world), player, {
            command: inventory.commands.select,
            payload: { hotbarSlot: 2 },
            entity: character,
        });
        deepScene.step(0.1);
        expect(character.get(ItemInHandTrait)?.right).toBe(Tool.Axe);
        deepScene.knockOut(character);
        deepScene.bringRespawn(character, 2);
        deepScene.step(3);
        expect(character.has(DownedTrait)).toBe(false);
        expect(readTrait(character, HotbarTrait)?.selectedHotbarSlot).toBe(0);
        expect(character.get(ItemInHandTrait)?.right).toBe(WeaponId.Revolver);
    }, 60_000);

    it("stands a knocked-out player at the Pine where the home ran dry during the wait", async () => {
        const deepScene = await openDeep();
        const { player, character } = deepScene.join("ada", 20, 0);
        deepScene.plant(10, 10, readPlayerId(player));
        deepScene.knockOut(character);
        deepScene.bringRespawn(character, 4);
        //  The home's day of fuel runs out during the wait.
        setUnixSeconds(
            readWritableWorld(deepScene.world),
            readUnixSeconds(deepScene.world) + 86_400,
        );
        //  The deep scene's meadow is smaller than the valley, so the
        //  test reads the point its respawn takes, not where the
        //  meadow's edge holds the character.
        deepScene.step(2);
        expect(character.has(DownedTrait)).toBe(true);
        expect(player.get(RespawnPointTrait)?.position).toEqual(
            readPineStand(deepScene.world),
        );
        deepScene.step(3);
        expect(character.has(DownedTrait)).toBe(false);
        expect(readAway(character, 10, 10)).toBeGreaterThan(20);
    }, 60_000);

    it("points the respawn at the Pine on the very step the home runs dry as the wait ends", async () => {
        const deepScene = await openDeep();
        const { player, character } = deepScene.join("ada", 20, 0);
        deepScene.plant(10, 10, readPlayerId(player));
        deepScene.knockOut(character);
        deepScene.bringRespawn(character, 1);
        //  Up to the step before the respawn's own, one step at a time;
        //  the home runs dry on the respawn's step itself.
        const tickSeconds = 1 / readTickRate(deepScene.world);
        const dueAtSeconds = character.get(RespawningTrait)!.respawnAtSeconds;
        while (
            readGameSeconds(deepScene.world) <
            dueAtSeconds - tickSeconds / 2
        )
            deepScene.step(tickSeconds);
        expect(character.has(DownedTrait)).toBe(true);
        setUnixSeconds(
            readWritableWorld(deepScene.world),
            readUnixSeconds(deepScene.world) + 86_400,
        );
        deepScene.step(tickSeconds);
        expect(character.has(DownedTrait)).toBe(false);
        expect(readAway(character, 10, 10)).toBeGreaterThan(20);
    }, 60_000);

    it("stands a member whose group keeps no home, its land returned, at the Pine", async () => {
        const deepScene = await openDeep();
        const { player, character } = deepScene.join("ada", 20, 0);
        const home = deepScene.plant(10, 10, readPlayerId(player));
        deepScene.step(0.1);
        destroy(requireAuthority(deepScene.world), home);
        deepScene.knockOut(character);
        expect(player.get(RespawnPointTrait)?.position).toEqual(
            readPineStand(deepScene.world),
        );
    });

    it("stands a player with no lantern of her own or her group's at the spawn", async () => {
        const deepScene = await openDeep();
        const { player, character } = deepScene.join("ada", 20, 0);
        //  A stranger's lantern beside the fall is no home of hers.
        deepScene.plant(22, 0, "bo");
        deepScene.knockOut(character);
        deepScene.ask(player, "giveUp");
        expect(character.has(DownedTrait)).toBe(false);
        expect(readAway(character, spawnPoint[0], spawnPoint[2])).toBeLessThan(
            3,
        );
    });

    it("gets a downed player up at half health where they lie, on another player's touch in reach", async () => {
        const deepScene = await openDeep();
        const ada = deepScene.join("ada", 0, 0);
        const bo = deepScene.join("bo", 6, 0);
        deepScene.knockOut(ada.character);
        //  Out of reach, Bo's touch finds nobody.
        expect(deepScene.ask(bo.player, "revive")).toMatchObject({
            reason: ReviveRefusal.NobodyDown,
        });
        expect(ada.character.has(DownedTrait)).toBe(true);
        deepScene.moveTo(bo.character, reviveReach - 0.5, 0);
        expect(deepScene.ask(bo.player, "revive")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(ada.character.has(DownedTrait)).toBe(false);
        expect(ada.character.get(HealthTrait)?.current).toBe(50);
        expect(readAway(ada.character, 0, 0)).toBeLessThan(1);
        expect(ada.player.has(RespawnPointTrait)).toBe(false);
        //  The wait ended with the knockout.
        deepScene.step(1);
        expect(ada.character.has(RespawningTrait)).toBe(false);
        expect(readAway(ada.character, 0, 0)).toBeLessThan(1);
    });

    it("holds a knocked-out player's character in the downed clip until a touch gets them up, then plays the get-up once", async () => {
        const deepScene = await openDeep();
        const ada = deepScene.join("ada", 0, 0);
        const bo = deepScene.join("bo", reviveReach - 0.5, 0);
        deepScene.knockOut(ada.character);
        expect(ada.character.get(OneShotClipTrait)).toMatchObject({
            name: downedClip,
            hold: true,
        });
        //  The fall lands before the touch.
        deepScene.step(downedSeconds + 0.2);
        const plays = ada.character.get(OneShotClipTrait)?.plays ?? 0;
        deepScene.ask(bo.player, "revive");
        deepScene.step(0.1);
        //  Played once as the touch lands, the character held still to its
        //  end, and not again after.
        expect(ada.character.get(OneShotClipTrait)).toMatchObject({
            name: getUpClip,
            hold: false,
            lockMovement: true,
            fadeSeconds: 0,
            plays: plays + 1,
        });
        deepScene.step(getUpSeconds);
        expect(ada.character.get(OneShotClipTrait)?.plays).toBe(plays + 1);
    });

    it.each([
        [downedClip, downedSeconds, "keeper-downed.vrma"],
        [getUpClip, getUpSeconds, "keeper-get-up.vrma"],
    ] as const)(
        "registers %s at its file's own length",
        (clip, seconds, file) => {
            expect(findAvatarClipLength(clip)).toBeCloseTo(seconds, 3);
            expect(seconds).toBeCloseTo(
                readVrmaSeconds(`../../public/assets/forest/${file}`),
                3,
            );
        },
    );

    it("fades the get-up in over a fall a touch cuts short", async () => {
        const deepScene = await openDeep();
        const ada = deepScene.join("ada", 0, 0);
        const bo = deepScene.join("bo", reviveReach - 0.5, 0);
        deepScene.knockOut(ada.character);
        deepScene.step(0.1);
        deepScene.ask(bo.player, "revive");
        //  A fade long enough to carry the falling body to the get-up's
        //  start: a cut jumps it from the knees to the ground.
        const play = ada.character.get(OneShotClipTrait);
        expect(play?.name).toBe(getUpClip);
        expect(play?.fadeSeconds).toBeGreaterThanOrEqual(0.2);
    });

    it("plays no get-up for a player who stands at home", async () => {
        const deepScene = await openDeep();
        const ada = deepScene.join("ada", 0, 0);
        deepScene.knockOut(ada.character);
        deepScene.ask(ada.player, "giveUp");
        deepScene.step(0.1);
        expect(ada.character.has(DownedTrait)).toBe(false);
        expect(ada.character.get(OneShotClipTrait)?.name).not.toBe(getUpClip);
    });

    it("refuses a downed player's own touch", async () => {
        const deepScene = await openDeep();
        const ada = deepScene.join("ada", 0, 0);
        const bo = deepScene.join("bo", 1, 0);
        deepScene.knockOut(ada.character);
        deepScene.knockOut(bo.character);
        expect(deepScene.ask(bo.player, "revive")).toMatchObject({
            reason: "downed",
        });
        expect(ada.character.has(DownedTrait)).toBe(true);
    });

    it("moves a kept spot on the next step once a solid stands on it while the player lies down", async () => {
        const deepScene = await openDeep();
        const { player, character } = deepScene.join("ada", 20, 0);
        deepScene.plant(10, 10, readPlayerId(player));
        deepScene.knockOut(character);
        deepScene.step(0.1);
        const kept = player.get(RespawnPointTrait)?.position;
        if (!kept) throw new Error("No kept spot.");
        const { x, y, z } = kept;
        spawn(requireAuthority(deepScene.world), {
            position: [x, y + 1, z],
            collider: { shape: box({ size: [1.2, 12, 1.2] }) },
        });
        deepScene.step(1 / readTickRate(deepScene.world));
        const moved = player.get(RespawnPointTrait)?.position;
        expect(
            measureLength((moved?.x ?? x) - x, (moved?.z ?? z) - z),
        ).toBeGreaterThan(1);
    });

    it("stands a player who gives up at the edge of their home's light at once", async () => {
        const deepScene = await openDeep();
        const { player, character } = deepScene.join("ada", 20, 0);
        deepScene.plant(-10, 10, readPlayerId(player));
        expect(deepScene.ask(player, "giveUp")).toMatchObject({
            reason: GiveUpRefusal.NotDown,
        });
        deepScene.knockOut(character);
        expect(deepScene.ask(player, "giveUp")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(character.has(DownedTrait)).toBe(false);
        expect(character.get(HealthTrait)?.current).toBe(100);
        expect(isOnHomeStrip(deepScene.world, character, -10, 10)).toBe(true);
    });
});
