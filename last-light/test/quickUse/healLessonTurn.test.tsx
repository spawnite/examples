// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { WorldProvider } from "@spawnite/engine";
import { HealthTrait, requireAuthority, setTrait } from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import { it, spawnBareCharacter } from "@spawnite/engine/testing";
import { afterEach, describe, expect, onTestFinished } from "vitest";
import { HealItem } from "../../src/deep/heals";
import { game } from "../../src/game";
import { Lesson } from "../../src/hud/lessons";
import { useShownLesson } from "../../src/hud/shownLesson";
import { QuickCard } from "../../src/quickUse/QuickCard";

//  The heal lesson's line on the quick item's card: drawn only on the
//  lesson's own turn, which the lesson line keeps with its marks, as
//  test/hud/LessonLine.test.tsx covers, and only while its moment stands.

afterEach(() => {
    useShownLesson.setState(useShownLesson.getInitialState(), true);
});

describe("the heal lesson on the quick item's card", () => {
    it("draws on the heal's turn alone, and not once its moment passed", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: game.plugins });
        const authority = requireAuthority(made.world);
        const character = spawnBareCharacter(made.world, {
            position: { x: 0, y: 0, z: 0 },
            facing: 0,
            health: { current: 50, maximum: 100 },
        });
        addItem(authority, character, { item: HealItem.Bandage, count: 2 });
        made.step();
        const view = render(
            <WorldProvider world={made.world}>
                <QuickCard character={character} height={72} />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        const readHint = () =>
            /to\s+heal/u.test(view.container.textContent ?? "");
        expect(readHint()).toBe(false);
        //  The card reads the world on its next step, as a frame does.
        const turnTo = (lesson: Lesson) =>
            act(() => {
                useShownLesson.setState({ lesson });
                made.step();
            });
        turnTo(Lesson.Runner);
        expect(readHint()).toBe(false);
        turnTo(Lesson.Heal);
        expect(readHint()).toBe(true);
        act(() => {
            setTrait(authority, character, HealthTrait, { current: 100 });
            made.step();
        });
        expect(readHint()).toBe(false);
    });
});
