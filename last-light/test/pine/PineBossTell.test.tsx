// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { CoreLayers, WorldProvider } from "@spawnite/engine";
import { CastingTrait } from "@spawnite/engine/abilities";
import {
    addTrait,
    box,
    HealthTrait,
    removeTrait,
    requireAuthority,
    spawn,
} from "@spawnite/engine/core";
import { afterEach, expect, it } from "vitest";
import type { BufferAttribute, Mesh, MeshBasicMaterial } from "three";
import { pineBossSlam } from "../../src/night/claw";
import { dawnSeconds } from "../../src/night/clock";
import { ShadeKind, ShadeTrait } from "../../src/night/shades";
import { PineBossTrait } from "../../src/pine/eventTrait";
import { PineBossTell } from "../../src/pine/PineBossTell";
import { openNight } from "../night/scene";

//  The Pine's boss's slam drawn on the ground through its tell: the ring
//  at its reach while it winds the slam up, and nothing otherwise, lying
//  on the ground alone even where a solid as tall as the Pine's trunk
//  stands inside its reach.

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
    await unmount?.();
    unmount = undefined;
});

it("draws the slam's reach in red through its wind-up, and nothing for another cast or none", async () => {
    const night = await openNight({ second: dawnSeconds + 60 });
    const authority = requireAuthority(night.world);
    const boss = spawn(authority, {
        position: [10, 0, 10],
        traits: [
            ShadeTrait({ kind: ShadeKind.Guardian }),
            PineBossTrait({ kneels: 0 }),
            HealthTrait({ current: 500, maximum: 500 }),
        ],
    });
    const renderer = await create(
        <WorldProvider world={night.world}>
            <PineBossTell />
        </WorldProvider>,
    );
    unmount = () => renderer.unmount();
    const rings = () =>
        renderer.scene
            .findAll((node) => node.type === "Mesh")
            .map((node) => node.instance as Mesh);
    const frames = () => act(() => renderer.advanceFrames(2, 1 / 60));

    await frames();
    expect(rings()).toEqual([]);

    addTrait(authority, boss, CastingTrait, {
        ability: "hound-bite",
        castSeconds: 1,
    });
    await frames();
    expect(rings()).toEqual([]);

    removeTrait(authority, boss, CastingTrait);
    addTrait(authority, boss, CastingTrait, {
        ability: pineBossSlam.name,
        castSeconds: pineBossSlam.settings.castSeconds,
    });
    await frames();
    const [edge] = rings();
    expect(edge).toBeDefined();
    //  Its radius is the slam's reach, `readSlamTell`'s, which
    //  `bossRules.test.ts` covers.
    expect((edge.material as MeshBasicMaterial).color.getHexString()).toBe(
        "e2483d",
    );

    removeTrait(authority, boss, CastingTrait);
    await frames();
    expect(rings()).toEqual([]);
});

it("lays the slam's rings on the ground where a trunk stands on their edge, never up the trunk", async () => {
    const night = await openNight({ second: dawnSeconds + 60 });
    const authority = requireAuthority(night.world);
    const boss = spawn(authority, {
        position: [10, 0, 10],
        traits: [
            ShadeTrait({ kind: ShadeKind.Guardian }),
            PineBossTrait({ kneels: 0 }),
            HealthTrait({ current: 500, maximum: 500 }),
        ],
    });
    //  A solid as tall as the Pine's trunk on the slam's 4 m edge, as the
    //  trunk stands where the boss strikes the tree, on the ground's own
    //  layer, where a placed model's copies stand.
    spawn(authority, {
        position: [14, 0, 10],
        collider: {
            shape: box({ size: [1.5, 30, 1.5] }),
            collisionLayer: CoreLayers.ground,
        },
    });
    night.step(0.1);
    const renderer = await create(
        <WorldProvider world={night.world}>
            <PineBossTell />
        </WorldProvider>,
    );
    unmount = () => renderer.unmount();
    addTrait(authority, boss, CastingTrait, {
        ability: pineBossSlam.name,
        castSeconds: pineBossSlam.settings.castSeconds,
    });
    //  A frame mounts the rings, the next lays them.
    await act(() => renderer.advanceFrames(2, 1 / 60));
    await act(() => renderer.advanceFrames(2, 1 / 60));
    const rings = renderer.scene
        .findAll((node) => node.type === "Mesh")
        .map((node) => node.instance as Mesh);
    expect(rings.length).toBeGreaterThan(0);
    for (const ring of rings) {
        const positions = ring.geometry.getAttribute(
            "position",
        ) as BufferAttribute;
        let highest = -Infinity;
        for (let i = 0; i < positions.count; i++)
            highest = Math.max(highest, positions.getY(i));
        //  The meadow is flat round the boss: every point within a hand's
        //  height of its feet.
        expect(highest).toBeLessThan(0.5);
    }
});
