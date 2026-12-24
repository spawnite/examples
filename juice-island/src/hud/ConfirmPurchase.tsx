import {
    Button,
    ButtonVariant,
    Modal,
    Text,
    useWorldRead,
} from "@spawnite/engine";
import { openingStepReward, readJuicery } from "../juice/stations";
import { isFeatureOpen } from "../juice/upgrades";
import { IslandFeature } from "../land/levels";
import { WorkerJobs } from "./WorkerJobs";
import { ShopBenefit } from "./ShopBenefit";
import { describeBalance } from "./purchaseBalance";
import { Coin } from "./Coin";
import { ShopPicture } from "./ShopPicture";
import { islandModal } from "./islandModal";
import { ShopItemKind, type ShopItem } from "./shopCatalog";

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

type PurchaseBalanceProps = Pick<ConfirmPurchaseProps, "coins"> & {
    pending: PendingPurchase;
};

/** The first planting earns a bonus in the same step, but the island
 *  still needs the whole price up front. */
function PurchaseBalance({
    pending: { item, price },
    coins,
}: PurchaseBalanceProps) {
    const { earnsBonus, isOpening } = useWorldRead((world) => {
        const juicery = readJuicery(world);
        const earnsBonus =
            item.kind === ShopItemKind.Tree &&
            juicery?.isFirstTreePaid === false;
        return {
            earnsBonus,
            isOpening:
                earnsBonus && isFeatureOpen(juicery, IslandFeature.FruitStand),
        };
    });
    const bonus = earnsBonus && coins >= price ? openingStepReward : 0;
    return (
        <Text as="div" className="flex flex-col items-center leading-tight">
            {bonus > 0 && (
                <Text className="island-ink-go">
                    First tree bonus +{bonus} coins
                </Text>
            )}
            <Text tabular className="island-ink text-[1.1em]">
                {describeBalance(coins + bonus, price)}
            </Text>
            {!isOpening && price <= coins && coins > 0 && (
                <Text className="text-[0.9em] island-ink-sun">
                    Spends {Math.round((price / coins) * 100)}% of the treasury
                </Text>
            )}
        </Text>
    );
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
    // The dialog provides its own shade. A second spotlight over Buy
    // would obscure the cost and block Not now.
    return (
        <Modal
            {...islandModal}
            open={pending !== null}
            title={pending?.item.name ?? ""}
            onClose={onCancel}
            actions={
                <>
                    <Button
                        variant={ButtonVariant.Plain}
                        onPress={onBuy}
                        disabled={!!pending && coins < pending.price}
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
                <Text
                    as="div"
                    className="flex w-[min(23em,74vw)] flex-col items-center gap-2 text-center"
                >
                    <ShopPicture
                        item={pending.item}
                        className={
                            pending.item.kind === ShopItemKind.Worker
                                ? "size-[min(4.5em,12vh)]"
                                : "size-[min(7em,22vh)]"
                        }
                    />
                    {pending.item.kind === ShopItemKind.Worker ? (
                        <WorkerJobs />
                    ) : (
                        <ShopBenefit item={pending.item} />
                    )}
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
                    {pending.item.kind === ShopItemKind.Training && (
                        <Text className="text-[0.95em] island-ink">
                            For good, and for every {pending.item.job} hired
                            later
                        </Text>
                    )}
                    <PurchaseBalance pending={pending} coins={coins} />
                </Text>
            )}
        </Modal>
    );
}
