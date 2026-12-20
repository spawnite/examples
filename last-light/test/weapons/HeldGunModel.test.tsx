// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    readyRendererForTest,
    type ModelMaterial,
    type ModelViewProps,
} from "@spawnite/engine";
import { it } from "@spawnite/engine/testing";
import { beforeEach, expect, vi } from "vitest";
import { readFamily, WeaponId, weaponIds } from "../../src/weapons/arms";
import { GunFamily } from "../../src/weapons/gunFamily";
import { HeldGunModel } from "../../src/weapons/HeldGunModel";
import type { GunParts } from "../../src/weapons/heldParts";
import { isLongGun } from "../../src/weapons/rifleFits";

//  A gun in a keeper's hand leaves `instanced` out, so the engine's held
//  default draws another player's copy through the page's instanced draws,
//  one draw a mesh for every player's copy together, and the player's own
//  as that default says. The engine's own test proves the default joins one
//  draw a mesh (`packages/engine/test/components/heldInstancingDefault.test.tsx`);
//  this file proves every part of every gun takes it, in one material a
//  tier.

/** Each model drawn, whether instanced, and the material it was given. */
const page = vi.hoisted(() => ({
    drawn: [] as {
        name: string;
        instanced: boolean | undefined;
        material?: ModelMaterial;
    }[],
}));

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        //  A marker off the model's origin, so a part's place reads
        //  however far the engine lifts its file.
        ModelView: ({ name, material, instanced }: ModelViewProps) => {
            page.drawn.push({ name, instanced, material });
            return <group name={`model:${name}`} position={[0, 0.05, -0.1]} />;
        },
    };
});

beforeEach(() => {
    page.drawn.length = 0;
});

/** Every gun a keeper holds in hand: the revolvers and the long guns. */
const guns = weaponIds.filter(
    (gun) => readFamily(gun) === GunFamily.Revolver || isLongGun(gun),
);

const createParts = (): GunParts => ({
    hinge: null,
    hammer: null,
    bolt: null,
    clip: null,
    round: null,
});

/** Mounts `gun`, and hands back what it drew, its scene, its moving parts
 *  and its unmount. */
async function mountGun(gun: WeaponId) {
    page.drawn.length = 0;
    const parts = createParts();
    const renderer = await create(<HeldGunModel gun={gun} parts={parts} />);
    return {
        drawn: [...page.drawn],
        root: renderer.scene.instance,
        parts,
        unmount: () => act(() => renderer.unmount()),
    };
}

/** What `gun` drew, unmounted. */
async function drawGun(gun: WeaponId) {
    const mounted = await mountGun(gun);
    await mounted.unmount();
    return mounted;
}

it("leaves instanced out on every part of every gun at every tier, so the engine's held default draws it", async () => {
    await readyRendererForTest();
    expect(guns).toContain(WeaponId.Revolver);
    expect(guns).toContain(WeaponId.HeartwoodRifle);
    for (const gun of guns) {
        const { drawn } = await drawGun(gun);
        expect(drawn.length, gun).toBeGreaterThan(0);
        for (const { name, instanced } of drawn)
            expect(instanced, `${gun}: ${name}`).toBeUndefined();
    }
});

it("dresses two players' guns of one tier in the same materials, so their copies share one draw a mesh", async () => {
    await readyRendererForTest();
    for (const gun of guns) {
        const first = await drawGun(gun);
        const second = await drawGun(gun);
        const materials = (drawn: typeof first.drawn) =>
            new Map(drawn.map(({ name, material }) => [name, material]));
        const firsts = materials(first.drawn);
        for (const [name, material] of materials(second.drawn))
            expect(material === firsts.get(name), `${gun}: ${name}`).toBe(true);
    }
});
