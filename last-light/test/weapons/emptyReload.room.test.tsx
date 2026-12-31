// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    pressAction,
    readyRendererForTest,
    trackMovementKeys,
    useRoom,
    Views,
    WorldProvider,
} from "@spawnite/engine";
import {
    readControlled,
    readLocalCharacter,
    sendCommand,
    UpperBodyClipTrait,
    type Entity,
} from "@spawnite/engine/core";
import { inventory } from "@spawnite/engine/inventory";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { afterEach, expect, it, vi } from "vitest";
import { game } from "../../src/game";
import { weaponData, WeaponId } from "../../src/weapons/arms";
import { arms } from "../../src/weapons/arms.plugin";
import { useGunPage } from "../../src/weapons/gunStore";
import { GunAction, gunClip } from "../../src/weapons/gunClips";
import { MagazineTrait } from "../../src/weapons/rules";
import { WoodsmanGuns } from "../../src/weapons/WoodsmanGuns";
import { Floor } from "../floor";

//  An empty magazine's own reload as another player sees it: Ada's real
//  trigger over a real room fires her revolver empty and presses no R,
//  and Bea's page draws Ada's keeper playing the reload as the room fills
//  the magazine. test/weapons/emptyReloadPage.test.tsx covers every gun
//  on a world played alone. Mocked as test/weapons/drawPress.room.test.tsx
//  mocks them: `HeldGun`, `GunsHud`, `ModelView` and `isCursorCaptured`,
//  with a bare target for Ada's window.

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ModelView: () => null,
    isCursorCaptured: () => true,
}));
vi.mock("../../src/weapons/HeldGun", () => ({ HeldGun: () => null }));
vi.mock("../../src/weapons/GunsHud", () => ({ GunsHud: () => null }));

let room: TestRoom | undefined;
const undo: (() => unknown)[] = [];
afterEach(async () => {
    for (const each of undo.splice(0).reverse()) await each();
    await room?.close();
    room = undefined;
});

/** A room opens in about 10 s on a quiet machine. */
const roomTestMilliseconds = 180_000;
const tickRate = 20;

it(
    "plays Ada's reload on Bea's page once Ada's revolver empties, with no R pressed",
    async () => {
        room = await startTestRoom({ game, scene: Floor, tickRate });
        const opened = room;
        const [ada, bea] = await opened.joinPages([
            { name: "Ada", link: { latencyMilliseconds: 100 } },
            { name: "Bea" },
        ]);
        await opened.playUntil(() => readLocalCharacter(ada.world) !== null, {
            maxSeconds: 5,
        });
        const own = readLocalCharacter(ada.world);
        const [keeper] = readControlled(opened.world, ada.player);
        if (!own || !keeper) throw new Error("Ada has no keeper.");
        useGunPage.setState({ drawn: null });
        //  Her trigger listens on the page's window, which a room's node
        //  run lacks: a bare target stands in.
        const page = Object.assign(new EventTarget(), {
            navigator: { platform: "Linux" },
            document: new EventTarget(),
        });
        vi.stubGlobal("window", page);
        vi.stubGlobal("Element", class {});
        undo.push(() => vi.unstubAllGlobals());
        undo.push(trackMovementKeys(page as Window, ada.world));
        const { sendShot } = useRoom.getState();
        useRoom.setState({ sendShot: (shot) => ada.sendShot(shot) });
        undo.push(() => useRoom.setState({ sendShot }));
        await readyRendererForTest();
        const view = await create(
            <WorldProvider world={ada.world}>
                <Views>
                    <WoodsmanGuns entity={own} />
                </Views>
            </WorldProvider>,
            {
                beforeReturn: (made) =>
                    Object.assign(made, {
                        ownerDocument: Object.assign(new EventTarget(), {
                            pointerLockElement: null,
                        }),
                    }),
            },
        );
        undo.push(() => act(() => view.unmount()));
        const seconds = 1 / tickRate;
        const tick = async () => {
            await opened.play(seconds);
            await act(() => view.advanceFrames(1, seconds));
        };
        const tickFor = async (span: number) => {
            for (let index = 0; index < span * tickRate; index++) await tick();
        };
        await tickFor(1);
        void sendCommand(
            ada.world,
            inventory.commands.select,
            { hotbarSlot: 0 },
            { entity: own },
        );
        await tickFor(1.5);
        expect(useGunPage.getState().drawn).toBe(WeaponId.Revolver);
        const loaded = () =>
            keeper.get(MagazineTrait)?.loaded[WeaponId.Revolver] ?? 0;
        const { magazine } = weaponData[WeaponId.Revolver].rounds;
        expect(loaded()).toBe(magazine);
        //  Every round fired, a tap each cycle, and no R.
        const { cycleSeconds } = weaponData[WeaponId.Revolver];
        for (let shot = 0; shot < magazine; shot++) {
            act(() => pressAction(arms.actions.fire));
            await tickFor(cycleSeconds + 0.1);
        }
        //  Bea's page draws Ada's keeper in the reload's clip.
        const reloadClips = new Set(
            [GunAction.Reload, GunAction.TopUp].map((action) =>
                gunClip(WeaponId.Revolver, action),
            ),
        );
        const onBea = (): Entity | undefined =>
            bea.findPageEntity(keeper) ?? undefined;
        let isSeenReloading = false;
        for (
            let index = 0;
            index < 8 * tickRate && loaded() < magazine;
            index++
        ) {
            await tick();
            const name = onBea()?.get(UpperBodyClipTrait)?.name;
            if (name && reloadClips.has(name)) isSeenReloading = true;
        }
        expect(isSeenReloading).toBe(true);
        expect(loaded()).toBe(magazine);
    },
    roomTestMilliseconds,
);
