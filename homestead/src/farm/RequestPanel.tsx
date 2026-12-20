import {
    Button,
    ButtonVariant,
    Counter,
    InputType,
    Panel,
    readBoundKeys,
    Row,
    sendCommand,
    Stack,
    Slot,
    Text,
    useAction,
    useCharacter,
    usePreferredInput,
    useTrait,
    useWorld,
    useWorldRead,
    type Entity,
    type PageActionHandle,
} from "@spawnite/engine";
import { countItem, InventoryTrait } from "@spawnite/engine/inventory";
import {
    CharacterPortrait,
    findRequestShortfall,
    readSlotSecondsLeft,
    RequestBoardTrait,
    requestBoards,
    type RequestSlot,
    type VillagerRequest,
} from "../kits/diorama-village";
import { CornerClose } from "./CornerClose";
import { readCount, readCountClass } from "./countLooks";
import { farm } from "./farm.plugin";
import { GoodButton } from "./GoodButton";
import { requireGiverSheet } from "./givers";
import { coinName, reputationName } from "./Pickups";
import { isFarmItem } from "./items";
import { farmPanelClass, touchTargetClass } from "./prompt";
import { farmRequestsByName, requestWaitSeconds } from "./requests";
import { useBoardAtHand } from "./VillageBoard";
import { BoundPrompt } from "./BoundPrompt";
import { PadCardRow } from "./PadCardRow";

//  Hay Day's board opens a card an order: the visitor's face, each good's
//  picture with what the barn holds over what is asked, the coins and the
//  stars it pays, a Deliver button that lights once the barn covers it,
//  and a bin to swap it. The mill's prompt shows its cost as one line of
//  words, which the look loop's reads faulted; this panel shows a cost as
//  pictures with what the player has beside each.

/** The key that fills each card, by slot. */
const fillActions: readonly PageActionHandle[] = [
    farm.actions.pickFirst,
    farm.actions.pickSecond,
    farm.actions.pickThird,
];

interface RequestCardProps {
    board: Entity;
    slot: number;
    request: VillagerRequest;
    /** The page action that fills it from the keyboard. */
    fillAction?: PageActionHandle;
}

/** One pinned request: the face of who asks, each item with what the bag
 *  holds over what is asked and what it pays. The card is the fill, lit
 *  once the bag covers it, as Hay Day's order fills from its card, and a
 *  press on an item opens its page in the book, as Hay Day's order says
 *  where a good is made; the take-down sits on its corner. */
function RequestCard({ board, slot, request, fillAction }: RequestCardProps) {
    const world = useWorld();
    const character = useCharacter();
    //  Read for its rerender: the bag the counts below read.
    useTrait(character, InventoryTrait);
    //  A pad walks the fills alone, as the number keys fill them: the
    //  book on its own button holds every good's page, and B leaves.
    const isPad = usePreferredInput() === InputType.Gamepad;
    const isShort =
        !character || findRequestShortfall(character, request) !== null;
    const send = (command: "fillRequest" | "discardRequest") =>
        void sendCommand(world, requestBoards.commands[command], {
            board,
            slot,
        });
    const fill = () => {
        if (!isShort) send("fillRequest");
    };
    //  A board of more slots than keys leaves the rest to a click.
    useAction(fillAction ?? farm.actions.pickFirst, {
        enabled: fillAction !== undefined,
        onPress: fill,
    });
    if (!character) return null;
    const key =
        fillAction && readBoundKeys(fillAction)[0]?.replace(/^Digit/, "");
    return (
        <Stack className="relative">
            <Stack
                role="group"
                aria-label={`${request.giver}'s request`}
                gap="xs"
                align="stretch"
                className={`${farmPanelClass} relative min-w-40 px-2 py-1.5 text-left ${isShort ? "" : "border-[#ffe08a] ring-2 ring-[#ffe08a]/60"}`}
            >
                {/*  The fill spans the card under its content, so a press
                     anywhere but on an item fills it, and an item's own
                     button opens its page. A pad's while short is off, so
                     the d-pad passes it by and A never lands on a fill
                     that does nothing. It draws nothing, so off dims
                     nothing, and the card's counts say what is missing. */}
                <Button
                    variant={ButtonVariant.Plain}
                    label={`Fill ${request.giver}'s request`}
                    {...(key && { keyShortcuts: key })}
                    disabled={isPad && isShort}
                    onPress={fill}
                    className={`${touchTargetClass} absolute inset-0`}
                >
                    {null}
                </Button>
                <Row
                    gap="sm"
                    align="center"
                    className="pointer-events-none relative"
                >
                    <CharacterPortrait
                        sheet={requireGiverSheet(request.giver)}
                        label={request.giver}
                        size={40}
                        className="shrink-0"
                    />
                    <Row gap="sm">
                        {Object.entries(request.items).map(([item, count]) => {
                            if (!isFarmItem(item)) return null;
                            const has = countItem(character, item);
                            const counter = (
                                <Counter
                                    {...readCount(item)}
                                    value={`${Math.min(has, count)}/${count}`}
                                    size="sm"
                                    classNames={{
                                        value: readCountClass(has, count),
                                    }}
                                />
                            );
                            if (isPad)
                                return (
                                    <Row
                                        key={item}
                                        align="center"
                                        className="min-h-11"
                                    >
                                        {counter}
                                    </Row>
                                );
                            return (
                                <GoodButton
                                    key={item}
                                    item={item}
                                    detail={`${Math.min(has, count)} of ${count}`}
                                    className="pointer-events-auto min-h-[44px]"
                                >
                                    {counter}
                                </GoodButton>
                            );
                        })}
                    </Row>
                </Row>
                <Row
                    gap="lg"
                    align="center"
                    className="pointer-events-none relative"
                >
                    <Counter
                        {...readCount(coinName)}
                        value={`+${request.coins}`}
                        size="sm"
                    />
                    {/*  The harbour's special requests pay coins alone. */}
                    {request.reputation > 0 && (
                        <Counter
                            {...readCount(reputationName)}
                            value={`+${request.reputation}`}
                            size="sm"
                        />
                    )}
                    {/*  The key that fills the card, in the engine's key
                         cap, as the board's own prompt draws Space, so it
                         reads as a key and not as a count. */}
                    {fillAction && (
                        <BoundPrompt
                            input={fillAction}
                            className="ml-auto pointer-coarse:hidden"
                        />
                    )}
                </Row>
            </Stack>
            {!isPad && (
                <CornerClose
                    label={`Take down ${request.giver}'s request`}
                    onPress={() => send("discardRequest")}
                />
            )}
        </Stack>
    );
}

/** An empty slot: how long until a new request pins. */
function WaitingCard({ slot }: { slot: RequestSlot }) {
    const world = useWorld();
    //  Whole seconds, read again after each step.
    const secondsLeft = useWorldRead(() =>
        Math.ceil(readSlotSecondsLeft(world, slot, requestWaitSeconds) ?? 0),
    );
    return (
        <Stack
            justify="center"
            className={`${farmPanelClass} min-w-40 px-2 py-1.5`}
        >
            <Text size="sm" className="text-inherit opacity-80">
                A new request in {secondsLeft} s
            </Text>
        </Stack>
    );
}

/** The board's requests at the bottom of the screen while the player
 *  stands at it, as Hay Day opens its order board: a click or a tap on a
 *  card fills it, its corner's ✕ takes it down, 4, 5 or 6 fills its card, and Space fills the
 *  first the bag covers. */
export function RequestPanel() {
    const board = useBoardAtHand();
    const slots = useTrait(board ?? undefined, RequestBoardTrait)?.slots;
    if (!board || !slots) return null;
    //  A narrow screen wraps the cards into rows, and each card's ✕
    //  stands 8 px past its corner with a finger's ring 12 px past that.
    //  A 20 px gap there keeps the ✕ and its ring off the card beside
    //  and the card above, so it reads as its own card's.
    return (
        <Panel
            slot={Slot.Bottom}
            className="w-max max-w-[calc(100vw-1rem)] flex-row flex-wrap items-stretch justify-center gap-1.5 max-sm:gap-5"
        >
            <PadCardRow>
                {slots.map((slot, index) => {
                    const request = slot.request
                        ? farmRequestsByName.get(slot.request)
                        : undefined;
                    return request ? (
                        <RequestCard
                            key={`${index} ${request.name}`}
                            board={board}
                            slot={index}
                            request={request}
                            fillAction={fillActions[index]}
                        />
                    ) : (
                        <WaitingCard key={index} slot={slot} />
                    );
                })}
            </PadCardRow>
        </Panel>
    );
}
