import { Button, ButtonVariant, Modal, Text } from "@spawnite/engine";
import { Coin } from "./Coin";
import { IslandPicture } from "./IslandPicture";
import { islandModal } from "./islandModal";
import { ShopItemKind, type ShopItem } from "./shopCatalog";
import { usePlantTarget } from "./usePlantTarget";

export interface PendingPurchase {
    item: ShopItem;
    price: number;
    /** What the yes button says: Buy, or Place for a piece paid as it is
     *  set down. */
    action: string;
}

interface ConfirmPurchaseProps {
    pending: PendingPurchase | null;
    coins: number;
    onBuy: () => void;
    onCancel: () => void;
}

/** The one question before a purchase above a tenth of the treasury: what
 *  it costs, what it adds, and the share of the crew's coins it spends,
 *  with Buy and Not now under the card. */
export function ConfirmPurchase({
    pending,
    coins,
    onBuy,
    onCancel,
}: ConfirmPurchaseProps) {
    const share =
        pending && coins > 0 ? Math.round((pending.price / coins) * 100) : 0;
    const plantTarget = usePlantTarget(pending?.item, 2);
    return (
        <Modal
            {...islandModal}
            open={pending !== null}
            title={pending?.item.name ?? ""}
            onClose={onCancel}
            actions={
                <>
                    <Button
                        ref={plantTarget}
                        variant={ButtonVariant.Plain}
                        onPress={onBuy}
                        className="island-button island-button-go island-outlined min-w-[7em] text-[1.4em]"
                    >
                        {pending?.action}
                    </Button>
                    <Button
                        variant={ButtonVariant.Plain}
                        onPress={onCancel}
                        className="island-button island-button-cream text-[1.2em]"
                    >
                        Not now
                    </Button>
                </>
            }
        >
            {pending && (
                //  Wide enough on a desktop for the plaque above to hold a
                //  tree's name whole at its 1.6em; a phone keeps the narrower
                //  card and its name truncates.
                <Text
                    as="div"
                    className="flex min-w-[15em] flex-col items-center gap-2 sm:min-w-[22em]"
                >
                    <IslandPicture
                        picture={pending.item.picture}
                        label={pending.item.name}
                        className="size-[min(7em,22vh)]"
                    />
                    <Text as="span" className="flex items-center gap-2">
                        <Coin className="size-[2em]" />
                        <Text
                            as="span"
                            tabular
                            className="island-ink text-[2em]"
                        >
                            {pending.price.toLocaleString("en")}
                        </Text>
                    </Text>
                    {pending.item.effect && (
                        <Text className="island-ink-go">
                            {pending.item.effect}
                        </Text>
                    )}
                    {pending.item.kind === ShopItemKind.Training && (
                        <Text className="text-[0.95em] island-ink">
                            For good, and for every {pending.item.job} hired
                            later
                        </Text>
                    )}
                    <Text className="text-[0.95em] island-ink-sun">
                        Spends {share}% of the treasury
                    </Text>
                </Text>
            )}
        </Modal>
    );
}
