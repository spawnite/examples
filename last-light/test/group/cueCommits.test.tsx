// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { Profiler, type ReactNode } from "react";
import { expect, it, onTestFinished, vi } from "vitest";
import { Vector3 } from "three";
import { WorldProvider } from "@spawnite/engine";
import {
    HealthTrait,
    readTickRate,
    readUnixSeconds,
    requireAuthority,
    writeCommand,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { addPlayer, spawnBareCharacter } from "@spawnite/engine/testing";
import { GroupCue, useGroupCue } from "../../src/group/GroupCue";
import { useGroupPanel } from "../../src/group/GroupPanel";
import { groups } from "../../src/group/groups.plugin";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { openNight, type NightScene } from "../night/scene";

//  The group's cue draws again only when what it shows changes: a player
//  alone pays no commit a second for it, while a countdown it shows still
//  ticks each second. The look is mocked, since the test mounts no camera,
//  and the HUD draws in place.
const look = vi.hoisted(() => ({ target: null as unknown }));
vi.mock("../../src/group/lookInvite", () => ({
    readLookedPlayer: () => look.target,
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Panel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    useAction: () => undefined,
}));

/** A night's world with each named player seated 2 m apart, ada first as
 *  the page's own player, and the cue mounted under a profiler that keeps
 *  the whole second of each commit. */
async function mountCue(names: readonly string[]) {
    const night = await openNight({ second: cycleSeconds - nightSeconds });
    const seated = names.map((name, index): PlayerEntity =>
        addPlayer(night.world, {
            name,
            account: name,
            controlled: spawnBareCharacter(night.world, {
                position: new Vector3(2 + index * 2, 0, 0),
                facing: 0,
                health: HealthTrait.schema,
            }),
        }),
    );
    night.step(0.5);
    const commits: number[] = [];
    const view = render(
        <Profiler
            id="group cue"
            onRender={() =>
                commits.push(Math.floor(readUnixSeconds(night.world)))
            }
        >
            <WorldProvider world={night.world}>
                <GroupCue />
            </WorldProvider>
        </Profiler>,
    );
    onTestFinished(view.unmount);
    onTestFinished(() =>
        useGroupCue.setState({ answer: null, isCovered: false }),
    );
    onTestFinished(() => useGroupPanel.setState({ isOpen: false }));
    onTestFinished(() => {
        look.target = null;
    });
    return { night, seated, view, commits };
}

/** Steps `night` `seconds` a tick at a time, each tick its own commit, as
 *  a frame's. */
function stepTicks(night: NightScene, seconds: number) {
    const tick = 1 / readTickRate(night.world);
    for (let at = 0; at < seconds * readTickRate(night.world); at++)
        act(() => night.step(tick));
}

it(
    "commits nothing over ten still seconds for a player alone with no invitation",
    { timeout: 30_000 },
    async () => {
        const { night, commits } = await mountCue(["ada"]);
        const mounted = commits.length;
        stepTicks(night, 10);
        expect(commits.slice(mounted)).toEqual([]);
    },
);

it(
    "commits once a second while a countdown shows, and the countdown ticks each second",
    { timeout: 30_000 },
    async () => {
        const { night, seated, view, commits } = await mountCue(["ada", "ben"]);
        const [ada, ben] = seated;
        writeCommand(requireAuthority(night.world), ada, {
            command: groups.commands.invite,
            payload: { player: ben },
        });
        stepTicks(night, 1);
        const readCountdown = () =>
            view
                .getByRole("status")
                .textContent?.match(/^Waiting for ben, (\d+) s/)?.[1];
        const first = Number(readCountdown());
        expect(first).toBeGreaterThan(10);
        const from = commits.length;
        const shown: number[] = [];
        for (let second = 0; second < 10; second++) {
            stepTicks(night, 1);
            shown.push(Number(readCountdown()));
        }
        //  One commit in each of the ten seconds, as the countdown moves,
        //  and none besides.
        const ticked = commits.slice(from);
        expect(ticked).toHaveLength(10);
        expect(new Set(ticked).size).toBe(10);
        expect(shown).toEqual(
            Array.from({ length: 10 }, (_, index) => first - 1 - index),
        );
    },
);

it(
    "ends an answer's line at its own moment with one commit, and none while it stands",
    { timeout: 30_000 },
    async () => {
        const { night, view, commits } = await mountCue(["ada"]);
        //  Half a second into a whole second, since an answer's 5 s from
        //  its moment can end anywhere in one.
        const until = Math.floor(readUnixSeconds(night.world)) + 2.5;
        act(() =>
            useGroupCue.setState({
                answer: { line: "ben did not join", untilSeconds: until },
            }),
        );
        expect(view.getByRole("status").textContent).toBe("ben did not join");
        const from = commits.length;
        const tick = 1 / readTickRate(night.world);
        for (
            let left = 3 * readTickRate(night.world);
            left > 0 && readUnixSeconds(night.world) < until;
            left--
        ) {
            expect(view.queryByRole("status")).not.toBeNull();
            act(() => night.step(tick));
        }
        //  Gone on the first tick at or past its moment, though that tick
        //  is in the same whole second.
        expect(readUnixSeconds(night.world)).toBeGreaterThanOrEqual(until);
        expect(Math.floor(readUnixSeconds(night.world))).toBe(
            Math.floor(until),
        );
        expect(view.queryByRole("status")).toBeNull();
        expect(commits.length - from).toBe(1);
        stepTicks(night, 5);
        expect(commits.length - from).toBe(1);
    },
);

it(
    "commits nothing for a countdown under an answer or the open window, and shows it ticking once uncovered",
    { timeout: 60_000 },
    async () => {
        const { night, seated, view, commits } = await mountCue(["ada", "ben"]);
        const [ada, ben] = seated;
        writeCommand(requireAuthority(night.world), ada, {
            command: groups.commands.invite,
            payload: { player: ben },
        });
        stepTicks(night, 1);
        const readLine = () => view.queryByRole("status")?.textContent ?? null;
        expect(readLine()).toMatch(/^Waiting for ben, \d+ s$/);
        //  An answer stands over the countdown for 3 s.
        const until = Math.floor(readUnixSeconds(night.world)) + 3;
        act(() =>
            useGroupCue.setState({
                answer: { line: "Invited cy", untilSeconds: until },
            }),
        );
        expect(readLine()).toBe("Invited cy");
        const underAnswer = commits.length;
        const tick = 1 / readTickRate(night.world);
        for (
            let left = 3 * readTickRate(night.world);
            left > 0 && Math.floor(readUnixSeconds(night.world) + tick) < until;
            left--
        )
            act(() => night.step(tick));
        expect(commits.length).toBe(underAnswer);
        act(() => night.step(tick));
        expect(readLine()).toMatch(/^Waiting for ben, \d+ s$/);
        //  The window covers it.
        act(() => useGroupPanel.setState({ isOpen: true }));
        expect(readLine()).toBeNull();
        const underWindow = commits.length;
        stepTicks(night, 5);
        expect(commits.length).toBe(underWindow);
        act(() => useGroupPanel.setState({ isOpen: false }));
        const shut = readLine();
        stepTicks(night, 1);
        expect(readLine()).toMatch(/^Waiting for ben, \d+ s$/);
        expect(readLine()).not.toBe(shut);
        //  The map covers it.
        act(() => useGroupCue.setState({ isCovered: true }));
        const underMap = commits.length;
        stepTicks(night, 5);
        expect(commits.length).toBe(underMap);
        act(() => useGroupCue.setState({ isCovered: false }));
        expect(readLine()).toMatch(/^Waiting for ben, \d+ s$/);
        //  An answer that runs out under the window draws nothing there,
        //  and the window shuts onto the countdown.
        act(() =>
            useGroupCue.setState({
                answer: {
                    line: "Invited cy",
                    untilSeconds: Math.floor(readUnixSeconds(night.world)) + 2,
                },
            }),
        );
        act(() => useGroupPanel.setState({ isOpen: true }));
        const answerUnderWindow = commits.length;
        stepTicks(night, 4);
        expect(commits.length).toBe(answerUnderWindow);
        act(() => useGroupPanel.setState({ isOpen: false }));
        expect(readLine()).toMatch(/^Waiting for ben, \d+ s$/);
    },
);

it(
    "commits nothing for a look that changes while the cue is hidden, under an answer or under an invitation's card",
    { timeout: 60_000 },
    async () => {
        const { night, seated, view, commits } = await mountCue([
            "ada",
            "ben",
            "cy",
        ]);
        const [ada, ben, cy] = seated;
        const readLine = () => view.queryByRole("status")?.textContent ?? null;
        look.target = ben;
        stepTicks(night, 0.5);
        expect(readLine()).toMatch(/^Invite ben to your group/);
        //  Under the map the look turns to cy, who shows once it lifts.
        act(() => useGroupCue.setState({ isCovered: true }));
        let from = commits.length;
        look.target = cy;
        stepTicks(night, 0.5);
        expect(commits.length).toBe(from);
        act(() => useGroupCue.setState({ isCovered: false }));
        expect(readLine()).toMatch(/^Invite cy to your group/);
        //  Under an answer it turns to ben, who shows once it runs out.
        const until = Math.floor(readUnixSeconds(night.world)) + 2;
        act(() =>
            useGroupCue.setState({
                answer: { line: "cy did not join", untilSeconds: until },
            }),
        );
        from = commits.length;
        look.target = ben;
        stepTicks(night, 0.5);
        expect(commits.length).toBe(from);
        stepTicks(night, 2);
        expect(readLine()).toMatch(/^Invite ben to your group/);
        //  Under ben's invitation to ada, a look turned each tick draws
        //  nothing: at most the card's countdown, once, in ten ticks.
        writeCommand(requireAuthority(night.world), ben, {
            command: groups.commands.invite,
            payload: { player: ada },
        });
        stepTicks(night, 1);
        expect(readLine()).toBeNull();
        from = commits.length;
        const tick = 1 / readTickRate(night.world);
        for (let turn = 0; turn < 10; turn++) {
            look.target = turn % 2 === 0 ? cy : ben;
            act(() => night.step(tick));
        }
        expect(commits.length - from).toBeLessThanOrEqual(1);
    },
);
