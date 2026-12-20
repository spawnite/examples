// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { expect, onTestFinished, vi } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import {
    BookTab,
    closeBook,
    openGoodPage,
    openRoute,
    toggleBook,
    useBook,
} from "../../src/farm/bookStore";
import { useEndOnOpen } from "../../src/farm/GuideMoments";
import { FarmItem } from "../../src/farm/items";
import { GuideMoment } from "../../src/farm/moments";
import { it, openFarm } from "./farmyard";

//  Each command a cue's watch sends, kept for the test to read.
const sent = vi.hoisted(() => [] as unknown[]);
vi.mock("@spawnite/engine/core", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/core")>()),
    sendCommand: (_world: unknown, _command: unknown, payload: unknown) => {
        sent.push(payload);
        return Promise.resolve();
    },
}));

/** The book's cue's watch on the book, as its plate mounts it. */
function BookCue() {
    useEndOnOpen(GuideMoment.Book);
    return null;
}

/** The book's page after `open`, with the book's cue showing. */
async function readOpening(open: () => void) {
    await act(async () => {
        closeBook();
        useBook.setState({ tab: BookTab.Goods, good: null, trail: [] });
    });
    await act(async () => open());
    const { tab, good } = useBook.getState();
    return { tab, good };
}

it("opens the book's Goods list on bread during the book's cue, and leaves the route and a good's own page where they were asked to open", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const view = render(
        <WorldProvider world={yard.farm.world}>
            <BookCue />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    onTestFinished(closeBook);

    //  The book's button and J both toggle it open on the Goods list.
    expect(await readOpening(toggleBook)).toEqual({
        tab: BookTab.Goods,
        good: FarmItem.Bread,
    });
    expect(await readOpening(openRoute)).toEqual({
        tab: BookTab.Route,
        good: null,
    });
    expect(await readOpening(() => openGoodPage(FarmItem.Wheat))).toEqual({
        tab: BookTab.Goods,
        good: FarmItem.Wheat,
    });
}, 60_000);

/** A cue's watch on its screen, its moment set by the test. */
function CueOf({ moment }: { moment: GuideMoment }) {
    useEndOnOpen(moment);
    return null;
}

it("ends the plate's cue at the road ahead opened, and the book's next only at a fresh opening, not the book the plate left open", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    sent.length = 0;
    onTestFinished(closeBook);
    const readEnded = () => [...sent];
    const view = render(
        <WorldProvider world={yard.farm.world}>
            <CueOf moment={GuideMoment.Plate} />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);

    await act(async () => toggleBook());
    expect(readEnded()).toEqual([]);
    await act(async () => closeBook());
    await act(async () => openRoute());
    expect(readEnded()).toEqual([{ moment: GuideMoment.Plate }]);

    //  The book's cue comes up with the route still open.
    view.rerender(
        <WorldProvider world={yard.farm.world}>
            <CueOf moment={GuideMoment.Book} />
        </WorldProvider>,
    );
    await act(async () => undefined);
    expect(readEnded()).toHaveLength(1);
    await act(async () => closeBook());
    await act(async () => toggleBook());
    expect(readEnded()).toEqual([
        { moment: GuideMoment.Plate },
        { moment: GuideMoment.Book },
    ]);
}, 60_000);

it("keeps the book's cue past a book left open on the route through the plate's cue and the bag's", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    sent.length = 0;
    onTestFinished(closeBook);
    const draw = (moment: GuideMoment) => (
        <WorldProvider world={yard.farm.world}>
            <CueOf moment={moment} />
        </WorldProvider>
    );
    const view = render(draw(GuideMoment.Plate));
    onTestFinished(view.unmount);

    await act(async () => openRoute());
    view.rerender(draw(GuideMoment.Bag));
    await act(async () => undefined);
    view.rerender(draw(GuideMoment.Book));
    await act(async () => undefined);
    expect([...sent]).toEqual([{ moment: GuideMoment.Plate }]);
}, 60_000);
