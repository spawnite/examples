// @vitest-environment jsdom
import { fireEvent, render, within } from "@testing-library/react";
import { describe, expect, onTestFinished, vi } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import { characters } from "@spawnite/engine/characters";
import { it } from "@spawnite/engine/testing";
import { composeResultCard, type ResultFacts } from "../../src/hud/resultCard";
import {
    BeatKind,
    listPlateBeats,
    readPlateShape,
    type PlateBeat,
} from "../../src/hud/plateBeats";
import {
    composePinePlate,
    composeResultPlate,
    readOpenedGives,
} from "../../src/hud/resultPlate";
import { BoardFight } from "../../src/board/traits";
import { HealItem } from "../../src/deep/heals";
import { PineEnd } from "../../src/pine/eventTrait";
import { CacheShare } from "../../src/pine/pay";
import { PayTier } from "../../src/landmarks/pay";
import { useLadderScreen } from "../../src/hud/LadderScreen";
import { game } from "../../src/game";
import { BoardColumn } from "../../src/board/rules";
import { ResultPlateView } from "../../src/hud/ResultPlateView";
import { NightRole } from "../../src/night/record";
import { SiegeLoss, SiegeStage } from "../../src/night/siege";

//  An item's picture reads as its item here, so a test can tell which
//  picture a count stands beside.
vi.mock("../../src/items/ItemPicture", () => ({
    ItemPicture: ({ item }: { item: string }) => (
        <span data-testid="item-picture" data-item={item} />
    ),
}));

//  The plate's side column names which share of the pot the local player
//  won, as the card's ledger does: a member's whole pot on a rise, half
//  on a replay, and a helper's quarter of either. Its list reads to a
//  screen reader as a table, and its one action is Continue.

const facts: ResultFacts = {
    isOwn: true,
    pot: 57,
    isRising: true,
    isStaked: false,
    level: 5,
    groupLevel: 5,
    isSettled: true,
    restSeconds: 0,
    stake: {},
    back: {},
    lostTo: SiegeLoss.None,
    wave: 4,
    waves: 4,
    bites: {},
    isOwnNight: true,
};

describe("the night's result plate on the page", () => {
    it.for([
        {
            name: "a member's rise",
            isRising: true,
            isHelper: false,
            ownPot: 57,
            label: "The night's pot",
        },
        {
            name: "a member's replay",
            isRising: false,
            isHelper: false,
            ownPot: 28,
            label: "Half the night's pot",
        },
        {
            name: "a helper's rise",
            isRising: true,
            isHelper: true,
            ownPot: 14,
            label: "Your quarter of the pot",
        },
    ])(
        "names the share the local player won on $name",
        ({ isRising, isHelper, ownPot, label }, { createTestWorld }) => {
            const { world } = createTestWorld({ plugins: [characters()] });
            const card = composeResultCard(
                { kind: "home", stage: SiegeStage.Held },
                {
                    ...facts,
                    pot: ownPot,
                    isRising,
                    isHelper,
                    groupLevel: isRising ? 5 : 6,
                },
            );
            const plate = composeResultPlate(
                {
                    rows: [
                        {
                            account: "ada",
                            name: "Ada",
                            role: isHelper
                                ? NightRole.Helper
                                : NightRole.Member,
                            creatures: 12,
                            damage: 360,
                            flame: 0,
                            revives: 0,
                            leads: [],
                        },
                    ],
                    wavesHeld: 4,
                    waves: 4,
                    kills: 12,
                    lowestFlame: 0.5,
                    seconds: 300,
                    potEach: 57,
                },
                { account: "ada", isHeld: true, ownPot, gives: [] },
            );
            const view = render(
                <WorldProvider world={world}>
                    <ResultPlateView
                        card={card}
                        plate={plate}
                        onContinue={vi.fn()}
                    />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            const won = view.getByRole("group", { name: "You win" });
            expect(within(won).getByText(label)).not.toBeNull();
            expect(within(won).getByText(`+${ownPot}`)).not.toBeNull();
        },
    );

    it("reads a lost plate's list as a table, each value under its column, with Continue as its action", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins: [characters()] });
        const card = composeResultCard(
            { kind: "home", stage: SiegeStage.Lost },
            { ...facts, lostTo: SiegeLoss.Flame },
        );
        const plate = composeResultPlate(
            {
                rows: [
                    {
                        account: "ada",
                        name: "Ada",
                        role: NightRole.Member,
                        creatures: 4,
                        damage: 1_240,
                        flame: 0,
                        revives: 1,
                        leads: [],
                    },
                    {
                        account: "ben",
                        name: "Ben",
                        role: NightRole.Member,
                        creatures: 7,
                        damage: 900,
                        flame: 3,
                        revives: 0,
                        leads: [BoardColumn.Embers],
                    },
                ],
                wavesHeld: 2,
                waves: 4,
                kills: 11,
                lowestFlame: 0,
                seconds: 200,
                potEach: 0,
            },
            { account: "ada", isHeld: false, ownPot: 0, gives: [] },
        );
        const view = render(
            <WorldProvider world={world}>
                <ResultPlateView
                    card={card}
                    plate={plate}
                    onContinue={vi.fn()}
                />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        const table = view.getByRole("table", { name: "The night's list" });
        expect(
            within(table)
                .getAllByRole("columnheader")
                .map(
                    (header) =>
                        header.getAttribute("aria-label") ?? header.textContent,
                ),
        ).toEqual([
            "Rank",
            "Name",
            "Creatures",
            "Damage",
            "Embers picked up",
            "Revives",
            "From the pot",
        ]);
        //  A Row with no element inside is hidden, which would take its
        //  column out of the header's grid.
        for (const header of within(table).getAllByRole("columnheader"))
            expect(header.childElementCount).toBeGreaterThan(0);
        const ben = within(table).getByRole("row", { name: "Ben" });
        expect(within(ben).getByRole("rowheader").textContent).toBe("Ben");
        expect(
            within(ben)
                .getAllByRole("cell")
                .map((cell) => cell.textContent),
        ).toEqual(["1", "7", "900", "3", "0", "None"]);
        //  Ben leads the embers picked up, and the crown says so.
        expect(within(ben).getAllByLabelText("First")).toHaveLength(1);
        expect(view.getByRole("button", { name: /Continue/ })).not.toBeNull();
        //  A night that raised nothing names no ladder.
        expect(view.queryByRole("button", { name: /Lantern levels/ })).toBe(
            null,
        );
    });

    it("gives a player alone their own three numbers and no list, and names the ladder's key beside what a rise unlocked", ({
        createTestWorld,
    }) => {
        //  The ladder's key is the game's own input.
        const { world } = createTestWorld({ plugins: game.plugins });
        const card = composeResultCard(
            { kind: "home", stage: SiegeStage.Held },
            facts,
        );
        const plate = composeResultPlate(
            {
                rows: [
                    {
                        account: "ada",
                        name: "Ada",
                        role: NightRole.Member,
                        creatures: 12,
                        damage: 630,
                        flame: 3,
                        revives: 0,
                        leads: [BoardColumn.Damage, BoardColumn.Embers],
                    },
                ],
                wavesHeld: 4,
                waves: 4,
                kills: 12,
                lowestFlame: 0.5,
                seconds: 225,
                potEach: 57,
            },
            {
                account: "ada",
                isHeld: true,
                ownPot: 57,
                gives: readOpenedGives(facts, 5),
            },
        );
        const view = render(
            <WorldProvider world={world}>
                <ResultPlateView
                    card={card}
                    plate={plate}
                    onContinue={vi.fn()}
                />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        expect(view.queryByRole("table", { name: "The night's list" })).toBe(
            null,
        );
        const own = view.getByRole("group", { name: "Your night" });
        expect(
            within(own)
                .getAllByRole("listitem")
                .map((item) => item.getAttribute("aria-label")),
        ).toEqual(["Damage: 630", "Embers picked up: 3", "Revives: 0"]);
        //  A ranking of one marks no leader.
        expect(view.queryByLabelText("First")).toBeNull();
        useLadderScreen.setState({ isOpen: false });
        onTestFinished(() => useLadderScreen.setState({ isOpen: false }));
        fireEvent.click(view.getByRole("button", { name: /Lantern levels/ }));
        expect(useLadderScreen.getState().isOpen).toBe(true);
    });

    it.for([
        { name: "eight players", count: 8, isCompact: true },
        { name: "a player alone", count: 1, isCompact: false },
    ])(
        "keeps its totals and Continue out of the middle that gives way to a short screen, its unlocks by name alone beside a list, with $name",
        ({ count, isCompact }, { createTestWorld }) => {
            const { world } = createTestWorld({ plugins: game.plugins });
            const card = composeResultCard(
                { kind: "home", stage: SiegeStage.Held },
                facts,
            );
            const names = [
                "Ada",
                "Mara",
                "Ivo",
                "Sefa",
                "Bartholomew",
                "Nadia",
                "Okke",
                "Rin",
            ];
            const plate = composeResultPlate(
                {
                    rows: names.slice(0, count).map((name, index) => ({
                        account: name.toLowerCase(),
                        name,
                        role: NightRole.Member,
                        creatures: 30 - index,
                        damage: 1600 - index * 100,
                        flame: 8 - index,
                        revives: index % 3,
                        leads: [],
                    })),
                    wavesHeld: 4,
                    waves: 4,
                    kills: 113,
                    lowestFlame: 0.41,
                    seconds: 225,
                    potEach: 57,
                },
                {
                    account: "ada",
                    isHeld: true,
                    ownPot: 57,
                    gives: readOpenedGives(facts, 5),
                },
            );
            const view = render(
                <WorldProvider world={world}>
                    <ResultPlateView
                        card={card}
                        plate={plate}
                        onContinue={vi.fn()}
                    />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            //  jsdom lays nothing out: the stylesheet scrolls the body
            //  alone, so what stands outside it always shows.
            const body = view.container.querySelector(".ll-plate-body");
            if (!(body instanceof HTMLElement)) throw new Error("No body.");
            const unlocked = view.getByRole("list", { name: "Unlocked" });
            expect(body.contains(unlocked)).toBe(true);
            expect(
                body.contains(
                    view.getByRole("list", { name: "The night's totals" }),
                ),
            ).toBe(false);
            expect(
                body.contains(view.getByRole("button", { name: /Continue/ })),
            ).toBe(false);
            expect(unlocked.classList.contains("ll-lw-gives-many")).toBe(
                isCompact,
            );
        },
    );

    it("takes a click on its action through the action's own press alone and one elsewhere through the reveal, and hides each part to come on an element no animation styles", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins: [characters()] });
        const card = composeResultCard(
            { kind: "home", stage: SiegeStage.Held },
            facts,
        );
        const plate = composeResultPlate(
            {
                rows: [],
                wavesHeld: 4,
                waves: 4,
                kills: 11,
                lowestFlame: 0.5,
                seconds: 200,
                potEach: 57,
            },
            { account: "ada", isHeld: true, ownPot: 57, gives: [] },
        );
        const onContinue = vi.fn();
        const onReveal = vi.fn();
        const view = render(
            <WorldProvider world={world}>
                <ResultPlateView
                    card={card}
                    plate={plate}
                    onContinue={onContinue}
                    landed={0}
                    onReveal={onReveal}
                />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        //  An inline opacity, such as the button's own entrance, would
        //  show a part its class hides.
        const hidden = [...view.container.querySelectorAll(".ll-land-hidden")];
        expect(hidden.length).toBeGreaterThan(0);
        expect(
            hidden.filter(
                (part) => part instanceof HTMLElement && part.style.opacity,
            ),
        ).toEqual([]);
        //  A browser may commit the reveal's update between two handlers of
        //  one click, so the second would close the plate it completed.
        fireEvent.click(view.getByRole("button", { name: /Continue/ }));
        expect(
            [onContinue, onReveal].map((press) => press.mock.calls.length),
        ).toEqual([1, 0]);
        fireEvent.click(view.getByRole("heading", { level: 2 }));
        expect(
            [onContinue, onReveal].map((press) => press.mock.calls.length),
        ).toEqual([1, 1]);
    });

    it("opens with its scrolling pane at its start, its title in view, where the dialog's focus on Continue scrolled it to its end", async ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins: [characters()] });
        const card = composeResultCard(
            { kind: "home", stage: SiegeStage.Lost },
            { ...facts, lostTo: SiegeLoss.Flame },
        );
        const plate = composeResultPlate(
            {
                rows: [],
                wavesHeld: 2,
                waves: 4,
                kills: 11,
                lowestFlame: 0,
                seconds: 200,
                potEach: 0,
            },
            { account: "ada", isHeld: false, ownPot: 0, gives: [] },
        );
        const scrollTo = vi.fn();
        const view = render(
            <WorldProvider world={world}>
                <div
                    data-pane
                    ref={(pane) => {
                        if (pane) pane.scrollTo = scrollTo;
                    }}
                >
                    <ResultPlateView
                        card={card}
                        plate={plate}
                        onContinue={vi.fn()}
                    />
                </div>
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        await new Promise((done) => requestAnimationFrame(done));
        expect(scrollTo).toHaveBeenCalledWith({ top: 0 });
    });

    it("lands a held night's level first, then its rows one at a time with the list's heading on the first, and shows a lost night's seal with its title before its first row", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins: [characters()] });
        const record = {
            rows: [
                {
                    account: "ada",
                    name: "Ada",
                    role: NightRole.Member,
                    creatures: 9,
                    damage: 270,
                    flame: 2,
                    revives: 1,
                    leads: [],
                },
                {
                    account: "ben",
                    name: "Ben",
                    role: NightRole.Member,
                    creatures: 4,
                    damage: 120,
                    flame: 0,
                    revives: 0,
                    leads: [],
                },
            ],
            wavesHeld: 4,
            waves: 4,
            kills: 13,
            lowestFlame: 0.5,
            seconds: 200,
            potEach: 57,
        };
        const shown = (element: Element | null) => {
            if (!element) throw new Error("No such part.");
            return element.closest(".ll-land-hidden") === null;
        };
        /** The plate once the beat `until` picks has landed, or before any
         *  has. */
        const draw = (
            isHeld: boolean,
            until: ((beat: PlateBeat) => boolean) | null,
            isAlone = false,
        ) => {
            const card = composeResultCard(
                {
                    kind: "home",
                    stage: isHeld ? SiegeStage.Held : SiegeStage.Lost,
                },
                isHeld ? facts : { ...facts, lostTo: SiegeLoss.Flame },
            );
            const plate = composeResultPlate(
                isAlone ? { ...record, rows: record.rows.slice(0, 1) } : record,
                {
                    account: "ada",
                    isHeld,
                    ownPot: isHeld ? 57 : 0,
                    gives: [],
                },
            );
            const landed = until
                ? listPlateBeats(readPlateShape(card, plate)).findIndex(until) +
                  1
                : 0;
            const view = render(
                <WorldProvider world={world}>
                    <ResultPlateView
                        card={card}
                        plate={plate}
                        onContinue={vi.fn()}
                        landed={landed}
                    />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            const heading =
                view.container.querySelector(".ll-plate-head") ??
                view.container.querySelector(".ll-plate-label");
            return {
                rows: isAlone
                    ? []
                    : ["You", "Ben"].map((name) =>
                          shown(view.getByRole("row", { name })),
                      ),
                heading: shown(heading),
                level: shown(view.container.querySelector(".ll-plate-hero")),
                unmount: view.unmount,
            };
        };
        //  The title stands alone: the list's heading lands with its first
        //  row, for a group's table and a player alone's numbers.
        const isLevel = ({ kind }: PlateBeat) => kind === BeatKind.Level;
        const isFirstRow = ({ kind }: PlateBeat) => kind === BeatKind.Row;
        for (const isAlone of [false, true]) {
            const opening = draw(true, null, isAlone);
            expect(opening).toMatchObject({ heading: false, level: false });
            opening.unmount();
            const level = draw(true, isLevel, isAlone);
            expect(level).toMatchObject({ heading: false, level: true });
            level.unmount();
            const first = draw(true, isFirstRow, isAlone);
            expect(first.heading).toBe(true);
            first.unmount();
        }
        const held = draw(true, isFirstRow);
        expect(held).toMatchObject({ rows: [true, false], level: true });
        held.unmount();
        const lost = draw(false, isLevel);
        expect(lost).toMatchObject({ rows: [false, false], level: true });
    });

    it("shows everything a held night won as one package, each item with its own picture, landing with the pay", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins: [characters()] });
        const card = composeResultCard(
            { kind: "home", stage: SiegeStage.Held },
            { ...facts, find: { ember: 2, sulfur: 4 } },
        );
        const plate = composeResultPlate(
            {
                rows: [
                    {
                        account: "ada",
                        name: "Ada",
                        role: NightRole.Member,
                        creatures: 9,
                        damage: 270,
                        flame: 2,
                        revives: 0,
                        leads: [],
                    },
                ],
                wavesHeld: 4,
                waves: 4,
                kills: 9,
                lowestFlame: 0.5,
                seconds: 200,
                potEach: 57,
            },
            { account: "ada", isHeld: true, ownPot: 57, gives: [] },
        );
        const beats = listPlateBeats(readPlateShape(card, plate));
        const pay = beats.findIndex((beat) => beat.kind === BeatKind.Pay);
        const draw = (landed: number) => {
            const view = render(
                <WorldProvider world={world}>
                    <ResultPlateView
                        card={card}
                        plate={plate}
                        onContinue={vi.fn()}
                        landed={landed}
                    />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            return view;
        };
        expect(pay).toBeGreaterThan(0);
        const before = draw(pay);
        const won = before.getByRole("group", { name: "You win" });
        expect(won.closest(".ll-land-hidden")).not.toBeNull();
        before.unmount();
        const view = draw(Infinity);
        const package_ = view.getByRole("group", { name: "You win" });
        expect(package_.closest(".ll-land-hidden")).toBeNull();
        //  The pot's embers and the find's, counted as one, and the find's
        //  sulfur beside them, each drawn with its item's own picture.
        expect(within(package_).getByLabelText("+59 ember")).not.toBeNull();
        expect(within(package_).getByLabelText("+4 sulfur")).not.toBeNull();
        expect(
            within(package_)
                .getAllByTestId("item-picture")
                .map((picture) => picture.dataset.item),
        ).toEqual(["ember", "sulfur"]);
        //  Each mark holds its picture's square while the
        //  picture is still unloaded, as this mock's never loads, so one
        //  that loads mid-reveal moves nothing beside it.
        const marks = view
            .getAllByTestId("item-picture")
            .map((picture) => picture.parentElement?.className ?? "");
        expect(marks).toHaveLength(2);
        for (const mark of marks)
            expect(mark).toMatch(
                /\bshrink-0\b.*\bsize-\[calc\(var\(--hud-unit\)\*(24|34|57)\)\]/,
            );
        //  No row of its own, and no ledger row repeats the package.
        expect(view.queryByText("First hold's find")).toBeNull();
        expect(view.queryByRole("row", { name: "The night's pot" })).toBeNull();
    });
});

describe("the Pine's result plate on the page", () => {
    const board = {
        results: {
            fight: BoardFight.Pine,
            end: PineEnd.Held,
            seconds: 612,
            counted: 2,
            columns: [
                {
                    column: BoardColumn.Damage,
                    lines: [
                        { name: "Ada", value: 900 },
                        { name: "Rowan", value: 570 },
                    ],
                },
                { column: BoardColumn.Embers, lines: [] },
                { column: BoardColumn.Revives, lines: [] },
            ],
        },
        own: [
            { column: BoardColumn.Damage, rank: 2, value: 570 },
            { column: BoardColumn.Embers, rank: 0, value: 0 },
            { column: BoardColumn.Revives, rank: 0, value: 0 },
        ],
        share: CacheShare.Full,
        stashed: [],
    };

    it("draws a win's title, stamp, totals, pay and ranked columns, then Continue", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins: [characters()] });
        const card = composeResultCard(
            { kind: "pine", end: PineEnd.Held },
            { ...facts, pineBoard: board },
        );
        const plate = composePinePlate({
            isHeld: true,
            endedAtSeconds: 100,
            tally: { wavesCleared: 4, kills: 212, seconds: 612 },
            award: {
                embers: 40,
                roll: [{ item: HealItem.Bandage, count: 3 }],
                tier: PayTier.Hoard,
            },
            board,
            mark: { wins: 3, lastWinAtSeconds: 100, leaders: [] },
            restLine: "",
        });
        const view = render(
            <WorldProvider world={world}>
                <ResultPlateView
                    card={card}
                    plate={plate}
                    onContinue={vi.fn()}
                />
            </WorldProvider>,
        );
        onTestFinished(() => view.unmount());
        expect(view.getByRole("heading").textContent).toBe("The Pine held");
        expect(view.getByText("Its 3rd win in this world")).toBeDefined();
        expect(view.getByLabelText("The Pine's result")).toBeDefined();
        const totals = view.getByRole("list", { name: "The Pine's totals" });
        expect(
            within(totals)
                .getAllByRole("listitem")
                .map((item) => item.getAttribute("aria-label")),
        ).toEqual([
            "Waves held: 5 / 5",
            "Creatures downed: 212",
            "Keepers: 2",
            "Time: 10:12",
        ]);
        const win = view.getByRole("group", { name: "You win" });
        //  In the roll's ink, as a chest's notice colours it.
        expect(within(win).getByLabelText("+40 ember").style.color).toBe(
            "var(--hud-accent)",
        );
        expect(within(win).getByLabelText("+3 bandage")).toBeDefined();
        expect(
            within(win)
                .getAllByTestId("item-picture")
                .map((picture) => picture.dataset.item),
        ).toEqual(["ember", HealItem.Bandage]);
        //  The three ranked columns, the list the home night's rows hold.
        for (const title of ["Damage", "Flame restored", "Revives"])
            expect(view.getByRole("list", { name: title })).toBeDefined();
        expect(
            view.queryByRole("table", { name: "The night's list" }),
        ).toBeNull();
        expect(view.getByRole("button", { name: /Continue/ })).toBeDefined();
    });

    it("draws a loss's bell rest as its stamp, and nothing won for a keeper it did not count", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins: [characters()] });
        const card = composeResultCard(
            { kind: "pine", end: PineEnd.Lost },
            facts,
        );
        const plate = composePinePlate({
            isHeld: false,
            endedAtSeconds: 100,
            tally: { wavesCleared: 2, kills: 64, seconds: 300 },
            restLine: card.detail ?? "",
        });
        const view = render(
            <WorldProvider world={world}>
                <ResultPlateView
                    card={card}
                    plate={plate}
                    onContinue={vi.fn()}
                />
            </WorldProvider>,
        );
        onTestFinished(() => view.unmount());
        expect(view.getByRole("heading").textContent).toBe(
            "The Pine's flame fell",
        );
        expect(view.getByText("Its bell rests for 30 minutes.")).toBeDefined();
        expect(view.queryByRole("group", { name: "You win" })).toBeNull();
        expect(
            view
                .getAllByRole("listitem")
                .map((item) => item.getAttribute("aria-label"))
                .slice(0, 4),
        ).toEqual([
            "Waves held: 2 / 5",
            "Creatures downed: 64",
            "Keepers: 0",
            "Time: 5:00",
        ]);
    });

    it("names a loss's pay as the player's share, never a win", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins: [characters()] });
        const card = composeResultCard(
            { kind: "pine", end: PineEnd.Lost },
            facts,
        );
        const plate = composePinePlate({
            isHeld: false,
            endedAtSeconds: 100,
            tally: { wavesCleared: 2, kills: 64, seconds: 300 },
            award: { embers: 12, roll: [] },
            restLine: card.detail ?? "",
        });
        const view = render(
            <WorldProvider world={world}>
                <ResultPlateView
                    card={card}
                    plate={plate}
                    onContinue={vi.fn()}
                />
            </WorldProvider>,
        );
        onTestFinished(() => view.unmount());
        expect(view.queryByText("You win")).toBeNull();
        const share = view.getByRole("group", { name: "Your share" });
        expect(within(share).getByText("+12")).toBeDefined();
    });
});
