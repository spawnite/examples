import { Button, ButtonVariant, Text } from "@spawnite/engine";
import { domAnimation, LazyMotion, m } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { Coin } from "./Coin";
import { IslandPicture } from "./IslandPicture";
import { SunTag } from "./SunTag";
import { ShopItemKind, type ShopItem } from "./shopCatalog";
import { usePlantTarget } from "./usePlantTarget";
import { notEnoughCoins } from "./usePurchase";

export interface ShopCardProps {
    item: ShopItem;
    /** Its price now, or null for a row that waits for its mechanic. */
    price: number | null;
    /** Whether the island owns it, for an upgrade bought once. */
    isOwned?: boolean;
    /** How many the island has hired, for a helper. */
    hired?: number;
    /** What the next purchase adds, where the row's own does not say. */
    effect?: string;
    /** Its button's verb for a screen reader, Buy or Place for a piece
     *  set down, which the button's name joins to the item's; the button
     *  itself shows the coin and the price. */
    action: string;
    /** Why it cannot be bought now, which stands under its greyed
     *  button, or null. */
    refusal: string | null;
    /** Whether the top button named this card: the list scrolls to it, and
     *  its border is thicker and sun orange, under a Best move tag. */
    isRecommended?: boolean;
    onBuy: () => void;
}

/** Every button and label at the foot of a card: one height, so the
 *  buttons of a row line up. */
const footClass =
    "island-outlined mt-auto flex h-[2.6em] w-full items-center justify-center px-2 text-center leading-tight";

/** One cream card of the shop: the name, the picture and a button that
 *  carries the price, pinned to the card's foot; what it adds behind an
 *  "i" in the corner. A row with no mechanic yet greyed with "Coming
 *  soon", and an upgrade the island owns with "Owned". */
export function ShopCard({
    item,
    price,
    isOwned = false,
    hired,
    effect = item.effect,
    action,
    refusal,
    isRecommended = false,
    onBuy,
}: ShopCardProps) {
    const isComingSoon = item.kind === ShopItemKind.ComingSoon;
    const [isInfoOpen, setInfoOpen] = useState(false);
    //  A span that covers the card, so the list scrolls to it once, as it
    //  first gains a box: the shop's dialog opens a render after its cards
    //  mount, and a card in a closed dialog has no box to scroll to. Once,
    //  so a resize never pulls the player's own scroll back.
    const cover = useRef<HTMLSpanElement>(null);
    useEffect(() => {
        if (!isRecommended || !cover.current) return;
        const observer = new ResizeObserver(([entry]) => {
            if (entry.contentRect.width === 0) return;
            entry.target.scrollIntoView({ block: "center" });
            observer.disconnect();
        });
        observer.observe(cover.current);
        return () => observer.disconnect();
    }, [isRecommended]);
    const plantTarget = usePlantTarget(item, 1);
    const isOpener =
        item.kind === ShopItemKind.RecipeBoard ||
        item.kind === ShopItemKind.Pavilion;
    //  An owned upgrade's effect is already the island's.
    const infoLines = isOwned
        ? []
        : [hired !== undefined && `${hired} hired`, effect].filter(
              (line): line is string => typeof line === "string",
          );
    //  A buy button carries the coin and the price alone, so a player
    //  always knows what to save for; a refusal stands under it.
    const buttonText = isOpener ? (
        "Open"
    ) : (
        <Text as="span" className="flex items-center gap-1">
            <Coin className="size-[1.2em]" />
            <Text as="span" tabular>
                {price?.toLocaleString("en")}
            </Text>
        </Text>
    );
    const note = refusal === notEnoughCoins ? null : refusal;
    return (
        <Text
            as="div"
            className={`island-parchment relative flex min-h-[12em] w-[9.5em] flex-col items-center gap-0.5 px-2 pt-1.5 pb-2 ${isComingSoon ? "opacity-70" : ""} ${isRecommended ? "island-parchment-best" : ""}`}
        >
            {isRecommended && (
                <>
                    {/*  ponytail: motion's span, since the engine's Text takes no
                         ref; a ref on Text would let the card itself be the target. */}
                    <LazyMotion features={domAnimation}>
                        <m.span
                            ref={cover}
                            className="pointer-events-none absolute inset-0"
                        />
                    </LazyMotion>
                    <SunTag
                        label="Best move"
                        //  Centred on the card's top edge, and a third larger
                        //  than the New tag, since it is the card's one mark.
                        className="absolute -top-[0.17em] left-1/2 z-10 -translate-x-1/2 -translate-y-1/2 text-[1.35em] whitespace-nowrap"
                    />
                </>
            )}
            {infoLines.length > 0 && (
                //  Press toggles it, so a phone with no hover reads it too.
                <Text as="div" className="group absolute top-1 right-1">
                    <Button
                        variant={ButtonVariant.Plain}
                        label={infoLines.join(". ")}
                        pressed={isInfoOpen}
                        onPress={() => setInfoOpen(!isInfoOpen)}
                        className="island-wood size-[1.4em] rounded-full text-[0.8em]"
                    >
                        i
                    </Button>
                    <Text
                        as="span"
                        className={`island-parchment island-ink-go absolute top-full right-0 z-10 mt-1 w-[8em] flex-col px-2 py-1 text-[0.8em] group-hover:flex ${isInfoOpen ? "flex" : "hidden"}`}
                    >
                        {infoLines.map((line) => (
                            <Text as="span" key={line}>
                                {line}
                            </Text>
                        ))}
                    </Text>
                </Text>
            )}
            <Text
                as="span"
                className="island-ink px-4 text-center text-[1.05em]"
            >
                {item.name}
            </Text>
            <IslandPicture
                picture={item.picture}
                label={item.name}
                className={`size-[min(5.5em,13vh)] ${isComingSoon ? "grayscale" : ""}`}
            />
            {isOwned && !isOpener ? (
                <Text
                    as="span"
                    className={`island-button island-button-cream text-[1.05em] ${footClass}`}
                >
                    Owned
                </Text>
            ) : !isOpener && (isComingSoon || price === null) ? (
                <Text
                    as="span"
                    className={`island-wood text-[0.9em] ${footClass}`}
                >
                    Coming soon
                </Text>
            ) : (
                <Button
                    ref={plantTarget}
                    variant={ButtonVariant.Plain}
                    disabled={refusal !== null}
                    onPress={onBuy}
                    //  Named by the item, refused or not, so two cards on
                    //  a tab never read alike; the refusal reads after it.
                    label={`${isOpener ? "Open" : action} ${item.name}`}
                    className={`island-button island-button-go text-[1.1em] ${footClass}`}
                >
                    {buttonText}
                </Button>
            )}
            {/*  Kept the same height on every card, so the buttons of a
                 row line up whether or not a card is refused. */}
            <Text
                as="span"
                className="island-ink flex h-[2.2em] items-center text-center text-[0.75em] leading-tight"
            >
                {note}
                {/*  The greyed price says it to the eye alone. */}
                {refusal === notEnoughCoins && (
                    <Text as="span" className="sr-only">
                        {refusal}
                    </Text>
                )}
            </Text>
        </Text>
    );
}
