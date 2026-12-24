import {
    Anchor,
    Button,
    ButtonVariant,
    Icon,
    Panel,
    readTrait,
    sendCommand,
    Text,
    usePlayer,
    useWorld,
    useWorldRead,
    Views,
} from "@spawnite/engine";
import { TutorialsTrait, useActiveTutorial } from "@spawnite/engine/tutorials";
import { choreTutorials } from "../controls/tutorials";
import { useEffect, useRef, type Ref } from "react";
import { toolNames } from "../scenes/ToolRack";
import { useUpgradeArrow } from "./IslandTutorialTarget";
import { choreStepNames } from "./useIsPointerDue";
import { findSeated } from "./crew";
import { findStand, isBellReady, tastingStand } from "../juice/stand";
import { toolRack } from "../workers/tools";
import { type IslandUpgrade } from "../juice/recipes";
import { isRecipeBoardOpen } from "../juice/upgrades";
import { saleSites } from "../land/forSale";
import { IslandTool, OrderKind } from "../workers/helpers";
import { sockets } from "../land/layout";
import {
    isSocketPlanted,
    levelGoalStations,
    TapKind,
    type TapTarget,
} from "../controls/tap";
import { BoatOrderLine } from "./BoatOrderCard";
import { BubbleRow } from "./BubbleRow";
import { QueueLine } from "./QueueLine";
import { WorkerLine } from "./WorkerLine";
import { ConfirmPurchase } from "./ConfirmPurchase";
import { isUpgradeOffered, pressWideUpgrades, useBestMove } from "./bestMove";
import { isSameTarget, useHud } from "./hudStore";
import {
    findUpgradeCard,
    readLevelItem,
    readTreeItem,
    ShopItemKind,
    shopItems,
    ShopTab,
    type LevelShopItem,
    type TreeShopItem,
    type ShopItem,
} from "./shopCatalog";
import { findNextLevel, IslandFeature, isFeatureOpenAt } from "../land/levels";
import { usePurchase } from "./usePurchase";

//  The bubble a tap opens over what it selected, as Cat Snack Bar's box
//  opens over a tapped item: one row for the thing's own next upgrade, its
//  coin and price on the button, and a second tap on the button buys
//  through the shop's own price, refusal and send. A refused button
//  greys, and the reason stands under it. Hires and
//  trainings are the shop's Helpers tab's alone, as Hay Day's and Clash of
//  Clans' tapped buildings keep their staff to a menu of its own.

interface TapBubbleProps {
    target: TapTarget;
}

/** The bubble over the thing of `kind` and `index`, while a tap has it
 *  selected; drawn inside that thing's entity, which it stands over. */
export function TapBubbleAt({ kind, index }: TapTarget) {
    const selection = useHud((state) => state.selection);
    if (selection?.kind !== kind || selection.index !== index)
        //  An open bubble elsewhere keeps the island's other arrows down.
        return upgradeKinds.has(kind) && !selection ? (
            <Views>
                <UpgradeBadge target={{ kind, index }} />
            </Views>
        ) : null;
    return (
        <Views>
            <SelectedBubble target={selection} />
        </Views>
    );
}

/** Over the thing, clear of a tree's crown or a hut's roof, so the
 *  bubble never hides what it sells; an empty tree spot's stands on its
 *  pit, its tail on the ground's mark. */
function SelectedBubble({ target }: TapBubbleProps) {
    const isOnGround = useIsGroundTarget(target);
    const tutorial = useActiveTutorial();
    // The goal already shows the order. Leave the sail and hull clear
    // while the hand points at the boat.
    if (
        target.kind === TapKind.Boat &&
        tutorial === choreTutorials[OrderKind.Load]
    )
        return null;
    return (
        <group
            position-y={
                isOnGround
                    ? groundBubbleHeight
                    : target.kind === TapKind.Press
                      ? batchBubbleHeight
                      : readBubbleHeight(target.kind)
            }
        >
            <TapBubble target={target} />
        </group>
    );
}

/** Metres over its entity's place a bubble stands: over a grown tree's
 *  crown, the boat's masthead, so the bubble leaves the hull in view in
 *  the trade's view, and a station's roof. */
const bubbleHeights: Partial<Record<TapKind, number>> = {
    [TapKind.Socket]: 5.5,
    [TapKind.Boat]: 7.2,
    [TapKind.Press]: 3.5,
};
const stationBubbleHeight = 2.5;
/** Metres over an empty tree spot its bubble's tail ends: on the pit the
 *  ground marks, so the bubble reads as the spot's label. */
const groundBubbleHeight = 0.3;
// The wide batch line must clear the growth ring on the nearest tree.
const batchBubbleHeight = 6;

/** Whether `target`'s bubble and marker stand on the ground: an empty
 *  tree spot's, which has no tree to stand over. */
export function useIsGroundTarget({ kind, index }: TapTarget) {
    return useWorldRead(
        (world) => kind === TapKind.Socket && !isSocketPlanted(world, index),
    );
}

/** Metres over a thing of `kind` its bubble stands, where a worker's job
 *  marker stands too while the bubble is closed. */
export function readBubbleHeight(kind: TapKind) {
    return bubbleHeights[kind] ?? stationBubbleHeight;
}

/** The tree card for socket `socket`'s fruit, as island `level` shows
 *  what it earns. */
function findTreeItem(socket: number, level: number) {
    const item = shopItems[ShopTab.Orchard].find(
        (each): each is TreeShopItem =>
            each.kind === ShopItemKind.Tree &&
            each.fruit === sockets[socket].fruit,
    );
    return item && readTreeItem(item, level);
}

/** The upgrades a press's bubble sells, in the Juicery tab's order: not
 *  a blend, which the recipe board sets on a press, nor a new press,
 *  which its For sale sign sells, as Hay Day sells locked land at the
 *  land. */
const pressUpgradeItems = shopItems[ShopTab.Juicery].filter(
    (item): item is Extract<ShopItem, { kind: ShopItemKind.IslandUpgrade }> =>
        item.kind === ShopItemKind.IslandUpgrade &&
        pressWideUpgrades.includes(item.upgrade),
);

const levelItem = shopItems[ShopTab.Island].find(
    (item): item is LevelShopItem => item.kind === ShopItemKind.IslandLevel,
);

/** The "Upgrade island" a station's bubble sells while the island's next
 *  level's goal counts there. */
function findLevelPurchase(kind: TapKind, level: number) {
    const goal = findNextLevel(level)?.goal;
    if (!goal || !levelItem) return undefined;
    return levelGoalStations[goal.kind] === kind
        ? readLevelItem(levelItem, level)
        : undefined;
}

/** The stations whose upgrade a tap on the island keeps behind its arrow,
 *  since the tap sends their work. An empty tree spot and a For sale sign
 *  only sell, so their bubble opens on its row. */
const upgradeKinds = new Set<TapKind>([
    TapKind.Press,
    TapKind.FruitStand,
    TapKind.Counter,
    TapKind.Boat,
]);

/** What `findBubblePurchase` reads beside the thing. */
interface BubblePurchaseOptions {
    level: number;
    juicery: ReturnType<typeof usePurchase>["juicery"];
    move: ReturnType<typeof useBestMove>;
    isTreePlanted: boolean;
}

/** The one row `target`'s bubble offers now, its own next upgrade, if
 *  any. */
function findBubblePurchase(
    { kind, index }: TapTarget,
    { level, juicery, move, isTreePlanted }: BubblePurchaseOptions,
): ShopItem | undefined {
    if (
        kind === TapKind.FruitStand ||
        kind === TapKind.Counter ||
        kind === TapKind.Boat
    )
        return findLevelPurchase(kind, level);
    if (kind === TapKind.Sale)
        return findUpgradeItem(saleSites[index].purchase);
    if (kind === TapKind.Socket)
        return isTreePlanted ? undefined : findTreeItem(index, level);
    if (kind !== TapKind.Press) return undefined;
    //  The HUD's next move opens its press's bubble on its own upgrade,
    //  in the next upgrade's place.
    if (
        move &&
        typeof move.target !== "string" &&
        move.target.kind === kind &&
        move.target.index === index &&
        pressUpgradeItems.some((item) => item === move.item)
    )
        return move.item;
    //  Read from the island alone, so a visitor's refusal never hides
    //  what waits on another upgrade.
    return pressUpgradeItems.find(
        (item) => !!juicery && isUpgradeOffered(juicery, item.upgrade),
    );
}

interface UpgradeArrowProps {
    ref?: Ref<HTMLButtonElement>;
    onPress: () => void;
}

/** The round wooden button with an up arrow that opens a station's
 *  upgrade, as Hay Day and Township mark a building with one to upgrade. */
function UpgradeArrow({ onPress, ref }: UpgradeArrowProps) {
    return (
        <Button
            variant={ButtonVariant.Plain}
            ref={ref}
            label="Upgrade"
            onPress={onPress}
            className="island-wood island-pop size-[2.6em] justify-center self-center rounded-full p-0"
        >
            <Icon name="arrow-big-up" className="size-[1.5em] stroke-[2.5]" />
        </Button>
    );
}

/** Over a station with no bubble open, its upgrade arrow while the
 *  treasury can pay for the upgrade, so the player sees one waits without
 *  a tap. */
function UpgradeBadge({ target }: TapBubbleProps) {
    const arrow = useUpgradeArrow();
    const move = useBestMove();
    const showUpgrade = useHud((state) => state.showUpgrade);
    const purchase = usePurchase({
        socket: null,
        onAccepted: () => undefined,
        onPlace: () => undefined,
    });
    const item = findBubblePurchase(target, {
        level: purchase.level,
        juicery: purchase.juicery,
        move,
        isTreePlanted: false,
    });
    const price = item ? purchase.readPrice(item) : null;
    if (!item || price === null || purchase.readRefusal(item, price))
        return null;
    //  The next move's Buy marker already stands over its station.
    if (
        move &&
        typeof move.target !== "string" &&
        isSameTarget(move.target, target)
    )
        return null;
    return (
        <group position-y={readBubbleHeight(target.kind)}>
            <Panel anchor={Anchor.At}>
                <UpgradeArrow ref={arrow} onPress={() => showUpgrade(target)} />
            </Panel>
        </group>
    );
}

function findUpgradeItem(upgrade: IslandUpgrade) {
    return findUpgradeCard(upgrade)?.item;
}

/** Closes the bubble as a chore's step newly becomes the player's,
 *  unless the player used it. The bubble a step's tap left open stands over
 *  the press at the screen's middle, and the engine draws no step whose
 *  target, or whose edge hand's canvas middle, a page element covers. A
 *  bubble opened while a step stands stays, and so does one whose buy the
 *  player pressed, with its question, reply and refusal. The return's
 *  `markUsed` marks it used, and `cancel`, the question put away, unmarks it
 *  and closes it for a step that came meanwhile and is still listed. */
function useCloseOnChoreStep() {
    const self = usePlayer();
    const select = useHud((state) => state.select);
    const steps = useWorldRead((world) => {
        const player = findSeated(world, self);
        const eligible = player && readTrait(player, TutorialsTrait)?.eligible;
        return (eligible ?? []).filter((name) => choreStepNames.has(name));
    });
    const seenRef = useRef(steps);
    const usedRef = useRef(false);
    const missedRef = useRef<string[]>([]);
    useEffect(() => {
        const added = steps.filter((name) => !seenRef.current.includes(name));
        seenRef.current = steps;
        if (added.length === 0) return;
        if (usedRef.current) missedRef.current.push(...added);
        else select(null);
    }, [steps, select]);
    return {
        markUsed() {
            usedRef.current = true;
        },
        cancel() {
            const missed = missedRef.current;
            usedRef.current = false;
            missedRef.current = [];
            if (missed.some((name) => seenRef.current.includes(name)))
                select(null);
        },
    };
}

function TapBubble({ target }: TapBubbleProps) {
    const { kind, index } = target;
    const orderLine = useHud((state) => state.orderLine);
    const move = useBestMove();
    const select = useHud((state) => state.select);
    const setOrderLine = useHud((state) => state.setOrderLine);
    const openPassport = useHud((state) => state.openPassport);
    const openBook = useHud((state) => state.openBook);
    const openPavilion = useHud((state) => state.openPavilion);
    const openRecipes = useHud((state) => state.openRecipes);
    const isTreePlanted = useWorldRead(
        (world) => kind === TapKind.Socket && isSocketPlanted(world, index),
    );
    const isOnGround = kind === TapKind.Socket && !isTreePlanted;
    const purchase = usePurchase({
        socket: kind === TapKind.Socket ? index : null,
        onAccepted: () => select(null),
        onPlace: () => undefined,
    });
    const { juicery, readPrice, readRefusal } = purchase;
    const reply = orderLine ?? purchase.line;
    // Keep the price out of the tutorial through the room's reply.
    // Showing it again for a frame delays the walk after planting.
    const isConfirming = purchase.pending !== null || purchase.isPlanting;
    const isFraming = useHud((state) => state.isFramingPlant);
    const isPriceReady = !isOnGround || (!isFraming && !isConfirming);
    useEffect(() => {
        if (!isConfirming) return;
        useHud.setState({ isConfirming: true });
        return () => useHud.setState({ isConfirming: false });
    }, [isConfirming]);
    const choreStep = useCloseOnChoreStep();

    const item = findBubblePurchase(target, {
        level: purchase.level,
        juicery,
        move,
        isTreePlanted,
    });
    const isUpgradeHidden =
        useHud((state) => state.isUpgradeHidden) && upgradeKinds.has(kind);
    const showUpgrade = useHud((state) => state.showUpgrade);
    const isIslandOpen = isFeatureOpenAt(purchase.level, IslandFeature.Island);
    const price = item ? readPrice(item) : null;
    return (
        <>
            {/*  Kept off the corner's menu stack and the other slot
             Panels as the camera pans with the bubble open. */}
            <Panel
                anchor={
                    isOnGround || kind === TapKind.Press
                        ? Anchor.Above
                        : Anchor.At
                }
                keepOnScreen
                className={
                    isOnGround
                        ? "island-tail relative gap-1.5"
                        : kind === TapKind.Press
                          ? "-mt-8 gap-1.5"
                          : "gap-1.5"
                }
            >
                {item && price !== null && isUpgradeHidden && (
                    <UpgradeArrow onPress={() => showUpgrade(target)} />
                )}
                {isPriceReady && item && price !== null && !isUpgradeHidden && (
                    <BubbleRow
                        //  A new row for a new item, so its price never
                        //  rolls from the last one's.
                        key={`${item.name}:${item.picture}`}
                        item={item}
                        price={price}
                        refusal={readRefusal(item, price)}
                        onBuy={() => {
                            //  The tap's line gives way to the buy's.
                            setOrderLine(null);
                            choreStep.markUsed();
                            purchase.buy(item, price);
                        }}
                    />
                )}
                {kind === TapKind.Press && isRecipeBoardOpen(juicery) && (
                    <Button
                        variant={ButtonVariant.Plain}
                        onPress={() => openRecipes(index)}
                        className="island-button island-button-cream min-h-12! px-4"
                    >
                        Recipes
                    </Button>
                )}
                {kind === TapKind.ToolRack && <ToolRow />}
                {kind === TapKind.Stand && <BellRow />}
                {kind === TapKind.Pavilion && (
                    <Button
                        variant={ButtonVariant.Plain}
                        onPress={openPavilion}
                        className="island-button island-button-cream min-h-12! px-4"
                    >
                        Pavilion
                    </Button>
                )}
                {kind === TapKind.Counter && isIslandOpen && (
                    <Text as="div" className="flex gap-1.5">
                        <Button
                            variant={ButtonVariant.Plain}
                            onPress={openPassport}
                            className="island-button island-button-cream min-h-12! px-4"
                        >
                            Passport
                        </Button>
                        <Button
                            variant={ButtonVariant.Plain}
                            onPress={openBook}
                            className="island-button island-button-cream min-h-12! px-4"
                        >
                            Book
                        </Button>
                    </Text>
                )}
                {kind === TapKind.Boat && <BoatOrderLine />}
                {reply && (
                    <Text
                        as="div"
                        className="island-parchment island-ink px-3 py-1 text-center text-[0.85em]"
                    >
                        {reply}
                    </Text>
                )}
                {(!reply || kind === TapKind.Press) && (
                    <WorkerLine target={target} />
                )}
                <QueueLine target={target} />
            </Panel>
            <ConfirmPurchase
                pending={purchase.pending}
                coins={purchase.coins}
                onBuy={() =>
                    purchase.pending && purchase.complete(purchase.pending)
                }
                onCancel={() => {
                    purchase.setPending(null);
                    choreStep.cancel();
                }}
            />
        </>
    );
}

/** The rack's two loans, free, each lending every worker its tool for three
 *  minutes in place of the other. */
function ToolRow() {
    const world = useWorld();
    const select = useHud((state) => state.select);
    return (
        <Text as="div" className="flex gap-1.5">
            {Object.values(IslandTool).map((tool) => (
                <Button
                    key={tool}
                    variant={ButtonVariant.Plain}
                    onPress={() => {
                        void sendCommand(world, toolRack.commands.lendTool, {
                            tool,
                        });
                        select(null);
                    }}
                    className="island-button island-button-go island-outlined min-h-12! px-4"
                >
                    {toolNames[tool]}
                </Button>
            ))}
        </Text>
    );
}

/** The stand's bell while it may ring: a tap on it starts a rush. */
function BellRow() {
    const world = useWorld();
    const isReady = useWorldRead((read) => {
        const stand = findStand(read);
        return !!stand && isBellReady(read, stand);
    });
    if (!isReady) return null;
    return (
        <Button
            variant={ButtonVariant.Plain}
            onPress={() =>
                void sendCommand(world, tastingStand.commands.ringBell, {})
            }
            className="island-button island-button-go island-outlined min-h-12! px-4"
        >
            Ring the bell
        </Button>
    );
}
