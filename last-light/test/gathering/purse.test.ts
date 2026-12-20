// @vitest-environment node
import { afterEach, describe, expect } from "vitest";
import {
    addOrSetTrait,
    box,
    createGameWorld,
    createSaveSession,
    dealDamage,
    definePrefab,
    readPlayerId,
    readTickRate,
    readUnixSeconds,
    requireAuthority,
    sendCommand,
    CommandStatus,
    spawn,
    removeTrait,
    teleport,
    type AuthoritativeStep,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    addItem,
    countItem,
    InventoryTrait,
    removeItem,
} from "@spawnite/engine/inventory";
import { SaveRecordPart } from "@spawnite/schema";
import {
    addPlayer,
    it,
    readHeldEvents,
    removePlayer,
    runAuthoritativeSystemForTest,
    spawnBareCharacter,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { BankRefusal, EmbersBankedEvent } from "../../src/gathering/banking";
import { gathering } from "../../src/gathering/gathering.plugin";
import {
    addMaterials,
    EmberSource,
    isAffordable,
    readEmbers,
    readMaterials,
    takeMaterials,
} from "../../src/gathering/materials";
import { addToPurse, PurseTrait, readPurse } from "../../src/gathering/purse";
import { Material } from "../../src/gathering/resources";
import { roadPosts } from "../../src/landmarks/sites";
import { pinePosition, plazaRadius } from "../../src/lantern/claims";
import { readLanternLight } from "../../src/lantern/lantern";
import { combatMarkSeconds, CombatMarkTrait } from "../../src/pvp/mark";
import { spawnTestLantern } from "../group/fixtures";

//  The purse: carried embers bank into it by the player's own drag or
//  press in a light, every price takes carried embers first and then it,
//  and nothing but a price takes from it.

const worlds: ReturnType<typeof createGameWorld>[] = [];
afterEach(() => {
    for (const world of worlds.splice(0)) world.destroy();
});

/** Where the homes of these cases stand: inside the line, clear of the
 *  Pine's plaza. */
const home = { x: 200, z: 0 } as const;

/** The ground under every place a case stands. */
const ground = definePrefab("purseTestGround", {
    collider: { shape: box({ size: [2000, 1, 2000] }) },
});

/** The game's world with Ada standing at `x`, `z`, `haul` embers in her
 *  bag. */
function stand(
    createTestWorld: CreateTestWorld,
    { x, z }: { x: number; z: number },
    haul = 14,
) {
    const made = createTestWorld({ plugins: game.plugins });
    const writer = requireAuthority(made.world);
    spawn(writer, ground, { position: [0, -0.5, 0] });
    const character = spawnBareCharacter(made.world, {
        position: { x, y: 0, z },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const player = addPlayer(made.world, {
        name: "Ada",
        controlled: character,
    });
    if (haul > 0)
        addItem(writer, character, { item: Material.Ember, count: haul });
    return { ...made, writer, character, player };
}

type Stood = ReturnType<typeof stand>;

/** Steps `made` by `seconds`, whole ticks. */
function stepSeconds(
    made: Pick<ReturnType<CreateTestWorld>, "world" | "step">,
    seconds: number,
) {
    made.step(Math.ceil(seconds * readTickRate(made.world)));
}

/** Runs `run` as a system of `made`'s world and answers what it answers. */
function runIn<Answer>(
    made: Stood,
    run: (step: AuthoritativeStep) => Answer,
): Answer {
    let answer: { value: Answer } | null = null;
    runAuthoritativeSystemForTest(made, (step) => {
        answer ??= { value: run(step) };
    });
    if (!answer) throw new Error("The system never ran.");
    return (answer as { value: Answer }).value;
}

/** Puts the character at `x`, `z`, as a walk there ends. */
function walkTo(made: Stood, x: number, z: number) {
    teleport(made.writer, made.character, { position: { x, y: 0, z } });
}

/** A lit home of `player`'s own group at `home`. */
const plantHome = (made: Stood, player: PlayerEntity = made.player) =>
    spawnTestLantern(made.world, {
        position: [home.x, 0, home.z],
        leader: readPlayerId(player),
    });

/** Sends a bank of the stack in `slot`, or of every carried ember with
 *  none, as a drag onto the bank or Bank all asks. */
const bank = (made: Stood, slot?: number) =>
    sendCommand(made.world, gathering.commands.bank, { slot: slot ?? -1 });

/** The bag slots of `made`'s character that hold embers. */
const readEmberSlots = (made: Stood) =>
    (made.character.get(InventoryTrait)?.stacks ?? []).flatMap((stack, slot) =>
        stack?.item === Material.Ember ? [slot] : [],
    );

/** Every ember `made`'s player has, carried and banked: what no step may
 *  change but a price or a pay. */
const readAll = (made: Stood) =>
    countItem(made.character, Material.Ember) + readPurse(made.player);

describe("the bank", () => {
    it("banks nothing by itself, however long the player stands in the light", ({
        createTestWorld,
    }) => {
        const made = stand(createTestWorld, { x: home.x + 1, z: home.z });
        plantHome(made);
        stepSeconds(made, 5);
        expect(readPurse(made.player)).toBe(0);
        expect(countItem(made.character, Material.Ember)).toBe(14);
    });

    it("banks every carried ember on a press in the player's lit home, and tells the player once that it is the first", async ({
        createTestWorld,
    }) => {
        const made = stand(createTestWorld, { x: home.x + 1, z: home.z });
        plantHome(made);
        const asked = bank(made);
        made.step();
        expect(await asked).toMatchObject({ status: CommandStatus.Accepted });
        expect(readPurse(made.player)).toBe(14);
        expect(countItem(made.character, Material.Ember)).toBe(0);
        expect(readHeldEvents(made.world, EmbersBankedEvent)).toEqual([
            { count: 14, isFirst: true },
        ]);
        addItem(made.writer, made.character, {
            item: Material.Ember,
            count: 2,
        });
        const again = bank(made);
        made.step();
        await again;
        expect(readHeldEvents(made.world, EmbersBankedEvent)).toEqual([
            { count: 2, isFirst: false },
        ]);
        expect(readPurse(made.player)).toBe(16);
    });

    it("banks the dragged stack alone, so a split stack banks in two parts", async ({
        createTestWorld,
    }) => {
        const made = stand(createTestWorld, { x: home.x + 1, z: home.z }, 0);
        plantHome(made);
        addItem(made.writer, made.character, {
            item: Material.Ember,
            count: 100,
        });
        addItem(made.writer, made.character, {
            item: Material.Ember,
            count: 30,
        });
        const [first, second] = readEmberSlots(made);
        const one = bank(made, second);
        made.step();
        expect(await one).toMatchObject({ status: CommandStatus.Accepted });
        expect(readPurse(made.player)).toBe(30);
        expect(countItem(made.character, Material.Ember)).toBe(100);
        const two = bank(made, first);
        made.step();
        expect(await two).toMatchObject({ status: CommandStatus.Accepted });
        expect(readPurse(made.player)).toBe(130);
        expect(countItem(made.character, Material.Ember)).toBe(0);
    });

    it("banks each of two drags in one tick once, and refuses a slot that holds no embers", async ({
        createTestWorld,
    }) => {
        const made = stand(createTestWorld, { x: home.x + 1, z: home.z });
        plantHome(made);
        const [slot] = readEmberSlots(made);
        const one = bank(made, slot);
        const two = bank(made, slot);
        const all = bank(made);
        made.step();
        expect(
            (await Promise.all([one, two, all])).map((r) => r.status),
        ).toEqual([
            CommandStatus.Accepted,
            CommandStatus.Refused,
            CommandStatus.Refused,
        ]);
        expect(await two).toMatchObject({ reason: BankRefusal.NoEmbers });
        expect(readPurse(made.player)).toBe(14);
        expect(readAll(made)).toBe(14);
    });

    it("refuses a bank in the dark, in a dark home and in another group's light", async ({
        createTestWorld,
    }) => {
        const made = stand(createTestWorld, { x: home.x + 60, z: home.z });
        const dark = spawnTestLantern(made.world, {
            position: [home.x, 0, home.z],
            leader: readPlayerId(made.player),
            emptyAtSeconds: readUnixSeconds(made.world) - 60,
        });
        spawnTestLantern(made.world, {
            position: [home.x + 120, 0, home.z],
            leader: "bo",
        });
        for (const x of [home.x + 60, home.x + 1, home.x + 121]) {
            walkTo(made, x, home.z);
            const asked = bank(made, readEmberSlots(made)[0]);
            made.step();
            expect(await asked).toMatchObject({
                reason: BankRefusal.NotHere,
            });
        }
        expect(readLanternLight(made.world, dark)?.isLit).toBe(false);
        expect(readPurse(made.player)).toBe(0);
        expect(countItem(made.character, Material.Ember)).toBe(14);
    });

    it("banks on the Pine's plaza and in a road post's light, never in the zone's", async ({
        createTestWorld,
    }) => {
        const made = stand(createTestWorld, {
            x: pinePosition.x + plazaRadius - 1,
            z: pinePosition.z,
        });
        const atPine = bank(made);
        made.step();
        expect(await atPine).toMatchObject({ status: CommandStatus.Accepted });
        expect(readPurse(made.player)).toBe(14);
        for (const { id, isBanking } of [
            { id: "post-south-east", isBanking: true },
            { id: "post-south-west", isBanking: false },
        ]) {
            const post = roadPosts.find((each) => each.id === id);
            if (!post) throw new Error(`No ${id}.`);
            addItem(made.writer, made.character, {
                item: Material.Ember,
                count: 3,
            });
            const before = readPurse(made.player);
            walkTo(made, post.middle.x + post.lightRadius - 1, post.middle.z);
            const asked = bank(made);
            made.step();
            await asked;
            expect(readPurse(made.player)).toBe(before + (isBanking ? 3 : 0));
            if (!isBanking) {
                expect(countItem(made.character, Material.Ember)).toBe(3);
                removeItem(made.writer, made.character, {
                    item: Material.Ember,
                    count: 3,
                });
            }
        }
    });

    it("refuses a marked player, and banks once the mark ends", async ({
        createTestWorld,
    }) => {
        const made = stand(createTestWorld, { x: home.x + 1, z: home.z });
        plantHome(made);
        addOrSetTrait(made.writer, made.player, CombatMarkTrait, {
            untilSeconds: readUnixSeconds(made.world) + combatMarkSeconds,
        });
        const marked = bank(made);
        made.step();
        expect(await marked).toMatchObject({ reason: BankRefusal.Marked });
        expect(readPurse(made.player)).toBe(0);
        removeTrait(made.writer, made.player, CombatMarkTrait);
        const free = bank(made);
        made.step();
        expect(await free).toMatchObject({ status: CommandStatus.Accepted });
        expect(readPurse(made.player)).toBe(14);
    });

    it("drops the carried embers on a knockout before they bank, and keeps the banked", async ({
        createTestWorld,
    }) => {
        const made = stand(createTestWorld, { x: home.x + 1, z: home.z }, 0);
        plantHome(made);
        addToPurse(made.writer, made.player, 30);
        //  A pickup on the way home, then the knockout at the door.
        addItem(made.writer, made.character, {
            item: Material.Ember,
            count: 12,
        });
        made.step();
        dealDamage(made.writer, made.character, { amount: 1000 });
        stepSeconds(made, 1);
        const late = bank(made);
        stepSeconds(made, 0.1);
        await late;
        expect(readPurse(made.player)).toBe(30);
        expect(countItem(made.character, Material.Ember)).toBe(0);
    });

    it("moves nothing for a player who left with a bank on its way", ({
        createTestWorld,
    }) => {
        const made = stand(createTestWorld, { x: home.x + 1, z: home.z });
        plantHome(made);
        void bank(made);
        removePlayer(made.world, made.player);
        made.step();
        expect(readHeldEvents(made.world, EmbersBankedEvent)).toEqual([]);
        expect(readPurse(made.player)).toBe(0);
    });
});

describe("a price", () => {
    it("takes carried embers first, then banked, and the rest from the bag", ({
        createTestWorld,
    }) => {
        //  Out in the dark, where nothing banks.
        const made = stand(createTestWorld, { x: home.x, z: home.z }, 4);
        const { world, player, character } = made;
        addItem(made.writer, character, { item: Material.Wood, count: 5 });
        made.step();
        const price = { [Material.Ember]: 6, [Material.Wood]: 2 };
        expect(readMaterials(world, player)).toMatchObject({
            ember: 4,
            [Material.Wood]: 5,
        });
        expect(isAffordable(world, player, price)).toBe(false);
        expect(runIn(made, (step) => takeMaterials(step, player, price))).toBe(
            false,
        );
        expect(countItem(character, Material.Ember)).toBe(4);
        addToPurse(made.writer, player, 10);
        expect(readEmbers(world, player)).toEqual({ carried: 4, banked: 10 });
        expect(
            runIn(made, (step) => takeMaterials(step, player, price)),
        ).toEqual({ carried: 4, banked: 2 });
        expect(readEmbers(world, player)).toEqual({ carried: 0, banked: 8 });
        expect(countItem(character, Material.Wood)).toBe(3);
        //  A pay's embers go into the purse, a full bag or not.
        runIn(made, (step) =>
            addMaterials(step, player, { [Material.Ember]: 100 }),
        );
        expect(readPurse(player)).toBe(108);
    });

    it("takes a drag's embers from the source it names alone", ({
        createTestWorld,
    }) => {
        const made = stand(createTestWorld, { x: home.x, z: home.z }, 5);
        const { world, player } = made;
        addToPurse(made.writer, player, 7);
        made.step();
        const take = (count: number, from: EmberSource) =>
            runIn(made, (step) =>
                takeMaterials(step, player, { [Material.Ember]: count }, from),
            );
        expect(take(6, EmberSource.Carried)).toBe(false);
        expect(take(8, EmberSource.Banked)).toBe(false);
        expect(readEmbers(world, player)).toEqual({ carried: 5, banked: 7 });
        expect(take(3, EmberSource.Banked)).toEqual({ carried: 0, banked: 3 });
        expect(readEmbers(world, player)).toEqual({ carried: 5, banked: 4 });
        expect(take(5, EmberSource.Carried)).toEqual({ carried: 5, banked: 0 });
        expect(readEmbers(world, player)).toEqual({ carried: 0, banked: 4 });
    });
});

describe("the purse", () => {
    it("is kept by a knockout, which drops the haul", ({ createTestWorld }) => {
        const made = stand(createTestWorld, { x: home.x, z: home.z });
        addToPurse(made.writer, made.player, 30);
        made.step();
        dealDamage(made.writer, made.character, { amount: 1000 });
        stepSeconds(made, 1);
        expect(readPurse(made.player)).toBe(30);
        expect(countItem(made.character, Material.Ember)).toBe(0);
    });

    it("is in the player's record in the world and comes back", () => {
        const open = (record: unknown) => {
            const world = createGameWorld(game);
            worlds.push(world);
            const player = addPlayer(world, { name: "Ada" });
            const session = createSaveSession(world, {
                account: () => ({ id: "ada" }),
                record: SaveRecordPart.PlayerWorld,
            });
            session.load(record);
            session.attachPlayer(player, requireAuthority(world));
            return { world, player, session };
        };
        const first = open(null);
        expect(first.player.get(PurseTrait)).toBeUndefined();
        addToPurse(requireAuthority(first.world), first.player, 27);
        const read = first.session.read();
        if (!read?.ok) throw new Error("The save did not read.");
        const record = JSON.parse(JSON.stringify(read.record)) as object;
        const next = open(record);
        expect(next.player.get(PurseTrait)).toEqual({
            embers: 27,
            banked: 0,
        });
    });
});
