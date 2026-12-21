// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
    addTrait,
    readTickRate,
    CommandStatus,
    dealDamage,
    DownedTrait,
    editList,
    HealthTrait,
    HeldWeaponsTrait,
    isClipPlayCurrent,
    ItemInHandTrait,
    readTrait,
    readMoveSpeed,
    Refusal,
    sendPlayerInput,
    readPlayerId,
    requireAuthority,
    spawn,
    StatsTrait,
    type Entity,
} from "@spawnite/engine/core";
import {
    addItem,
    countItem,
    findSlotGroup,
    InventoryTrait,
    removeItem,
} from "@spawnite/engine/inventory";
import { characters } from "@spawnite/engine/characters";
import {
    HealItem,
    maxHealSlots,
    healRows,
    HealUseTrait,
    readHealInUse,
    HealRefusal,
    isPressedAfter,
} from "../../src/deep/heals";
import { keepHealSlots } from "../../src/deep/healSlots";
import { healGroupFirstSlot } from "../../src/inventory/hotbar";
import { WeaponId } from "../../src/weapons/arms";
import { selectGun } from "../weapons/inHand";
import { SiegeStage, SiegeTrait } from "../../src/night/siege";
import { readLightRadius } from "../../src/lantern/lantern";
import { revive, reviveReach } from "../../src/deep/knockout";
import { runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import { openDeep, type DeepScene } from "./scene";

/** Takes `amount` of `character`'s health. */
function hurt(deepScene: DeepScene, character: Entity, amount: number) {
    dealDamage(requireAuthority(deepScene.world), character, { amount });
}

const readHealth = (character: Entity) =>
    character.get(HealthTrait)?.current ?? Number.NaN;

describe("heal slot reconciliation", () => {
    it.each([{ isOccupied: false }, { isOccupied: true }])(
        "settles the excess heal slot when occupied is $isOccupied",
        async ({ isOccupied }) => {
            const deepScene = await openDeep();
            const { character } = deepScene.join("Ada", 0, 0);
            const excess = healGroupFirstSlot + maxHealSlots - 1;
            runAuthoritativeSystemForTest(
                { world: deepScene.world, step: () => deepScene.step(1 / 60) },
                (step) => {
                    if (isOccupied)
                        editList(
                            step,
                            character,
                            InventoryTrait.fields.stacks,
                        ).set(excess, { item: HealItem.Bandage, count: 1 });
                    // Entity handles are numbers whose reads use this method.
                    const methods = Number.prototype as unknown as {
                        get(trait: unknown): unknown;
                    };
                    const read = vi.spyOn(methods, "get");
                    try {
                        keepHealSlots(step);
                        if (!isOccupied)
                            expect(
                                read.mock.calls.filter(
                                    ([trait]) => trait === InventoryTrait,
                                ).length,
                            ).toBeLessThanOrEqual(2);
                    } finally {
                        read.mockRestore();
                    }
                    expect(
                        findSlotGroup(character, healGroupFirstSlot)
                            ?.unlockedSlots,
                    ).toBe(2);
                    expect(
                        character.get(InventoryTrait)?.stacks[excess],
                    ).toBeNull();
                    expect(countItem(character, HealItem.Bandage)).toBe(
                        isOccupied ? 1 : 0,
                    );
                },
            );
        },
        60_000,
    );
});

describe("health in a claim's light", () => {
    it("returns 2 a second inside a burning lantern's light, anyone's", async () => {
        const deepScene = await openDeep();
        const { character } = deepScene.join("ada", 2, 0);
        deepScene.plant(0, 0, "bo");
        hurt(deepScene, character, 60);
        deepScene.step(10);
        //  The design's 2 a second: 20 over ten seconds.
        expect(readHealth(character)).toBeCloseTo(60, 0);
        //  And never past the maximum.
        deepScene.step(21);
        expect(readHealth(character)).toBe(100);
    }, 30_000);

    it("returns none past the light's edge, nor by a dark lantern", async () => {
        const deepScene = await openDeep();
        const { player, character } = deepScene.join(
            "ada",
            readLightRadius(1) + 2,
            0,
        );
        deepScene.plant(0, 0, readPlayerId(player));
        deepScene.plant(-20, 20, readPlayerId(player), { isLit: false });
        hurt(deepScene, character, 60);
        deepScene.step(5);
        expect(readHealth(character)).toBe(40);
        deepScene.moveTo(character, -20, 21);
        deepScene.step(5);
        expect(readHealth(character)).toBe(40);
    });

    it("keeps healing by a lantern whose night was lost, since a lost night puts no lantern out", async () => {
        const deepScene = await openDeep();
        const { character } = deepScene.join("ada", 2, 0);
        const lantern = deepScene.plant(0, 0, "bo");
        spawn(requireAuthority(deepScene.world), {
            traits: [SiegeTrait({ lantern, stage: SiegeStage.Lost })],
        });
        hurt(deepScene, character, 60);
        deepScene.step(5);
        //  The light's 2 a second, as by any lit lantern.
        expect(readHealth(character)).toBeCloseTo(50, 0);
    });

    it("returns none to a knocked-out player lying in the light", async () => {
        const deepScene = await openDeep();
        const { character } = deepScene.join("ada", 2, 0);
        deepScene.plant(0, 0, "bo");
        hurt(deepScene, character, 100);
        deepScene.step(5);
        expect(readHealth(character)).toBe(0);
    });
});

/** `count` of `item` in `character`'s bag. */
function give(
    deepScene: DeepScene,
    character: Entity,
    item: HealItem,
    count = 1,
) {
    addItem(requireAuthority(deepScene.world), character, { item, count });
}

describe("the heals", () => {
    it("bandages over 2.5 s, then heals 10 at once and 25 over the next 10 s, spent at the finish", async () => {
        const deepScene = await openDeep();
        const { player, character } = deepScene.join("ada", 0, 0);
        give(deepScene, character, HealItem.Bandage);
        hurt(deepScene, character, 70);
        expect(deepScene.ask(player, "bandage")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        //  The ask stepped 0.1 s: the use runs to 2.5 s and heals nothing.
        deepScene.step(2.3);
        expect(readHealth(character)).toBe(30);
        expect(countItem(character, HealItem.Bandage)).toBe(1);
        deepScene.step(0.2);
        expect(countItem(character, HealItem.Bandage)).toBe(0);
        //  10 at the finish and 0.1 s of 2.5 a second.
        expect(readHealth(character)).toBeCloseTo(40, 0);
        deepScene.step(10);
        expect(readHealth(character)).toBeCloseTo(65, 0);
        deepScene.step(5);
        expect(readHealth(character)).toBeCloseTo(65, 0);
    }, 30_000);

    it("drinks a tonic over 2 s, then heals 15 at once and 25 over the next 5 s", async () => {
        const deepScene = await openDeep();
        const { player, character } = deepScene.join("ada", 0, 0);
        give(deepScene, character, HealItem.Tonic);
        hurt(deepScene, character, 70);
        expect(deepScene.ask(player, "tonic")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        deepScene.step(1.8);
        expect(readHealth(character)).toBe(30);
        //  15 at the finish and 0.05 s of 5 a second.
        deepScene.step(0.15);
        expect(readHealth(character)).toBeCloseTo(45, 0);
        expect(countItem(character, HealItem.Tonic)).toBe(0);
        deepScene.step(5);
        expect(readHealth(character)).toBeCloseTo(70, 0);
        deepScene.step(3);
        expect(readHealth(character)).toBeCloseTo(70, 0);
    }, 30_000);

    it("lets a bite during the use and one during the heal over time change neither", async () => {
        const deepScene = await openDeep();
        const { player, character } = deepScene.join("ada", 0, 0);
        give(deepScene, character, HealItem.Bandage);
        hurt(deepScene, character, 70);
        deepScene.ask(player, "bandage");
        deepScene.step(1.4);
        //  A hunter's bite at 1.5 s, mid-use.
        hurt(deepScene, character, 10);
        deepScene.step(1.1);
        expect(readHealInUse(character)).toBeNull();
        expect(countItem(character, HealItem.Bandage)).toBe(0);
        expect(readHealth(character)).toBeCloseTo(30, 0);
        //  A second bite at 6.6 s, mid-heal.
        deepScene.step(4);
        hurt(deepScene, character, 10);
        deepScene.step(7);
        //  30 - 10 - 10 + 10 + 25.
        expect(readHealth(character)).toBeCloseTo(45, 0);
    }, 30_000);

    it("refuses a second use while one runs and inside the shared cooldown, and starts one past it", async () => {
        const deepScene = await openDeep();
        const { player, character } = deepScene.join("ada", 0, 0);
        give(deepScene, character, HealItem.Bandage, 2);
        give(deepScene, character, HealItem.Tonic);
        hurt(deepScene, character, 80);
        deepScene.ask(player, "bandage");
        deepScene.step(0.4);
        expect(deepScene.ask(player, "bandage")).toMatchObject({
            reason: HealRefusal.Using,
        });
        //  The bandage is in hand, not the tonic.
        expect(deepScene.ask(player, "tonic")).toMatchObject({
            reason: Refusal.NotHeld,
        });
        deepScene.step(2.2);
        //  The bandage finished at 2.5 s: 4 s of cooldown for both.
        expect(deepScene.ask(player, "tonic")).toMatchObject({
            reason: Refusal.CoolingDown,
        });
        deepScene.step(3);
        expect(deepScene.ask(player, "bandage")).toMatchObject({
            reason: Refusal.CoolingDown,
        });
        deepScene.step(1);
        expect(deepScene.ask(player, "tonic")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(countItem(character, HealItem.Bandage)).toBe(1);
    }, 30_000);

    it("refuses with none in the bag, at full health and while down", async () => {
        const deepScene = await openDeep();
        const { player, character } = deepScene.join("ada", 0, 0);
        //  None in the bag, so none was taken in hand.
        expect(deepScene.ask(player, "bandage")).toMatchObject({
            reason: Refusal.NotHeld,
        });
        give(deepScene, character, HealItem.Bandage, 3);
        expect(deepScene.ask(player, "bandage")).toMatchObject({
            reason: HealRefusal.FullHealth,
        });
        hurt(deepScene, character, 100);
        deepScene.step(1);
        expect(deepScene.ask(player, "bandage")).toMatchObject({
            reason: "downed",
        });
        expect(countItem(character, HealItem.Bandage)).toBe(3);
    }, 30_000);

    it("jogs the player with the weapon away during a use, wrapped again and again, and draws it again after", async () => {
        const deepScene = await openDeep();
        const { player, character } = deepScene.join("ada", 0, 0);
        give(deepScene, character, HealItem.Bandage);
        hurt(deepScene, character, 50);
        const jog = readMoveSpeed(character);
        expect(character.get(ItemInHandTrait)?.right).toBe(WeaponId.Revolver);
        deepScene.ask(player, "bandage");
        const firstPlay = readTrait(character, HealUseTrait)?.play ?? 0;
        sendPlayerInput(character, characters.inputs.move, { x: 0, y: 1 });
        deepScene.step(1);
        expect(readMoveSpeed(character)).toBeCloseTo(jog, 3);
        expect(character.get(ItemInHandTrait)?.right ?? null).toBeNull();
        expect(character.get(HeldWeaponsTrait)).toEqual([]);
        //  The bought pack's wrap plays on his upper body, a new wrap each
        //  time the last ends: the second by 1 s, past the first's 0.667 s.
        const play = readTrait(character, HealUseTrait)?.play ?? 0;
        expect(isClipPlayCurrent(character, play)).toBe(true);
        expect(play).not.toBe(firstPlay);
        deepScene.step(1.7);
        expect(readHealInUse(character)).toBeNull();
        expect(character.get(ItemInHandTrait)?.right).toBe(WeaponId.Revolver);
        expect(readMoveSpeed(character)).toBeCloseTo(jog, 3);
    }, 30_000);

    it("ends a use the player draws a weapon in, spending nothing, and one a down ends, drawing nothing", async () => {
        const deepScene = await openDeep();
        const { player, character } = deepScene.join("ada", 0, 0);
        give(deepScene, character, HealItem.Bandage, 2);
        hurt(deepScene, character, 50);
        deepScene.ask(player, "bandage");
        selectGun(deepScene.world, { player, character }, WeaponId.Revolver);
        deepScene.step(0.5);
        expect(readHealInUse(character)).toBeNull();
        expect(character.get(ItemInHandTrait)?.right).toBe(WeaponId.Revolver);
        deepScene.step(3);
        expect(countItem(character, HealItem.Bandage)).toBe(2);
        expect(readHealth(character)).toBe(50);
        //  No cooldown: nothing finished.
        expect(deepScene.ask(player, "bandage")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        hurt(deepScene, character, 100);
        deepScene.step(3);
        expect(readHealInUse(character)).toBeNull();
        expect(countItem(character, HealItem.Bandage)).toBe(2);
        expect(character.get(ItemInHandTrait)?.right ?? null).toBeNull();
    }, 30_000);
    it("heals nothing and starts no cooldown where the item left the bag mid-use, and draws the weapon again", async () => {
        const deepScene = await openDeep();
        const { player, character } = deepScene.join("ada", 0, 0);
        give(deepScene, character, HealItem.Bandage);
        give(deepScene, character, HealItem.Tonic);
        hurt(deepScene, character, 50);
        deepScene.ask(player, "bandage");
        //  Moved to a chest, as the room's transfer takes it.
        removeItem(requireAuthority(deepScene.world), character, {
            item: HealItem.Bandage,
            count: 1,
        });
        deepScene.step(2.5);
        expect(readHealInUse(character)).toBeNull();
        expect(readHealth(character)).toBe(50);
        expect(character.get(ItemInHandTrait)?.right).toBe(WeaponId.Revolver);
        expect(deepScene.ask(player, "tonic")).toMatchObject({
            status: CommandStatus.Accepted,
        });
    }, 30_000);
});

/** The heals' parts over time running on `character`, by their item: what
 *  the same kind's restart leaves. */
const readHealsOverTime = (character: Entity) =>
    (character.get(StatsTrait)?.healthRegen?.modifiers ?? [])
        .map((modifier) => modifier.source)
        .filter(
            (source) =>
                source === HealItem.Bandage || source === HealItem.Tonic,
        );

describe("two heals' parts over time", () => {
    //  The first heal finishes at 2.5 s or 2 s, the second is asked past the
    //  shared cooldown, and the health read 12 s after the second's finish,
    //  once every part over time has ended. A same kind's restart loses the
    //  rest of the first's 25.
    it.each([
        {
            first: HealItem.Bandage,
            second: HealItem.Bandage,
            //  20 + 10 + 2.5 a second for 6.6 s + 10 + 25.
            health: 81.5,
            running: [HealItem.Bandage],
        },
        {
            first: HealItem.Tonic,
            second: HealItem.Tonic,
            //  20 + 15 + 25, ended before the second's finish, + 15 + 25.
            health: 100,
            running: [HealItem.Tonic],
        },
        {
            first: HealItem.Bandage,
            second: HealItem.Tonic,
            //  Both run whole: 20 + 10 + 25 + 15 + 25.
            health: 95,
            running: [HealItem.Bandage, HealItem.Tonic],
        },
        {
            first: HealItem.Tonic,
            second: HealItem.Bandage,
            //  The tonic's 5 s ended before the bandage's finish.
            health: 95,
            running: [HealItem.Bandage],
        },
    ])(
        "a $second after a $first heals to $health",
        async ({ first, second, health, running }) => {
            const deepScene = await openDeep();
            const { player, character } = deepScene.join("ada", 0, 0);
            give(deepScene, character, first);
            give(deepScene, character, second);
            hurt(deepScene, character, 80);
            deepScene.ask(player, first);
            //  The ask stepped 0.1 s, so this finishes the use.
            deepScene.step(healRows[first].useSeconds - 0.05);
            deepScene.step(healRows[first].cooldownSeconds + 0.1);
            expect(deepScene.ask(player, second)).toMatchObject({
                status: CommandStatus.Accepted,
            });
            deepScene.step(healRows[second].useSeconds - 0.05);
            expect(readHealsOverTime(character).sort()).toEqual(running);
            deepScene.step(12);
            expect(readHealth(character)).toBeCloseTo(health, 0);
        },
        60_000,
    );

    it("ends both where the player is downed, so neither heals after the get-up", async () => {
        const deepScene = await openDeep();
        const { player, character } = deepScene.join("ada", 0, 0);
        const bo = deepScene.join("bo", reviveReach - 0.5, 0);
        give(deepScene, character, HealItem.Bandage);
        give(deepScene, character, HealItem.Tonic);
        hurt(deepScene, character, 80);
        deepScene.ask(player, "bandage");
        deepScene.step(2.4 + 4.1);
        deepScene.ask(player, "tonic");
        //  The tonic's 5 s over time and the bandage's last 3.5 s still to
        //  run at the knockout.
        deepScene.step(1.95);
        deepScene.knockOut(character);
        deepScene.step(0.2);
        //  A touch gets her up at half health where she lies, which a
        //  heal left running would raise.
        expect(deepScene.ask(bo.player, "revive")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(character.has(DownedTrait)).toBe(false);
        const standing = readHealth(character);
        deepScene.step(3);
        expect(readHealth(character)).toBe(standing);
    }, 60_000);

    it("ends both where a touch gets the player up on the knockout's own step", async () => {
        const deepScene = await openDeep();
        const { player, character } = deepScene.join("ada", 0, 0);
        const bo = deepScene.join("bo", reviveReach - 0.5, 0);
        give(deepScene, character, HealItem.Bandage);
        give(deepScene, character, HealItem.Tonic);
        hurt(deepScene, character, 80);
        deepScene.ask(player, "bandage");
        deepScene.step(2.4 + 4.1);
        deepScene.ask(player, "tonic");
        deepScene.step(1.95);
        //  The blow and the touch reach the same step.
        dealDamage(requireAuthority(deepScene.world), character, {
            amount: 100,
        });
        expect(deepScene.ask(bo.player, "revive")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(character.has(DownedTrait)).toBe(false);
        const standing = readHealth(character);
        deepScene.step(3);
        expect(readHealth(character)).toBe(standing);
    }, 60_000);

    it("ends both where a stand gets the player up before the step's cleanup", async () => {
        const deepScene = await openDeep();
        const { player, character } = deepScene.join("ada", 0, 0);
        give(deepScene, character, HealItem.Bandage);
        give(deepScene, character, HealItem.Tonic);
        hurt(deepScene, character, 80);
        deepScene.ask(player, "bandage");
        deepScene.step(2.4 + 4.1);
        deepScene.ask(player, "tonic");
        deepScene.step(1.95);
        //  Down after the cleanup ran, as the physics downs a fall out of
        //  the world, and up again before the next, as the night's end
        //  stands it.
        runAuthoritativeSystemForTest(
            {
                world: deepScene.world,
                step: () => deepScene.step(1 / readTickRate(deepScene.world)),
            },
            (step) => {
                dealDamage(step, character, { amount: readHealth(character) });
                addTrait(step, character, DownedTrait);
                revive(step, character, character);
            },
        );
        expect(character.has(DownedTrait)).toBe(false);
        const standing = readHealth(character);
        deepScene.step(3);
        expect(readHealth(character)).toBe(standing);
    }, 60_000);
});

describe("a fresh press of Shift during a heal", () => {
    const press = (atSeconds: number) => ({ isDown: true, atSeconds });
    const letGo = (atSeconds: number) => ({ isDown: false, atSeconds });
    it.each([
        { case: "no change", changes: [], isFresh: false },
        {
            case: "a press before the use's",
            changes: [press(9.99)],
            isFresh: false,
        },
        {
            case: "a press with the use's",
            changes: [press(10)],
            isFresh: false,
        },
        {
            case: "a press after the use's",
            changes: [press(10.01)],
            isFresh: true,
        },
        {
            case: "a tap after the use's",
            changes: [press(10.01), letGo(10.02)],
            isFresh: true,
        },
        {
            case: "a let-go after the use's alone",
            changes: [letGo(10.01)],
            isFresh: false,
        },
        {
            case: "a tap before the use's",
            changes: [press(9.98), letGo(9.99)],
            isFresh: false,
        },
    ])("reads $case as fresh: $isFresh", ({ changes, isFresh }) => {
        expect(isPressedAfter(changes, 10)).toBe(isFresh);
    });
});
