import { useEffect } from "react";
import { Button, ButtonVariant, Modal, Text } from "@spawnite/engine";
import { islandUpgrades } from "../juice/upgrades";
import {
    countHired,
    HelperJob,
    pickerPlots,
    readPlotName,
} from "../workers/helpers";
import { CloseButton } from "./CloseButton";
import { ConfirmPurchase } from "./ConfirmPurchase";
import { Placing, Sheet, useHud } from "./hudStore";
import { useStoredPalms } from "./useStoredPalms";
import { islandModal } from "./islandModal";
import { ShopCard } from "./ShopCard";
import {
    listShownItems,
    listShownTabs,
    readHireEffect,
    readLevelItem,
    readTreeItem,
    ShopItemKind,
    type ShopItem,
    shopItems,
    ShopTab,
} from "./shopCatalog";
import { readAction, usePurchase } from "./usePurchase";

/** Whether `card`, as the tab draws it, is the `recommended` one: the
 *  same row, or a copy the tab drew for the island's level, such as the
 *  next level's Upgrade island or a tree with its harvest. */
function isSameCard(card: ShopItem, recommended: ShopItem | null) {
    if (!recommended || card.kind !== recommended.kind) return false;
    return (
        card === recommended ||
        card.kind === ShopItemKind.IslandLevel ||
        card.name === recommended.name
    );
}

/** The shop: five wooden tabs over cream cards, each card's price and
 *  what it adds before a purchase, and the one question for a purchase
 *  above a tenth of the treasury. A tree goes to the room as `plantTree`
 *  and an island upgrade as `buyIslandUpgrade`; a palm hands the build tool
 *  a ghost, paid as it is set down. The Decor tab's member buttons move,
 *  store and take out a palm, for nothing. */
export function Shop() {
    const {
        sheet,
        tab,
        socket,
        offer,
        recommended,
        takeOffer,
        setTab,
        close,
        place,
        openRecipes,
        openPavilion,
    } = useHud();
    const {
        coins,
        juicery,
        level,
        helpers,
        nextHires,
        pickerPlaces,
        isVisitor,
        readPrice,
        isOwned,
        readTrainingEffect,
        readRefusal,
        buy,
        pending,
        setPending,
        line,
        complete,
    } = usePurchase({
        socket,
        onAccepted: close,
        onPlace: () => place(Placing.Palm),
    });

    const storedPalms = useStoredPalms();

    //  The Picker card stands once for each plot a picker could work, so
    //  the crew picks the plot, as a tree's bubble let it before; with
    //  none, once, with its refusal.
    //  A tab and its rows show from the island level that opens them, and
    //  "Upgrade island" shows the next level's card.
    const tabs = listShownTabs(level);
    const cards = listShownItems(tab, level).flatMap((item): ShopItem[] =>
        item.kind === ShopItemKind.IslandLevel
            ? [readLevelItem(item, level)]
            : item.kind === ShopItemKind.Tree
              ? [readTreeItem(item, level)]
              : item.kind === ShopItemKind.Helper &&
                  item.job === HelperJob.Picker &&
                  pickerPlaces.length > 0
                ? pickerPlaces.map((place) => ({
                      ...item,
                      place,
                      //  On the card's face, so two offers never read alike:
                      //  "West limes picker".
                      name: `${readPlotName(pickerPlots[place]).replace(/^./, (first) => first.toUpperCase())} picker`,
                  }))
                : [item],
    );

    //  A For sale sign's press asks about its purchase at once, unless the
    //  card would refuse it, which the tab then shows.
    useEffect(() => {
        if (offer === null) return;
        takeOffer();
        const item = shopItems[tab].find(
            (each) =>
                each.kind === ShopItemKind.IslandUpgrade &&
                each.upgrade === offer,
        );
        const price = islandUpgrades[offer].price;
        if (item && readRefusal(item, price) === null)
            setPending({ item, price, action: readAction(item) });
    });

    const isOpen = sheet === Sheet.Shop && pending === null;
    // Only the first worker is recommended. The row survives a crew hire.
    const best =
        recommended?.kind === ShopItemKind.Worker && helpers?.workers
            ? null
            : recommended;

    return (
        <>
            {/* Anchor the tabs and Close while the list below changes height. */}
            <Modal
                {...islandModal}
                classNames={{
                    ...islandModal.classNames,
                    pane: `${islandModal.classNames?.pane} max-sm:px-2!`,
                }}
                dialogClassName={`${islandModal.dialogClassName} [--shop-top:max(0px,15dvh-4.5rem)] sm:[--shop-top:max(0px,21dvh-5rem)] mt-(--shop-top) max-h-[calc(100dvh-var(--shop-top)-1.5rem)]`}
                open={isOpen}
                title="Shop"
                onClose={close}
            >
                <CloseButton onPress={close} />
                <Text
                    as="div"
                    className={`flex flex-col gap-2 ${tabs.length === 2 ? "w-[min(32em,88vw)]" : "w-[min(49em,88vw)]"}`}
                >
                    <Text
                        as="div"
                        className="flex flex-wrap justify-center gap-1.5"
                    >
                        {tabs.map((each) => (
                            <Button
                                key={each.tab}
                                variant={ButtonVariant.Plain}
                                pressed={each.tab === tab}
                                onPress={() => setTab(each.tab)}
                                className="island-button island-button-wood island-outlined text-[0.95em] max-sm:px-[0.4em]!"
                            >
                                {each.label}
                            </Button>
                        ))}
                    </Text>
                    <Text
                        as="div"
                        key={tab}
                        className="flex max-h-[55vh] flex-wrap justify-center gap-2.5 overflow-y-auto p-1 pt-4 max-sm:max-h-[68vh]"
                    >
                        {cards.map((item) => {
                            const price = readPrice(item);
                            return (
                                <ShopCard
                                    //  Two trainings share a name, "Quick
                                    //  feet", and never a picture; the
                                    //  Picker cards, their plot.
                                    key={`${item.name}:${item.picture}:${item.kind === ShopItemKind.Helper ? item.place : ""}`}
                                    item={item}
                                    isRecommended={isSameCard(item, best)}
                                    price={price}
                                    isOwned={isOwned(item)}
                                    {...(item.kind ===
                                        ShopItemKind.Training && {
                                        effect: readTrainingEffect(
                                            item.job,
                                            item.training,
                                        ),
                                    })}
                                    {...(item.kind === ShopItemKind.Helper && {
                                        hired: countHired(helpers, item.job),
                                        effect: readHireEffect(
                                            item.job,
                                            item.place ?? nextHires[item.job],
                                        ),
                                    })}
                                    action={readAction(item)}
                                    refusal={
                                        item.kind ===
                                            ShopItemKind.RecipeBoard ||
                                        item.kind === ShopItemKind.Pavilion
                                            ? juicery?.recipeBoard
                                                ? null
                                                : "After the second boat"
                                            : readRefusal(item, price)
                                    }
                                    onBuy={() =>
                                        item.kind === ShopItemKind.RecipeBoard
                                            ? openRecipes()
                                            : item.kind ===
                                                ShopItemKind.Pavilion
                                              ? openPavilion()
                                              : price !== null &&
                                                buy(item, price)
                                    }
                                />
                            );
                        })}
                    </Text>
                    {tab === ShopTab.Decor && !isVisitor && (
                        <Text
                            as="div"
                            className="flex flex-wrap justify-center gap-2"
                        >
                            <Button
                                variant={ButtonVariant.Plain}
                                onPress={() => place(Placing.Move)}
                                className="island-button island-button-cream"
                            >
                                Move decor
                            </Button>
                            <Button
                                variant={ButtonVariant.Plain}
                                onPress={() => place(Placing.Store)}
                                className="island-button island-button-cream"
                            >
                                Store decor
                            </Button>
                            {storedPalms > 0 && (
                                <Button
                                    variant={ButtonVariant.Plain}
                                    onPress={() => place(Placing.Retrieve)}
                                    className="island-button island-button-cream"
                                >
                                    {`Take out (${storedPalms})`}
                                </Button>
                            )}
                        </Text>
                    )}
                    {line && (
                        <Text className="text-center island-ink-sun">
                            {line}
                        </Text>
                    )}
                </Text>
            </Modal>
            <ConfirmPurchase
                pending={pending}
                coins={coins}
                onBuy={() => pending && complete(pending)}
                onCancel={() => setPending(null)}
            />
        </>
    );
}
