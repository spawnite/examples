// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, onTestFinished, vi } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import { it } from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { LessonText } from "../../src/hud/LessonLine";
import { Lesson } from "../../src/hud/lessons";

//  Each lesson drawn with the game's own plugins, since a key no plugin
//  declares throws and takes the page with it.

describe("a lesson's keys", () => {
    it.for(Object.values(Lesson))(
        "draw on the game's own page: %s",
        (lesson, { createTestWorld }) => {
            const { world } = createTestWorld({ plugins: game.plugins });
            const view = render(
                <WorldProvider world={world}>
                    <LessonText lesson={lesson} />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            const line = view.getByLabelText("Lesson");
            expect(line.textContent).not.toBe("");
            //  No cap stands empty.
            for (const cap of line.querySelectorAll("kbd"))
                expect(cap.textContent).not.toBe("");
        },
    );

    it("name the walk's own keys, as the player binds them", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins: game.plugins });
        const view = render(
            <WorldProvider world={world}>
                <LessonText lesson={Lesson.Move} />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        const line = view.getByLabelText("Lesson");
        expect(line.textContent).toMatch(/^Walk with /);
        expect(line.querySelector("kbd")?.textContent).toBe("WASD");
    });

    it("say on a touch screen to open the bag with its button, which no key opens there", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins: game.plugins });
        const readLine = () => {
            const view = render(
                <WorldProvider world={world}>
                    <LessonText lesson={Lesson.Bank} />
                </WorldProvider>,
            );
            const { textContent } = view.getByLabelText("Lesson");
            view.unmount();
            return textContent;
        };
        expect(readLine()).toBe(
            "Open your bag Tab and press Bank all. Banked embers are safe if you're knocked out.",
        );
        onTestFinished(() => {
            vi.unstubAllGlobals();
        });
        vi.stubGlobal("matchMedia", (query: string) => ({
            matches: query === "(pointer: coarse)",
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
        }));
        expect(readLine()).toBe(
            "Open your bag with its button and press Bank all. Banked embers are safe if you're knocked out.",
        );
    });
});
