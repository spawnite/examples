// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import {
    addOrSetTrait,
    readUnixSeconds,
    requireAuthority,
} from "@spawnite/engine/core";
import { addPlayer } from "@spawnite/engine/testing";
import { OwedPayNotice, owedNoticeSeconds } from "../../src/board/OwedPay";
import { BoardColumn } from "../../src/board/rules";
import {
    BoardFight,
    BoardRankingTrait,
    PineBoardTrait,
    type BoardResults,
} from "../../src/board/traits";
import { HealItem } from "../../src/deep/heals";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { CacheShare } from "../../src/pine/pay";
import { PineEnd } from "../../src/pine/rules";
import { spawn } from "@spawnite/engine/core";
import { openNight } from "../night/scene";

//  A fight's board shows on its end screen alone. A cache the room pays
//  as the player comes back has no end screen, so a notice names it for
//  its seconds on screen and goes, and no board stands anywhere after a
//  fight.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Panel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

const results: BoardResults = {
    fight: BoardFight.Pine,
    end: PineEnd.Held,
    seconds: 702,
    counted: 3,
    columns: [
        {
            column: BoardColumn.Damage,
            lines: [{ name: "Ada", value: 1240 }],
        },
        { column: BoardColumn.Embers, lines: [] },
        { column: BoardColumn.Revives, lines: [] },
    ],
};

async function openWithRanking(owedFromSeconds: number) {
    const night = await openNight({ second: cycleSeconds - nightSeconds + 60 });
    const writer = requireAuthority(night.world);
    const player = addPlayer(night.world, { name: "ada", account: "ada" });
    //  The plaza's board stands on its post, as every page near it reads.
    spawn(writer, {
        traits: [
            PineBoardTrait({
                results,
                mark: { wins: 2, lastWinAtSeconds: 1, leaders: [] },
            }),
        ],
    });
    addOrSetTrait(writer, player, BoardRankingTrait, {
        own: [{ column: BoardColumn.Damage, rank: 1, value: 1240 }],
        embers: 45,
        share: CacheShare.Full,
        roll: [{ item: HealItem.Bandage, count: 2 }],
        stashed: [],
        waiting: [],
        rollTier: "",
        owedFromSeconds,
        results,
        endedAtSeconds: readUnixSeconds(night.world),
    });
    //  The notice's seconds run on the page's clock while it shows.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    onTestFinished(() => {
        vi.useRealTimers();
    });
    const view = render(
        <WorldProvider world={night.world}>
            <OwedPayNotice />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    act(() => night.step(1 / 60));
    return { night, view };
}

describe("the Pine's cache paid on return", () => {
    it(
        "names the cache, the roll and the event for its seconds on screen, then goes",
        { timeout: 30_000 },
        async () => {
            const { night, view } = await openWithRanking(1_764_600_000);
            const text = view.getByRole("status").textContent ?? "";
            expect(text).toContain("Paid as you came back");
            expect(text).toContain("Your full cache: 45 embers");
            expect(text).toContain("Your roll: 2 bandages");
            act(() => night.step(owedNoticeSeconds));
            expect(view.queryByRole("status")).not.toBeNull();
            act(() => {
                vi.advanceTimersByTime(owedNoticeSeconds * 1000);
            });
            expect(view.queryByRole("status")).toBeNull();
        },
    );

    it(
        "shows nothing after a fight the player saw end, at the plaza or anywhere",
        { timeout: 30_000 },
        async () => {
            const { view } = await openWithRanking(-1);
            expect(view.container.textContent).toBe("");
        },
    );
});
