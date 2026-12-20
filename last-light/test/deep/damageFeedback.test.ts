// @vitest-environment node
import { dealDamage, requireAuthority } from "@spawnite/engine/core";
import { expect, it } from "vitest";
import { game } from "../../src/game";
import type { HitReactionContext } from "@spawnite/engine/damage-feedback";
import {
    chooseWoodsmanHitClip,
    readWoodsmanHealth,
    woodsmanHeavierBy,
} from "../../src/deep/damageFeedback";
import { openDeep } from "./scene";

//  Last Light's damage feedback: the engine's plugin among the game's,
//  reading the character's health for low health, and none once the player
//  lies knocked out, whose frame the knockout's grey draws instead.

it("lists the engine's damage feedback in the HUD's red, with a short edge flash and no stagger", () => {
    const plugin = game.plugins.find(({ name }) => name === "damage-feedback");
    //  The engine defaults to a full flash at 0.165 and full shake at 0.2.
    //  A shade's blow takes 0.1. The engine defaults to 0.5 coverage and
    //  a 0.5 s fade. The options omit callbacks.
    expect(plugin?.options).toEqual({
        indicator: { color: "#e2483d", thickness: 22 },
        flash: {
            fullShare: 0.1,
            color: "#e2483d",
            coverage: 0.3,
            fadeSeconds: 0.3,
        },
        hitReaction: { heavyClips: false, heavierBy: 0.0625 },
        lowHealth: { color: "#e2483d" },
        shake: { fullShare: 0.1 },
    });
});

//  The plugin's options leave out its function options, so these cases call
//  the chooser the game lists rather than read it from the plugin.
it("plays a woodsman's flinch on the engine's side and variant at a quarter of its weight", () => {
    const context = {
        clip: "hit-react-left-2",
        weight: 0.8,
        isHeavy: false,
    } as HitReactionContext;
    expect(chooseWoodsmanHitClip(context)).toEqual({
        clip: "hit-react-left-2",
        weight: 0.2,
    });
});

it("plays no flinch for a blow that names no side", () => {
    const context = {
        clip: null,
        weight: 1,
        isHeavy: false,
    } as HitReactionContext;
    expect(chooseWoodsmanHitClip(context)).toBeNull();
});

it("lets a shade's blow cut a graze's flinch inside the cooldown, as the engine's weights do, and not an equal blow", () => {
    //  The engine cuts a flinch inside its 0.3 s cooldown only for a blow
    //  heavier by `heavierBy`, compared on the chooser's weights. Its
    //  weight for a 100-health body: 0.5 + 0.5 x share / 0.15, so about
    //  0.567 for a 0.02 graze and 0.833 for a shade's 0.1 blow.
    const chosen = (weight: number) =>
        chooseWoodsmanHitClip({
            clip: "hit-react-front",
            weight,
            isHeavy: false,
        } as HitReactionContext)?.weight ?? 0;
    const cuts = (first: number, next: number, heavierBy: number) =>
        next >= first + heavierBy - 1e-9;
    const graze = 0.5 + (0.5 * 0.02) / 0.15;
    const shadeBlow = 0.5 + (0.5 * 0.1) / 0.15;
    //  At the engine's unscaled 0.25, no quartered weight could cut.
    expect(cuts(chosen(graze), chosen(shadeBlow), 0.25)).toBe(false);
    expect(cuts(chosen(graze), chosen(shadeBlow), woodsmanHeavierBy)).toBe(
        true,
    );
    expect(cuts(chosen(shadeBlow), chosen(shadeBlow), woodsmanHeavierBy)).toBe(
        false,
    );
});

it("reads a standing woodsman's health, and none once knocked out", async () => {
    const deepScene = await openDeep();
    const { character } = deepScene.join("ada", 0, 0);
    dealDamage(requireAuthority(deepScene.world), character, { amount: 80 });
    deepScene.step(0.1);
    expect(readWoodsmanHealth(character)).toEqual({
        current: 20,
        maximum: 100,
    });
    dealDamage(requireAuthority(deepScene.world), character, { amount: 20 });
    deepScene.step(0.1);
    expect(readWoodsmanHealth(character)).toBeNull();
});
