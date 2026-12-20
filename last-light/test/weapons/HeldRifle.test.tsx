// @vitest-environment node
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { act, create } from "@react-three/test-renderer";
import {
    readyRendererForTest,
    type ModelMaterial,
    type ModelViewProps,
} from "@spawnite/engine";
import { it } from "@spawnite/engine/testing";
import { beforeEach, expect, vi } from "vitest";
import { Box3, MeshStandardMaterial, Vector3 } from "three";
import { WeaponId } from "../../src/weapons/arms";
import { HeldRifle, showCarriedRounds } from "../../src/weapons/HeldRifle";
import { rifleModel } from "../../src/weapons/gunModels";
import type { GunParts } from "../../src/weapons/heldParts";
import { readGlow } from "./readGunGlow";

//  The held long gun draws each tier's parts on the one rifle and burns
//  its seam brighter up the path, from what the view draws, not from the
//  table it reads.

/** Each model drawn, with the material it was given. */
const page = vi.hoisted(() => ({
    drawn: [] as { name: string; material?: ModelMaterial }[],
}));

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        ModelView: ({ name, material }: ModelViewProps) => {
            page.drawn.push({ name, material });
            return <group name={`model:${name}`} />;
        },
    };
});

beforeEach(() => {
    page.drawn.length = 0;
});

/** The models `gun` draws, sorted, and the finish it gives its body. */
async function drawTier(gun: Parameters<typeof HeldRifle>[0]["gun"]) {
    page.drawn.length = 0;
    const parts: GunParts = {
        hinge: null,
        hammer: null,
        bolt: null,
        clip: null,
        round: null,
    };
    const renderer = await create(<HeldRifle parts={parts} gun={gun} />);
    //  Each model whose node and every group above it stand visible.
    const names: string[] = [];
    renderer.scene.instance.traverseVisible((node) => {
        if (node.name.startsWith("model:"))
            names.push(node.name.slice("model:".length));
    });
    names.sort();
    const body = page.drawn.find(({ name }) => name === rifleModel.body.model);
    await act(() => renderer.unmount());
    return { names, finish: body?.material };
}

it("draws each tier's parts on the one rifle, and the heavy shroud at the top", async () => {
    await readyRendererForTest();
    const base = [
        "blackwood-rifle",
        "blackwood-rifle-bolt",
        "rifle-charger-bridge",
    ];
    const expected = {
        [WeaponId.SingleShotRifle]: base,
        [WeaponId.RifledSingleShot]: [
            ...base,
            "rifle-band",
            "rifle-loading-kit",
        ],
        [WeaponId.Rifle]: [
            ...base,
            "rifle-band",
            "rifle-loading-kit",
            "rifle-magazine",
        ],
        [WeaponId.HeartwoodRifle]: [
            ...base,
            "rifle-brace",
            "rifle-heavy-barrel",
            "rifle-loading-kit",
            "rifle-magazine",
            "rifle-resin-sight",
        ],
    } as const;
    for (const [gun, names] of Object.entries(expected))
        expect(
            (await drawTier(gun as keyof typeof expected)).names,
            gun,
        ).toEqual([...names].sort());
});

/** The rounds `gun`'s clip shows with `rounds` carried, and the strip's
 *  length along the stack, from the view the rifle draws. */
async function drawClip(
    gun: Parameters<typeof HeldRifle>[0]["gun"],
    rounds: number,
) {
    const parts: GunParts = {
        hinge: null,
        hammer: null,
        bolt: null,
        clip: null,
        round: null,
    };
    const renderer = await create(<HeldRifle parts={parts} gun={gun} />);
    const clip = parts.clip;
    if (!clip) throw new Error("the rifle drew no clip");
    showCarriedRounds(clip, rounds, [0, 0.1, 0]);
    const shown = clip.children.filter(
        (child) => child.userData.round !== undefined && child.visible,
    ).length;
    const strip = clip.children.find((child) => child.userData.strip);
    const length = strip
        ? new Box3().setFromObject(strip).getSize(new Vector3()).y
        : 0;
    await act(() => renderer.unmount());
    return { shown, length };
}

it("seats a clip of six rounds on the heartwood rifle and of five on the blackwood rifle", async () => {
    await readyRendererForTest();
    const six = await drawClip(WeaponId.HeartwoodRifle, 6);
    const five = await drawClip(WeaponId.Rifle, 5);
    expect(six.shown).toBe(6);
    expect(five.shown).toBe(5);
    //  The strip spans its clip's rounds: one step longer for the sixth.
    expect(six.length - five.length).toBeCloseTo(rifleModel.rounds.step, 4);
});

it("burns the seam dim on the single shot, brighter from the magazine refit, and brightest on the heavy refit", async () => {
    await readyRendererForTest();
    const model = await new NodeIO().read(
        join(
            import.meta.dirname,
            `../../public/assets/${rifleModel.body.model}.glb`,
        ),
    );
    const materials = model.getRoot().listMaterials();
    expect(materials).toHaveLength(1);
    const original = new MeshStandardMaterial({ name: materials[0].getName() });
    const seam = async (gun: Parameters<typeof HeldRifle>[0]["gun"]) => {
        const { finish } = await drawTier(gun);
        expect(finish, gun).toBeDefined();
        return readGlow(finish!(original), "seam").r;
    };
    const single = await seam(WeaponId.SingleShotRifle);
    const magazine = await seam(WeaponId.Rifle);
    const heavy = await seam(WeaponId.HeartwoodRifle);
    expect(single).toBeGreaterThan(0);
    expect(magazine).toBeGreaterThan(single);
    expect(heavy).toBeGreaterThan(magazine);
});
