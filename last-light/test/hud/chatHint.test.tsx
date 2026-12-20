// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ChatField } from "../../src/hud/ChatField";

//  The chat key's hint stands only while it is needed: for a newcomer, and
//  for a while after another player's message lands.

const page = vi.hoisted(() => ({
    isNew: false,
    messages: [] as { id: number; isOwn: boolean }[],
}));

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    TextChat: ({ idleHint }: { idleHint?: ReactNode }) => <div>{idleHint}</div>,
    InputPrompt: () => <kbd>Enter</kbd>,
    useTextChat: () => ({ messages: page.messages }),
    useWorldRead: () => page.isNew,
}));

beforeEach(() => {
    vi.useFakeTimers();
    page.isNew = false;
    page.messages = [];
});
afterEach(() => vi.useRealTimers());

const isHintShown = (view: ReturnType<typeof render>) =>
    view.queryByText("Chat") !== null;

it("shows the chat key to a newcomer", () => {
    page.isNew = true;
    const view = render(<ChatField />);
    expect(isHintShown(view)).toBe(true);
    view.unmount();
});

it("hides it at rest, and shows it for ten seconds after another player's message lands", () => {
    const view = render(<ChatField />);
    expect(isHintShown(view)).toBe(false);
    page.messages = [{ id: 1, isOwn: true }];
    view.rerender(<ChatField />);
    expect(isHintShown(view)).toBe(false);
    page.messages = [...page.messages, { id: 2, isOwn: false }];
    view.rerender(<ChatField />);
    expect(isHintShown(view)).toBe(true);
    act(() => {
        vi.advanceTimersByTime(9_000);
    });
    expect(isHintShown(view)).toBe(true);
    act(() => {
        vi.advanceTimersByTime(1_500);
    });
    expect(isHintShown(view)).toBe(false);
    view.unmount();
});
