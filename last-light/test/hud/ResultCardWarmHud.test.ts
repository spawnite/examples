import { expect, it } from "vitest";
import { ResultTone } from "../../src/hud/resultCard";
import {
    readFitScale,
    warmCards,
    warmPlates,
} from "../../src/hud/ResultCardWarmHud";

it("warms the result card in each look it takes: a raised rise, an unfinished night, and a lost one with its cause and its bell's rest", () => {
    const [held, unfinished, lost] = warmCards;

    expect(held.tone).toBe(ResultTone.Held);
    expect(held.seal.isRaised).toBe(true);
    expect(unfinished.title).toBe("The night ended unfinished");
    expect(lost.tone).toBe(ResultTone.Lost);
    expect(lost.cause).toBeDefined();
    expect(lost.rest?.seconds).toBe(600);
});

it("warms the night's result plate in both its looks: a held rise with its unlocked cards, its list and the player's own row, and a lost night with no pay", () => {
    const [held, lost] = warmPlates;

    expect(held?.card.tone).toBe(ResultTone.Held);
    expect(held?.plate.unlocks.length).toBeGreaterThan(0);
    expect(held?.plate.rows.some(({ isOwn }) => isOwn)).toBe(true);
    expect(held?.plate.rows.length).toBeGreaterThan(1);
    expect(lost?.card.tone).toBe(ResultTone.Lost);
    expect(lost?.card.cause).toBeDefined();
    expect(lost?.plate.rows.every(({ pot }) => pot === null)).toBe(true);
});

it("warms the standings in both their looks: the Pine's ranked columns, and a player alone's own numbers on the plate", () => {
    const pine = warmCards.at(-1);
    expect(pine?.title).toBe("The Pine held");
    expect(pine?.standings?.columns?.length).toBe(3);
    expect(pine?.markLines?.length).toBeGreaterThan(0);
    const alone = warmPlates.at(-1);
    expect(alone?.plate.own?.length).toBe(3);
    expect(
        warmPlates[0]?.plate.rows.some(({ leads }) => leads.length > 0),
    ).toBe(true);
});

it("draws each card whole on a screen shorter or narrower than it, scaled down to fit, and at its own size where it fits", () => {
    expect(readFitScale(1020, 900, 3440, 1440)).toBe(1);
    expect(readFitScale(1020, 900, 568, 240)).toBe(240 / 900);
    expect(readFitScale(360, 900, 320, 568)).toBe(568 / 900);
    expect(readFitScale(0, 0, 320, 568)).toBe(1);
});
