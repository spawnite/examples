// @vitest-environment node
import { holdTestTempo } from "../tempo";
import { act, create } from "@react-three/test-renderer";
import type { Entity } from "@spawnite/engine";
import {
    SpriteShadowCasting,
    type CharacterSpriteProps,
} from "@spawnite/engine/2d";
import { afterEach, expect, it, vi } from "vitest";
import { StaffLayer } from "../../../src/combat/views/Staff";
import {
    playerSheet,
    SwordLayer,
    WeaponRests,
} from "../../../src/combat/views/Swordplay";
import { WeaponName, WeaponTrait } from "../../../src/combat/weapons";

holdTestTempo();

//  A layer over the adventurer's body casts nothing and skips the body's
//  stand-in plane, so the blade stays as lit as the hand that holds it. The
//  combo cue's mode is pinned in WeaponCue.test.tsx, lit.

const entity = { id: "player" } as unknown as Entity;
let drawn: CharacterSpriteProps<string>[] = [];

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    readTrait: (_entity: Entity, trait: unknown) =>
        trait === WeaponTrait
            ? { held: WeaponName.Sword, isDrawn: true, sheathes: 0 }
            : undefined,
    useWorldRead: (read: () => unknown) => read(),
}));

vi.mock("@spawnite/engine/2d", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/2d")>()),
    CharacterSprite: (props: CharacterSpriteProps<string>) => {
        drawn.push(props);
        return null;
    },
}));

afterEach(() => {
    drawn = [];
});

it.each([
    ["sword", () => <SwordLayer entity={entity} />],
    ["scabbard", () => <WeaponRests entity={entity} />],
    [
        "staff",
        () => <StaffLayer entity={entity} sheet={playerSheet} directions={4} />,
    ],
] as const)(
    "draws the %s as a layer of the body's shadow",
    async (_name, view) => {
        const renderer = await create(view());
        expect(drawn.length).toBeGreaterThan(0);
        for (const props of drawn)
            expect(props).toMatchObject({
                castShadow: SpriteShadowCasting.Layer,
                upright: true,
                lean: 0,
            });
        await act(async () => renderer.unmount());
    },
);
