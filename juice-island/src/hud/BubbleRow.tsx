import { Button, ButtonVariant, Text } from "@spawnite/engine";
import { Coin } from "./Coin";
import { IslandPicture } from "./IslandPicture";
import type { ShopItem } from "./shopCatalog";
import { usePlantTarget } from "./usePlantTarget";
import { notEnoughCoins } from "./usePurchase";

export interface BubbleRowProps {
    item: ShopItem;
    price: number;
    refusal: string | null;
    onBuy: () => void;
}

/** One purchase in the bubble: its picture and name, and a button at
 *  least 48 px tall, Android's touch target, carrying the coin and the
 *  price alone, as a shop card's does. A refused button greys, and any
 *  refusal but the treasury's shortfall stands in small text under it.
 *  The bubble's heights are marked important, over the HUD's 44 px floor
 *  for every button on a touch screen. */
export function BubbleRow({ item, price, refusal, onBuy }: BubbleRowProps) {
    const plantTarget = usePlantTarget(item, 1);
    return (
        <Text
            as="div"
            className="island-parchment flex items-center gap-2 py-1 pr-1 pl-2"
        >
            <IslandPicture
                picture={item.picture}
                label={item.name}
                className="size-9"
            />
            <Text as="span" className="island-ink text-[0.95em]">
                {item.name}
            </Text>
            <Text as="div" className="flex flex-col items-center gap-0.5">
                <Button
                    ref={plantTarget}
                    variant={ButtonVariant.Plain}
                    disabled={refusal !== null}
                    onPress={onBuy}
                    //  Named by the item, refused or not; the refusal
                    //  reads after it.
                    label={`Buy ${item.name}`}
                    className="island-button island-button-go island-outlined flex min-h-12! min-w-24 items-center justify-center px-3"
                >
                    <Text as="span" className="flex items-center gap-1">
                        <Coin className="size-[1.2em]" />
                        <Text as="span" tabular>
                            {price.toLocaleString("en")}
                        </Text>
                    </Text>
                </Button>
                {refusal && refusal !== notEnoughCoins && (
                    <Text as="span" className="island-ink text-[0.7em]">
                        {refusal}
                    </Text>
                )}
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
