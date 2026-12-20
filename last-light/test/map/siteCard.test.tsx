// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { expect, onTestFinished, vi } from "vitest";
import { WorldProvider, type Entity } from "@spawnite/engine";
import {
    addTrait,
    defineRoom,
    requireAuthority,
    setTrait,
    spawn,
} from "@spawnite/engine/core";
import { it } from "@spawnite/engine/testing";
import { burntCamps } from "../../src/landmarks/sites";
import { LandmarkSitesTrait } from "../../src/landmarks/sitesTrait";
import { SiteState, SiteStatesTrait } from "../../src/landmarks/siteStates";
import { useSiteCardHere } from "../../src/map/campApproach";

const useCharacter = vi.hoisted(() => vi.fn<() => Entity | undefined>());
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useCharacter,
}));

it("updates the tracker's camp card on the next ledger publication", ({
    createTestWorld,
}) => {
    const { world, step } = createTestWorld({
        room: defineRoom({ tickRate: 20 }),
    });
    const authority = requireAuthority(world);
    const camp = burntCamps[0];
    addTrait(authority, world, LandmarkSitesTrait, { sites: [camp] });
    const ledger = spawn(authority, { traits: [SiteStatesTrait] });
    useCharacter.mockReturnValue(
        spawn(authority, {
            position: [camp.middle.x + 10, 0.5, camp.middle.z],
        }),
    );
    const card = renderHook(useSiteCardHere, {
        wrapper: ({ children }) => (
            <WorldProvider world={world}>{children}</WorldProvider>
        ),
    });
    onTestFinished(() => card.unmount());
    expect(card.result.current.approach).toBeNull();

    act(() => {
        setTrait(authority, ledger, SiteStatesTrait, {
            entries: [
                {
                    site: camp.id,
                    state: SiteState.PatrolReturning,
                    returnAtSeconds: -1,
                    guardianAtSeconds: -1,
                },
            ],
        });
        step();
    });
    expect(card.result.current.approach?.line).toBe("Patrol returning");
});
