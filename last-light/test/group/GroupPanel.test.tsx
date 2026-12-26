// @vitest-environment jsdom
import { act, fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, onTestFinished, vi } from "vitest";
import { Vector3 } from "three";
import { WorldProvider } from "@spawnite/engine";
import {
    HealthTrait,
    readUnixSeconds,
    requireAuthority,
    sendCommand,
    spawn,
    writeCommand,
} from "@spawnite/engine/core";
import {
    addPlayer,
    setTraitForTest,
    spawnBareCharacter,
    type WritableEntity,
} from "@spawnite/engine/testing";
import { findPlayerGroup } from "../../src/group/group";
import { GroupsView, useGroupPanel } from "../../src/group/GroupPanel";
import { groups } from "../../src/group/groups.plugin";
import { GroupViewTrait, readLocalGroupView } from "../../src/group/view";
import { PackedCard } from "../../src/lantern/PackedCard";
import { SiegeTrait } from "../../src/night/siege";
import { readTestGroup, spawnTestLantern } from "./fixtures";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { openNight } from "../night/scene";

//  The group's window on a player's page: it mounts with the game, opens
//  on its action, and shows a player in no group what they can do. The
//  window, the HUD and its panels draw in place.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Window: ({ open, children }: { open: boolean; children?: ReactNode }) =>
        open ? <div>{children}</div> : null,
    Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Panel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

it(
    "keeps the game's own children, and opens for a player in no group",
    { timeout: 30_000 },
    async () => {
        const night = await openNight({ second: cycleSeconds - nightSeconds });
        addPlayer(night.world, {
            name: "ada",
            account: "ada",
            controlled: spawnBareCharacter(night.world, {
                position: new Vector3(62, 0, 0),
                facing: 0,
                health: HealthTrait.schema,
            }),
        });
        addPlayer(night.world, {
            name: "ben",
            account: "ben",
            controlled: spawnBareCharacter(night.world, {
                position: new Vector3(64, 0, 0),
                facing: 0,
                health: HealthTrait.schema,
            }),
        });
        night.step(0.5);
        const view = render(
            <WorldProvider world={night.world}>
                <GroupsView>
                    <p>The game's own children</p>
                </GroupsView>
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        onTestFinished(() => useGroupPanel.setState({ isOpen: false }));
        act(() => useGroupPanel.setState({ isOpen: true }));
        //  The plugin's component keeps the game's children, its scenes.
        expect(view.getByText("The game's own children")).toBeTruthy();
        expect(view.getByText(/You are in no group/)).toBeTruthy();
        //  Standing in no home's light, the player has no home to ask at,
        //  and invites another player in the world to form a party.
        expect(
            view.queryByText("Ask to join the home you stand at"),
        ).toBeNull();
        expect(view.getByRole("button", { name: "Invite ben" })).toBeTruthy();
    },
);

it(
    "names in the log a player who has left the group",
    { timeout: 30_000 },
    async () => {
        const night = await openNight({ second: cycleSeconds - nightSeconds });
        const seat = (name: string, x: number) =>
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
        const sendAsBen = (
            command:
                typeof groups.commands.accept | typeof groups.commands.leave,
            payload: object,
        ) => {
            writeCommand(requireAuthority(night.world), ben, {
                command,
                payload,
            } as Parameters<typeof writeCommand>[2]);
            night.step(0.1);
        };
        void sendCommand(night.world, groups.commands.invite, { player: ben });
        night.step(1);
        const group = findPlayerGroup(night.world, "ada");
        expect(group).toBeTruthy();
        if (group) sendAsBen(groups.commands.accept, { group });
        sendAsBen(groups.commands.leave, {});
        //  Invited again, ben is out of the rows to invite, and the log
        //  still names him.
        void sendCommand(night.world, groups.commands.invite, { player: ben });
        night.step(1);
        const view = render(
            <WorldProvider world={night.world}>
                <GroupsView />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        onTestFinished(() => useGroupPanel.setState({ isOpen: false }));
        act(() => useGroupPanel.setState({ isOpen: true }));
        //  Ben stands in the world still, so the log names him, not
        //  "someone", though he is no member now.
        const text = view.container.textContent;
        expect(text).toContain("ben joined");
        expect(text).toContain("ben left");
        //  A party with no home reads no level; with one, the home's.
        expect(text).toContain("No home planted yet.");
        expect(text).not.toContain("Level");
        act(() => {
            if (group)
                spawnTestLantern(night.world, {
                    group,
                    position: [400, 0, 0],
                });
            night.step(0.5);
        });
        expect(view.container.textContent).toContain("Level 1. ");
    },
);

it(
    "lists the members first, then the players to invite, and shows the leader's setting as a switch",
    { timeout: 30_000 },
    async () => {
        const night = await openNight({ second: cycleSeconds - nightSeconds });
        const seat = (name: string, x: number) =>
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
        seat("cy", 5);
        night.step(0.5);
        void sendCommand(night.world, groups.commands.invite, { player: ben });
        night.step(1);
        const group = findPlayerGroup(night.world, "ada");
        expect(group).toBeTruthy();
        if (group)
            writeCommand(requireAuthority(night.world), ben, {
                command: groups.commands.accept,
                payload: { group },
            });
        night.step(1);
        const view = render(
            <WorldProvider world={night.world}>
                <GroupsView />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        onTestFinished(() => useGroupPanel.setState({ isOpen: false }));
        act(() => useGroupPanel.setState({ isOpen: true }));
        const text = view.container.textContent ?? "";
        expect(text).toContain("2 of 8");
        //  Members come before the players to invite, and cy, outside the
        //  group, has a small Invite at the end of the row.
        expect(text.indexOf("ben")).toBeLessThan(
            text.indexOf("Players to invite"),
        );
        expect(text.indexOf("Players to invite")).toBeLessThan(
            text.indexOf("cy"),
        );
        expect(view.getByRole("button", { name: "Invite cy" })).toBeTruthy();
        //  The one setting says its state, and the bell, every member's,
        //  takes none.
        expect(
            view.queryByRole("switch", { name: "Members may ring the bell" }),
        ).toBeNull();
        expect(
            view
                .getByRole("switch", { name: "Members may invite" })
                .getAttribute("aria-checked"),
        ).toBe("false");
    },
);

it(
    "tells the inviter of the join for 5 s of the world's clock",
    { timeout: 30_000 },
    async () => {
        const night = await openNight({ second: cycleSeconds - nightSeconds });
        const seat = (name: string, x: number) =>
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
        const view = render(
            <WorldProvider world={night.world}>
                <GroupsView />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        void sendCommand(night.world, groups.commands.invite, { player: ben });
        act(() => night.step(1));
        const group = findPlayerGroup(night.world, "ada");
        expect(group).toBeTruthy();
        if (group)
            writeCommand(requireAuthority(night.world), ben, {
                command: groups.commands.accept,
                payload: { group },
            });
        act(() => night.step(1));
        expect(view.container.textContent).toContain("ben joined your group");
        act(() => night.step(6));
        expect(view.container.textContent).not.toContain(
            "ben joined your group",
        );
    },
);

it(
    "keeps the search box while a search stands, though the list falls to those beside",
    { timeout: 30_000 },
    async () => {
        const night = await openNight({ second: cycleSeconds - nightSeconds });
        const seat = (name: string, x: number) =>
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
        for (const [at, name] of ["ben", "cy", "dee", "eve"].entries())
            seat(name, 3 + at * 0.5);
        seat("maya", 60);
        night.step(0.5);
        const view = render(
            <WorldProvider world={night.world}>
                <GroupsView />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        onTestFinished(() => useGroupPanel.setState({ isOpen: false }));
        act(() => useGroupPanel.setState({ isOpen: true }));
        fireEvent.change(view.getByLabelText("Find a player by name"), {
            target: { value: "maya" },
        });
        act(() => {
            fireEvent.click(view.getByRole("button", { name: "Invite maya" }));
        });
        act(() => night.step(1));
        //  Maya is invited, four are left to invite, and the search for
        //  her still stands, so its box stays to clear it.
        expect(view.container.textContent).toContain("invited, ");
        expect(view.queryByRole("button", { name: "Invite maya" })).toBeNull();
        const field = view.getByLabelText("Find a player by name");
        fireEvent.change(field, { target: { value: "" } });
        for (const name of ["ben", "cy", "dee", "eve"])
            expect(
                view.getByRole("button", { name: `Invite ${name}` }),
            ).toBeTruthy();
    },
);

it(
    "shows no metres of a player outside the group, and lists those beside by name, whoever stands nearer",
    { timeout: 30_000 },
    async () => {
        const night = await openNight({ second: cycleSeconds - nightSeconds });
        const seat = (name: string, x: number) =>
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
        //  zoe stands nearer than cy, and both within the look's reach;
        //  maya stands far past it. lookInvite.test.ts reads the height.
        seat("zoe", 3.4);
        seat("cy", 5.9);
        seat("maya", 60);
        night.step(0.5);
        const view = render(
            <WorldProvider world={night.world}>
                <GroupsView />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        onTestFinished(() => useGroupPanel.setState({ isOpen: false }));
        act(() => useGroupPanel.setState({ isOpen: true }));
        const listed = () =>
            view
                .getAllByRole("button", { name: /^Invite / })
                .map((button) => button.getAttribute("aria-label"));
        expect(listed()).toEqual(["Invite cy", "Invite zoe"]);
        expect(view.container.textContent).not.toMatch(/\d m\b/);
        //  A search still finds the far player, and says no metres either.
        fireEvent.change(view.getByLabelText("Find a player by name"), {
            target: { value: "may" },
        });
        expect(listed()).toEqual(["Invite maya"]);
        expect(view.container.textContent).not.toMatch(/\d m\b/);
    },
);

it(
    "drops a lapsed invitation on the world's clock before the room's sweep, and revokes the one after it",
    { timeout: 30_000 },
    async () => {
        const night = await openNight({ second: cycleSeconds - nightSeconds });
        const seat = (name: string, x: number) =>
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
        void sendCommand(night.world, groups.commands.invite, { player: ben });
        night.step(2);
        void sendCommand(night.world, groups.commands.invite, { player: cy });
        night.step(1);
        const view = render(
            <WorldProvider world={night.world}>
                <GroupsView />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        onTestFinished(() => useGroupPanel.setState({ isOpen: false }));
        act(() => useGroupPanel.setState({ isOpen: true }));
        //  The page's copy of the view, as the room last sent it: Ben's
        //  invitation lapsed a moment ago, before the room's sweep drops it.
        act(() =>
            setTraitForTest(
                ada as unknown as WritableEntity,
                GroupViewTrait,
                (sent) => ({
                    ...sent,
                    invitations: sent.invitations.map((each) => ({
                        ...each,
                        untilSeconds:
                            each.player === "ben"
                                ? readUnixSeconds(night.world) - 0.01
                                : each.untilSeconds,
                    })),
                }),
            ),
        );
        //  The view still lists Ben's invitation, yet the window offers
        //  him again and no longer counts him down.
        expect(
            readLocalGroupView(night.world)?.invitations.map(
                (each) => each.player,
            ),
        ).toEqual(["ben", "cy"]);
        expect(view.getByRole("button", { name: "Invite ben" })).toBeTruthy();
        expect(
            view.queryByRole("button", { name: "Revoke ben's invitation" }),
        ).toBeNull();
        act(() => {
            fireEvent.click(
                view.getByRole("button", { name: "Revoke cy's invitation" }),
            );
        });
        await act(async () => night.step(1));
        //  The revoke named Cy's place, so Cy's invitation is the one gone.
        expect(view.container.textContent).toContain("Invitation revoked.");
        expect(
            readLocalGroupView(night.world)?.invitations.map(
                (each) => each.player,
            ),
        ).toEqual(["ben"]);
    },
);

it(
    "says once that the group's night holds the player's join, and drops it when the join lands",
    { timeout: 30_000 },
    async () => {
        const night = await openNight({ second: cycleSeconds - nightSeconds });
        const seat = (name: string, x: number) =>
            addPlayer(night.world, {
                name,
                account: name,
                controlled: spawnBareCharacter(night.world, {
                    position: new Vector3(x, 0, 0),
                    facing: 0,
                    health: HealthTrait.schema,
                }),
            });
        const ada = seat("ada", 0);
        const cy = seat("cy", 3);
        night.step(0.5);
        const authority = requireAuthority(night.world);
        const home = spawnTestLantern(night.world, {
            leader: "cy",
            position: [40, 0, 0],
        });
        const siege = spawn(authority, {
            traits: [SiegeTrait({ lantern: home, isSettled: false })],
        });
        writeCommand(authority, cy, {
            command: groups.commands.invite,
            payload: { player: ada },
        });
        night.step(1);
        const view = render(
            <WorldProvider world={night.world}>
                <GroupsView />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        onTestFinished(() => useGroupPanel.setState({ isOpen: false }));
        act(() => useGroupPanel.setState({ isOpen: true }));
        act(() => {
            fireEvent.click(view.getByRole("button", { name: "Accept" }));
        });
        await act(async () => night.step(1));
        const held = "Your join lands when that group's night settles.";
        expect(view.container.textContent?.split(held).length).toBe(2);
        setTraitForTest(siege as WritableEntity, SiegeTrait, {
            ...siege.get(SiegeTrait)!,
            isSettled: true,
        });
        act(() => night.step(1.5));
        expect(findPlayerGroup(night.world, "ada")).toBe(readTestGroup(home));
        expect(view.container.textContent).not.toContain(held);
    },
);

it(
    "shows the old home's notice for 8 s after a join packs it, and keeps it as a row in the window",
    { timeout: 30_000 },
    async () => {
        const night = await openNight({ second: 60 });
        const seat = (name: string, x: number) =>
            addPlayer(night.world, {
                name,
                account: name,
                controlled: spawnBareCharacter(night.world, {
                    position: new Vector3(x, 0, 0),
                    facing: 0,
                    health: HealthTrait.schema,
                }),
            });
        const ada = seat("ada", 0);
        const cy = seat("cy", 3);
        spawnTestLantern(night.world, { leader: "ada", position: [20, 0, 0] });
        const theirs = spawnTestLantern(night.world, {
            leader: "cy",
            position: [-20, 0, 0],
        });
        night.step(0.5);
        writeCommand(requireAuthority(night.world), cy, {
            command: groups.commands.invite,
            payload: { player: ada },
        });
        night.step(1);
        void sendCommand(night.world, groups.commands.accept, {
            group: readTestGroup(theirs),
        });
        night.step(1);
        expect(findPlayerGroup(night.world, "ada")).toBe(readTestGroup(theirs));
        //  A card's seconds run on the page's clock while it shows.
        vi.useFakeTimers({
            toFake: ["setTimeout", "clearTimeout", "performance"],
        });
        onTestFinished(() => {
            vi.useRealTimers();
        });
        const view = render(
            <WorldProvider world={night.world}>
                <GroupsView />
                <PackedCard />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        onTestFinished(() => useGroupPanel.setState({ isOpen: false }));
        expect(view.container.textContent).toContain("Your old home waits");
        act(() => {
            vi.advanceTimersByTime(7000);
        });
        expect(view.container.textContent).toContain("Your old home waits");
        act(() => {
            vi.advanceTimersByTime(2000);
        });
        expect(view.container.textContent).not.toContain("Your old home waits");
        //  The window keeps the fact: the old home, where it waits, and
        //  what planting it again does.
        act(() => useGroupPanel.setState({ isOpen: true }));
        const text = view.container.textContent;
        expect(text).toContain("Old home");
        expect(text).toContain("Level 1, packed");
        expect(text).toContain("waits packed in its lantern for you alone");
        expect(text).toContain("Leave this group to go back to it");
        //  Back alone, the player's packed home shows its own card. A new
        //  home of one then folds into the same old home on a second join,
        //  which the window's confirm says first, so that pack's notice,
        //  shown once this visit, does not play again; the row stays.
        void sendCommand(night.world, groups.commands.leave, {});
        act(() => night.step(1.3));
        expect(view.container.textContent).toContain("Your home is packed");
        spawnTestLantern(night.world, { leader: "ada", position: [20, 0, 40] });
        act(() => night.step(1));
        writeCommand(requireAuthority(night.world), cy, {
            command: groups.commands.invite,
            payload: { player: ada },
        });
        act(() => night.step(1));
        void sendCommand(night.world, groups.commands.accept, {
            group: readTestGroup(theirs),
        });
        act(() => night.step(1));
        expect(findPlayerGroup(night.world, "ada")).toBe(readTestGroup(theirs));
        expect(view.container.textContent).not.toContain("Your old home waits");
        act(() => useGroupPanel.setState({ isOpen: true }));
        expect(view.container.textContent).toContain("Your old home");
    },
);
