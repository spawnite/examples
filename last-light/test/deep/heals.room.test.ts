// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    dealDamage,
    FiredShotsTrait,
    hasTrait,
    HealthTrait,
    holdInput,
    ItemInHandTrait,
    readControlled,
    readGameSeconds,
    readLocalCharacter,
    readTrait,
    requireAuthority,
    sendCommand,
    ShotJudgedEvent,
    TransformTrait,
    UpperBodyClipTrait,
    type Entity,
} from "@spawnite/engine/core";
import { addItem, countItem, inventory } from "@spawnite/engine/inventory";
import { sprinting } from "@spawnite/engine/sprinting";
import { readHeldEvents, readWritableWorld } from "@spawnite/engine/testing";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { sendUse } from "../quickUse/use";
import {
    healClips,
    healRows,
    HealItem,
    HealUseTrait,
    readHealInUse,
} from "../../src/deep/heals";
import { game } from "../../src/game";
import { WeaponId } from "../../src/weapons/arms";
import { useGunPage } from "../../src/weapons/gunStore";
import { followItemInHand, isDrawnOnPage } from "../../src/weapons/pageGuns";
import { MagazineTrait } from "../../src/weapons/rules";
import { GunPoseTrait } from "../../src/weapons/gunPoses";
import { Tool } from "../../src/gathering/tool";
import {
    isToolCarried,
    readToolCarry,
    ToolCarryAction,
} from "../../src/woodsman/toolCarry";
import { placeOnHotbar } from "../weapons/inHand";

//  A bandage over a real room: Ada's page puts her revolver away on the
//  press and predicts no shot while she bandages, the room refuses the
//  shot a modified page sends meanwhile, a bite mid-use ends nothing, Bo's
//  page draws the wrap from the clip alone, and the revolver comes back
//  out at the finish, where the same shot is taken. test/deep/healing.test.ts
//  holds each rule on one world.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** A room and two pages: about 10 s on a quiet machine, so a busy one
 *  needs room past vitest's default. */
const roomTestMilliseconds = 180_000;

const loaded = (keeper: Entity) =>
    keeper.get(MagazineTrait)?.loaded[WeaponId.Revolver];

it(
    "puts Ada's revolver away on her page and the room's for a bandage, refuses a shot meanwhile, rides out a bite, and draws it again at the finish",
    { timeout: roomTestMilliseconds },
    async () => {
        room = await startTestRoom({ game, scene: () => null, tickRate: 20 });
        const opened = room;
        const [ada, bo] = await opened.joinPages([
            { name: "Ada", link: { latencyMilliseconds: 100 } },
            { name: "Bo" },
        ]);
        //  The revolver shots Bo's page heard the room take.
        const heard = { count: 0 };
        bo.onStep(() => {
            heard.count += readHeldEvents(bo.world, ShotJudgedEvent).filter(
                ({ weapon }) => weapon === WeaponId.Revolver,
            ).length;
        });
        const [keeper] = readControlled(opened.world, ada.player);
        if (!keeper) throw new Error("Ada has no keeper.");
        await opened.playUntil(() => readLocalCharacter(ada.world) !== null, {
            maxSeconds: 5,
        });
        const own = readLocalCharacter(ada.world);
        if (!own) throw new Error("Ada's page has no own keeper.");
        useGunPage.setState({ drawn: null });
        ada.onStep(() => followItemInHand(ada.world, own));
        const authority = requireAuthority(readWritableWorld(opened.world));
        addItem(authority, keeper, { item: HealItem.Bandage, count: 2 });
        dealDamage(authority, keeper, { amount: 60 });
        await opened.playUntil(
            () =>
                isDrawnOnPage(ada.world, own, WeaponId.Revolver) &&
                countItem(own, HealItem.Bandage) === 2,
            { maxSeconds: 5 },
        );
        expect(loaded(keeper)).toBe(6);

        //  Each tick of Ada's page during the use: whether her revolver
        //  read drawn there, which her trigger reads before it shoots.
        const drawnDuringUse = { count: 0 };
        const stop = ada.onStep(() => {
            if (
                readHealInUse(own) &&
                isDrawnOnPage(ada.world, own, WeaponId.Revolver)
            )
                drawnDuringUse.count++;
        });
        const answer = sendUse(ada.world, own, HealItem.Bandage);
        //  Her page answers the key on its next tick, before the room's
        //  word comes back over her 100 ms link.
        await opened.playUntil(() => readHealInUse(own) !== null, {
            maxSeconds: 1,
        });
        expect(keeper.get(ItemInHandTrait)?.right).toBe(WeaponId.Revolver);
        expect((await opened.playUntil(answer)).status).toBe("accepted");
        expect(own.get(ItemInHandTrait)?.right ?? null).toBeNull();
        expect(keeper.get(ItemInHandTrait)?.right ?? null).toBeNull();

        //  A modified page's shot, sent while the hand is empty.
        const shoot = () => {
            const feet = own.get(TransformTrait)?.position;
            if (!feet) throw new Error("Ada's keeper stands nowhere.");
            return ada.sendShot({
                weapon: WeaponId.Revolver,
                origin: [feet.x, feet.y + 1.5, feet.z],
                direction: [0, 0, -1],
            });
        };
        const refusedShot = shoot();
        await opened.play(0.5);
        expect(loaded(keeper)).toBe(6);
        expect(loaded(own)).toBe(6);
        expect(heard.count).toBe(0);
        //  The room judged it and refused it under the held weapon's rule,
        //  rather than never meeting it.
        expect(
            readTrait(keeper, FiredShotsTrait)?.recent.find(
                (shot) => shot.id === refusedShot,
            ),
        ).toMatchObject({
            weapon: WeaponId.Revolver,
            refusal: { rule: "held" },
        });

        //  A bite mid-use, and Bo's page draws the wrap on Ada's keeper
        //  from the clip alone: the use's record stays on her page.
        dealDamage(authority, keeper, { amount: 10 });
        await opened.play(0.3);
        expect(readHealInUse(keeper)).toBe(HealItem.Bandage);
        const seen = bo.findPageEntity(keeper);
        expect(seen?.get(UpperBodyClipTrait)?.name).toBe(
            healClips[HealItem.Bandage].name,
        );
        expect(seen && hasTrait(seen, HealUseTrait)).toBe(false);

        await opened.playUntil(() => readHealInUse(keeper) === null, {
            maxSeconds: 4,
        });
        expect(countItem(keeper, HealItem.Bandage)).toBe(1);
        expect(keeper.get(HealthTrait)?.current).toBeGreaterThanOrEqual(40);
        await opened.playUntil(
            () => isDrawnOnPage(ada.world, own, WeaponId.Revolver),
            { maxSeconds: 3 },
        );
        expect(keeper.get(ItemInHandTrait)?.right).toBe(WeaponId.Revolver);
        expect(drawnDuringUse.count).toBe(0);
        stop();
        //  The same shot, the revolver drawn again: the room takes it.
        shoot();
        await opened.playUntil(() => loaded(keeper) === 5, { maxSeconds: 2 });
        await opened.play(0.3);
        expect(heard.count).toBe(1);
    },
);

/** The upper body's clip on the room and on Ada's page, as name#plays,
 *  through the first eight room ticks of a bandage she starts holding what
 *  `hold` takes in hand: a gun drawn from the weapons group's first slot,
 *  or the start kit's hatchet, on 3. */
async function readWrapTicks(hold: WeaponId | "hatchet", isSettled = true) {
    room = await startTestRoom({ game, scene: () => null, tickRate: 20 });
    const opened = room;
    const [ada] = await opened.joinPages([{ name: "Ada" }]);
    const [keeper] = readControlled(opened.world, ada.player);
    if (!keeper) throw new Error("Ada has no keeper.");
    await opened.playUntil(() => readLocalCharacter(ada.world) !== null, {
        maxSeconds: 5,
    });
    const own = readLocalCharacter(ada.world);
    if (!own) throw new Error("Ada's page has no own keeper.");
    useGunPage.setState({ drawn: null });
    ada.onStep(() => followItemInHand(ada.world, own));
    const authority = requireAuthority(readWritableWorld(opened.world));
    addItem(authority, keeper, { item: HealItem.Bandage, count: 1 });
    dealDamage(authority, keeper, { amount: 60 });
    if (hold !== "hatchet") {
        if (countItem(keeper, hold) < 1)
            addItem(authority, keeper, { item: hold, count: 1 });
        const drawn = sendCommand(
            ada.world,
            inventory.commands.select,
            {
                hotbarSlot: placeOnHotbar(
                    readWritableWorld(opened.world),
                    keeper,
                    hold,
                ),
            },
            { entity: own },
        );
        if (isSettled)
            expect((await opened.playUntil(drawn)).status).toBe("accepted");
        //  Unsettled: the room's pose draws the gun, its draw not yet done,
        //  read from the select's send on.
        if (!isSettled)
            await opened.playUntil(
                () => {
                    const pose = keeper.get(GunPoseTrait);
                    return (
                        pose?.gun === hold &&
                        readGameSeconds(opened.world) < pose.drawnAtSeconds
                    );
                },
                { maxSeconds: 2 },
            );
        if (isSettled)
            await opened.playUntil(
                () =>
                    isDrawnOnPage(ada.world, own, hold) &&
                    keeper.get(ItemInHandTrait)?.right === hold,
                { maxSeconds: 5 },
            );
    } else {
        const equipped = sendCommand(
            ada.world,
            inventory.commands.select,
            { hotbarSlot: 2 },
            { entity: own },
        );
        expect((await opened.playUntil(equipped)).status).toBe("accepted");
        //  Unsettled: the hatchet's equip under way, not yet in hand.
        if (!isSettled)
            await opened.playUntil(
                () =>
                    readToolCarry(keeper).action === ToolCarryAction.Equip &&
                    !isToolCarried(keeper, Tool.Axe),
                { maxSeconds: 2 },
            );
        if (isSettled)
            await opened.playUntil(
                () =>
                    isToolCarried(keeper, Tool.Axe) &&
                    isToolCarried(own, Tool.Axe),
                { maxSeconds: 5 },
            );
    }
    //  Settled, a second on; unsettled, straight on, the draw or the
    //  equip under way.
    if (isSettled) await opened.play(1);
    //  Whether the heal runs there, the clip's name and play, and the
    //  seconds of the use that side has run.
    const read = (entity: Entity): WrapSample => {
        const clip = entity.get(UpperBodyClipTrait);
        const use = readTrait(entity, HealUseTrait);
        return {
            line: `${readHealInUse(entity) ? "using" : "-"} ${clip?.name ?? ""}#${clip?.plays ?? 0}`,
            elapsed: use?.item
                ? healRows[use.item].useSeconds - use.secondsLeft
                : 0,
        };
    };
    const answer = sendUse(ada.world, own, HealItem.Bandage);
    const onRoom: WrapSample[] = [];
    const onPage: WrapSample[] = [];
    const sample = async () => {
        await opened.play(1 / 20);
        onRoom.push(read(keeper));
        onPage.push(read(own));
    };
    //  Up to 2 s for each side's first tick of the use, a press sent
    //  behind a select waiting on it.
    for (
        let tick = 0;
        tick < 40 && (findUseStart(onRoom) < 0 || findUseStart(onPage) < 0);
        tick++
    )
        await sample();
    expect(readHealInUse(keeper)).toBe(HealItem.Bandage);
    expect(findUseStart(onPage)).toBeGreaterThanOrEqual(0);
    //  Then every tick until each side's own use has run past the first
    //  wrap, up to 2 s more.
    for (
        let tick = 0;
        tick < 40 && !(isPastWrap(onRoom) && isPastWrap(onPage));
        tick++
    )
        await sample();
    expect((await opened.playUntil(answer)).status).toBe("accepted");
    return { onRoom, onPage, isSettled };
}

/** One side's read on one room tick of the wrap test. */
interface WrapSample {
    line: string;
    elapsed: number;
}

/** The bandage's wrap, whose length is one play of the loop. */
const wrapClip = healClips[HealItem.Bandage];

/** The first of `samples` taken while the heal runs, or -1. */
function findUseStart(samples: readonly WrapSample[]) {
    return samples.findIndex(({ line }) => line.startsWith("using "));
}

/** Whether `samples` reach a tick of the use past its first wrap. */
function isPastWrap(samples: readonly WrapSample[]) {
    const first = findUseStart(samples);
    return (
        first >= 0 &&
        samples.slice(first).some(({ elapsed }) => elapsed >= wrapClip.seconds)
    );
}

/** One room tick of the wrap test's room, at 20 a second. */
const wrapTick = 1 / 20;

/** Asserts the wrap is one play on each side from its first tick of the
 *  use to the wrap's end, by that side's own seconds of the use, the same
 *  play on the room and the page: no clip takes the slot and none starts
 *  it again. Each side is read on every tick from the use's opening, no
 *  stretch skipped, to the wrap's last tick. The page's use runs ahead of
 *  the room's by its prediction, so its first wrap ends sooner. Its first
 *  tick of the use is its opening tick, or within 6 ticks of it where the
 *  press went while the draw's or the equip's select was unanswered,
 *  which holds the press on the page until the select's answer. */
function expectOneWrap({
    onRoom,
    onPage,
    isSettled,
}: {
    onRoom: WrapSample[];
    onPage: WrapSample[];
    isSettled: boolean;
}) {
    const firstWrap = (samples: WrapSample[], openingTicks: number) => {
        const first = findUseStart(samples);
        expect(first).toBeGreaterThanOrEqual(0);
        const rest = samples.slice(first);
        const end = rest.findIndex(
            ({ elapsed }) => elapsed >= wrapClip.seconds,
        );
        expect(end).toBeGreaterThan(0);
        const wrap = rest.slice(0, end);
        expect(wrap[0].elapsed).toBeLessThanOrEqual(
            openingTicks * wrapTick + 1e-6,
        );
        for (let at = 1; at < wrap.length; at++) {
            const step = wrap[at].elapsed - wrap[at - 1].elapsed;
            expect(step).toBeGreaterThanOrEqual(0);
            expect(step).toBeLessThanOrEqual(2 * wrapTick + 1e-6);
        }
        expect(wrap.at(-1)!.elapsed).toBeGreaterThanOrEqual(
            wrapClip.seconds - 2 * wrapTick,
        );
        return wrap.map(({ line }) => line);
    };
    const room = firstWrap(onRoom, 1);
    const page = firstWrap(onPage, isSettled ? 1 : 6);
    expect(room[0].startsWith(`using ${wrapClip.name}#`)).toBe(true);
    expect(room).toEqual(room.map(() => room[0]));
    expect(page).toEqual(page.map(() => room[0]));
}

it.each([WeaponId.Revolver, WeaponId.SingleShotRifle])(
    "plays the wrap once when a bandage puts the %s away, on the room and on Ada's page alike, with no stow over it",
    { timeout: roomTestMilliseconds },
    async (gun) => {
        expectOneWrap(await readWrapTicks(gun));
    },
);

it(
    "plays the wrap once when a bandage puts the hatchet away, on the room and on Ada's page alike, with no unequip over it",
    { timeout: roomTestMilliseconds },
    async () => {
        expectOneWrap(await readWrapTicks("hatchet"));
    },
);

it.each([WeaponId.Revolver, "hatchet" as const])(
    "plays the wrap once when a bandage starts while the %s is still coming to hand",
    { timeout: roomTestMilliseconds },
    async (hold) => {
        expectOneWrap(await readWrapTicks(hold, false));
    },
);

/** Ada's keeper over a room with her page 100 ms away, hurt, with a
 *  tonic, and the room's keeper and her page's own. */
async function openTonicRoom() {
    room = await startTestRoom({ game, scene: () => null, tickRate: 20 });
    const opened = room;
    const [ada] = await opened.joinPages([
        { name: "Ada", link: { latencyMilliseconds: 100 } },
    ]);
    const [keeper] = readControlled(opened.world, ada.player);
    if (!keeper) throw new Error("Ada has no keeper.");
    await opened.playUntil(() => readLocalCharacter(ada.world) !== null, {
        maxSeconds: 5,
    });
    const own = readLocalCharacter(ada.world);
    if (!own) throw new Error("Ada's page has no own keeper.");
    const authority = requireAuthority(readWritableWorld(opened.world));
    addItem(authority, keeper, { item: HealItem.Tonic, count: 1 });
    dealDamage(authority, keeper, { amount: 60 });
    await opened.playUntil(() => countItem(own, HealItem.Tonic) === 1, {
        maxSeconds: 5,
    });
    return { opened, ada, keeper, own, authority };
}

it(
    "ends Ada's tonic on a Shift pressed after it on her page and the room's alike, through a bite's correction, and never brings it back",
    { timeout: roomTestMilliseconds },
    async () => {
        const { opened, ada, keeper, own, authority } = await openTonicRoom();
        const answer = sendUse(ada.world, own, HealItem.Tonic);
        await opened.playUntil(() => readHealInUse(own) !== null, {
            maxSeconds: 1,
        });
        expect((await opened.playUntil(answer)).status).toBe("accepted");
        //  A bite the room deals and her page learns of late.
        dealDamage(authority, keeper, { amount: 5 });
        await opened.play(0.2);
        //  Once her page ends the use, no correction starts it again.
        const back = { count: 0, isEnded: false };
        ada.onStep(() => {
            if (!readHealInUse(own)) back.isEnded = true;
            else if (back.isEnded) back.count++;
        });
        holdInput(ada, sprinting.inputs.sprint, true);
        await opened.playUntil(
            () => readHealInUse(keeper) === null && readHealInUse(own) === null,
            { maxSeconds: 2 },
        );
        await opened.play(healRows[HealItem.Tonic].useSeconds);
        expect(back.count).toBe(0);
        expect(readHealInUse(own)).toBeNull();
        expect(countItem(keeper, HealItem.Tonic)).toBe(1);
        expect(countItem(own, HealItem.Tonic)).toBe(1);
    },
);

it(
    "lets Ada's tonic run out on her page and the room's alike where Shift was held into it",
    { timeout: roomTestMilliseconds },
    async () => {
        const { opened, ada, keeper, own } = await openTonicRoom();
        holdInput(ada, sprinting.inputs.sprint, true);
        const answer = sendUse(ada.world, own, HealItem.Tonic);
        expect((await opened.playUntil(answer)).status).toBe("accepted");
        await opened.play(healRows[HealItem.Tonic].useSeconds / 2);
        expect(readHealInUse(keeper)).toBe(HealItem.Tonic);
        expect(readHealInUse(own)).toBe(HealItem.Tonic);
        await opened.playUntil(() => countItem(keeper, HealItem.Tonic) === 0, {
            maxSeconds: healRows[HealItem.Tonic].useSeconds + 1,
        });
        await opened.play(0.5);
        expect(countItem(own, HealItem.Tonic)).toBe(0);
        expect(readHealInUse(own)).toBeNull();
    },
);
