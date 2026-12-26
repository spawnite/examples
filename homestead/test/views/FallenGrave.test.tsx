// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { useFrame } from "@react-three/fiber";
import { readyRendererForTest, WorldProvider } from "@spawnite/engine";
import {
    dealDamage,
    DownedTrait,
    findCharacter,
    requireAuthority,
    stepSeconds,
} from "@spawnite/engine/core";
import { createRef } from "react";
import { Vector3, type Group } from "three";
import { beforeAll, expect, onTestFinished, vi } from "vitest";
import { CharacterView } from "../../src/views/Characters";
import { fallenGraveName } from "../../src/views/FallenGrave";
import { it, openFarm } from "../farm/farmyard";
import { untilCommitted } from "../runInAct";

/** How many frames the character's painted body drew. */
const drawn = vi.hoisted(() => ({ body: 0 }));

//  The body counts its frames in place of its sprite, and of its shadow
//  and its weapons, which draw only beside it.
vi.mock("../../src/kits/diorama-village", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../src/kits/diorama-village")
    >()),
    PaintedCharacter: function BodyFrames() {
        useFrame(() => {
            drawn.body += 1;
        });
        return null;
    },
}));

beforeAll(async () => {
    await readyRendererForTest();
});

it(
    "draws a grave in place of the body from the fall until the player is back",
    { timeout: 60_000 },
    async ({ scene }) => {
        const { farm, character, player } = await openFarm(scene);
        //  The body's group, which can still slide or turn under the grave.
        const body = createRef<Group>();
        await untilCommitted(farm);
        const renderer = await create(
            <WorldProvider world={farm.world}>
                <group ref={body}>
                    <CharacterView entity={character} />
                </group>
            </WorldProvider>,
        );
        onTestFinished(() => renderer.unmount());
        const frames = async () => {
            drawn.body = 0;
            await act(async () => {
                await renderer.advanceFrames(3, 1 / 60);
            });
        };
        const findGraves = () =>
            renderer.scene.findAll(
                (node) => node.instance.name === fallenGraveName,
            );
        const graves = () => findGraves().length;
        const graveAt = () => {
            const grave = findGraves()[0].instance;
            return grave.getWorldPosition(new Vector3());
        };

        await frames();
        expect(drawn.body).toBeGreaterThan(0);
        expect(graves()).toBe(0);

        await act(async () => {
            dealDamage(requireAuthority(farm.world), character, {
                amount: 999,
            });
            stepSeconds(farm, 0.05);
        });
        expect(character.has(DownedTrait)).toBe(true);
        await frames();
        expect(drawn.body).toBe(0);
        expect(graves()).toBe(1);

        const fallenAt = graveAt();
        body.current!.position.set(1.5, 0, -2);
        body.current!.rotation.y = 1.2;
        await frames();
        expect(graveAt().distanceTo(fallenAt)).toBeLessThan(1e-6);

        await act(async () => {
            stepSeconds(farm, 7);
        });
        expect(findCharacter(farm.world, player)).toBe(character);
        expect(character.has(DownedTrait)).toBe(false);
        await frames();
        expect(drawn.body).toBeGreaterThan(0);
        expect(graves()).toBe(0);
        await act(async () => renderer.unmount());
    },
);
