// @vitest-environment node
import { expect } from "vitest";
import {
    dumpKey,
    ModelTrait,
    ScenePathTrait,
    TransformTrait,
} from "@spawnite/engine";
import { it } from "@spawnite/engine/testing";
import { ShadeKind, ShadeTrait } from "../../src/night/shades";
import { SiegeShadeTrait } from "../../src/night/siege";
import { nameMet } from "./shotMet";

//  The first session's miss line names what a shot's crosshair met: a
//  creature by its siege role or its kind, the keeper, a drawn thing by its model or scene
//  path, anything else by the traits it holds, and a key no entity holds
//  any more.

it("names a creature by its kind, the keeper, a drawn thing by its model or path, and the rest by its traits", ({
    world,
}) => {
    const shade = world.spawn(ShadeTrait({ kind: ShadeKind.Shade }));
    const keeper = world.spawn();
    const rock = world.spawn(ModelTrait({ name: "rock-large" }));
    const fence = world.spawn(ScenePathTrait({ path: "camp/fence-2" }));
    const solid = world.spawn(TransformTrait());

    const named = (entity: typeof shade) =>
        nameMet(world, dumpKey(world, entity), keeper);
    expect(named(shade)).toBe(`${dumpKey(world, shade)}, a shade`);
    expect(named(keeper)).toBe(`${dumpKey(world, keeper)}, the keeper`);
    expect(named(rock)).toBe(`${dumpKey(world, rock)}, rock-large`);
    expect(named(fence)).toBe(`${dumpKey(world, fence)}, camp/fence-2`);
    expect(named(solid)).toBe(
        `${dumpKey(world, solid)}, unnamed, holding spawnite:transform`,
    );
});

it("names a creature by its siege role before its body's kind", ({ world }) => {
    const biter = world.spawn(
        ShadeTrait({ kind: ShadeKind.Shade }),
        SiegeShadeTrait({ isFlameBiter: true }),
    );

    expect(nameMet(world, dumpKey(world, biter), undefined)).toBe(
        `${dumpKey(world, biter)}, a flame-biter`,
    );
});

it("says a key no entity holds is gone", ({ world }) => {
    const shade = world.spawn(ShadeTrait({ kind: ShadeKind.Shade }));
    const key = dumpKey(world, shade);
    shade.destroy();

    expect(nameMet(world, key, undefined)).toBe(`${key}, gone`);
});
