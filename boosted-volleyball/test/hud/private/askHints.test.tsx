// @vitest-environment jsdom
import type { ModalProps } from "@spawnite/engine";
import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { FirstRunPrompt } from "../../../src/hud/home/FirstRunPrompt";
import { LeaveAsk } from "../../../src/hud/private/LeaveAsk";

//  The engine's Modal draws a Back hint at its foot. A dialog that shows the
//  key in Sandshot's own art leaves the engine's out, so the player reads
//  one, and none while Back does nothing.

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    takeCancel: () => () => undefined,
    usePreferredInput: () => "keyboard-and-mouse",
    //  A dialog the test reads in place, with the engine's hint at its foot.
    Modal: ({
        title,
        children,
        onClose,
        onCancel = onClose,
        classNames,
    }: ModalProps) => (
        <dialog open aria-label={title}>
            {children}
            {onCancel && (
                <span data-engine-hint className={classNames?.hint}>
                    Back
                </span>
            )}
        </dialog>
    ),
}));

const nothing = () => undefined;

it.each([
    {
        name: "the ask before a leave",
        dialog: (
            <LeaveAsk
                isOpen
                title="Leave?"
                leaveLabel="Leave"
                onLeave={nothing}
                onStay={nothing}
            />
        ),
    },
    {
        name: "the ask while its press is answered",
        dialog: (
            <LeaveAsk
                isOpen
                isPending
                title="Leave?"
                leaveLabel="Leave"
                onLeave={nothing}
                onStay={nothing}
            />
        ),
    },
    {
        name: "the first run's prompt",
        dialog: <FirstRunPrompt isOpen onStart={nothing} onSkip={nothing} />,
    },
])("leaves the engine's Back hint out of $name", ({ dialog }) => {
    render(dialog);

    expect(document.querySelector("[data-engine-hint]")).toHaveClass("hidden");
});
