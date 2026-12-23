// @vitest-environment node
import { holdTestTempo } from "../tempo";
import { act, create } from "@react-three/test-renderer";
import { StrictMode, useEffect } from "react";
import type { Entity } from "@spawnite/engine";
import {
    SpriteShadowCasting,
    type CharacterSpriteProps,
} from "@spawnite/engine/2d";
import { afterEach, expect, it, vi } from "vitest";
import { ComboTrait, comboTuning } from "../../../src/combat/combo";
import { WeaponCue, weaponCueBeat } from "../../../src/combat/views/Combo";
import { swordLayerProps } from "../../../src/combat/views/Swordplay";
import { WeaponTrait } from "../../../src/combat/weapons";

holdTestTempo();

//  A sprite the engine mounts beside another of its entity's, mid-walk,
//  starts on that one's frame. So the cue's copy mounts only while a combo
//  runs and still shows the sword's frame.

const entity = { id: "player" } as unknown as Entity;
let combo = { stacks: 0, secondsLeft: 0 };
type SpriteProps = CharacterSpriteProps<string>;
/** The cue sprites mounted now. */
let mounted = 0;
let drawn: SpriteProps | undefined;

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    readTrait: (_entity: Entity, trait: unknown) =>
        trait === ComboTrait
            ? combo
            : trait === WeaponTrait
              ? { isDrawn: true }
              : undefined,
    useWorldRead: (read: () => unknown) => read(),
    Emitter: () => null,
}));

vi.mock("@spawnite/engine/2d", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/2d")>()),
    CharacterSprite: (props: SpriteProps) => {
        useEffect(() => {
            mounted += 1;
            return () => {
                mounted -= 1;
            };
        }, []);
        drawn = props;
        return null;
    },
}));

afterEach(() => {
    combo = { stacks: 0, secondsLeft: 0 };
    mounted = 0;
    drawn = undefined;
});

it("draws the cue's sprite only while a combo runs, flashing on a beat after its first stack", async () => {
    //  Strict, as the game's root is, so a render run twice counts once.
    const view = () => (
        <StrictMode>
            <WeaponCue entity={entity} layer={swordLayerProps} />
        </StrictMode>
    );
    const update = async (next: typeof combo) => {
        combo = next;
        await act(async () => renderer.update(view()));
    };
    const renderer = await create(view());
    expect(mounted).toBe(0);

    const { stackSeconds } = comboTuning;
    await update({ stacks: 1, secondsLeft: stackSeconds });
    expect(mounted).toBe(1);
    //  A layer of the body, so the lit cue takes none of its stand-in plane.
    expect(drawn).toMatchObject({
        ...swordLayerProps,
        castShadow: SpriteShadowCasting.Layer,
    });
    expect(drawn?.opacity).toBeGreaterThan(0);
    //  The first stack flashes nothing: the count the copy mounted with.
    expect(drawn?.flash?.plays).toBe(0);

    const beat = weaponCueBeat.beatSeconds[0];
    await update({ stacks: 1, secondsLeft: stackSeconds - beat - 0.01 });
    expect(drawn?.flash?.plays).toBe(1);

    //  Lost, then a new combo's first stack: drawn again, still no flash.
    await update({ stacks: 0, secondsLeft: 0 });
    expect(mounted).toBe(0);
    await update({ stacks: 1, secondsLeft: stackSeconds });
    expect(mounted).toBe(1);
    expect(drawn?.flash?.plays).toBe(1);
    await act(async () => renderer.unmount());
});
