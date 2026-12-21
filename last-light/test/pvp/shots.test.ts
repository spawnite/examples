// @vitest-environment node
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { Vector3 } from "three";
import {
    HealthTrait,
    readPlayerId,
    requireAuthority,
    spawn,
    TargetableTrait,
    writeCommand,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    readWritableWorld,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { addItem } from "@spawnite/engine/inventory";
import { weapons } from "@spawnite/engine/weapons";
import {
    createShadeTraits,
    readShadeScale,
    ShadeKind,
} from "../../src/night/shades";
import { weaponData, WeaponId } from "../../src/weapons/arms";
import { drawSeconds } from "../../src/weapons/gunClips";
import { playerHeadZone } from "../../src/pvp/rule";
import { CombatMarkTrait } from "../../src/pvp/mark";
import { spawnTestGroup } from "../group/fixtures";
import { openNight, type NightScene } from "../night/scene";
import { readGunInHand } from "../../src/weapons/rules";
import { loadEmptyGun, selectGun } from "../weapons/inHand";

//  The PvP rule met by real shots on the night's meadow at noon: the rifle
//  on a player's body and head, and a shot passing a player the rule
//  spares to strike the creature behind. Player damage is on for every z
//  under `zone.edge`, a stand-in for the PvP zone: everywhere but in the
//  case that stands a player outside it, so each case meets one refusal.
const zone = vi.hoisted(() => ({ edge: Infinity }));
vi.mock("../../src/pvp/zone", () => ({
    isInPvpZone: (at: { z: number }) => at.z < zone.edge,
    isPastHomeLine: () => true,
}));

const noon = 300;

/** A player named `name` whose character stands at (0, `z`) facing +z,
 *  the rifle in the bag. */
function join(night: NightScene, name: string, z: number) {
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(0, 0, z),
        facing: Math.PI,
        health: HealthTrait.schema,
    });
    const player = addPlayer(night.world, {
        name,
        account: name,
        controlled: character,
    });
    addItem(requireAuthority(night.world), character, {
        item: WeaponId.Rifle,
        count: 1,
    });
    //  The rifle goes in hand from the bag, and the room refuses a shot
    //  inside its draw.
    night.step(1 / 60 + drawSeconds);
    return { player, character };
}

/** Fires the rifle once from behind the shooter at the origin toward
 *  `point`, loading it first where it is empty, and steps through its
 *  bolt. */
function fireAt(
    night: NightScene,
    shooter: { player: PlayerEntity; character: Entity },
    point: Vector3,
) {
    //  The rifle in hand first, as its hotbar key takes it, and loaded.
    if (readGunInHand(shooter.character) !== WeaponId.Rifle) {
        selectGun(night.world, shooter, WeaponId.Rifle);
        //  The room refuses a shot inside the rifle's draw.
        night.step(1 / 60 + drawSeconds);
    }
    if (loadEmptyGun(night.world, shooter, WeaponId.Rifle)) night.step(1 / 60);
    const from = new Vector3(0, 1.6, -2);
    writeCommand(requireAuthority(night.world), shooter.player, {
        command: weapons.commands.fire,
        payload: {
            weapon: WeaponId.Rifle,
            from,
            toward: point.clone().sub(from).normalize(),
            throughCrosshair: true,
            resolved: false,
        },
        entity: shooter.character,
    });
    night.step(weaponData[WeaponId.Rifle].cycleSeconds);
}

describe("the PvP rule under fire", () => {
    it("deals the rifle's 60 on a player's body and 90 on the head", async () => {
        const night = await openNight({
            second: noon,
            lanterns: [[0, 40]],
        });
        const ada = join(night, "ada", 0);
        const bo = join(night, "bo", 10);
        fireAt(night, ada, new Vector3(0, 1, 10));
        expect(bo.character.get(HealthTrait)?.current).toBe(40);
        const bea = join(night, "bea", 10);
        const head = playerHeadZone.at;
        fireAt(night, ada, new Vector3(head.x, head.y, 10 + head.z));
        expect(bea.character.get(HealthTrait)?.current).toBe(10);
    }, 30_000);

    it("passes a shot through a player in a claim's light to the creature behind", async () => {
        //  A level-1 light, 16 m round (0, 26): Bo, 11 m from it, stands in it.
        const night = await openNight({ second: noon, lanterns: [[0, 26]] });
        const ada = join(night, "ada", 0);
        const bo = join(night, "bo", 15);
        const shade = spawn(requireAuthority(night.world), {
            position: [0, 0, 18],
            scale: readShadeScale(ShadeKind.Caster),
            traits: [
                ...createShadeTraits(ShadeKind.Caster, null),
                HealthTrait({ current: 1000, maximum: 1000 }),
                TargetableTrait,
            ],
        });
        night.step(1 / 60);
        fireAt(night, ada, new Vector3(0, 1, 15));
        expect(bo.character.get(HealthTrait)?.current).toBe(100);
        expect(shade.get(HealthTrait)?.current).toBeLessThan(1000);
    });

    it("passes a shot through a groupmate to the creature behind, and marks nobody", async () => {
        //  The light stands far off: only the group spares Bo.
        const night = await openNight({ second: noon, lanterns: [[0, 60]] });
        const ada = join(night, "ada", 0);
        const bo = join(night, "bo", 15);
        spawnTestGroup(readWritableWorld(night.world), {
            leader: readPlayerId(ada.player),
            members: [readPlayerId(ada.player), readPlayerId(bo.player)],
        });
        const shade = spawn(requireAuthority(night.world), {
            position: [0, 0, 18],
            scale: readShadeScale(ShadeKind.Caster),
            traits: [
                ...createShadeTraits(ShadeKind.Caster, null),
                HealthTrait({ current: 1000, maximum: 1000 }),
                TargetableTrait,
            ],
        });
        night.step(1 / 60);
        fireAt(night, ada, new Vector3(0, 1, 15));
        expect(bo.character.get(HealthTrait)?.current).toBe(100);
        expect(shade.get(HealthTrait)?.current).toBeLessThan(1000);
        expect(ada.player.has(CombatMarkTrait)).toBe(false);
        expect(bo.player.has(CombatMarkTrait)).toBe(false);
    });

    it("passes a shot through an unmarked player outside the zone to the creature behind", async () => {
        //  The zone ends at z 12, so Bo at 15 stands outside it.
        zone.edge = 12;
        onTestFinished(() => {
            zone.edge = Infinity;
        });
        const night = await openNight({ second: noon, lanterns: [[0, 60]] });
        const ada = join(night, "ada", 0);
        const bo = join(night, "bo", 15);
        const shade = spawn(requireAuthority(night.world), {
            position: [0, 0, 18],
            scale: readShadeScale(ShadeKind.Caster),
            traits: [
                ...createShadeTraits(ShadeKind.Caster, null),
                HealthTrait({ current: 1000, maximum: 1000 }),
                TargetableTrait,
            ],
        });
        night.step(1 / 60);
        fireAt(night, ada, new Vector3(0, 1, 15));
        expect(bo.character.get(HealthTrait)?.current).toBe(100);
        expect(shade.get(HealthTrait)?.current).toBeLessThan(1000);
        expect(ada.player.has(CombatMarkTrait)).toBe(false);
        expect(bo.player.has(CombatMarkTrait)).toBe(false);
    });
});
