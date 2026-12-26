import { act, render } from "@testing-library/react";
import { Suspense } from "react";
import { expect, it, vi } from "vitest";
import { Night } from "../../src/night/Night";
import { loadWardenParts } from "../../src/weapons/wardenZones";

//  `<Night>` waits on the warden's parts before it mounts the night's
//  entity. The entity and the views are stood in for, since only the wait
//  is read here. The setup holds the parts, as a room does.

vi.mock("@spawnite/engine", async (importActual) => ({
    ...(await importActual<typeof import("@spawnite/engine")>()),
    Entity: () => <p>night</p>,
    Views: () => null,
}));
vi.mock("../../src/weapons/wardenZones", { spy: true });

const night = (
    <Suspense fallback={<p>loading</p>}>
        <Night />
    </Suspense>
);

it("mounts at once where the parts are held", () => {
    expect(render(night).container.textContent).toBe("night");
});

it("waits for the parts a page is loading, then mounts", async () => {
    const parts: { land?: () => void } = {};
    vi.mocked(loadWardenParts).mockReturnValue(
        new Promise<void>((resolve) => (parts.land = resolve)),
    );
    const { container } = await act(async () => render(night));
    expect(container.textContent).toBe("loading");
    await act(async () => parts.land?.());
    expect(container.textContent).toBe("night");
});
