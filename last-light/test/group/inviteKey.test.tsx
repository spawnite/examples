// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, onTestFinished, vi } from "vitest";
import { Vector3 } from "three";
import { useMenu, WorldProvider } from "@spawnite/engine";
import {
    HealthTrait,
    readUnixSeconds,
    requireAuthority,
    writeCommand,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    setUnixSeconds,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { findPlayerGroup } from "../../src/group/group";
import {
    GroupCue,
    readLiveOffers,
    useGroupCue,
} from "../../src/group/GroupCue";
import { groups } from "../../src/group/groups.plugin";
import { readRoster } from "../../src/group/membership";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { openNight } from "../night/scene";

//  I acts on what the HUD drew, since the world can move between the draw
//  and the press: it invites only the player the drawn cue names while
//  the look still names them, and answers only the invitation the card
//  shows. The look is
//  mocked, since the test mounts no camera; the HUD draws in place, and
//  the engine's input records each action's press.
const look = vi.hoisted(() => ({ target: null as unknown }));
const pressed = vi.hoisted(() => new Map<unknown, () => void>());
vi.mock("../../src/group/lookInvite", () => ({
    readLookedPlayer: () => look.target,
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Panel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    useAction: (
        action: unknown,
        { onPress }: { onPress?: () => void; enabled?: boolean },
    ) => {
        if (onPress) pressed.set(action, onPress);
    },
}));

it(
    "invites with I only the player both the drawn cue and the look name, and nobody under the map",
    { timeout: 30_000 },
    async () => {
        const night = await openNight({ second: cycleSeconds - nightSeconds });
        const seat = (name: string, x: number): PlayerEntity =>
            addPlayer(night.world, {
                name,
                account: name,
                controlled: spawnBareCharacter(night.world, {
                    position: new Vector3(x, 0, 0),
                    facing: 0,
                    health: HealthTrait.schema,
                }),
            });
        seat("ada", 2);
        const ben = seat("ben", 4);
        const cy = seat("cy", 6);
        night.step(0.5);
        look.target = ben;
        const view = render(
            <WorldProvider world={night.world}>
                <GroupCue />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        onTestFinished(() =>
            useGroupCue.setState({ answer: null, isCovered: false }),
        );
        onTestFinished(() => useMenu.setState({ open: false }));
        expect(view.getByText("Invite ben to your group")).toBeTruthy();
        const press = async () => {
            act(() => pressed.get(groups.actions.invite)?.());
            await act(async () => night.step(1));
        };
        //  The camera turns to cy before the cue draws again: cy was never
        //  named, and ben is no longer looked at.
        look.target = cy;
        await press();
        expect(findPlayerGroup(night.world, "ada")).toBeFalsy();
        //  The map covers the cue.
        look.target = ben;
        act(() => useGroupCue.setState({ isCovered: true }));
        await press();
        expect(findPlayerGroup(night.world, "ada")).toBeFalsy();
        act(() => useGroupCue.setState({ isCovered: false }));
        //  The engine's menu covers the play.
        act(() => useMenu.setState({ open: true }));
        await press();
        expect(findPlayerGroup(night.world, "ada")).toBeFalsy();
        act(() => useMenu.setState({ open: false }));
        await press();
        const group = findPlayerGroup(night.world, "ada");
        expect(
            group && readRoster(group).invitations.map((each) => each.player),
        ).toEqual(["ben"]);
    },
);

it(
    "invites nobody with I while the drawn HUD shows an answer, though it has run out",
    { timeout: 30_000 },
    async () => {
        const night = await openNight({ second: cycleSeconds - nightSeconds });
        const seat = (name: string, x: number): PlayerEntity =>
            addPlayer(night.world, {
                name,
                account: name,
                controlled: spawnBareCharacter(night.world, {
                    position: new Vector3(x, 0, 0),
                    facing: 0,
                    health: HealthTrait.schema,
                }),
            });
        seat("ada", 2);
        const ben = seat("ben", 4);
        night.step(0.5);
        look.target = ben;
        const now = readUnixSeconds(night.world);
        useGroupCue.setState({
            answer: {
                line: "No answer came: try once more.",
                untilSeconds: now + 2,
            },
        });
        onTestFinished(() => useGroupCue.setState({ answer: null }));
        const view = render(
            <WorldProvider world={night.world}>
                <GroupCue />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        expect(view.getByText("No answer came: try once more.")).toBeTruthy();
        //  The answer runs out before the HUD draws again.
        setUnixSeconds(night.world, now + 5);
        act(() => pressed.get(groups.actions.invite)?.());
        await act(async () => night.step(1));
        expect(findPlayerGroup(night.world, "ada")).toBeFalsy();
    },
);

it(
    "answers with I and P only the invitation the card shows, not the next one a lapse brought up",
    { timeout: 30_000 },
    async () => {
        const night = await openNight({ second: cycleSeconds - nightSeconds });
        const seat = (name: string, x: number): PlayerEntity =>
            addPlayer(night.world, {
                name,
                account: name,
                controlled: spawnBareCharacter(night.world, {
                    position: new Vector3(x, 0, 0),
                    facing: 0,
                    health: HealthTrait.schema,
                }),
            });
        const ada = seat("ada", 2);
        const ben = seat("ben", 4);
        const cy = seat("cy", 6);
        night.step(0.5);
        const inviteAda = (from: PlayerEntity) =>
            writeCommand(requireAuthority(night.world), from, {
                command: groups.commands.invite,
                payload: { player: ada },
            });
        const sentAt = readUnixSeconds(night.world);
        inviteAda(ben);
        night.step(0.5);
        setUnixSeconds(night.world, sentAt + 10);
        inviteAda(cy);
        night.step(0.5);
        const view = render(
            <WorldProvider world={night.world}>
                <GroupCue />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        onTestFinished(() =>
            useGroupCue.setState({ answer: null, isCovered: false }),
        );
        onTestFinished(() => useMenu.setState({ open: false }));
        expect(
            view.getByRole("alertdialog", {
                name: "ben invites you to their group",
            }),
        ).toBeTruthy();
        //  Under the engine's menu, neither key touches the card's offer.
        act(() => useMenu.setState({ open: true }));
        act(() => pressed.get(groups.actions.invite)?.());
        act(() => pressed.get(groups.actions.decline)?.());
        await act(async () => night.step(0.5));
        act(() => useMenu.setState({ open: false }));
        expect(findPlayerGroup(night.world, "ada")).toBeFalsy();
        expect(
            readLiveOffers(night.world, ada).map(
                (each) => each.leaderName || each.from,
            ),
        ).toEqual(["ben", "cy"]);
        //  Ben's lapses before the card draws again; cy's waits behind it.
        setUnixSeconds(night.world, sentAt + 61);
        act(() => pressed.get(groups.actions.invite)?.());
        act(() => pressed.get(groups.actions.decline)?.());
        await act(async () => night.step(0.5));
        expect(findPlayerGroup(night.world, "ada")).toBeFalsy();
        expect(
            readLiveOffers(night.world, ada).map(
                (each) => each.leaderName || each.from,
            ),
        ).toEqual(["cy"]);
        //  Once the card draws cy's, P declines it, with the map open over
        //  the HUD, which draws the same card.
        expect(
            view.getByRole("alertdialog", {
                name: "cy invites you to their group",
            }),
        ).toBeTruthy();
        act(() => useGroupCue.setState({ isCovered: true }));
        act(() => pressed.get(groups.actions.decline)?.());
        await act(async () => night.step(0.5));
        expect(readLiveOffers(night.world, ada)).toEqual([]);
        //  Ben asks again, and I accepts it with the map still open.
        inviteAda(ben);
        await act(async () => night.step(0.5));
        expect(
            view.getByRole("alertdialog", {
                name: "ben invites you to their group",
            }),
        ).toBeTruthy();
        act(() => pressed.get(groups.actions.invite)?.());
        await act(async () => night.step(0.5));
        expect(findPlayerGroup(night.world, "ada")).toBe(
            findPlayerGroup(night.world, "ben"),
        );
    },
);
