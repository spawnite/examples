// @vitest-environment node
import { act } from "@react-three/test-renderer";
import { useEntity, type Entity, type Panel } from "@spawnite/engine";
import { renderViewForTest } from "@spawnite/engine/testing/page";
import { useLayoutEffect, useRef, type ComponentProps } from "react";
import { Vector3, type Group } from "three";
import { expect, vi } from "vitest";
import { HomeSignTrait, homeRules } from "../../src/farm/home";
import { shapeSignpost, signpostFields } from "../../src/kits/diorama-village";
import { signBoard } from "../../src/kits/diorama-village/painters/furniture";
import { SignLook } from "../../src/farm/PriceSign";
import { villagePlaces } from "../../src/maps/villagePlaces";
import { it, openVillage, standAt, type Farmyard } from "./farmyard";

//  A sign's price shows over its board only while the player is near the
//  sign, and stands on the board's face, so it reads as the board's and
//  leaves the screen with it rather than waiting at the screen's edge for
//  a sign that is gone.

type PanelProps = ComponentProps<typeof Panel>;

/** The props of each pane shown, by the entity it stands over. */
const panes = new Map<Entity, PanelProps>();
/** The point each pane shown stands on, by the entity it stands over. */
const paneAnchors = new Map<Entity, Group>();

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    //  A pane draws DOM, which the scene's renderer has no place for, and
    //  where it stands on the screen is the engine's own, pinned by its
    //  tests; the mock keeps what each pane was asked to do.
    Panel: function PaneRecord(props: PanelProps) {
        const owner = useEntity();
        const anchorRef = useRef<Group>(null);
        useLayoutEffect(() => {
            panes.set(owner, props);
            if (anchorRef.current) paneAnchors.set(owner, anchorRef.current);
            return () => {
                panes.delete(owner);
                paneAnchors.delete(owner);
            };
        });
        return <group ref={anchorRef} />;
    },
}));

//  The village mounted headless takes some seconds on a cold worker.
const timeout = 120_000;

//  Each stand lies on the line from the house sign toward the lane west
//  of it, open ground a player walks by on.
const [signX, groundY, signZ] = villagePlaces.homeSign;
const toLane = { x: 12 - signX, z: 16 - signZ };
const laneDistance = Math.hypot(toLane.x, toLane.z);

/** The point `metres` from the house sign toward the lane. */
const fromSign = (metres: number): [number, number, number] => [
    signX + (toLane.x / laneDistance) * metres,
    groundY,
    signZ + (toLane.z / laneDistance) * metres,
];

/** Past the price's reach, outside the press's. */
const near = fromSign(3);
/** Between the reach a price shows at and the one it goes at. */
const edge = fromSign(6.5);
const far = fromSign(9.8);

/** The house sign's look drawn, and a stand that draws a frame of it. */
async function renderHouseSign(yard: Farmyard) {
    const { world } = yard.farm;
    const sign = world.query(HomeSignTrait)[0];
    if (!sign) throw new Error("no house sign on the village");
    const view = await renderViewForTest(world, sign, () => (
        <SignLook
            price={homeRules.price}
            isPressed={false}
            seed={homeRules.signSeed}
            yawRadians={homeRules.signYawRadians}
        />
    ));
    const standThere = async (position: [number, number, number]) => {
        await standAt(yard, position);
        await act(() => view.advanceFrames(1, 1 / 60));
    };
    return { sign, standThere };
}

it(
    "shows no price while the player is far from the sign",
    { timeout },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        const { sign, standThere } = await renderHouseSign(yard);

        await standThere(far);

        expect(panes.has(sign)).toBe(false);
    },
);

it(
    "stands its price on the board near the sign, never kept inside the screen",
    { timeout },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        const { sign, standThere } = await renderHouseSign(yard);

        await standThere(near);

        const pane = panes.get(sign);
        expect(pane).toBeDefined();
        expect(pane?.keepOnScreen ?? false).toBe(false);
    },
);

it(
    "stands its price on its arrow board's face, not over its post",
    { timeout },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        const { sign, standThere } = await renderHouseSign(yard);

        await standThere(near);

        const anchor = paneAnchors.get(sign);
        if (!anchor) throw new Error("no price shown at the house sign");
        //  The tag's group stands in the sign's look, whose origin is the
        //  post's foot.
        const look = anchor.parent?.parent;
        if (!look) throw new Error("the price stands in no sign look");
        const price = anchor
            .getWorldPosition(new Vector3())
            .sub(look.getWorldPosition(new Vector3()));
        const board = shapeSignpost({
            fields: signpostFields.parse({ boards: 1 }),
            seed: homeRules.signSeed,
            readGroundHeight: () => 0,
        }).find((part) => part.texture === signBoard);
        board?.geometry.computeBoundingBox();
        const box = board?.geometry.boundingBox;
        if (!box) throw new Error("the signpost drew no board");
        const middle = box
            .getCenter(new Vector3())
            .applyAxisAngle(new Vector3(0, 1, 0), homeRules.signYawRadians);
        expect(Math.hypot(price.x - middle.x, price.z - middle.z)).toBeLessThan(
            0.25,
        );
        expect(price.y).toBeCloseTo(middle.y, 1);
    },
);

it(
    "keeps the price it shows, or the none it shows, at the reach's edge",
    { timeout },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        const { sign, standThere } = await renderHouseSign(yard);

        await standThere(far);
        await standThere(edge);
        expect(panes.has(sign)).toBe(false);

        await standThere(near);
        await standThere(edge);
        expect(panes.has(sign)).toBe(true);
    },
);
