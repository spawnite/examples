import { useState } from "react";
import {
    Button,
    ButtonVariant,
    CommandStatus,
    Modal,
    sendCommand,
    Text,
    usePlayer,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import { chain, IslandUpgradeRefusal, RecipeRefusal } from "../juice/chain";
import {
    blendRecipes,
    blends,
    fruits,
    isBlend,
    Recipe,
    type Blend,
} from "../juice/recipes";
import {
    findLearnUpgrade,
    isRecipeLearned,
    isUpgradeOwned,
    islandUpgrades,
    readBottleSeconds,
} from "../juice/upgrades";
import { countOpenPresses } from "../juice/hoppers";
import { PressWork, readPressReport, type PressReport } from "../juice/presses";
import { readCoins } from "../juice/treasury";
import { countPagesFiled } from "../trail/trail";
import { readPressName } from "../workers/helpers";
import { readJuiceryView } from "../views/viewReads";
import { CloseButton } from "./CloseButton";
import { Coin } from "./Coin";
import { ConfirmPurchase, type PendingPurchase } from "./ConfirmPurchase";
import { useIsTreasuryOpen } from "./crew";
import { Sheet, useHud } from "./hudStore";
import {
    notEnoughCoins,
    readRefusalLine,
    readUpgradeName,
} from "./usePurchase";
import { IslandPicture } from "./IslandPicture";
import { islandModal } from "./islandModal";
import { nameRecipe, readRecipePicture } from "./islandLog";
import {
    isLargePurchase,
    ShopItemKind,
    shopItems,
    ShopTab,
} from "./shopCatalog";

/** The pages a blend the trail teaches asks for, or none for one the shop
 *  sells. */
function countPagesNeeded(recipe: Blend) {
    const { learn } = blends[recipe];
    return "pages" in learn ? learn.pages.length : 0;
}

//  The recipe board, Hay Day's production menu at a press: a card for
//  each press with what it makes now, and a card for each recipe with
//  its ratio, its bottles, its time and its price. A member learns a
//  blend once for the island and sets the chosen press to it; a visitor
//  reads the board.

/** What a refused learn or recipe says on the board's last line. */
const refusalLines: Record<IslandUpgradeRefusal | RecipeRefusal, string> = {
    [IslandUpgradeRefusal.Owned]: "The island knows it now",
    [IslandUpgradeRefusal.Locked]: "It needs an upgrade first",
    [IslandUpgradeRefusal.TooPoor]: notEnoughCoins,
    //  A visitor's refusal, "visitor" in both sets.
    [IslandUpgradeRefusal.Visitor]: "Members learn and set recipes",
    [IslandUpgradeRefusal.BoardClosed]: "The board opens after the second boat",
    [IslandUpgradeRefusal.Level]: "Upgrade the island first",
    [RecipeRefusal.PressUnavailable]: "That press is not built yet",
    [RecipeRefusal.Unlearned]: "The island has not learned it",
};

/** A press tab's line: the recipe it makes now, the vat's blend while
 *  the vat holds a batch, what it does, and the recipe set to come next. */
function describeWork(report: PressReport) {
    const isVatFull = report.bottlesLeft > 0;
    const making = nameRecipe(isVatFull ? report.batchRecipe : report.recipe);
    const then =
        isVatFull && report.recipe !== report.batchRecipe
            ? `, then ${nameRecipe(report.recipe)}`
            : "";
    return `${making}: ${describeState(report)}${then}`;
}

/** What a press does now, as its tab says it. */
function describeState(report: PressReport) {
    switch (report.work) {
        case PressWork.Pouring:
            return `${report.bottlesLeft} left`;
        case PressWork.Waiting:
            return `Needs ${report.needs
                .map(({ fruit, count }) => `${count} ${fruit}`)
                .join(" + ")}`;
        case PressWork.SpoutFull:
            return "Spout full";
        case PressWork.Pressing:
            return "Pressing";
        case PressWork.Idle:
            return "No fruit";
    }
}

/** A recipe card's facts: its ratio, its bottles and their price. */
interface RecipeFacts {
    recipe: Recipe;
    ratio: string;
    bottles: string;
    price: string;
}

const plainFacts: RecipeFacts = {
    recipe: Recipe.Plain,
    ratio: "Any one fruit",
    bottles: "1 bottle a fruit",
    price: Object.values(fruits)
        .map(({ bottlePrice }) => bottlePrice)
        .join(" or "),
};

const blendFacts: RecipeFacts[] = blendRecipes.map((recipe) => {
    const { west, east, bottlePrice } = blends[recipe];
    return {
        recipe,
        ratio: `${west.count} ${west.fruit} + ${east.count} ${east.fruit}`,
        bottles: `${west.count + east.count} bottles a batch`,
        price: String(bottlePrice),
    };
});

/** The Juicery row that learns `recipe`, which the confirm and the log
 *  show. */
function findLearnItem(recipe: Recipe) {
    return shopItems[ShopTab.Juicery].find(
        (item) =>
            item.kind === ShopItemKind.IslandUpgrade &&
            isBlend(recipe) &&
            item.upgrade === findLearnUpgrade(recipe),
    );
}

export function RecipeBoard() {
    const world = useWorld();
    const { sheet, press, choosePress, close } = useHud();
    const isTreasuryOpen = useIsTreasuryOpen(usePlayer());
    const coins = useWorldRead(readCoins) ?? 0;
    const pagesFiled = useWorldRead(countPagesFiled);
    const juicery = useWorldRead(readJuiceryView);
    const open = countOpenPresses(juicery);
    const reports = useWorldRead((read) =>
        Array.from({ length: open }, (_, index) =>
            readPressReport(read, index),
        ),
    );
    const [pending, setPending] = useState<PendingPurchase | null>(null);
    const [line, setLine] = useState<string | null>(null);
    const chosen = Math.min(press, open - 1);
    const seconds = readBottleSeconds(juicery);

    function learn(recipe: Recipe) {
        const upgrade = isBlend(recipe) ? findLearnUpgrade(recipe) : undefined;
        if (!upgrade) return;
        setPending(null);
        void sendCommand(world, chain.commands.buyIslandUpgrade, {
            upgrade,
        }).then((result) => {
            if (result.status === CommandStatus.Refused)
                setLine(readRefusalLine(refusalLines, result.reason));
        });
    }

    function askLearn(recipe: Recipe) {
        setLine(null);
        const item = findLearnItem(recipe);
        const upgrade = isBlend(recipe) ? findLearnUpgrade(recipe) : undefined;
        if (!item || !upgrade) return;
        const price = islandUpgrades[upgrade].price;
        if (isLargePurchase(price, coins))
            setPending({ item, price, action: "Learn" });
        else learn(recipe);
    }

    function use(recipe: Recipe) {
        setLine(null);
        void sendCommand(world, chain.commands.setPressRecipe, {
            press: chosen,
            recipe,
        }).then((result) => {
            if (result.status === CommandStatus.Refused)
                setLine(readRefusalLine(refusalLines, result.reason));
        });
    }

    function renderButton({ recipe }: RecipeFacts) {
        const isLearned = isRecipeLearned(juicery, recipe);
        const isInUse = reports[chosen]?.recipe === recipe;
        const frame = "island-button island-outlined mt-auto w-full";
        const className = `${frame} whitespace-nowrap`;
        if (!isTreasuryOpen)
            return (
                <Text
                    as="span"
                    className={`${className} island-button-cream text-center text-[0.85em]`}
                >
                    Members set
                </Text>
            );
        const upgrade = isBlend(recipe) ? findLearnUpgrade(recipe) : undefined;
        if (!isLearned && isBlend(recipe) && !upgrade)
            return (
                //  Wraps, since the line outruns a narrow card's width.
                <Text
                    as="span"
                    className={`${frame} island-button-cream text-center text-[0.8em] leading-tight`}
                >
                    {`Pages on the trail: ${pagesFiled} of ${countPagesNeeded(recipe)}`}
                </Text>
            );
        if (!isLearned && upgrade) {
            const { price, needs } = islandUpgrades[upgrade];
            const isPoor = coins < price;
            const isLocked =
                !!needs && !(juicery && isUpgradeOwned(juicery, needs));
            const refusal =
                isLocked && needs
                    ? `Needs ${readUpgradeName(needs)}`
                    : isPoor
                      ? notEnoughCoins
                      : null;
            //  The coin and the price alone on the button, as on a shop
            //  card, and a refusal but the treasury's shortfall under it.
            return (
                <>
                    <Button
                        variant={ButtonVariant.Plain}
                        disabled={refusal !== null}
                        onPress={() => askLearn(recipe)}
                        label={refusal ?? "Learn"}
                        className={`${className} island-button-sun text-[1.05em]`}
                    >
                        <Text
                            as="span"
                            className="flex items-center justify-center gap-1"
                        >
                            <Coin className="size-[1.1em]" />
                            {price}
                        </Text>
                    </Button>
                    {refusal && refusal !== notEnoughCoins && (
                        <Text
                            as="span"
                            className="island-ink text-center text-[0.75em] leading-tight"
                        >
                            {refusal}
                        </Text>
                    )}
                </>
            );
        }
        if (isInUse)
            return (
                <Text
                    as="span"
                    className="island-button island-button-cream island-ink mt-auto w-full whitespace-nowrap text-center text-[1.05em]"
                >
                    In use
                </Text>
            );
        return (
            <Button
                variant={ButtonVariant.Plain}
                onPress={() => use(recipe)}
                className={`${className} island-button-go text-[1.05em]`}
            >
                Use
            </Button>
        );
    }

    function renderCard(facts: RecipeFacts) {
        const { recipe, ratio, bottles, price } = facts;
        const timeScale = isBlend(recipe) ? blends[recipe].pressTimeScale : 1;
        const isLearned = isRecipeLearned(juicery, recipe);
        return (
            <Text
                key={recipe}
                as="div"
                className="island-parchment flex w-[9.5em] flex-col items-center gap-0.5 px-2 pt-1.5 pb-2"
            >
                <Text as="span" className="island-ink text-[1.05em] capitalize">
                    {nameRecipe(recipe)}
                </Text>
                <IslandPicture
                    picture={readRecipePicture(recipe)}
                    label={nameRecipe(recipe)}
                    className="size-[min(4.5em,11vh)]"
                />
                <Text
                    as="span"
                    className="island-ink-go whitespace-nowrap text-[0.9em]"
                >
                    {ratio}
                </Text>
                <Text
                    as="span"
                    className="island-ink whitespace-nowrap text-[0.8em]"
                >
                    {bottles}
                </Text>
                <Text
                    as="span"
                    className="island-ink whitespace-nowrap text-[0.8em]"
                >
                    {seconds * timeScale} s a bottle
                </Text>
                <Text as="span" className="flex items-center gap-1">
                    <Coin className="size-[1.2em]" />
                    <Text as="span" tabular className="island-ink text-[1.1em]">
                        {price}
                    </Text>
                </Text>
                {isBlend(recipe) && isLearned && (
                    <Text as="span" className="island-ink-sun text-[0.75em]">
                        Rosa's boats ask for it
                    </Text>
                )}
                {renderButton(facts)}
            </Text>
        );
    }

    return (
        <>
            <Modal
                {...islandModal}
                open={sheet === Sheet.Recipes && pending === null}
                title="Recipes"
                onClose={close}
            >
                <CloseButton onPress={close} />
                <Text
                    as="div"
                    className="flex w-[min(42em,90vw)] flex-col gap-2"
                >
                    <Text
                        as="div"
                        className="flex flex-wrap justify-center gap-1.5"
                    >
                        {reports.map((report, index) =>
                            report ? (
                                <Button
                                    key={index}
                                    variant={ButtonVariant.Plain}
                                    pressed={index === chosen}
                                    onPress={() => choosePress(index)}
                                    className="island-button island-button-wood flex items-center gap-1.5 px-2 py-1 text-[0.9em]"
                                >
                                    <IslandPicture
                                        picture={readRecipePicture(
                                            report.recipe,
                                        )}
                                        label=""
                                        className="size-[2.2em]"
                                    />
                                    <Text
                                        as="span"
                                        className="flex flex-col items-start leading-tight"
                                    >
                                        <Text
                                            as="span"
                                            className="island-outlined capitalize"
                                        >
                                            {readPressName(index)}
                                        </Text>
                                        <Text
                                            as="span"
                                            className="text-[0.85em]"
                                        >
                                            {describeWork(report)}
                                        </Text>
                                    </Text>
                                </Button>
                            ) : null,
                        )}
                    </Text>
                    <Text
                        as="div"
                        className="flex max-h-[55vh] flex-wrap justify-center gap-2.5 overflow-y-auto p-1"
                    >
                        {[plainFacts, ...blendFacts].map(renderCard)}
                    </Text>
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
                onBuy={() => {
                    const recipe = blendRecipes.find(
                        (each) => findLearnItem(each) === pending?.item,
                    );
                    if (recipe) learn(recipe);
                }}
                onCancel={() => setPending(null)}
            />
        </>
    );
}
