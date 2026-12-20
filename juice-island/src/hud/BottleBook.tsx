import { useState } from "react";
import {
    Button,
    ButtonVariant,
    CommandStatus,
    Modal,
    sendCommand,
    Text,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import {
    BookRefusal,
    BookSet,
    bookSets,
    bookSlots,
    bottleBook,
    readBottleBook,
    type BookFill,
    type BookSlot,
} from "../juice/bottleBook";
import { CloseButton } from "./CloseButton";
import { useIsOwner } from "./crew";
import { Sheet, useHud } from "./hudStore";
import { IslandPicture } from "./IslandPicture";
import { islandModal } from "./islandModal";
import { shortDate } from "./islandLog";
import { TrailJournal } from "./TrailJournal";
import { readRefusalLine } from "./usePurchase";

//  The bottle book at the shelf by the dock: a row for each set in the
//  shelf's order, then the mangrove trail's journal, each slot's bottle or its shadow with who sold it
//  first and when, and the set's award, as Animal Crossing's museum
//  names each donor and Grow a Garden's guide shadows what is unfound.

/** What a slot says under its name. */
function describeSlot(fill: BookFill | undefined) {
    if (fill)
        return `First sold by ${fill.name || "the crew"}, ${shortDate.format(fill.atSeconds * 1000)}`;
    return "Not sold yet";
}

const clearRefusalLines: Record<BookRefusal, string> = {
    [BookRefusal.NotOwner]: "The island's owner looks after the book",
    [BookRefusal.NoName]: "That name is cleared already",
};

interface SetRowProps {
    set: BookSet;
    filled: readonly BookFill[];
    isAwarded: boolean;
    /** Clears a slot's seller to the crew, or undefined but for the
     *  owner. */
    clear?: (slot: BookSlot) => void;
}

function SetRow({ set, filled, isAwarded, clear }: SetRowProps) {
    const { name, award } = bookSets[set];
    return (
        <Text as="section" className="flex flex-col gap-1">
            <Text as="h3" className="island-ink-sun text-[1.1em]">
                {name}
            </Text>
            <Text as="ul" aria-label={name} className="flex flex-wrap gap-2">
                {bookSlots
                    .filter((slot) => slot.set === set)
                    .map((slot) => {
                        const fill = filled.find(
                            (each) => each.slot === slot.key,
                        );
                        return (
                            <Text
                                as="li"
                                key={slot.key}
                                className="island-parchment flex w-[8.5em] flex-col items-center gap-0.5 p-2 text-center"
                            >
                                <IslandPicture
                                    picture={slot.picture}
                                    label=""
                                    className={`size-[3em] ${fill ? "" : "brightness-0 opacity-50"}`}
                                />
                                <Text as="span" className="island-ink">
                                    {slot.name}
                                </Text>
                                <Text
                                    as="span"
                                    className="island-ink text-[0.75em] leading-tight opacity-75"
                                >
                                    {describeSlot(fill)}
                                </Text>
                                {clear && fill?.name && (
                                    <Button
                                        variant={ButtonVariant.Plain}
                                        onPress={() => clear(slot)}
                                        className="island-button island-outlined px-2 py-0 text-[0.8em]"
                                    >
                                        Clear name
                                    </Button>
                                )}
                            </Text>
                        );
                    })}
            </Text>
            <Text as="p" className="island-ink text-[0.85em]">
                {award}: {isAwarded ? "Earned" : "Still to earn"}
            </Text>
        </Text>
    );
}

export function BottleBook() {
    const world = useWorld();
    const isOwner = useIsOwner();
    const [line, setLine] = useState<string | null>(null);
    const isOpen = useHud((state) => state.sheet === Sheet.Book);
    const close = useHud((state) => state.close);
    const book = useWorldRead((world) => {
        const read = readBottleBook(world);
        return {
            filled: read?.filled.map((fill) => ({ ...fill })) ?? [],
            awarded: read?.awarded.map(({ set }) => set) ?? [],
        };
    });
    function clear(slot: BookSlot) {
        setLine(null);
        void sendCommand(world, bottleBook.commands.clearBookName, {
            slot: slot.key,
        }).then((result) => {
            if (result.status === CommandStatus.Refused)
                setLine(readRefusalLine(clearRefusalLines, result.reason));
        });
    }
    return (
        <Modal
            {...islandModal}
            open={isOpen}
            title="Bottle book"
            onClose={close}
        >
            <CloseButton onPress={close} />
            <Text
                as="div"
                className="flex max-h-[60vh] w-[min(30em,86vw)] flex-col gap-3 overflow-y-auto p-2"
            >
                {Object.values(BookSet).map((set) => (
                    <SetRow
                        key={set}
                        set={set}
                        filled={book.filled}
                        isAwarded={book.awarded.includes(set)}
                        clear={isOwner ? clear : undefined}
                    />
                ))}
                {line && (
                    <Text as="output" className="island-ink-sun">
                        {line}
                    </Text>
                )}
                <TrailJournal />
            </Text>
        </Modal>
    );
}
