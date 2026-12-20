// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { expect, onTestFinished, vi } from "vitest";
import { useMenu, WorldProvider, type ModalProps } from "@spawnite/engine";
import { requireAuthority, setTrait, stepSeconds } from "@spawnite/engine/core";
import { WelcomeBackTrait } from "../../src/farm/closedTime";
import { GuideStep, GuideTrait } from "../../src/farm/guide";
import { MomentsTrait, tourMoments } from "../../src/farm/moments";
import { WelcomeCard } from "../../src/farm/WelcomeCard";
import { it, openSavedFarm, readRecord, type Farmyard } from "./farmyard";

//  A modal lives in the HUD layer, in the canvas; here it draws in place,
//  marked where it asks to hold the world still, which the engine's
//  Frameloop test shows steps nothing. It holds the engine's `cancel` while
//  open, as the engine's own Modal does.
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    function Modal({
        open,
        title,
        pause,
        children,
        actions,
        onCancel,
        onClose,
    }: ModalProps) {
        const cancel = onCancel ?? onClose;
        useEffect(
            () => (open && cancel ? engine.takeCancel(cancel) : undefined),
            [open, cancel],
        );
        return open ? (
            <section
                role="dialog"
                aria-label={title}
                data-pause={pause ? "" : undefined}
            >
                {children}
                {actions}
            </section>
        ) : null;
    }
    return { ...engine, Modal };
});

/** Steps a beat, so the card answers what changed. */
async function settle({ farm }: Pick<Farmyard, "farm">) {
    stepSeconds(farm, 0.1);
    await act(async () => undefined);
}

/** Draws the card over `yard`'s world. */
function draw(yard: Pick<Farmyard, "farm">) {
    const view = render(
        <WorldProvider world={yard.farm.world}>
            <WelcomeCard />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
}

const findCard = () =>
    screen.queryByRole("dialog", { name: "Goals and a book" });

it("greets a returning save once with its next step, after the time-away card, and never a new farm", async ({
    scene,
}) => {
    const fresh = await openSavedFarm(scene, null);
    draw(fresh);
    await settle(fresh);
    expect(findCard()).toBeNull();

    //  A save from before the chapters, its welcome due, as the land
    //  save's step leaves it.
    const record = readRecord(fresh.session);
    const yard = await openSavedFarm(scene, record);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    setTrait(authority, world, GuideTrait, { step: GuideStep.BuildQuay });
    setTrait(authority, world, MomentsTrait, { isWelcomeDue: true });
    setTrait(authority, world, WelcomeBackTrait, { isShown: true });
    draw(yard);
    await settle(yard);
    //  The time-away card stands first, so the two never stack.
    expect(findCard()).toBeNull();

    setTrait(authority, world, WelcomeBackTrait, { isShown: false });
    await settle(yard);
    const card = findCard() ?? expect.unreachable("no welcome");
    expect(card.textContent).toMatch(/Next\s*Build the quay/);
    stepSeconds(yard.farm, 30);
    await act(async () => undefined);
    expect(findCard()).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    await settle(yard);
    expect(findCard()).toBeNull();
    //  Skip counts the three cues taught.
    expect(world.get(MomentsTrait)?.done).toEqual(
        expect.arrayContaining([...tourMoments]),
    );

    const next = await openSavedFarm(scene, readRecord(yard.session));
    draw(next);
    await settle(next);
    expect(findCard()).toBeNull();
}, 60_000);

it("starts the tour on Show me around", async ({ scene }) => {
    const yard = await openSavedFarm(scene, null);
    const { world } = yard.farm;
    setTrait(requireAuthority(world), world, MomentsTrait, {
        isWelcomeDue: true,
    });
    draw(yard);
    await settle(yard);

    fireEvent.click(screen.getByRole("button", { name: "Show me around" }));
    await settle(yard);
    expect(findCard()).toBeNull();
    expect(world.get(MomentsTrait)).toMatchObject({
        isWelcomeDue: false,
        replay: expect.any(Array),
    });
}, 60_000);

it("skips on the engine's cancel and holds the farm's clock while it shows", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    const { world } = yard.farm;
    setTrait(requireAuthority(world), world, MomentsTrait, {
        isWelcomeDue: true,
    });
    draw(yard);
    await settle(yard);
    onTestFinished(() => useMenu.getState().closeMenu());
    const card = findCard() ?? expect.unreachable("no welcome");
    expect(card.hasAttribute("data-pause")).toBe(true);

    act(() => {
        fireEvent.keyDown(window, { code: "Backspace", key: "Backspace" });
    });
    await settle(yard);
    expect(findCard()).toBeNull();
    expect(useMenu.getState().open).toBe(false);
    //  As Skip: the cues counted taught, and no tour started.
    expect(world.get(MomentsTrait)).toMatchObject({
        isWelcomeDue: false,
        done: expect.arrayContaining([...tourMoments]),
        replay: null,
    });

    //  Escape is the menu's alone.
    act(() => useMenu.getState().pressEscape());
    expect(useMenu.getState().open).toBe(true);
}, 60_000);
