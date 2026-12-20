// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
    CommandStatus,
    dealDamage,
    HealthTrait,
    ItemInHandTrait,
    readControlled,
    readLocalCharacter,
    sendCommand,
    UpperBodyClipTrait,
    type Entity,
} from "@spawnite/engine/core";
import {
    addItem,
    countItem,
    inventory,
    InventoryTrait,
    readHotbarLayout,
    removeItem,
} from "@spawnite/engine/inventory";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { healClips, HealItem } from "../../src/deep/heals";
import { game } from "../../src/game";
import { toolTiers, ToolItem } from "../../src/gathering/kinds";
import { Tool } from "../../src/gathering/tool";
import { hammerItem } from "../../src/home/materials";
import { QuickItem, readQuickShownOf } from "../../src/quickUse/quickHand";
import { quickUse } from "../../src/quickUse/quickUse.plugin";
import { WeaponId } from "../../src/weapons/arms";
import { HeldProp, readHeldProp } from "../../src/woodsman/heldProps";
import { ToolCarryAction, ToolCarryTrait } from "../../src/woodsman/toolCarry";
import { readToolFinish, ToolFinish } from "../../src/woodsman/toolFinish";
import { sendUse } from "../quickUse/use";

//  What Ada holds, as her page and Bea's both read it: Ada selects or
//  uses each item, and each page chooses her keeper's prop from what it
//  receives, as `KeeperHeldProps` chooses it, and her tool's tier, as
//  `WoodsmanTool` dresses it. No body is drawn, so the upper body's clip
//  is the room's record of it. A real room and two players' pages. The
//  night's flares are mocked at hand, since a room's night is fought only
//  after its bell: test/quickUse/flare.test.ts holds the flare's rules.
//  test/woodsman/KeeperHeldProps.test.tsx draws each answer.

vi.mock("../../src/quickUse/flare", () => ({
    countFlares: () => 2,
    findFlareNight: () => null,
}));

let room: TestRoom;
let ada: TestPage;
let bea: TestPage;
let keeper: Entity;

beforeAll(async () => {
    room = await startTestRoom({ game });
    ada = await room.joinPage({ name: "Ada" });
    bea = await room.joinPage({ name: "Bea" });
    const [own] = readControlled(room.world, ada.player);
    if (!own) throw new Error("Ada has no keeper.");
    keeper = own;
    await room.runAuthoritativeSystem((step) => {
        for (const item of [HealItem.Bandage, HealItem.Tonic])
            addItem(step, keeper, { item, count: 1 });
    });
    //  The hammer every keeper is given within a second of joining.
    await room.play(1.5);
}, 240_000);

afterAll(async () => {
    await room.close();
});

/** Ada's keeper on `page`, her own or Bea's copy of it. */
function readKeeper(page: TestPage): Entity {
    const found =
        page === ada
            ? readLocalCharacter(ada.world)
            : bea.findPageEntity(keeper);
    if (!found) throw new Error("The page holds no copy of Ada's keeper.");
    return found;
}

/** The prop `page` draws in Ada's hand. */
function readPagesProp(page: TestPage): HeldProp | null {
    const drawn = readKeeper(page);
    return readHeldProp({
        rightItem: drawn.get(ItemInHandTrait)?.right ?? null,
        upperClip: drawn.get(UpperBodyClipTrait)?.name || null,
        quickShown: readQuickShownOf(drawn),
        isGunShown: false,
        isToolInHand: false,
    });
}

/** Plays until both pages draw `prop` in Ada's hand. */
async function untilBothShow(prop: HeldProp | null) {
    await room.playUntil(
        () => readPagesProp(ada) === prop && readPagesProp(bea) === prop,
        { maxSeconds: 6 },
    );
    expect([readPagesProp(ada), readPagesProp(bea)]).toEqual([prop, prop]);
}

/** Gives Ada `item` in place of every other tier of its tool, as the
 *  playtest's Give does, so it takes the tool's hotbar slot. */
async function giveTier(item: string, tool: Tool) {
    await room.runAuthoritativeSystem((step) => {
        for (const tier of toolTiers)
            if (tier.tool === tool && tier.item !== item) {
                const count = countItem(keeper, tier.item);
                if (count > 0)
                    removeItem(step, keeper, { item: tier.item, count });
            }
        if (countItem(keeper, item) === 0)
            addItem(step, keeper, { item, count: 1 });
    });
    await room.play(0.3);
}

/** Selects the hotbar position whose bag slot holds `item` on Ada's page,
 *  or puts the item in hand away for null. */
async function select(item: string | null) {
    const stacks = keeper.get(InventoryTrait)?.stacks ?? [];
    const hotbarSlot =
        item === null
            ? -1
            : (readHotbarLayout(room.world)?.slots ?? []).findIndex(
                  (slot) => stacks[slot]?.item === item,
              );
    if (item !== null && hotbarSlot < 0)
        throw new Error(`No hotbar slot holds ${item}.`);
    const own = readKeeper(ada);
    const sent = sendCommand(
        ada.world,
        inventory.commands.select,
        { hotbarSlot },
        { entity: own },
    );
    expect((await room.playUntil(sent)).status).toBe(CommandStatus.Accepted);
}

describe("what Ada holds, on her page and on Bea's", () => {
    it("holds the hammer while it is selected, and nothing once it is put away", async () => {
        await select(hammerItem);
        await untilBothShow(HeldProp.Hammer);
        await select(null);
        await untilBothShow(null);
    });

    it.each([
        [HealItem.Bandage, HeldProp.Bandage],
        [HealItem.Tonic, HeldProp.Tonic],
    ])(
        "holds the %s's item through its use",
        async (item, prop) => {
            //  Past the last heal's use and the cooldown it left.
            await room.play(7.5);
            await room.runAuthoritativeSystem((step) =>
                dealDamage(step, keeper, { amount: 60 }),
            );
            const started = sendUse(ada.world, readKeeper(ada), item);
            const answer = await room.playUntil(started);
            expect(answer.status, JSON.stringify(answer)).toBe(
                CommandStatus.Accepted,
            );
            await untilBothShow(prop);
        },
        60_000,
    );

    it("gives the tonic the hand from the drawn revolver from its clip's first frame", async () => {
        await room.play(7.5);
        await select(WeaponId.Revolver);
        await room.play(1);
        await room.runAuthoritativeSystem((step) => {
            addItem(step, keeper, { item: HealItem.Tonic, count: 1 });
            //  Down to 40, hurt but standing, whatever the heals before
            //  left her keeper.
            const current = keeper.get(HealthTrait)?.current ?? 100;
            dealDamage(step, keeper, { amount: Math.max(0, current - 40) });
        });
        const started = sendUse(ada.world, readKeeper(ada), HealItem.Tonic);
        const answer = await room.playUntil(started);
        expect(answer.status, JSON.stringify(answer)).toBe(
            CommandStatus.Accepted,
        );
        //  The frame each page first draws the drink, its hand names no
        //  gun, so the page's gun gives the hand up to the bottle at once.
        const drink = healClips[HealItem.Tonic].name;
        const reads = (page: TestPage) => {
            const drawn = readKeeper(page);
            return {
                clip: drawn.get(UpperBodyClipTrait)?.name,
                right: drawn.get(ItemInHandTrait)?.right ?? null,
            };
        };
        for (const page of [ada, bea]) {
            await room.playUntil(() => reads(page).clip === drink, {
                maxSeconds: 6,
            });
            expect(reads(page)).toEqual({ clip: drink, right: null });
        }
    }, 60_000);

    it("holds the flare from its take, lit for its throw", async () => {
        await room.play(5);
        const options = { entity: readKeeper(ada) };
        const taken = sendCommand(
            ada.world,
            quickUse.commands.take,
            { item: QuickItem.Flare },
            options,
        );
        expect((await room.playUntil(taken)).status).toBe(
            CommandStatus.Accepted,
        );
        await untilBothShow(HeldProp.Flare);
        const used = sendCommand(
            ada.world,
            quickUse.commands.use,
            { item: QuickItem.Flare },
            options,
        );
        expect((await room.playUntil(used)).status).toBe(
            CommandStatus.Accepted,
        );
        await untilBothShow(HeldProp.LitFlare);
        //  Thrown, it leaves the hand.
        await untilBothShow(null);
    }, 60_000);

    it.each<[string, Tool, ToolFinish]>([
        [Tool.Axe, Tool.Axe, ToolFinish.Starter],
        [ToolItem.BlackwoodAxe, Tool.Axe, ToolFinish.Blackwood],
        [ToolItem.HeartwoodAxe, Tool.Axe, ToolFinish.Heartwood],
        [Tool.Pick, Tool.Pick, ToolFinish.Starter],
        [ToolItem.BlackwoodPick, Tool.Pick, ToolFinish.Blackwood],
        [ToolItem.HeartwoodPick, Tool.Pick, ToolFinish.Heartwood],
    ])(
        "carries the %s as its tier on both pages",
        async (item, tool, finish) => {
            await giveTier(item, tool);
            await select(item);
            const reads = (page: TestPage) => {
                const drawn = readKeeper(page);
                const carry = drawn.get(ToolCarryTrait);
                return {
                    tool:
                        carry?.action === ToolCarryAction.Carry
                            ? carry.tool
                            : null,
                    finish: readToolFinish(drawn.get(ItemInHandTrait)?.right),
                };
            };
            const wanted = { tool, finish };
            await room.playUntil(
                () =>
                    JSON.stringify([reads(ada), reads(bea)]) ===
                    JSON.stringify([wanted, wanted]),
                { maxSeconds: 6 },
            );
            expect([reads(ada), reads(bea)]).toEqual([wanted, wanted]);
        },
        60_000,
    );
});
