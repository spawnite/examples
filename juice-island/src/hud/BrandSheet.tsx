import { useEffect, useState } from "react";
import {
    Button,
    ButtonVariant,
    CommandStatus,
    Modal,
    sendCommand,
    Text,
    TextField,
    usePlayer,
    useWorld,
    useWorldRead,
    type World,
} from "@spawnite/engine";
import { FilterTextRefusal } from "@spawnite/engine/player-text";
import { bookSlots, BookSet, readBottleBook } from "../juice/bottleBook";
import { brand, brandNameLength, BrandRefusal } from "../brand/brand";
import { readBrand } from "../brand/brandRecord";
import { readFestival } from "../dock/festival";
import { Palette, palettes } from "../brand/palettes";
import { copyRead } from "../views/viewReads";
import { CloseButton } from "./CloseButton";
import { useIsVisitor } from "./crew";
import { Sheet, useHud } from "./hudStore";
import { IslandPicture } from "./IslandPicture";
import { islandModal } from "./islandModal";
import { readRefusalLine } from "./usePurchase";

//  The island's brand, from the island menu: its name through the word
//  filter, its label from Classic and each a fair earned, and its
//  signature juice from those the bottle book has sold. A member or the
//  owner changes it; a visitor reads it.

const refusalLines: Record<BrandRefusal | FilterTextRefusal, string> = {
    [BrandRefusal.Visitor]: "The crew sets the brand",
    [BrandRefusal.LabelLocked]: "A fair earns that label",
    [BrandRefusal.Unsold]: "Sell that juice first",
    [BrandRefusal.Level]: "Upgrade the island first",
    [FilterTextRefusal.NotAllowed]: "That name is not allowed",
    [FilterTextRefusal.TooSoon]: "Wait a moment before renaming again",
    [FilterTextRefusal.Unavailable]: "Names can't be checked right now",
};

/** The juices a brand may sign with: each plain juice and blend, by its
 *  book slot. */
const signatureSlots = bookSlots.filter((slot) => slot.set !== BookSet.Golden);

/** The sheet's read: the brand, the labels the fairs earned, and the
 *  juices the bottle book has sold. */
export function readBrandSheet(world: World) {
    return {
        brand: copyRead(readBrand(world)),
        labels: [...(readFestival(world)?.labels ?? [])],
        sold: (readBottleBook(world)?.filled ?? []).map(({ slot }) => slot),
    };
}

export function BrandSheet() {
    const world = useWorld();
    const isOpen = useHud((state) => state.sheet === Sheet.Brand);
    const close = useHud((state) => state.close);
    const isVisitor = useIsVisitor(usePlayer());
    const view = useWorldRead(readBrandSheet);
    const [name, setName] = useState(view.brand?.name ?? "");
    const [line, setLine] = useState<string | null>(null);
    const savedName = view.brand?.name ?? "";
    //  The field starts from the saved name each time the sheet opens.
    useEffect(() => {
        if (isOpen) setName(savedName);
    }, [isOpen, savedName]);
    if (!view.brand) return null;
    const current = view.brand;

    function answer(result: { status: CommandStatus; reason?: string }) {
        if (result.status === CommandStatus.Refused)
            setLine(readRefusalLine(refusalLines, result.reason));
    }
    function rename() {
        setLine(null);
        void sendCommand(world, brand.commands.setBrandName, {
            name: name.trim(),
        }).then(answer);
    }
    function clear() {
        setLine(null);
        setName("");
        void sendCommand(world, brand.commands.clearBrandName, {}).then(answer);
    }
    function label(palette: Palette) {
        setLine(null);
        void sendCommand(world, brand.commands.setBrandLabel, { palette }).then(
            answer,
        );
    }
    function sign(juice: string) {
        setLine(null);
        void sendCommand(world, brand.commands.setBrandSignature, {
            juice,
        }).then(answer);
    }

    const labels = Object.values(Palette).filter(
        (palette) =>
            palette === Palette.Classic || view.labels.includes(palette),
    );
    return (
        <Modal {...islandModal} open={isOpen} title="Brand" onClose={close}>
            <CloseButton onPress={close} />
            <Text
                as="div"
                className="flex max-h-[64vh] w-[min(30em,86vw)] flex-col gap-3 overflow-y-auto p-2"
            >
                <Text as="section" className="flex flex-col gap-1">
                    <Text as="h3" className="island-ink-sun text-[1.1em]">
                        Name
                    </Text>
                    {isVisitor ? (
                        <Text as="p" className="island-ink">
                            {current.name || "Not named yet"}
                        </Text>
                    ) : (
                        <Text
                            as="div"
                            className="island-parchment flex gap-1.5 p-2"
                        >
                            <TextField
                                label="Brand name"
                                value={name}
                                maxLength={brandNameLength}
                                onChange={(text) => {
                                    setName(text);
                                    setLine(null);
                                }}
                                className="island-ink min-w-0 flex-1 rounded-lg border-2 border-[var(--island-wood-edge)] bg-white px-2 py-1"
                            />
                            <Button
                                variant={ButtonVariant.Plain}
                                disabled={
                                    name.trim() === "" ||
                                    name.trim() === current.name
                                }
                                onPress={rename}
                                className="island-button island-button-go island-outlined"
                            >
                                Save
                            </Button>
                            {current.name && (
                                <Button
                                    variant={ButtonVariant.Plain}
                                    onPress={clear}
                                    className="island-button island-outlined"
                                >
                                    Clear
                                </Button>
                            )}
                        </Text>
                    )}
                </Text>
                <Text as="section" className="flex flex-col gap-1">
                    <Text as="h3" className="island-ink-sun text-[1.1em]">
                        Label
                    </Text>
                    <Text
                        as="ul"
                        aria-label="Labels"
                        className="flex flex-wrap gap-2"
                    >
                        {labels.map((palette) => {
                            const row = palettes[palette];
                            const isChosen = current.palette === palette;
                            return (
                                <Text as="li" key={palette}>
                                    <Button
                                        variant={ButtonVariant.Plain}
                                        disabled={isVisitor}
                                        pressed={isChosen || undefined}
                                        onPress={() =>
                                            !isChosen && label(palette)
                                        }
                                        className={`island-parchment flex w-[6.5em] flex-col items-center gap-1 p-2 ${isChosen ? "outline-[0.22em] outline-[#5fa83a] outline-solid" : ""}`}
                                    >
                                        <Text
                                            as="span"
                                            aria-hidden
                                            className="h-[1.6em] w-[3em] rounded border-[0.3em]"
                                            style={{
                                                background: row.paper,
                                                borderColor: row.rim,
                                            }}
                                        >
                                            {""}
                                        </Text>
                                        <Text as="span" className="island-ink">
                                            {row.name}
                                        </Text>
                                    </Button>
                                </Text>
                            );
                        })}
                    </Text>
                    {labels.length === 1 && (
                        <Text as="p" className="island-ink text-[0.85em]">
                            Each fair&apos;s label is earned at the fair stall.
                        </Text>
                    )}
                </Text>
                <Text as="section" className="flex flex-col gap-1">
                    <Text as="h3" className="island-ink-sun text-[1.1em]">
                        Signature juice
                    </Text>
                    <Text
                        as="ul"
                        aria-label="Signature juices"
                        className="flex flex-wrap gap-2"
                    >
                        {signatureSlots.map((slot) => {
                            const isSold = view.sold.includes(slot.key);
                            const isChosen = current.signature === slot.key;
                            return (
                                <Text as="li" key={slot.key}>
                                    <Button
                                        variant={ButtonVariant.Plain}
                                        disabled={isVisitor || !isSold}
                                        pressed={isChosen || undefined}
                                        onPress={() =>
                                            !isChosen && sign(slot.key)
                                        }
                                        className={`island-parchment flex w-[6.5em] flex-col items-center gap-1 p-2 ${isChosen ? "outline-[0.22em] outline-[#5fa83a] outline-solid" : ""}`}
                                    >
                                        <IslandPicture
                                            picture={slot.picture}
                                            label=""
                                            className={`size-[2.4em] ${isSold ? "" : "brightness-0 opacity-50"}`}
                                        />
                                        <Text
                                            as="span"
                                            className="island-ink text-[0.85em]"
                                        >
                                            {slot.name}
                                        </Text>
                                    </Button>
                                </Text>
                            );
                        })}
                    </Text>
                </Text>
                {line && (
                    <Text as="output" className="island-ink-sun">
                        {line}
                    </Text>
                )}
            </Text>
        </Modal>
    );
}
