import { Button, ButtonVariant, Text } from "@spawnite/engine";
import { Coin } from "./Coin";
import { IslandPicture } from "./IslandPicture";
import { ShopBenefit } from "./ShopBenefit";
import type { ShopItem } from "./shopCatalog";
import { usePlantTarget } from "./usePlantTarget";

export interface BubbleRowProps {
    item: ShopItem;
    price: number;
    refusal: string | null;
    onBuy: () => void;
}

/** One purchase in the bubble: its picture and name, and a button at
 *  least 48 px tall, Android's touch target, carrying the coin and the
 *  price alone, as a shop card's does. A refused button greys, and its
 *  reason stands in small text under it.
 *  The bubble's heights are marked important, over the HUD's 44 px floor
 *  for every button on a touch screen. */
export function BubbleRow({ item, price, refusal, onBuy }: BubbleRowProps) {
    const plantTarget = usePlantTarget(item);
    return (
        <Text
            as="div"
            className="island-hud island-parchment flex max-w-[90vw] items-center gap-2 py-1 pr-1 pl-2"
        >
            <Text
                as="div"
                className="flex min-w-0 max-w-[16em] flex-col gap-0.5 text-left"
            >
                <Text
                    as="span"
                    className="island-ink flex items-center gap-1 text-[1.15em] leading-tight"
                >
                    <IslandPicture
                        picture={item.picture}
                        label={item.name}
                        className="size-7 shrink-0"
                    />
                    {item.name}
                </Text>
                <ShopBenefit item={item} compact />
            </Text>
            <Text
                as="div"
                className="flex max-w-[9em] shrink-0 flex-col items-center gap-0.5 text-center"
            >
                <Button
                    ref={plantTarget}
                    variant={ButtonVariant.Plain}
                    disabled={refusal !== null}
                    onPress={onBuy}
                    //  Named by the item, refused or not; the refusal
                    //  reads after it.
                    label={`Buy ${item.name}`}
                    className="island-button island-button-go island-outlined flex min-h-12! min-w-24 items-center justify-center px-3 disabled:opacity-100!"
                >
                    <Text as="span" className="flex items-center gap-1">
                        <Coin className="size-[1.2em]" />
                        <Text as="span" tabular>
                            {price.toLocaleString("en")}
                        </Text>
                    </Text>
                </Button>
                {refusal && (
                    <Text
                        as="span"
                        tabular
                        className="island-ink-sun pt-1 text-[0.9em] leading-tight"
                    >
                        {refusal}
                    </Text>
                )}
            </Text>
        </Text>
    );
}
