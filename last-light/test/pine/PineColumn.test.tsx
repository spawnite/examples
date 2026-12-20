// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { WorldProvider } from "@spawnite/engine";
import { HealthTrait, TransformTrait } from "@spawnite/engine/core";
import {
    addPlayer,
    setCreatorClaim,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { Mesh, Vector3 } from "three";
import { afterEach, expect, it } from "vitest";
import { dawnSeconds } from "../../src/night/clock";
import { firstDuskReach, readViewClocksAt } from "../../src/night/firstDusk";
import { FirstDuskViews } from "../../src/night/FirstDuskViews";
import { readLightRadius } from "../../src/lantern/lantern";
import { readPostSpot } from "../../src/pine/bell";
import { findPineSiege } from "../../src/pine/event";
import { pineDarkRadius } from "../../src/pine/rules";
import { ringFirstBell } from "../night/firstDuskPage";
import { openNight } from "../night/scene";
import { runPlayAction } from "./playAction";

//  The Pine's dark on a page: the first bell's column of smoke, drawn at
//  the Pine's reach from the first wave, so a player far off in the lit
//  valley sees where the fight is, beside a home's own first bell.

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
    await unmount?.();
    unmount = undefined;
});

/** The forest edge by day with the Pine's plaza and `lanterns`, Bea as
 *  the game's creator off the plaza, and the columns a page draws, read
 *  once `count` stand. */
async function openPineViews(lanterns: [number, number][] = []) {
    const night = await openNight({
        second: dawnSeconds + 60,
        lanterns,
        pine: true,
        map: "forest-edge",
    });
    const spot = readPostSpot(night.world);
    const player = addPlayer(night.world, {
        name: "bea",
        account: "bea",
        controlled: spawnBareCharacter(night.world, {
            position: new Vector3(spot.x + 120, spot.y, spot.z),
            facing: 0,
            health: HealthTrait.schema,
        }),
    });
    setCreatorClaim(night.world, player, true);
    night.step(0.5);
    const renderer = await create(
        <WorldProvider world={night.world}>
            <FirstDuskViews />
        </WorldProvider>,
    );
    unmount = () => renderer.unmount();
    const read = async (count = 1) => {
        let columns: Mesh[] = [];
        for (let frame = 0; frame < 20 && columns.length < count; frame++) {
            await renderer.advanceFrames(1, 1 / 60);
            await act(() => new Promise((done) => setTimeout(done, 5)));
            columns = [];
            renderer.scene.instance.traverse((object) => {
                if (
                    object instanceof Mesh &&
                    object.name === "first-dusk-column"
                )
                    columns.push(object);
            });
        }
        return columns;
    };
    return { night, read };
}

/** Where `column` stands, and its wall's reach. */
function readColumn(column: Mesh) {
    const at = column.getWorldPosition(new Vector3());
    //  Its wall's first ring, under the ground, at the column's reach.
    const ring = column.geometry.getAttribute("position");
    return { x: at.x, z: at.z, radius: Math.hypot(ring.getX(0), ring.getZ(0)) };
}

it("draws the first bell's column at the Pine's reach from the first wave", async () => {
    const { night, read } = await openPineViews();
    await runPlayAction(night, "Place: the Pine's plaza");
    await runPlayAction(night, "Night: ring the Pine's bell now");
    expect(await read()).toHaveLength(0);
    await runPlayAction(night, "Night: the Pine's first wave now");
    const [column] = await read();
    if (!column) throw new Error("The page draws no column.");
    const anchor = findPineSiege(night.world)?.get(TransformTrait);
    if (!anchor) throw new Error("No Pine's event.");
    expect(readColumn(column)).toEqual({
        x: expect.closeTo(anchor.position.x, 1),
        z: expect.closeTo(anchor.position.z, 1),
        radius: expect.closeTo(pineDarkRadius),
    });
}, 60_000);

it("draws a home's first bell rung beside the running event as a column of its own, the view holding one of the two where they overlap", async () => {
    //  A home 90 m from the Pine, past the plaza: its 32 m column and
    //  the Pine's 74 m one overlap by 16 m.
    const home: [number, number] = [60, 0];
    const { night, read } = await openPineViews([home]);
    //  Its keeper joins before the Pine's bell.
    ringFirstBell(night, home[0]);
    await runPlayAction(night, "Place: the Pine's plaza");
    await runPlayAction(night, "Night: ring the Pine's bell now");
    await runPlayAction(night, "Night: the Pine's first wave now");
    const anchor = findPineSiege(night.world)?.get(TransformTrait);
    if (!anchor) throw new Error("No Pine's event.");
    expect(
        Math.hypot(home[0] - anchor.position.x, home[1] - anchor.position.z),
    ).toBeLessThan(pineDarkRadius + readLightRadius(1) + firstDuskReach);
    const columns = (await read(2)).map(readColumn);
    expect(columns).toHaveLength(2);
    expect(columns).toEqual(
        expect.arrayContaining([
            {
                x: expect.closeTo(anchor.position.x, 1),
                z: expect.closeTo(anchor.position.z, 1),
                radius: expect.closeTo(pineDarkRadius),
            },
            {
                x: expect.closeTo(home[0], 1),
                z: expect.closeTo(home[1], 1),
                radius: expect.closeTo(readLightRadius(1) + firstDuskReach),
            },
        ]),
    );
    //  A view in the overlap draws one column's night, and keeps it.
    const hold = { siege: null };
    const first = readViewClocksAt(night.world, 60, 25, hold);
    expect(first?.column).toBeDefined();
    const held = hold.siege;
    expect(held).not.toBeNull();
    readViewClocksAt(night.world, 60, 25, hold);
    expect(hold.siege).toBe(held);
}, 60_000);
