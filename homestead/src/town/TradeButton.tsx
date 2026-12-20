import {
    Anchor,
    Button,
    ButtonVariant,
    CharacterTrait,
    ControlledTrait,
    createQuery,
    findEntityUnderRay,
    isPlayingAlone,
    Panel,
    PanelVariant,
    readLocalPlayer,
    readTrait,
    RefTrait,
    sendCommand,
    showCommandRefusal,
    useCanvasTap,
    useCharacter,
    useWorld,
    useWorldRead,
    type Entity,
    type World,
} from "@spawnite/engine";
import { create } from "zustand";
import { readOwnTrade, TradeStage, trades } from "./trade.plugin";
import { TownTraderTrait } from "./townBag";
import { tradeRefusalLines } from "./tradeLines";

//  Roblox's trading games and most town hubs open a trade from the other
//  player: a tap shows a small button by them, and the button asks. A tap
//  alone opens nothing, so a stray tap never interrupts anyone.

/** The other player's character the local player last tapped, whose
 *  Trade button shows, or null. */
const useTapped = create<{ character: Entity | null }>()(() => ({
    character: null,
}));

const characters = createQuery(CharacterTrait, RefTrait);

/** The player `character` is controlled by, as a page holds it. */
const findController = (character: Entity) =>
    readTrait(character, ControlledTrait)?.controller ?? null;

/** Whether `player`'s town bag is open, so the player can trade: never a
 *  guest's, which the town opens none of. */
const isBagOpen = (player: Entity | null | undefined) =>
    !!player && readTrait(player, TownTraderTrait)?.canTrade === true;

/** Whether the local player can ask `character`'s player to trade now:
 *  both bags open, and the local player in no trade. */
function canAsk(world: World, character: Entity) {
    if (isPlayingAlone(world)) return false;
    if (!isBagOpen(readLocalPlayer(world))) return false;
    if (!isBagOpen(findController(character))) return false;
    const stage = readOwnTrade(world)?.stage;
    return stage !== TradeStage.Asked && stage !== TradeStage.Open;
}

/** Takes each tap on the town: one on another player's character shows
 *  its Trade button, and one anywhere else hides it. */
export function TradeTaps() {
    const world = useWorld();
    const own = useCharacter();
    useCanvasTap({
        findTarget: (ray) =>
            findEntityUnderRay(world, ray, {
                query: characters,
                accepts: (character) =>
                    character !== own && findController(character) !== null,
            }),
        onTap: ({ target }) => useTapped.setState({ character: target }),
    });
    return null;
}

/** What `TradeButton` takes. */
export interface TradeButtonProps {
    character: Entity;
}

/** The Trade button over `character` while the local player tapped it in
 *  the town and both can trade: a press asks that player. */
export function TradeButton({ character }: TradeButtonProps) {
    const world = useWorld();
    const isTapped = useTapped((state) => state.character === character);
    const isShown = useWorldRead((read) => isTapped && canAsk(read, character));
    if (!isShown) return null;
    const ask = async () => {
        useTapped.setState({ character: null });
        const result = await sendCommand(world, trades.commands.ask, {
            character,
        });
        showCommandRefusal(world, result, tradeRefusalLines);
    };
    return (
        <Panel
            anchor={Anchor.Above}
            keepOnScreen
            keepApart
            variant={PanelVariant.Glass}
            className="p-0"
        >
            <Button
                variant={ButtonVariant.Plain}
                onPress={() => void ask()}
                className="pointer-events-auto min-h-[44px] rounded-md bg-[#ffe08a] px-4 font-bold text-[#2a1a10]"
            >
                Trade
            </Button>
        </Panel>
    );
}
