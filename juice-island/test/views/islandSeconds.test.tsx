// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { Profiler } from "react";
import { afterEach, expect, it } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import { readUnixSeconds, stepWorld } from "@spawnite/engine/core";
import { useIslandSeconds } from "../../src/views/islandSeconds";
import { mountIsland, unmountIslands } from "../hud/islandWorld";

//  The island's trees and grow rings read the room's wall clock each
//  second, and every reader on the page moves to the next second in one
//  commit, rather than in a commit each.

afterEach(unmountIslands);

function Reader({ name }: { name: string }) {
    return <p aria-label={name}>{useIslandSeconds()}</p>;
}

it("moves every reader to the next second in one commit", async () => {
    const { world } = await mountIsland();
    let commits = 0;
    render(
        <Profiler id="island" onRender={() => commits++}>
            <WorldProvider world={world}>
                <Reader name="tree" />
                <Reader name="ring" />
                <Reader name="other ring" />
            </WorldProvider>
        </Profiler>,
    );
    const start = Math.floor(readUnixSeconds(world));
    const before = commits;
    act(() => {
        while (Math.floor(readUnixSeconds(world)) === start) stepWorld(world);
    });
    for (const name of ["tree", "ring", "other ring"])
        expect(screen.getByLabelText(name).textContent).toBe(String(start + 1));
    expect(commits - before).toBe(1);
});
