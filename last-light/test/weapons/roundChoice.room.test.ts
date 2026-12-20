// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    readControlled,
    readLocalCharacter,
    sendCommand,
    type Entity,
} from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    StallDirection,
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { game } from "../../src/game";
import {
    GunFamily,
    readRoundItem,
    RoundKind,
    WeaponId,
} from "../../src/weapons/arms";
import { arms } from "../../src/weapons/arms.plugin";
import {
    createKindReloads,
    noteKindChoices,
    takeKindReload,
} from "../../src/weapons/kindSwap";
import { MagazineTrait } from "../../src/weapons/rules";

//  A round choice over a real room: Ada's page sends `chooseRounds` for her
//  revolver, and reads the room's replicated choice as her trigger does,
//  each step. Her page sees the kind and its reload request arrive in the
//  same step, reloads once for each accepted choice, and nothing for a
//  refused one, whatever the order its answers come back in.
//  test/weapons/roundChoice.test.ts and kindSwap.test.ts hold the rules on
//  one world.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** A room on the default ground and one page: about 10 s on a quiet
 *  machine, so a busy one needs room past vitest's default. */
const roomTestMilliseconds = 180_000;

const family = GunFamily.Revolver;
const charcoal = readRoundItem(WeaponId.Revolver, RoundKind.Charcoal) ?? "";

/** What Ada's page read each step: the kinds its trigger reloaded to, and
 *  the steps where the kind and the request it read disagreed. */
interface PageRead {
    reloads: RoundKind[];
    splitSteps: number;
}

/** Ada's page, at a link of 100 ms there and back, with her keeper given
 *  six charcoal rounds, and her page's trigger reading the choice each
 *  step with plain rounds in hand. */
async function openRoom(): Promise<{
    opened: TestRoom;
    ada: TestPage;
    own: Entity;
    read: PageRead;
}> {
    room = await startTestRoom({ game, scene: () => null, tickRate: 20 });
    const opened = room;
    const [ada] = await opened.joinPages([
        { name: "Ada", link: { latencyMilliseconds: 100 } },
    ]);
    const [keeper] = readControlled(opened.world, ada.player);
    if (!keeper) throw new Error("Ada has no keeper.");
    await opened.runAuthoritativeSystem((step) =>
        addItem(step, keeper, { item: charcoal, count: 6 }),
    );
    await opened.playUntil(
        () => readLocalCharacter(ada.world)?.has(MagazineTrait) === true,
        { maxSeconds: 5 },
    );
    const own = readLocalCharacter(ada.world);
    if (!own) throw new Error("Ada's page has no own keeper.");
    const read: PageRead = { reloads: [], splitSteps: 0 };
    const reloads = createKindReloads();
    noteKindChoices(reloads, own);
    ada.onStep(() => {
        const magazine = own.get(MagazineTrait);
        //  The keeper starts on plain with no request, so a kind with no
        //  request beside it is a split too.
        const asked = magazine?.choiceReload[family]?.kind ?? RoundKind.Plain;
        if (asked !== (magazine?.selected[family] ?? RoundKind.Plain))
            read.splitSteps += 1;
        const kind = takeKindReload(
            reloads,
            own,
            WeaponId.Revolver,
            RoundKind.Plain,
        );
        if (kind !== null) read.reloads.push(kind);
    });
    return { opened, ada, own, read };
}

const choose = (ada: TestPage, own: Entity, kind: RoundKind) =>
    sendCommand(
        ada.world,
        arms.commands.chooseRounds,
        { gun: WeaponId.Revolver, kind },
        { entity: own },
    );

it(
    "reloads Ada's revolver once for each choice the room accepts, and nothing for a refused one, her page reading the kind and its request in the same step",
    { timeout: roomTestMilliseconds },
    async () => {
        const { opened, ada, own, read } = await openRoom();
        const first = choose(ada, own, RoundKind.Charcoal);
        expect((await opened.playUntil(first)).status).toBe("accepted");
        await opened.play(0.5);
        expect(read.reloads).toEqual([RoundKind.Charcoal]);

        //  Her bag holds no heart-charcoal rounds.
        const refused = choose(ada, own, RoundKind.HeartCharcoal);
        expect((await opened.playUntil(refused)).status).toBe("refused");
        await opened.play(0.5);
        expect(read.reloads).toEqual([RoundKind.Charcoal]);

        //  Two choices back to back, with the room's word to her page held
        //  300 ms: the page reads no answer, so the room's order decides.
        ada.stallLink(0.3, { direction: StallDirection.ToPage });
        const plain = choose(ada, own, RoundKind.Plain);
        const again = choose(ada, own, RoundKind.Charcoal);
        await opened.playUntil(again);
        await opened.playUntil(plain);
        await opened.play(0.5);
        expect(own.get(MagazineTrait)?.selected[family]).toBe(
            RoundKind.Charcoal,
        );
        expect(own.get(MagazineTrait)?.choiceReload[family]).toEqual({
            count: 3,
            gun: WeaponId.Revolver,
            kind: RoundKind.Charcoal,
        });
        expect(read.reloads).toEqual([RoundKind.Charcoal, RoundKind.Charcoal]);
        expect(read.splitSteps).toBe(0);
    },
);
