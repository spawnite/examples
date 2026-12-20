// @vitest-environment jsdom
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { weaponIds } from "../../src/weapons/arms";
import { GunFinish } from "../../src/weapons/gunFinish";
import { WarmHeldGuns } from "../../src/weapons/WarmHeldGuns";

//  The warm-up holds a hidden copy of every gun in every finish twice: once
//  in another player's hand, which draws through the instanced copies, and
//  once as the local player's own hand draws it, plain, so neither a
//  keeper in view nor the player's own first draw of a finished gun waits
//  on its program.

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        WarmCopies: ({
            children,
            held = false,
        }: {
            children: ReactNode;
            held?: boolean;
        }) => <div data-held={String(held)}>{children}</div>,
    };
});

vi.mock("../../src/weapons/HeldGunModel", () => ({
    HeldGunModel: ({ gun, finish }: { gun: string; finish: GunFinish }) => (
        <i data-gun={gun} data-finish={finish} />
    ),
}));

/** The guns and finishes one set of copies holds. */
function readCopies(set: Element | null) {
    return [...(set?.querySelectorAll("i") ?? [])]
        .map((copy) => `${copy.dataset.finish} ${copy.dataset.gun}`)
        .sort();
}

it("holds every gun in every finish both in another player's hand and as the local player's own hand draws it", () => {
    const { container } = render(<WarmHeldGuns />);
    const every = Object.values(GunFinish)
        .flatMap((finish) => weaponIds.map((gun) => `${finish} ${gun}`))
        .sort();
    expect(readCopies(container.querySelector('[data-held="true"]'))).toEqual(
        every,
    );
    expect(readCopies(container.querySelector('[data-held="false"]'))).toEqual(
        every,
    );
});
