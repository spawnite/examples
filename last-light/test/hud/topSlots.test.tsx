// @vitest-environment jsdom
import { useLoading } from "@spawnite/engine";
import { act, render } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { Notice, useOnceNews } from "../../src/hud/Notice";
import {
    findShownNews,
    isNewsAbove,
    NewsRank,
    notShown,
    readShownMs,
    spendShown,
    TopNews,
    TopPlace,
    TopRow,
    TopSlot,
    useTopSlots,
    type ShownTime,
} from "../../src/hud/topSlots";

/** The top rows as the day's track draws them. */
function Rows() {
    return (
        <>
            <TopRow place={TopPlace.Boss} className="boss" label="Boss" />
            <TopRow place={TopPlace.News} className="news" label="News" />
        </>
    );
}

let toggles: Record<string, (isShown: boolean) => void> = {};

/** A news line its test turns on and off by `name`. With `showMs`, a line
 *  of one-time news, which its part takes down once it showed that long. */
function Line({
    name,
    rank,
    showMs,
    isShown = true,
}: {
    name: string;
    rank: NewsRank;
    showMs?: number;
    isShown?: boolean;
}) {
    const [shown, setShown] = useState(isShown);
    toggles[name] = setShown;
    return shown ? (
        <TopNews
            rank={rank}
            showMs={showMs}
            onShown={() => {
                setShown(false);
            }}
        >
            {name}
        </TopNews>
    ) : null;
}

/** The page's clock under the test's hand, for one-time lines' times. */
function useFakeClock() {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    onTestFinished(() => {
        vi.useRealTimers();
    });
}

/** Moves the page's clock on by `ms`. */
const advance = (ms: number) => {
    act(() => {
        vi.advanceTimersByTime(ms);
    });
};

afterEach(() => {
    toggles = {};
    useTopSlots.setState({ nodes: {}, news: [] });
});

describe("the top of the screen's fixed rows", () => {
    it("draws a part from elsewhere inside its row", () => {
        const view = render(
            <>
                <Rows />
                <TopSlot place={TopPlace.Boss}>The guardian</TopSlot>
            </>,
        );
        expect(view.getByLabelText("Boss").textContent).toBe("The guardian");
        expect(view.getByLabelText("News").textContent).toBe("");
    });

    it("shows one news line, the highest rank, and the next once it goes", () => {
        const view = render(
            <>
                <Rows />
                <Line name="Lesson" rank={NewsRank.Lesson} />
                <Line name="Cleared" rank={NewsRank.Cleared} />
                <Line name="Place" rank={NewsRank.Place} />
            </>,
        );
        const news = () => view.getByLabelText("News").textContent;
        expect(news()).toBe("Cleared");
        expect(isNewsAbove(NewsRank.Lesson)).toBe(true);
        act(() => toggles.Cleared(false));
        expect(news()).toBe("Lesson");
        expect(isNewsAbove(NewsRank.Lesson)).toBe(false);
        act(() => toggles.Lesson(false));
        expect(news()).toBe("Place");
        act(() => toggles.Place(false));
        expect(news()).toBe("");
    });

    it("shows a one-time line once its turn comes, for its seconds counted only while it shows", () => {
        useFakeClock();
        const view = render(
            <>
                <Rows />
                <Line name="Cleared" rank={NewsRank.Cleared} />
                <Line name="Bank" rank={NewsRank.Notice} showMs={5000} />
            </>,
        );
        const news = () => view.getByLabelText("News").textContent;
        advance(60_000);
        expect(news()).toBe("Cleared");
        act(() => toggles.Cleared(false));
        expect(news()).toBe("Bank");
        advance(4999);
        expect(news()).toBe("Bank");
        advance(1);
        expect(news()).toBe("");
        expect(useTopSlots.getState().news).toEqual([]);
    });

    it("gives a one-time line a higher one broke into only the time it had left, then the next", () => {
        useFakeClock();
        const view = render(
            <>
                <Rows />
                <Line name="Bank" rank={NewsRank.Notice} showMs={5000} />
                <Line name="Cache" rank={NewsRank.Notice} />
                <Line name="Lesson" rank={NewsRank.Lesson} isShown={false} />
            </>,
        );
        const news = () => view.getByLabelText("News").textContent;
        advance(4000);
        act(() => toggles.Lesson(true));
        advance(6000);
        expect(news()).toBe("Lesson");
        act(() => toggles.Lesson(false));
        expect(news()).toBe("Bank");
        advance(999);
        expect(news()).toBe("Bank");
        advance(1);
        expect(news()).toBe("Cache");
    });

    it("counts none of a one-time notice's seconds while the loading screen covers the page", () => {
        useFakeClock();
        useLoading.setState({ covered: true });
        onTestFinished(() => useLoading.setState({ covered: false }));
        function Packed() {
            const { due, onShown } = useOnceNews("packed");
            return due === null ? null : (
                <Notice showSeconds={5} onShown={onShown}>
                    Your home is packed
                </Notice>
            );
        }
        const view = render(
            <>
                <Rows />
                <Packed />
            </>,
        );
        const news = () => view.getByLabelText("News").textContent;
        advance(60_000);
        act(() => useLoading.setState({ covered: false }));
        expect(news()).toBe("Your home is packed");
        advance(2000);
        //  A scene change covers the page again: the rest waits too.
        act(() => useLoading.setState({ covered: true }));
        advance(60_000);
        act(() => useLoading.setState({ covered: false }));
        advance(2999);
        expect(news()).toBe("Your home is packed");
        advance(1);
        expect(news()).toBe("");
    });

    it("keeps a one-time line waiting behind another of its rank until that one goes", () => {
        useFakeClock();
        const view = render(
            <>
                <Rows />
                <Line name="Cache" rank={NewsRank.Notice} />
                <Line name="Bank" rank={NewsRank.Notice} showMs={5000} />
            </>,
        );
        const news = () => view.getByLabelText("News").textContent;
        advance(60_000);
        expect(news()).toBe("Cache");
        act(() => toggles.Cache(false));
        expect(news()).toBe("Bank");
    });

    it("takes a live line down with its part, such as a countdown whose words would go stale", () => {
        useFakeClock();
        const view = render(
            <>
                <Rows />
                <Line name="Cleared" rank={NewsRank.Cleared} />
                <Line name="Countdown" rank={NewsRank.Notice} />
            </>,
        );
        act(() => toggles.Countdown(false));
        act(() => toggles.Cleared(false));
        expect(view.getByLabelText("News").textContent).toBe("");
    });

    it("shows a notice of one-time news once for each event, for its seconds, from the part's own key", () => {
        useFakeClock();
        let setKey: (key: number | null) => void = () => undefined;
        function Bank() {
            const [key, set] = useState<number | null>(null);
            setKey = set;
            const { due, onShown } = useOnceNews(key);
            return due === null ? null : (
                <Notice showSeconds={5} onShown={onShown}>
                    Embers kept
                </Notice>
            );
        }
        const view = render(
            <>
                <Rows />
                <Bank />
            </>,
        );
        const news = () => view.getByLabelText("News").textContent;
        expect(news()).toBe("");
        act(() => setKey(10));
        expect(news()).toBe("Embers kept");
        advance(5000);
        expect(news()).toBe("");
        act(() => setKey(10));
        expect(news()).toBe("");
        act(() => setKey(20));
        expect(news()).toBe("Embers kept");
    });

    it("gives a newer event its own full seconds, and an older key's late end clears nothing", () => {
        useFakeClock();
        let setKey: (key: number | null) => void = () => undefined;
        const ends = new Map<number, () => void>();
        function Bank() {
            const [key, set] = useState<number | null>(null);
            setKey = set;
            const { due, onShown } = useOnceNews(key);
            if (due === null) return null;
            ends.set(Number(due), onShown);
            return (
                <Notice key={due} showSeconds={5} onShown={onShown}>
                    {`Embers ${due}`}
                </Notice>
            );
        }
        const view = render(
            <>
                <Rows />
                <Bank />
            </>,
        );
        const news = () => view.getByLabelText("News").textContent;
        act(() => setKey(10));
        advance(3000);
        act(() => setKey(20));
        expect(news()).toBe("Embers 20");
        act(() => ends.get(10)?.());
        expect(news()).toBe("Embers 20");
        advance(4999);
        expect(news()).toBe("Embers 20");
        advance(1);
        expect(news()).toBe("");
    });

    it.each([
        ["mounted in one pass", false],
        ["the rows mounted after the lines", true],
    ])(
        "shows each line once under React's double mount, %s",
        (_name, isRowsLater) => {
            useFakeClock();
            let showRows: () => void = () => undefined;
            function Page() {
                const [isRows, setRows] = useState(!isRowsLater);
                showRows = () => setRows(true);
                return (
                    <>
                        <Line name="Cleared" rank={NewsRank.Cleared} />
                        <Line
                            name="Bank"
                            rank={NewsRank.Notice}
                            showMs={5000}
                        />
                        {isRows && <Rows />}
                    </>
                );
            }
            const view = render(
                <StrictMode>
                    <Page />
                </StrictMode>,
            );
            act(() => showRows());
            const news = () => view.getByLabelText("News").textContent;
            expect(news()).toBe("Cleared");
            expect(useTopSlots.getState().news).toHaveLength(2);
            act(() => toggles.Cleared(false));
            expect(news()).toBe("Bank");
            advance(4999);
            expect(news()).toBe("Bank");
            advance(1);
            expect(news()).toBe("");
            expect(useTopSlots.getState().news).toEqual([]);
        },
    );

    it.each([
        ["after the lines", false],
        ["before the lines", true],
    ])(
        "leaves nothing to the next HUD when the HUD goes with its rows %s",
        (_order, isRowsFirst) => {
            useFakeClock();
            const lines = (
                <>
                    <Line name="Cleared" rank={NewsRank.Cleared} />
                    <Line name="Bank" rank={NewsRank.Notice} showMs={5000} />
                </>
            );
            const hud = render(
                <StrictMode>
                    {isRowsFirst && <Rows />}
                    {lines}
                    {!isRowsFirst && <Rows />}
                </StrictMode>,
            );
            expect(hud.getByLabelText("News").textContent).toBe("Cleared");
            hud.unmount();
            expect(useTopSlots.getState().news).toEqual([]);
            const next = render(<Rows />);
            expect(next.getByLabelText("News").textContent).toBe("");
        },
    );

    it("keeps a shown line over a later one of the same rank", () => {
        expect(
            findShownNews([
                { id: "b", rank: NewsRank.Notice },
                { id: "a", rank: NewsRank.Notice },
            ]),
        ).toBe("b");
        expect(findShownNews([])).toBeNull();
    });
});

describe("a line's time on screen", () => {
    it.each<[string, [boolean, number][], number, number]>([
        ["counts nothing before it shows", [[false, 1000]], 2000, 0],
        ["counts the stint under way", [[true, 1000]], 2500, 1500],
        [
            "counts only the stints it showed, across turns",
            [
                [true, 0],
                [false, 4000],
                [true, 10_000],
            ],
            10_500,
            4500,
        ],
        [
            "starts a stint once, however often it is told it shows",
            [
                [true, 0],
                [true, 3000],
            ],
            4000,
            4000,
        ],
    ])("%s", (_name, changes, nowMs, shownMs) => {
        let time: ShownTime = notShown;
        for (const [isShown, atMs] of changes)
            time = spendShown(time, isShown, atMs);
        expect(readShownMs(time, nowMs)).toBe(shownMs);
    });
});
