// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
    addOrSetTrait,
    dealDamage,
    HealthTrait,
    readPlayerId,
    readUnixSeconds,
    removeTrait,
    requireAuthority,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { readWritableWorld } from "@spawnite/engine/testing";
import { WeaponId } from "../../src/weapons/arms";
import {
    combatMarkSeconds,
    CombatMarkTrait,
    readCombatMarkSeconds,
} from "../../src/pvp/mark";
import { PvpRefusal } from "../../src/pvp/rule";
import { spawnTestGroup } from "../group/fixtures";
import { openDeep, type DeepScene } from "../deep/scene";
import { hotCases, Ground, place } from "./hotCases";

//  The PvP rule's cases on the knockout's meadow: a player is hot in the PvP zone or while marked, a hit lands
//  only when both are hot, and a landing hit marks both for 30 s. The zone
//  and the home line are stand-ins: the zone every x from 20, past the
//  line every x from -20.
vi.mock("../../src/pvp/zone", () => ({
    isInPvpZone: (at: { x: number }) => at.x >= 20,
    isPastHomeLine: (at: { x: number }) => at.x >= -20,
}));

interface Side {
    player: PlayerEntity;
    character: Entity;
}

/** Ada and Bo on the meadow, a lantern's 16 m light round (40, 25). */
async function openDuel() {
    const deepScene = await openDeep();
    const ada = deepScene.join("ada", 30, 0);
    const bo = deepScene.join("bo", 36, 0);
    deepScene.plant(40, 25, "cy");
    return { deepScene, ada, bo };
}

/** Marks `side` for the whole mark from now, or clears its mark. */
function setMark(deepScene: DeepScene, side: Side, isMarked: boolean) {
    const writer = requireAuthority(deepScene.world);
    if (isMarked)
        addOrSetTrait(writer, side.player, CombatMarkTrait, {
            untilSeconds: readUnixSeconds(deepScene.world) + combatMarkSeconds,
        });
    else if (side.player.has(CombatMarkTrait))
        removeTrait(writer, side.player, CombatMarkTrait);
}

/** `from`'s revolver hit on `to`, a step taken: its refusal or null. */
function shoot(deepScene: DeepScene, from: Side, to: Side) {
    const refusal = dealDamage(
        requireAuthority(deepScene.world),
        to.character,
        {
            amount: 20,
            source: from.character,
            weapon: WeaponId.Revolver,
        },
    );
    deepScene.step(0.1);
    return refusal;
}

describe("who can be fought", () => {
    it("answers every case of the table as the room deals it", async () => {
        const { deepScene, ada, bo } = await openDuel();
        for (const row of hotCases) {
            const dealerAt = place(row.dealer);
            const targetAt = place(row.target, true);
            deepScene.moveTo(ada.character, dealerAt.x, dealerAt.z);
            deepScene.moveTo(bo.character, targetAt.x, targetAt.z);
            setMark(deepScene, ada, row.dealer.isMarked);
            setMark(deepScene, bo, row.target.isMarked);
            const before = bo.character.get(HealthTrait)?.current ?? 0;
            const refusal = shoot(deepScene, ada, bo);
            const after = bo.character.get(HealthTrait)?.current ?? 0;
            expect({ name: row.name, refusal }).toEqual({
                name: row.name,
                refusal: row.refusal,
            });
            //  A landing hit takes the start revolver's 25; a refused one
            //  none, and marks nobody new.
            if (row.refusal === null) {
                expect(before - after).toBeCloseTo(25, 0);
                expect(
                    readCombatMarkSeconds(deepScene.world, ada.player),
                ).toBeCloseTo(combatMarkSeconds, 0);
                expect(
                    readCombatMarkSeconds(deepScene.world, bo.player),
                ).toBeCloseTo(combatMarkSeconds, 0);
            } else {
                expect(after).toBeCloseTo(before, 0);
                expect(ada.player.has(CombatMarkTrait)).toBe(
                    row.dealer.isMarked,
                );
                expect(bo.player.has(CombatMarkTrait)).toBe(
                    row.target.isMarked,
                );
            }
            //  Full health for the next row.
            addOrSetTrait(
                requireAuthority(deepScene.world),
                bo.character,
                HealthTrait,
                { ...HealthTrait.schema, current: 100, maximum: 100 },
            );
        }
    }, 60_000);

    it("lets a player in the zone and a marked player who left it hit each other, both ways", async () => {
        const { deepScene, ada, bo } = await openDuel();
        //  Ada shoots Bo in the zone; both are marked.
        expect(shoot(deepScene, ada, bo)).toBeNull();
        //  Bo runs out of the zone into the dark; Ada follows him out.
        deepScene.moveTo(bo.character, 0, 0);
        expect(shoot(deepScene, ada, bo)).toBeNull();
        deepScene.moveTo(ada.character, 6, 0);
        expect(shoot(deepScene, bo, ada)).toBeNull();
        //  Cy never entered the zone and was never hit: nobody hurts him,
        //  and he hurts nobody.
        const cy = deepScene.join("cy", 3, 4);
        expect(shoot(deepScene, ada, cy)).toBe(PvpRefusal.OutsidePvp);
        expect(shoot(deepScene, cy, bo)).toBe(PvpRefusal.OutsidePvp);
        expect(cy.player.has(CombatMarkTrait)).toBe(false);
    });

    it("never lets members of one group hurt each other, and marks nobody for it", async () => {
        const { deepScene, ada, bo } = await openDuel();
        spawnTestGroup(readWritableWorld(deepScene.world), {
            leader: readPlayerId(ada.player),
            members: [readPlayerId(ada.player), readPlayerId(bo.player)],
        });
        deepScene.step(0.1);
        expect(shoot(deepScene, ada, bo)).toBe(PvpRefusal.SameGroup);
        expect(shoot(deepScene, bo, ada)).toBe(PvpRefusal.SameGroup);
        expect(ada.player.has(CombatMarkTrait)).toBe(false);
        expect(bo.player.has(CombatMarkTrait)).toBe(false);
        //  Marked by a fight with Cy, out in the dark, still spared.
        setMark(deepScene, ada, true);
        setMark(deepScene, bo, true);
        const outside = place({ ground: Ground.Dark, isMarked: true });
        deepScene.moveTo(ada.character, outside.x, outside.z);
        expect(shoot(deepScene, bo, ada)).toBe(PvpRefusal.SameGroup);
    });
});
