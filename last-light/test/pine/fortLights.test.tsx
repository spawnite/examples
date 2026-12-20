// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { InstancedMesh, Mesh, MeshBasicMaterial, type Object3D } from "three";
import { PointLightObject, WorldProvider } from "@spawnite/engine";
import { it } from "@spawnite/engine/testing";
import { expect, vi } from "vitest";
import type { Ref } from "react";
import {
    cycleSeconds,
    dawnSeconds,
    duskSeconds,
    nightSeconds,
    readCycleClock,
    readLampShare,
} from "../../src/night/clock";
import { BowlLight, layFortBraziers } from "../../src/pine/FortBraziers";
import { LanternGlows, layFortLanterns } from "../../src/pine/FortLanterns";
import { openNight } from "../night/scene";

//  The fire's light as a bare object a test reads back: a Game's light
//  pool draws it on a page.
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        PointLight: ({
            ref,
        }: {
            ref?: Ref<InstanceType<typeof engine.PointLightObject>>;
        }) => <primitive ref={ref} object={new engine.PointLightObject()} />,
    };
});

//  The light the fort throws follows the sun as every lamp does: its
//  painted pools, its lanterns' cores and its one real light are out at
//  noon, come in from none through the dusk with no switch, are whole
//  early in the night, and go again after sunrise. The braziers'
//  halos share the cores' fade, `test/pine/fortGlow.test.ts`.

const duskStart = cycleSeconds - nightSeconds - duskSeconds;
const flat = () => 0;

/** What the fort's lights give `second` into the cycle: the pools' glow,
 *  the lanterns' cores and the fire's light, each 0 where it is hidden. */
async function readFortAt(second: number) {
    const night = await openNight({ second });
    const lanterns = layFortLanterns(flat).slice(0, 4);
    const bowls = layFortBraziers(flat).slice(0, 2);
    const page = await create(
        <WorldProvider world={night.world}>
            <LanternGlows lanterns={lanterns} windows={[]} />
            <BowlLight bowls={bowls} />
        </WorldProvider>,
    );
    try {
        await act(() => page.advanceFrames(2, 1 / 60));
        const find = (test: (object: Object3D) => boolean) =>
            page.scene.findAll((node) => test(node.instance))[0]?.instance;
        const isShown = (object: Object3D | undefined) => {
            let shown = object?.visible ?? false;
            object?.traverseAncestors((parent) => {
                shown &&= parent.visible;
            });
            return shown;
        };
        const glow = (object: Object3D | undefined) =>
            object instanceof Mesh && isShown(object)
                ? (object.material as MeshBasicMaterial).color.r
                : 0;
        //  The cores write their strength into each copy's colour.
        const readCores = (object: Object3D | undefined) =>
            object instanceof InstancedMesh && isShown(object)
                ? (object.instanceColor?.getX(0) ?? 0)
                : 0;
        const light = find((object) => object instanceof PointLightObject) as
            PointLightObject | undefined;
        return {
            pool: glow(
                find((object) => object.name === "fort-lantern-pool-glow"),
            ),
            cores: readCores(find((object) => object.name === "lantern-cores")),
            light: light && isShown(light) ? light.intensity : 0,
        };
    } finally {
        await page.unmount();
    }
}

/** The cycle's first second, from `from` on and within one cycle, whose
 *  lamp share is over 0. */
function findFirstLit(from: number) {
    for (let second = from; second < from + cycleSeconds; second++)
        if (readLampShare(readCycleClock(second)) > 0) return second;
    throw new Error(`No second of the cycle from ${from} on lights a lamp.`);
}

it("throws no light at noon, and comes in from none through the dusk, whole early in the night", async () => {
    const noon = await readFortAt(600);
    expect(noon).toEqual({ pool: 0, cores: 0, light: 0 });

    //  Five seconds after the lamps' share first rises it is a sliver: each
    //  light is on at a sliver of its night strength, where a switch at a
    //  cutoff showed none or all of it.
    const first = await readFortAt(findFirstLit(duskStart - duskSeconds) + 5);
    const dusk = await readFortAt(duskStart);
    const late = await readFortAt(cycleSeconds - 60);
    for (const part of ["pool", "cores", "light"] as const) {
        const seen = `${part}: ${JSON.stringify({ first, dusk, late })}`;
        expect(first[part], seen).toBeGreaterThan(0);
        expect(first[part], seen).toBeLessThan(dusk[part]);
        expect(dusk[part], seen).toBeLessThan(late[part]);
    }

    const early = await readFortAt(cycleSeconds - nightSeconds + 60);
    expect(early.pool).toBeCloseTo(late.pool, 6);
    expect(early.light).toBeCloseTo(late.light, 6);
}, 60_000);

it("goes out within a minute of sunrise", async () => {
    const sunrise = await readFortAt(dawnSeconds);
    const day = await readFortAt(dawnSeconds + 60);
    expect(sunrise.pool).toBeGreaterThan(0);
    expect(sunrise.light).toBeGreaterThan(0);
    expect(day).toEqual({ pool: 0, cores: 0, light: 0 });
}, 60_000);
