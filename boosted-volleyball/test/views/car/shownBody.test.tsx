// @vitest-environment jsdom
import { useLoading, useLoadingHold } from "@spawnite/engine";
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BodyFile, useBodyFiles } from "../../../src/hud/carPreview/bodyFiles";
import { CarBody } from "../../../src/views/car/carBodies";
import { useShownBody } from "../../../src/views/car/shownBody";

//  A worn skin still on its way holds the loading screen a short while, and
//  nothing once the player is in.

vi.mock("@spawnite/engine", async (load) => ({
    ...(await load<typeof import("@spawnite/engine")>()),
    useLoadingHold: vi.fn(),
}));

afterEach(() => {
    useLoading.setState(useLoading.getInitialState());
    useBodyFiles.setState(useBodyFiles.getInitialState(), true);
});

it("holds only a loading screen for a worn skin, never a page the player opens", () => {
    const setFile = (file: BodyFile) =>
        act(() =>
            useBodyFiles.setState({
                files: {
                    [CarBody.ApexGt]: { file, isFetched: false, read: 1 },
                },
            }),
        );
    const isHeld = () => vi.mocked(useLoadingHold).mock.lastCall?.[1];
    useLoading.setState({ mountedScene: "court", covered: true });
    setFile(BodyFile.Loading);
    const { result } = renderHook(() => useShownBody(CarBody.ApexGt));
    expect(result.current).toBe(CarBody.RallyBuggy);
    expect(isHeld()).toBe(true);
    setFile(BodyFile.Failed);
    expect(isHeld()).toBe(false);
    // Asked again as the player comes Home, while the Garage opens.
    act(() => useLoading.setState({ covered: false, isChanging: true }));
    setFile(BodyFile.Loading);
    expect(isHeld()).toBe(false);
    setFile(BodyFile.Ready);
    expect(result.current).toBe(CarBody.ApexGt);
});
