import {
    Button,
    ButtonVariant,
    Counter,
    Image,
    InteractChoiceTrait,
    Panel,
    readBoundKeys,
    Row,
    sendCommand,
    Slot,
    Stack,
    Text,
    useAction,
    usePlayer,
    useCharacter,
    useTrait,
    useWallet,
    useWorld,
    useWorldRead,
    type PageActionHandle,
} from "@spawnite/engine";
import { findTimeOfDay } from "@spawnite/engine/core";
import { countItem, InventoryTrait } from "@spawnite/engine/inventory";
import { readCount, readCountClass } from "./countLooks";
import { farm } from "./farm.plugin";
import { goalPictures } from "./goalPictures";
import { formatHour } from "./HarbourQuay";
import { coinName } from "./Pickups";
import { farmPromptClass } from "./prompt";
import { readOfferCardClass } from "./offerCard";
import { isShopOpen, readShopOpening, ShopTrait } from "./shops";
import {
    findNextStep,
    listStepGoods,
    readUpgradeStep,
    shopUpgrades,
    Upgrade,
    upgradeGoodSources,
    upgradeRules,
} from "./upgrades";
import { FarmMap } from "./maps";
import { BoundPrompt } from "./BoundPrompt";
import { PadCardRow } from "./PadCardRow";
import { readPriceCount } from "./PricedPrompt";

//  Stardew Valley's shop opens a list of goods with their prices, and Hay
//  Day's upgrade card shows what the next level adds and its cost. A shop
//  on the craft street opens its offers at the foot of the screen while
//  the player stands at its counter: each offer's picture, its next step
//  and its price, a click, a tap or its key buying it.

/** The key that buys each offer, by its place on the card: the board's
 *  keys, since a counter and the board are never at hand together. */
const buyActions: readonly PageActionHandle[] = [
    farm.actions.pickFirst,
    farm.actions.pickSecond,
    farm.actions.pickThird,
];

/** Each upgrade's picture. */
const upgradePictures: Record<Upgrade, string> = {
    [Upgrade.Larder]: goalPictures.larder,
    [Upgrade.Crates]: goalPictures.crate,
    [Upgrade.Sprinklers]: goalPictures.sprinkler,
    [Upgrade.Cart]: goalPictures.cart,
};

/** The map names the sprinklers' card says. */
const mapNames: Record<FarmMap, string> = {
    [FarmMap.Farm]: "the farm's",
    [FarmMap.Village]: "the village's",
    [FarmMap.Harbour]: "the harbour's",
    [FarmMap.Mine]: "the mine's",
    [FarmMap.MineInside]: "the mine's",
    [FarmMap.Glade]: "the glade's",
};

/** What the next step of `upgrade` gives, in a player's words, once. */
function describeStep(upgrade: Upgrade, step: number) {
    switch (upgrade) {
        case Upgrade.Larder: {
            const { room } = upgradeRules[upgrade].steps[step].effect;
            return `Larder holds ${room}`;
        }
        case Upgrade.Crates: {
            const share = upgradeRules[upgrade].steps[step].effect;
            return share === 2
                ? "Crates hold double"
                : "Crates hold half again";
        }
        case Upgrade.Sprinklers: {
            const map = upgradeRules[upgrade].steps[step].effect;
            return `Sprinklers on ${mapNames[map]} plots`;
        }
        case Upgrade.Cart: {
            const loaves = upgradeRules[upgrade].steps[step].effect;
            return `Cart carries ${loaves} loaves`;
        }
    }
}

/** What `OfferCard` takes: the upgrade, and the key that buys it. */
interface OfferCardProps {
    upgrade: Upgrade;
    buyAction?: PageActionHandle;
}

/** One offer: its picture, what its next step gives and its price in
 *  coins and goods, each good with where it comes from nearest, lit once
 *  the wallet and the bag cover it; a bought-out offer says so. A card
 *  short of its price keeps its plate whole, as the crop sign's cards do,
 *  and reads unlit by its rim and its key alone. */
function OfferCard({ upgrade, buyAction }: OfferCardProps) {
    const world = useWorld();
    const coins = useWallet().coins;
    const character = useCharacter();
    //  Read for its rerender: the bag the goods' counts read.
    useTrait(character, InventoryTrait);
    const step = useWorldRead(() => readUpgradeStep(world, upgrade));
    const next = useWorldRead(() => findNextStep(world, upgrade));
    const goods = next ? listStepGoods(next) : [];
    const readHeld = (item: (typeof goods)[number]["item"]) =>
        character ? countItem(character, item) : 0;
    const isShort =
        !next ||
        coins < next.coins ||
        goods.some(({ item, count }) => readHeld(item) < count);
    const buy = () => {
        if (!isShort)
            void sendCommand(world, farm.commands.buyUpgrade, {
                upgrade,
                bought: step,
            });
    };
    useAction(buyAction ?? farm.actions.pickFirst, {
        enabled: buyAction !== undefined && !isShort,
        onPress: buy,
    });
    const key = buyAction && readBoundKeys(buyAction)[0]?.replace(/^Digit/, "");
    const name = upgradeRules[upgrade].name;
    return (
        <Button
            variant={ButtonVariant.Plain}
            label={next ? `Buy ${name.toLowerCase()}` : `${name}: bought`}
            {...(key && !isShort && { keyShortcuts: key })}
            disabled={isShort}
            onPress={buy}
            classNames={{ icon: "flex-col gap-1" }}
            className={readOfferCardClass(!isShort)}
        >
            <Row gap="sm" align="center">
                <Image
                    src={upgradePictures[upgrade]}
                    label={name}
                    className="size-8 shrink-0"
                />
                <Text size="sm" className="font-semibold text-inherit">
                    {next ? describeStep(upgrade, step) : `${name}: bought`}
                </Text>
            </Row>
            {next && (
                <Row gap="lg" align="center">
                    <Counter
                        {...readCount(coinName)}
                        value={readPriceCount(coins, next.coins)}
                        size="sm"
                        {...(coins < next.coins && {
                            className: readCountClass(coins, next.coins),
                        })}
                    />
                    {goods.map(({ item, count }) => (
                        <Counter
                            key={item}
                            {...readCount(item)}
                            value={`${readHeld(item)}/${count}`}
                            size="sm"
                            className={readCountClass(readHeld(item), count)}
                        />
                    ))}
                    {buyAction && !isShort && (
                        <BoundPrompt
                            input={buyAction}
                            className="ml-auto pointer-coarse:hidden"
                        />
                    )}
                </Row>
            )}
            {goods.map(({ item }) => (
                <Text key={item} size="sm" className="text-inherit opacity-80">
                    {upgradeGoodSources[item]}
                </Text>
            ))}
        </Button>
    );
}

/** The shop counter the player stands at, or null. */
function useShopAtHand() {
    const choice = useTrait(usePlayer(), InteractChoiceTrait);
    const counter = choice?.interactable ?? undefined;
    return useTrait(counter, ShopTrait)?.shop ?? null;
}

/** The offers of the shop the player stands at, at the foot of the
 *  screen, or the hour it opens while it is shut. */
export function ShopPanel() {
    const world = useWorld();
    const shop = useShopAtHand();
    const isOpen = useWorldRead(() => isShopOpen(world));
    const opensAt = useWorldRead(() =>
        readShopOpening(findTimeOfDay(world) ?? 0),
    );
    if (!shop) return null;
    const offers = shopUpgrades[shop];
    return (
        <Panel
            slot={Slot.Bottom}
            className="w-max max-w-[calc(100vw-1rem)] flex-row flex-wrap items-stretch justify-center gap-1.5"
        >
            <PadCardRow>
                {!isOpen ? (
                    <Stack
                        justify="center"
                        className={`${farmPromptClass} min-w-40 px-2 py-1.5`}
                    >
                        <Text size="sm" className="text-inherit">
                            {`Opens ${formatHour(opensAt)}`}
                        </Text>
                    </Stack>
                ) : (
                    offers.map((upgrade, index) => (
                        <OfferCard
                            key={upgrade}
                            upgrade={upgrade}
                            buyAction={buyActions[index]}
                        />
                    ))
                )}
            </PadCardRow>
        </Panel>
    );
}
