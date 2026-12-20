// @vitest-environment node
import { act } from "@react-three/test-renderer";
import { Anchor, useEntity, type Entity, type Panel } from "@spawnite/engine";
import { InteractChoiceTrait } from "@spawnite/engine/core";
import { renderViewForTest } from "@spawnite/engine/testing/page";
import {
    isValidElement,
    useLayoutEffect,
    type ComponentProps,
    type ComponentType,
    type ReactNode,
} from "react";
import { expect, vi } from "vitest";
import { GoalPieces } from "../../src/kits/diorama-village";
import { CartPostTrait } from "../../src/farm/cart";
import { CartTag } from "../../src/farm/Carter";
import { HomeSignTrait, homeRules } from "../../src/farm/home";
import { FarmItem } from "../../src/farm/items";
import { CrateLook } from "../../src/farm/JobCrate";
import { JobCrateTrait, VillagerJob } from "../../src/farm/jobs";
import { LarderCounts } from "../../src/farm/LarderStack";
import { SignLook } from "../../src/farm/PriceSign";
import { villageBakery } from "../../src/farm/workshops";
import { villagePlaces } from "../../src/maps/villagePlaces";
import {
    bakerySide,
    findLarder,
    puddingLarder,
    stockCrate,
    stockLarder,
} from "./bakeryYard";
import {
    findWorkshop,
    it,
    openVillage,
    standAt,
    standWorkshopBuilt,
    type Farmyard,
} from "./farmyard";

//  The crate's and the cart's cards stand on their things and leave the
//  screen with them, as a sign's price does, rather than waiting at the
//  screen's edge for a thing that is gone.
//
//  At the village bakery's door the bakery's prompt and card show alone:
//  the house sign's price, the cart's card and the crate's card step
//  back. At the larder its counts show on the crate's card, the crate's
//  own goods stepped back, and every plate is back once the player stands
//  at no press.

type PanelProps = ComponentProps<typeof Panel>;

/** What each shown plate holds, by the entity it stands over. */
const shownPlates = new Map<Entity, ReactNode>();
/** The plates that stand at their point and may leave the screen with
 *  it, by the entity each stands over. */
const standingPlates = new Set<Entity>();

//  A plate draws DOM, which the scene's renderer has no place for, so
//  each one shown is kept by its owner rather than drawn, with whether
//  it was asked to stand at its point rather than keep inside the
//  screen. Where it then stands is the engine's, pinned by its tests.
const recordPlates = vi.hoisted(
    () =>
        function PlateRecord({
            children,
            anchor,
            keepOnScreen,
        }: Pick<PanelProps, "children" | "anchor" | "keepOnScreen">) {
            const owner = useEntity();
            useLayoutEffect(() => {
                shownPlates.set(owner, children);
                if (anchor === Anchor.At && !keepOnScreen)
                    standingPlates.add(owner);
                return () => {
                    shownPlates.delete(owner);
                    standingPlates.delete(owner);
                };
            });
            return null;
        },
);

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Panel: recordPlates,
}));

//  The village mounted headless takes some seconds on a cold worker.
const timeout = 120_000;
const tick = 1 / 60;

/** Whether `node` holds an element of `type`, through the children of
 *  the elements it holds. */
function holds(node: ReactNode, type: ComponentType<never>): boolean {
    if (Array.isArray(node)) return node.some((child) => holds(child, type));
    if (!isValidElement<{ children?: ReactNode }>(node)) return false;
    return node.type === type || holds(node.props.children, type);
}

/** The plates by the bakery's door, each drawn as the page draws it. */
async function renderDoorstep(yard: Farmyard) {
    const { world } = yard.farm;
    const sign = world.query(HomeSignTrait)[0];
    const post = world.query(CartPostTrait)[0];
    const crate = world
        .query(JobCrateTrait)
        .find(
            (entity) => entity.get(JobCrateTrait)?.job === VillagerJob.Bakery,
        );
    if (!sign || !post || !crate)
        throw new Error("no house sign, cart post or bakery crate");
    const views = [
        await renderViewForTest(world, sign, () => (
            <SignLook
                price={homeRules.price}
                isPressed={false}
                seed={homeRules.signSeed}
                yawRadians={homeRules.signYawRadians}
            />
        )),
        await renderViewForTest(world, post, CartTag),
        await renderViewForTest(world, crate, () => (
            <CrateLook job={VillagerJob.Bakery} />
        )),
    ];
    /** Stands at `position` and draws a frame of each plate. */
    const standThere = async (position: readonly number[]) => {
        const [x = 0, y = 0, z = 0] = position;
        await standAt(yard, [x, y, z]);
        for (const view of views) await act(() => view.advanceFrames(1, tick));
    };
    return { sign, post, crate, standThere };
}

/** The bakery built, its larder holding a pudding's goods and its crate
 *  two corn muffins, and the house for sale still for sale. */
async function openStockedBakery(scene: Parameters<typeof openVillage>[0]) {
    const yard = await openVillage(scene);
    standWorkshopBuilt(yard, villageBakery.name);
    stockLarder(yard, puddingLarder);
    stockCrate(yard, VillagerJob.Bakery, { [FarmItem.CornMuffin]: 2 });
    return yard;
}

/** West of the house sign, inside its price's reach and outside every
 *  press: a player walked away from the bakery's door. */
const besideHouseSign = [
    villagePlaces.homeSign[0] - 2.4,
    villagePlaces.homeSign[1],
    villagePlaces.homeSign[2] + 1.8,
];

/** Before the larder's front, nearer it than the bakery's door. */
const larderSide = [
    villagePlaces.larder[0],
    villagePlaces.larder[1] + 0.5,
    villagePlaces.larder[2] + 0.9,
];

it(
    "shows no other plate while the player stands at the bakery's door",
    { timeout },
    async ({ scene }) => {
        const yard = await openStockedBakery(scene);
        const doorstep = await renderDoorstep(yard);

        await doorstep.standThere([...bakerySide]);

        expect(yard.player.get(InteractChoiceTrait)?.interactable).toBe(
            findWorkshop(yard, villageBakery.name),
        );
        expect(shownPlates.has(doorstep.sign)).toBe(false);
        expect(shownPlates.has(doorstep.post)).toBe(false);
        expect(shownPlates.has(doorstep.crate)).toBe(false);
    },
);

it(
    "shows the larder's counts alone on the crate's card at the larder",
    { timeout },
    async ({ scene }) => {
        const yard = await openStockedBakery(scene);
        const doorstep = await renderDoorstep(yard);

        await doorstep.standThere(larderSide);

        expect(yard.player.get(InteractChoiceTrait)?.interactable).toBe(
            findLarder(yard),
        );
        const card = shownPlates.get(doorstep.crate);
        expect(holds(card, LarderCounts)).toBe(true);
        expect(holds(card, GoalPieces)).toBe(false);
        expect(shownPlates.has(doorstep.sign)).toBe(false);
        expect(shownPlates.has(doorstep.post)).toBe(false);
    },
);

it(
    "shows every plate again once the player walks away from the bakery",
    { timeout },
    async ({ scene }) => {
        const yard = await openStockedBakery(scene);
        const doorstep = await renderDoorstep(yard);
        await doorstep.standThere([...bakerySide]);

        await doorstep.standThere(besideHouseSign);

        expect(yard.player.get(InteractChoiceTrait)?.interactable ?? null).toBe(
            null,
        );
        const card = shownPlates.get(doorstep.crate);
        expect(holds(card, LarderCounts)).toBe(true);
        expect(holds(card, GoalPieces)).toBe(true);
        expect(shownPlates.has(doorstep.sign)).toBe(true);
        expect(shownPlates.has(doorstep.post)).toBe(true);
    },
);

it(
    "stands the crate's and the cart's cards on their things, never kept inside the screen",
    { timeout },
    async ({ scene }) => {
        const yard = await openStockedBakery(scene);
        const doorstep = await renderDoorstep(yard);

        await doorstep.standThere(besideHouseSign);

        expect(shownPlates.has(doorstep.crate)).toBe(true);
        expect(shownPlates.has(doorstep.post)).toBe(true);
        expect(standingPlates.has(doorstep.crate)).toBe(true);
        expect(standingPlates.has(doorstep.post)).toBe(true);
    },
);
