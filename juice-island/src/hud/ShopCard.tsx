import { Button, ButtonVariant, Text } from "@spawnite/engine";
import { domAnimation, LazyMotion, m } from "motion/react";
import { useEffect, useRef } from "react";
import { Coin } from "./Coin";
import { ShopPicture } from "./ShopPicture";
import { SunTag } from "./SunTag";
import { WorkerJobs } from "./WorkerJobs";
import { ShopBenefit } from "./ShopBenefit";
import { ShopItemKind, type ShopItem } from "./shopCatalog";
import { usePlantTarget } from "./usePlantTarget";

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

/** Keep the benefit above the price even when one tap buys the item. */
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
    const isWorker = item.kind === ShopItemKind.Worker;
    const isLevel = item.kind === ShopItemKind.IslandLevel && !isOwned;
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
    const plantTarget = usePlantTarget(item);
    const isOpener =
        item.kind === ShopItemKind.RecipeBoard ||
        item.kind === ShopItemKind.Pavilion;
    const hasAction = isOpener || (!isOwned && !isComingSoon && price !== null);
    const width = isWorker
        ? "w-full sm:grid sm:grid-cols-[1fr_2fr] sm:justify-items-center"
        : isLevel
          ? "w-full max-w-[23em]"
          : "w-[min(11.5em,calc(50%-0.35rem))] only:w-full only:max-w-[20em]";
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
    return (
        <Text
            as="div"
            className={`island-parchment group relative flex min-h-[12em] flex-col items-center gap-1 px-2 pt-3 pb-2 text-center ${width} ${isComingSoon ? "opacity-70" : ""} ${isRecommended ? "island-parchment-best" : ""}`}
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
            <Text
                as="span"
                className="island-ink text-[1.05em] leading-tight text-balance"
            >
                {item.name}
            </Text>
            <ShopPicture
                item={item}
                className={`${isWorker ? "size-[min(4.5em,12vh)]" : "size-[min(5.5em,13vh)]"} ${isComingSoon ? "grayscale" : ""}`}
            />
            {isWorker ? (
                <Text
                    as="div"
                    className="my-1 sm:col-start-2 sm:row-span-4 sm:row-start-1"
                >
                    <WorkerJobs />
                </Text>
            ) : (
                !isOwned && (
                    <ShopBenefit item={item} effect={effect} hired={hired} />
                )
            )}
            {isOwned && !isOpener ? (
                <Text
                    as="span"
                    className={`island-button island-button-cream text-[1.05em] ${footClass}`}
                >
                    {isWorker ? "All workers hired" : "Owned"}
                </Text>
            ) : !hasAction ? (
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
                    className={`island-button island-button-go text-[1.1em] disabled:opacity-100! ${footClass}`}
                >
                    {buttonText}
                </Button>
            )}
            {/* Reserve two lines for refusals on cards that share a row. */}
            <Text
                as="span"
                tabular
                className={`island-ink-sun flex items-center text-center text-[0.9em] leading-tight empty:pt-0 pt-1 ${isWorker || isLevel ? "min-h-[1.65em] empty:hidden" : "min-h-[2.5em] group-only:empty:hidden"}`}
            >
                {hasAction && refusal}
            </Text>
        </Text>
    );
}
