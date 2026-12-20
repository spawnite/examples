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
    useCharacter,
    usePlayer,
    useTrait,
    useWorld,
    useWorldRead,
    type PageActionHandle,
} from "@spawnite/engine";
import { findTimeOfDay } from "@spawnite/engine/core";
import { countItem, InventoryTrait } from "@spawnite/engine/inventory";
import { forgeOffers } from "./craftStreet";
import { readCount, readCountClass } from "./countLooks";
import { farm } from "./farm.plugin";
import { canForge, ForgeTrait } from "./forge";
import { goalPictures } from "./goalPictures";
import { formatHour } from "./HarbourQuay";
import { FarmItem } from "./items";
import { coinName } from "./Pickups";
import { farmPromptClass } from "./prompt";
import { readOfferCardClass } from "./offerCard";
import { isShopOpen, readShopOpening } from "./shops";
import { ForgeTool, isForged } from "./forged";
import { BoundPrompt } from "./BoundPrompt";
import { PadCardRow } from "./PadCardRow";

//  Stardew Valley's Clint lists each upgrade with its bars and gold, and
//  a shop's card here lists its offers the same way: the forge opens its
//  three tools at the foot of the screen while the player stands at its
//  anvil, each with its picture, its name, its ore and its coins, a
//  click, a tap or its key forging it, as ShopPanel's offers buy.

/** The key that forges each tool, by its place on the card: the board's
 *  keys, as the shops' counters take them. */
const forgeActions: Record<ForgeTool, PageActionHandle> = {
    [ForgeTool.Pickaxe]: farm.actions.pickFirst,
    [ForgeTool.Axe]: farm.actions.pickSecond,
    [ForgeTool.WateringCan]: farm.actions.pickThird,
};

/** Each tool's picture. */
export const forgePictures: Record<ForgeTool, string> = {
    [ForgeTool.Pickaxe]: goalPictures.pickaxe,
    [ForgeTool.Axe]: goalPictures.axe,
    [ForgeTool.WateringCan]: goalPictures.wateringCan,
};

/** What `ForgeOfferCard` takes: the tool, and the key that forges it. */
interface ForgeOfferCardProps {
    tool: ForgeTool;
    forgeAction: PageActionHandle;
}

//  A phone's cards stand in one row that scrolls sideways, as a mobile
//  game's shop shelf does: each 40% of the screen, and no narrower than
//  its cost row on a 320 px phone, so two show whole and the third's
//  edge says the row scrolls, and the browser's scroll snap
//  stops at a card's start. The row scrolls, so it clips what overflows
//  it: its padding is a focused card's ring's reach. A wider screen keeps
//  each card's own width.
//  ponytail: CSS on the row, since the engine's UI gives no horizontal
//  scroller; a kit `ScrollRow` would serve the games that write the same.
const phoneRowClass =
    "max-sm:w-[calc(100vw-1rem)] max-sm:flex-nowrap max-sm:justify-start max-sm:snap-x max-sm:snap-mandatory max-sm:scroll-px-2 max-sm:overflow-x-auto max-sm:overscroll-x-contain max-sm:px-2 max-sm:py-1 max-sm:[scrollbar-width:none]";
const phoneCardClass =
    "max-sm:w-[max(40vw,8.5rem)] max-sm:min-w-0 max-sm:shrink-0 max-sm:snap-start";

/** One tool: its picture, its name, and its ore and coins, each
 *  short count in salmon, lit once both are covered; a forged tool says
 *  so. */
function ForgeOfferCard({ tool, forgeAction }: ForgeOfferCardProps) {
    const world = useWorld();
    const player = usePlayer();
    const character = useCharacter();
    //  Read for its rerender: the bag the ore's count reads.
    useTrait(character, InventoryTrait);
    const isDone = useWorldRead(() => isForged(world, tool));
    const isReady = useWorldRead(
        () => !!player && canForge(world, player, tool),
    );
    const ore = character ? countItem(character, FarmItem.CopperOre) : 0;
    const offer = forgeOffers[tool];
    const forge = () => {
        if (isReady) void sendCommand(world, farm.commands.forgeTool, { tool });
    };
    useAction(forgeAction, { enabled: isReady, onPress: forge });
    const key = readBoundKeys(forgeAction)[0]?.replace(/^Digit/, "");
    return (
        <Button
            variant={ButtonVariant.Plain}
            label={
                isDone
                    ? `${offer.name}: forged`
                    : `Forge ${offer.name.toLowerCase()}`
            }
            {...(key && isReady && { keyShortcuts: key })}
            disabled={!isReady}
            onPress={forge}
            classNames={{ icon: "flex-col gap-1" }}
            className={`${readOfferCardClass(isReady)} ${phoneCardClass}`}
        >
            <Row gap="sm" align="center">
                <Image
                    src={forgePictures[tool]}
                    label={offer.name}
                    className="size-8 shrink-0"
                />
                <Stack gap="none">
                    <Text size="base" className="font-semibold text-inherit">
                        {offer.name}
                    </Text>
                    {isDone && (
                        <Text size="sm" className="text-inherit">
                            Forged
                        </Text>
                    )}
                </Stack>
            </Row>
            {!isDone && (
                <Row gap="lg" align="center" className="max-sm:gap-2">
                    <Counter
                        {...readCount(FarmItem.CopperOre)}
                        value={`${ore}/${offer.copperOre}`}
                        size="sm"
                        className={readCountClass(ore, offer.copperOre)}
                    />
                    <Counter
                        {...readCount(coinName)}
                        value={String(offer.coins)}
                        size="sm"
                    />
                    {isReady && (
                        <BoundPrompt
                            input={forgeAction}
                            className="ml-auto pointer-coarse:hidden"
                        />
                    )}
                </Row>
            )}
        </Button>
    );
}

/** Whether the player stands at the forge's anvil. */
function useIsAtForge() {
    const choice = useTrait(usePlayer(), InteractChoiceTrait);
    //  The anvil's trait holds no field, so its presence is read.
    return !!choice?.interactable?.has(ForgeTrait);
}

/** The forge's tools at the foot of the screen while the player stands
 *  at its anvil, or the hour the smith is back while he is away. */
export function ForgePanel() {
    const world = useWorld();
    const isAtForge = useIsAtForge();
    const isOpen = useWorldRead(() => isShopOpen(world));
    const opensAt = useWorldRead(() =>
        readShopOpening(findTimeOfDay(world) ?? 0),
    );
    if (!isAtForge) return null;
    return (
        <Panel
            slot={Slot.Bottom}
            className={`w-max max-w-[calc(100vw-1rem)] flex-row flex-wrap items-stretch justify-center gap-1.5 ${phoneRowClass}`}
        >
            <PadCardRow>
                {isOpen ? (
                    Object.values(ForgeTool).map((tool) => (
                        <ForgeOfferCard
                            key={tool}
                            tool={tool}
                            forgeAction={forgeActions[tool]}
                        />
                    ))
                ) : (
                    <Stack
                        justify="center"
                        className={`${farmPromptClass} min-w-40 px-2 py-1.5`}
                    >
                        <Text size="sm" className="text-inherit">
                            {`Smith back ${formatHour(opensAt)}`}
                        </Text>
                    </Stack>
                )}
            </PadCardRow>
        </Panel>
    );
}
