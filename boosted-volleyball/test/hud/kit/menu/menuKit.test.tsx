// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { watchMenuHighlights } from "../../../../src/hud/kit/menu/highlights";
import { GamepadButton } from "@spawnite/engine";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    KeyHints,
    MainButton,
    MainState,
    MenuRow,
    MenuPress,
    menuPresses,
    QuestionPlate,
    QuietButton,
    SegmentForm,
    Segmented,
    Tile,
    type SegmentOption,
} from "../../../../src/hud/kit/menu";
import { readFocusStop } from "../../../../src/hud/kit/menu/Segmented";

afterEach(cleanup);

it("keeps focus for the keyboard when the mouse moves onto a locked row", () => {
    const stop = watchMenuHighlights();
    const root = document.documentElement;
    try {
        const { getByRole } = render(
            <>
                <MenuRow title="Practice" onPress={vi.fn()} />
                <MenuRow title="Play Ranked" isLocked onPress={vi.fn()} />
            </>,
        );
        const practice = getByRole("button", { name: "Practice" });
        const ranked = getByRole("button", { name: "Play Ranked" });
        practice.focus();
        fireEvent.keyDown(practice, { key: "ArrowDown", code: "ArrowDown" });
        expect(root).not.toHaveAttribute("data-ss-pointer");
        fireEvent.pointerMove(ranked, { pointerType: "mouse" });
        expect(root).toHaveAttribute("data-ss-pointer");
        expect(document.activeElement).toBe(practice);
        fireEvent.keyDown(practice, { key: "ArrowUp", code: "ArrowUp" });
        expect(root).not.toHaveAttribute("data-ss-pointer");
        fireEvent.pointerDown(practice, { pointerType: "mouse" });
        expect(root).toHaveAttribute("data-ss-pointer");
    } finally {
        stop();
    }
    expect(root).not.toHaveAttribute("data-ss-pointer");
});

enum Skill {
    Rookie = "rookie",
    Casual = "casual",
    Pro = "pro",
}

const skills: readonly SegmentOption<Skill>[] = [
    { value: Skill.Rookie, label: "Rookie" },
    { value: Skill.Casual, label: "Casual" },
    { value: Skill.Pro, label: "Pro" },
];

function SkillPick({
    onChange,
    isReadOnly = false,
    form,
}: {
    onChange: (skill: Skill) => void;
    isReadOnly?: boolean;
    form?: SegmentForm;
}) {
    const [skill, setSkill] = useState(Skill.Casual);
    return (
        <Segmented
            label="Bot skill"
            options={skills}
            value={skill}
            onChange={(next) => {
                setSkill(next);
                onChange(next);
            }}
            readOnly={isReadOnly ? { who: "Leader picks" } : null}
            form={form}
        />
    );
}

function readRadios(container: HTMLElement) {
    return [...container.querySelectorAll<HTMLButtonElement>("[role=radio]")];
}

describe("the segmented control", () => {
    it("is one radio group whose chosen choice is its one focus stop", () => {
        const { container } = render(<SkillPick onChange={vi.fn()} />);
        const group = container.querySelector("[role=radiogroup]");
        expect(group?.getAttribute("aria-label")).toBe("Bot skill");
        expect(
            readRadios(container).map((radio) => [
                radio.textContent,
                radio.getAttribute("aria-checked"),
                radio.tabIndex,
            ]),
        ).toEqual([
            ["Rookie", "false", -1],
            ["Casual", "true", 0],
            ["Pro", "false", -1],
        ]);
    });

    it("applies the next choice on an arrow key and keeps the focus on it", () => {
        const onChange = vi.fn();
        const { container } = render(<SkillPick onChange={onChange} />);
        const [, casual] = readRadios(container);
        casual.focus();
        fireEvent.keyDown(casual, { key: "ArrowRight" });
        expect(onChange).toHaveBeenLastCalledWith(Skill.Pro);
        const [, , pro] = readRadios(container);
        expect(document.activeElement).toBe(pro);
        expect(pro.getAttribute("aria-checked")).toBe("true");
        //  Past the end the choice stays.
        fireEvent.keyDown(pro, { key: "ArrowRight" });
        expect(onChange).toHaveBeenCalledTimes(1);
    });

    it("steps from a hovered choice, which takes the one stop until the focus leaves", () => {
        const onChange = vi.fn();
        const { container, getByRole } = render(
            <>
                <SkillPick onChange={onChange} />
                <button type="button">Elsewhere</button>
            </>,
        );
        const [rookie, casual] = readRadios(container);
        //  A hover focuses the unchosen Rookie, as the kit's hover does.
        act(() => rookie.focus());
        expect([rookie.tabIndex, casual.tabIndex]).toEqual([0, -1]);
        fireEvent.keyDown(rookie, { key: "ArrowRight" });
        expect(onChange).toHaveBeenLastCalledWith(Skill.Casual);
        //  Back on Rookie, then away: the chosen value is the stop again.
        act(() => readRadios(container)[0].focus());
        act(() => getByRole("button", { name: "Elsewhere" }).focus());
        expect(readRadios(container).map((radio) => radio.tabIndex)).toEqual([
            -1, 0, -1,
        ]);
    });

    it("wires the choices of a new form and of new options", () => {
        const onChange = vi.fn();
        const options = (last: string): readonly SegmentOption<string>[] => [
            { value: "rookie", label: "Rookie" },
            { value: "casual", label: "Casual" },
            { value: last, label: last },
        ];
        const draw = (form: SegmentForm, last: string) => (
            <Segmented
                label="Bot skill"
                options={options(last)}
                value="casual"
                onChange={onChange}
                form={form}
            />
        );
        const { container, rerender } = render(draw(SegmentForm.Track, "pro"));
        rerender(draw(SegmentForm.Stepper, "pro"));
        let radios = readRadios(container);
        expect(radios.map((radio) => radio.tabIndex)).toEqual([-1, 0, -1]);
        fireEvent.keyDown(radios[1], { key: "ArrowRight" });
        expect(onChange).toHaveBeenLastCalledWith("pro");
        rerender(draw(SegmentForm.Stepper, "expert"));
        radios = readRadios(container);
        expect(radios[2].textContent).toBe("expert");
        fireEvent.keyDown(radios[1], { key: "ArrowRight" });
        expect(onChange).toHaveBeenLastCalledWith("expert");
    });

    it("shows a reader the value and who picks, and takes no press", () => {
        const onChange = vi.fn();
        const { container } = render(
            <SkillPick onChange={onChange} isReadOnly />,
        );
        expect(container.textContent).toContain("Leader picks");
        const radios = readRadios(container);
        expect(radios.every((radio) => radio.disabled)).toBe(true);
        expect(radios[1].getAttribute("aria-checked")).toBe("true");
        fireEvent.keyDown(radios[1], { key: "ArrowLeft" });
        expect(onChange).not.toHaveBeenCalled();
    });
});

describe("the stepper", () => {
    it("steps its one value with the arrows, which are no focus stop", () => {
        const onChange = vi.fn();
        const { container, getByRole } = render(
            <SkillPick onChange={onChange} form={SegmentForm.Stepper} />,
        );
        const next = getByRole("button", { name: "Bot skill: next" });
        const previous = getByRole("button", { name: "Bot skill: previous" });
        expect([next.tabIndex, previous.tabIndex]).toEqual([-1, -1]);
        fireEvent.click(next);
        expect(onChange).toHaveBeenLastCalledWith(Skill.Pro);
        const radios = readRadios(container);
        expect(document.activeElement).toBe(radios[2]);
        //  At the last value the next arrow is closed.
        expect(next.hasAttribute("disabled")).toBe(true);
        fireEvent.click(previous);
        expect(onChange).toHaveBeenLastCalledWith(Skill.Casual);
    });
});

describe("the focus rule", () => {
    it.each([
        [SegmentForm.Track, 0, 1, 0],
        [SegmentForm.Track, 2, 1, 2],
        [SegmentForm.Track, -1, 1, 1],
        [SegmentForm.Stepper, 0, 1, 1],
        [SegmentForm.Stepper, 2, 1, 1],
        [SegmentForm.Stepper, -1, 2, 2],
    ])(
        "a %s with the focus landed on %i and %i chosen stops on %i",
        (form, landed, chosen, stop) => {
            expect(readFocusStop(form, landed, chosen)).toBe(stop);
        },
    );
});

describe("the stepper focus", () => {
    const options: readonly SegmentOption<Skill>[] = skills;
    const draw = (value: Skill, onChange: (skill: Skill) => void) => (
        <Segmented
            label="Bot skill"
            options={options}
            value={value}
            onChange={onChange}
            form={SegmentForm.Stepper}
        />
    );

    it("follows the shown value when it changes from outside", () => {
        const { container, rerender } = render(draw(Skill.Casual, vi.fn()));
        act(() => readRadios(container)[1].focus());
        rerender(draw(Skill.Pro, vi.fn()));
        const radios = readRadios(container);
        expect(document.activeElement).toBe(radios[2]);
        expect(radios.map((radio) => radio.tabIndex)).toEqual([-1, -1, 0]);
    });

    it("stays on the shown value when the pad lands on a hidden choice", () => {
        const onChange = vi.fn();
        const { container, rerender } = render(draw(Skill.Casual, onChange));
        const [, casual, pro] = readRadios(container);
        act(() => casual.focus());
        //  The engine's d-pad clicks the next choice, then focuses it.
        act(() => {
            pro.click();
            pro.focus();
        });
        expect(onChange).toHaveBeenLastCalledWith(Skill.Pro);
        expect(document.activeElement).toBe(casual);
        //  Declined: nothing changes, the focus stays on Casual.
        rerender(draw(Skill.Casual, onChange));
        expect(document.activeElement).toBe(readRadios(container)[1]);
        //  Applied: the focus follows the shown value.
        rerender(draw(Skill.Pro, onChange));
        expect(document.activeElement).toBe(readRadios(container)[2]);
    });

    it("stays on the shown value while a change waits", () => {
        const onChange = vi.fn();
        const { container } = render(draw(Skill.Casual, onChange));
        const [, casual] = readRadios(container);
        act(() => casual.focus());
        fireEvent.keyDown(casual, { key: "ArrowRight" });
        expect(onChange).toHaveBeenLastCalledWith(Skill.Pro);
        expect(document.activeElement).toBe(casual);
    });
});

describe("the picture tile", () => {
    it("draws the picture with its words on the band", () => {
        const { container } = render(
            <Tile
                art={<svg data-art="" />}
                title="Smash"
                line="10 shots"
                onPress={vi.fn()}
            />,
        );
        expect(
            container.querySelector(".ss-k-tile-art [data-art]"),
        ).not.toBeNull();
        expect(container.querySelector(".ss-k-tile")).not.toHaveClass(
            "is-poster",
        );
        expect(container.querySelector(".ss-k-tile-band")?.textContent).toBe(
            "Smash10 shots",
        );
    });

    it("marks focused and locked tiles as posters", () => {
        const { container } = render(
            <>
                <Tile
                    art={<svg />}
                    title="Learn to play"
                    isPoster
                    showFocus
                    onPress={vi.fn()}
                />
                <Tile
                    art={<svg />}
                    title="Dig"
                    isPoster
                    isLocked
                    onPress={vi.fn()}
                />
            </>,
        );
        const [focused, locked] = container.querySelectorAll(".ss-k-tile");
        expect(focused).toHaveClass("is-poster", "is-focused");
        expect(locked).toHaveClass("is-poster", "is-locked");
    });

    it("keeps the lock and the reason on a locked picture tile", () => {
        const { container, getByRole } = render(
            <Tile
                art={<svg data-art="" />}
                title="Wall read"
                line="Solo only"
                isLocked
                onPress={vi.fn()}
            />,
        );
        expect(
            getByRole("button", { name: "Wall read, Solo only" }),
        ).toBeDisabled();
        const band = container.querySelector(".ss-k-tile-band");
        expect(band?.querySelector(".ss-k-lock")).not.toBeNull();
        expect(band?.textContent).toContain("Solo only");
        expect(
            container.querySelector(".ss-k-tile-art [data-art]"),
        ).not.toBeNull();
    });

    it("reads out what a tile is about after its title, and draws it nowhere", () => {
        const { getByRole, container } = render(
            <Tile
                art={<svg />}
                title="Flight course"
                about="Fly through rings against the clock."
                onPress={vi.fn()}
            />,
        );
        expect(
            getByRole("button", {
                name: "Flight course, Fly through rings against the clock.",
            }),
        ).toBeInTheDocument();
        expect(container.textContent).not.toContain("Fly through rings");
    });

    it("reads out its drawn line between its title and what it is about", () => {
        const { getByRole } = render(
            <Tile
                art={<svg />}
                title="Dig"
                line="3 shots"
                about="Lift it over."
                onPress={vi.fn()}
            />,
        );
        expect(
            getByRole("button", { name: "Dig, 3 shots, Lift it over." }),
        ).toBeInTheDocument();
    });
});

describe("the mode row", () => {
    it("lets a searched mode take focus without offering another press", () => {
        const onPress = vi.fn();
        const { getByRole } = render(
            <MenuRow title="Play Ranked" isSearched onPress={onPress} />,
        );
        const row = getByRole("button", { name: "Play Ranked" });
        row.focus();
        expect(row).toHaveFocus();
        row.click();
        expect(onPress).not.toHaveBeenCalled();
        expect(row.querySelector("kbd")).toBeNull();
        expect(row).toHaveClass("is-current");
    });
});

describe("the main button", () => {
    it("locks the named action during a search without repeating the strip", () => {
        const onPress = vi.fn();
        const { getByRole, queryByRole } = render(
            <MainButton
                label="Play again"
                state={MainState.Searching}
                onPress={onPress}
            />,
        );
        const button = getByRole("button", { name: "Play again" });
        button.click();
        expect(onPress).not.toHaveBeenCalled();
        expect(button).toBeDisabled();
        expect(button.querySelector(".ss-k-lock")).toBeTruthy();
        expect(queryByRole("status")).toBeNull();
    });
    it("turns gray with its words alone where the page already shows why, with no lock and no place for one", () => {
        const onPress = vi.fn();
        const { container, getByRole } = render(
            <MainButton
                label="Quick Play"
                state={MainState.Muted}
                onPress={onPress}
            />,
        );
        const button = getByRole("button", { name: "Quick Play" });
        button.click();
        expect(onPress).not.toHaveBeenCalled();
        expect(button).toBeDisabled();
        expect(button).toHaveClass("is-muted");
        expect(button).not.toHaveClass("is-locked");
        expect(button.querySelector(".ss-k-lock")).toBeNull();
        expect(button.querySelector(".ss-k-confirm")).toBeNull();
        expect(button).toHaveTextContent(/^Quick Play$/);
        expect(container.querySelector("output")).toBeNull();
    });
    it("says why it is locked on a plate above it and takes no press", () => {
        const onPress = vi.fn();
        const { container, getByRole } = render(
            <MainButton
                label="Play ranked"
                state={MainState.Locked}
                reason="Ranked is offline right now"
                onPress={onPress}
            />,
        );
        const reason = container.querySelector("output.ss-k-plate");
        expect(reason?.textContent).toBe("Ranked is offline right now");
        const button = getByRole("button", { name: "Play ranked" });
        expect(button.hasAttribute("disabled")).toBe(true);
        expect(button.querySelector(".ss-k-lock")).not.toBeNull();
    });
});

describe("the question plate", () => {
    it("opens with the focus on the safe answer", () => {
        const { getByRole } = render(
            <QuestionPlate
                title="Leave the party?"
                line="The others stay in the party."
                safe={{ label: "Stay", onPress: vi.fn() }}
                other={{ label: "Leave party", onPress: vi.fn() }}
            />,
        );
        expect(document.activeElement).toBe(
            getByRole("button", { name: "Stay" }),
        );
    });
});

describe("the presses", () => {
    it("names Back as Backspace and the pad's East, never Escape", () => {
        expect(menuPresses[MenuPress.Back]).toEqual({
            code: "Backspace",
            pad: GamepadButton.East,
        });
        const { container } = render(
            <KeyHints hints={[{ press: MenuPress.Back, label: "Back" }]} />,
        );
        expect(container.querySelector("kbd")?.getAttribute("aria-label")).toBe(
            "Backspace",
        );
    });

    it("moves the focus to the part under the pointer while one is mounted", () => {
        const { getByRole, unmount } = render(
            <>
                <QuietButton label="Back to setup" onPress={vi.fn()} />
                <QuietButton label="Invite" isLocked onPress={vi.fn()} />
            </>,
        );
        const back = getByRole("button", { name: "Back to setup" });
        act(() => {
            back.dispatchEvent(
                new MouseEvent("pointerover", { bubbles: true }),
            );
        });
        expect(document.activeElement).toBe(back);
        //  A locked part never takes it.
        const invite = getByRole("button", { name: "Invite" });
        act(() => {
            invite.dispatchEvent(
                new MouseEvent("pointerover", { bubbles: true }),
            );
        });
        expect(document.activeElement).toBe(back);
        unmount();
        //  With no part mounted, the document's listener is gone.
        const other = document.createElement("button");
        other.className = "ss-k-hit";
        document.body.append(other);
        other.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
        expect(document.activeElement).not.toBe(other);
        other.remove();
    });

    it("shows Invite's shortcut in place of a confirm cap even after focus", () => {
        const { getByRole } = render(
            <QuietButton
                label="Invite"
                shortcut={MenuPress.Invite}
                onPress={vi.fn()}
            />,
        );
        const invite = getByRole("button", { name: "Invite" });
        expect(invite.querySelector("kbd")).toHaveTextContent("I");
        invite.focus();
        expect(invite.querySelectorAll("kbd")).toHaveLength(1);
        expect(invite.querySelector("kbd")).toHaveTextContent("I");
    });

    it("speaks a button's line after its label", () => {
        const { getByRole } = render(
            <>
                <QuietButton
                    label="Leave party"
                    line="Go to your own lobby"
                    onPress={vi.fn()}
                />
                <MainButton
                    label="Rematch"
                    line="A new match for everyone who stayed"
                    onPress={vi.fn()}
                />
            </>,
        );
        expect(
            getByRole("button", { name: "Leave party, Go to your own lobby" }),
        ).toBeTruthy();
        expect(
            getByRole("button", {
                name: "Rematch, A new match for everyone who stayed",
            }),
        ).toBeTruthy();
    });
});
