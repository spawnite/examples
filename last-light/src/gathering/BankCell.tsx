import {
    AudioBusName,
    Button,
    ButtonVariant,
    CommandStatus,
    DropTarget,
    Icon,
    isMotionReduced,
    playSound,
    Row,
    sendCommand,
    Stack,
    Text,
    useEvent,
    useSettings,
    useWorld,
    useWorldRead,
    Gap,
    Align,
} from "@spawnite/engine";
import {
    commandRefusalLines,
    findCharacter,
    readLocalPlayer,
    readPlayerId,
    Refusal,
    TransformTrait,
    type RefusalOf,
    type World,
} from "@spawnite/engine/core";
import { feed } from "@spawnite/assets/sounds";
import { useInventory } from "@spawnite/engine/inventory";
import {
    useEffect,
    useEffectEvent,
    useRef,
    useState,
    type ReactNode,
    type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { downedLine } from "../deep/downed";
import { ItemPicture } from "../items/ItemPicture";
import { BankRefusal, EmbersBankedEvent, isInBankLight } from "./banking";
import { gathering } from "./gathering.plugin";
import { readEmbers } from "./materials";
import { Material, materialNames } from "./resources";

//  The bank: the one cell that holds a player's banked embers, drawn the
//  same in the inventory, the home chest's tab and the lantern's window,
//  framed and labelled apart from the bag so what is safe never reads as
//  what is carried. A carried ember stack dragged onto it banks, as Rust's
//  scrap goes into a box by hand, and Bank all banks every carried ember.
//  The room decides: the page only asks.

/** Where the bank stands: a light that banks, or out in the world. */
export function readIsAtBank(world: World): boolean {
    const player = readLocalPlayer(world);
    const character = player && findCharacter(world, player);
    const at = character?.get(TransformTrait)?.position;
    return !!player && !!at && isInBankLight(world, readPlayerId(player), at);
}

/** The local player's carried and banked embers, null before the page
 *  holds the player. */
export function useEmbers(): { carried: number; banked: number } | null {
    const carried = useWorldRead((world) => {
        const player = readLocalPlayer(world);
        return player ? readEmbers(world, player).carried : -1;
    });
    const banked = useWorldRead((world) => {
        const player = readLocalPlayer(world);
        return player ? readEmbers(world, player).banked : -1;
    });
    return carried < 0 || banked < 0 ? null : { carried, banked };
}

/** What a player reads when the room banks nothing. */
export const bankLines: Readonly<
    Record<RefusalOf<typeof gathering.commands.bank>, string>
> = {
    ...commandRefusalLines,
    [BankRefusal.NotHere]: "Bank at your lantern, the Pine or a road post.",
    [BankRefusal.Marked]: "Not while you carry the combat mark.",
    [BankRefusal.NoEmbers]: "No carried embers to bank.",
    [Refusal.Downed]: downedLine,
};

/** Milliseconds a carried stack takes to fly into the bank, and the count
 *  to tick up: short enough to read as one motion. */
const flyMs = 420;

/** Milliseconds a refusal's line stays under the bank. */
const lineMs = 3_200;

/** `target`, ticking up to it over `flyMs` when it rises, as the stack
 *  lands; straight to it when it falls or motion is held. */
function useTickedCount(target: number, isHeld: boolean): number {
    const [shown, setShown] = useState(target);
    const fromRef = useRef(target);
    useEffect(() => {
        const from = fromRef.current;
        fromRef.current = target;
        if (isHeld || target <= from) {
            setShown(target);
            return;
        }
        const start = performance.now();
        let frame = 0;
        const tick = (now: number) => {
            const part = Math.min((now - start) / flyMs, 1);
            //  Eased out, so the last embers land softly.
            const eased = 1 - (1 - part) ** 3;
            setShown(Math.round(from + (target - from) * eased));
            if (part < 1) frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [target, isHeld]);
    return shown;
}

/** One ember picture flying from a bag cell into the bank. */
interface Flight {
    id: number;
    from: DOMRect;
}

/** The pictures flying into `targetRef`, each removed as it lands. */
function Flights({
    flights,
    targetRef,
    onLanded,
}: {
    flights: readonly Flight[];
    targetRef: RefObject<HTMLDivElement | null>;
    onLanded: (id: number) => void;
}) {
    if (flights.length === 0 || typeof document === "undefined") return null;
    return createPortal(
        flights.map((flight) => (
            <FlyingEmber
                key={flight.id}
                flight={flight}
                targetRef={targetRef}
                onLanded={onLanded}
            />
        )),
        document.body,
    );
}

function FlyingEmber({
    flight,
    targetRef,
    onLanded,
}: {
    flight: Flight;
    targetRef: RefObject<HTMLDivElement | null>;
    onLanded: (id: number) => void;
}) {
    const ref = useRef<HTMLDivElement>(null);
    //  The count ticks up as the stack flies, drawing the cell each frame:
    //  the flight must not start again on each.
    const land = useEffectEvent(() => onLanded(flight.id));
    useEffect(() => {
        const element = ref.current;
        const to = targetRef.current?.getBoundingClientRect();
        if (!element || !to) {
            land();
            return;
        }
        const { from } = flight;
        const dx = to.left + to.width / 2 - (from.left + from.width / 2);
        const dy = to.top + to.height / 2 - (from.top + from.height / 2);
        const animation = element.animate(
            [
                { transform: "translate(0, 0) scale(1)", opacity: 1 },
                {
                    transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 24}px) scale(0.9)`,
                    opacity: 1,
                    offset: 0.5,
                },
                {
                    transform: `translate(${dx}px, ${dy}px) scale(0.55)`,
                    opacity: 0.4,
                },
            ],
            { duration: flyMs, easing: "cubic-bezier(.4,0,.2,1)" },
        );
        animation.onfinish = land;
        return () => animation.cancel();
    }, [flight, targetRef]);
    const { from } = flight;
    return (
        <Stack
            ref={ref}
            className="ll-bank-flight"
            style={{
                left: from.left,
                top: from.top,
                width: from.width,
                height: from.height,
            }}
        >
            <ItemPicture
                item={Material.Ember}
                flat={materialNames[Material.Ember].icon}
                glyphClassName="ll-bank-flight-glyph"
                pictureClassName="ll-bank-flight-picture"
            />
        </Stack>
    );
}

/** The bag cells that hold carried embers on the screen now, read by the
 *  `data-bag-slot` each draws. */
function readEmberCellRects(slots: readonly number[]): DOMRect[] {
    if (typeof document === "undefined") return [];
    return slots.flatMap((slot) => {
        const cell = document.querySelector(`[data-bag-slot="${slot}"]`);
        return cell ? [cell.getBoundingClientRect()] : [];
    });
}

export interface BankCellProps {
    /** The bag slot a drag carries where it carries a carried ember stack,
     *  else null: the inventory window's and the lantern's drags differ. */
    readDroppedSlot: (data: unknown) => number | null;
    /** The bag slots that hold carried embers, the cells Bank all flies
     *  from. */
    emberSlots: readonly number[];
    /** Says a line where the cell stands in a window with its own; the
     *  cell draws its own under it otherwise. */
    onLine?: (line: string | null) => void;
    /** Wraps the cell inside its drop target, such as the lantern's drag
     *  handle that puts banked embers into a stake. */
    wrapCell?: (cell: ReactNode) => ReactNode;
    /** Marks the cell as wanted, as the lantern marks what its spot needs. */
    isNeeded?: boolean;
}

/** The bank's cell, the embers carried beside it, and Bank all while the
 *  player carries embers in a light that banks. A carried stack dropped on
 *  it banks. */
export function BankCell({
    readDroppedSlot,
    emberSlots,
    onLine,
    wrapCell = (cell) => cell,
    isNeeded = false,
}: BankCellProps) {
    const world = useWorld();
    const embers = useEmbers();
    const isHere = useWorldRead(readIsAtBank);
    const isHeld = useSettings(isMotionReduced);
    const cellRef = useRef<HTMLDivElement>(null);
    const [flights, setFlights] = useState<Flight[]>([]);
    const [pulse, setPulse] = useState(0);
    const [ownLine, setOwnLine] = useState<string | null>(null);
    const nextId = useRef(1);
    useEffect(() => {
        if (ownLine === null) return;
        const timer = setTimeout(() => setOwnLine(null), lineMs);
        return () => clearTimeout(timer);
    }, [ownLine]);
    const say = onLine ?? setOwnLine;
    useEvent(EmbersBankedEvent, () => {
        playSound(feed, { bus: AudioBusName.Interface, volume: 0.8 });
        setPulse((count) => count + 1);
    });
    const banked = useTickedCount(embers?.banked ?? 0, isHeld);
    if (!embers) return null;
    const bank = (slot: number | null) => {
        if (!isHere) {
            say(bankLines[BankRefusal.NotHere]);
            return;
        }
        //  The cells the stacks leave, read at the press, fly once the room
        //  accepts, so a refused bank shows no flight.
        const from = isHeld
            ? []
            : readEmberCellRects(slot === null ? emberSlots : [slot]);
        void sendCommand(world, gathering.commands.bank, {
            slot: slot ?? -1,
        }).then((result) => {
            if (result.status === CommandStatus.Accepted)
                setFlights((shown) => [
                    ...shown,
                    ...from.map((rect) => ({
                        id: nextId.current++,
                        from: rect,
                    })),
                ]);
            say(
                result.status === CommandStatus.Accepted
                    ? null
                    : result.status === CommandStatus.Refused
                      ? bankLines[result.reason]
                      : "No answer came: look at your bag before trying again.",
            );
        });
    };
    const picture = (
        <ItemPicture
            item={Material.Ember}
            flat={materialNames[Material.Ember].icon}
            glyphClassName="ll-bank-glyph"
            pictureClassName="ll-bank-picture"
        />
    );
    return (
        <Stack gap={Gap.None} align={Align.Stretch} className="ll-bank-wrap">
            <Row gap={Gap.None} align={Align.Center} className="ll-bank-row">
                <DropTarget<unknown>
                    accepts={(data): data is unknown =>
                        readDroppedSlot(data) !== null
                    }
                    onDrop={(data) => bank(readDroppedSlot(data))}
                    className="ll-bank-drop"
                >
                    {wrapCell(
                        <Row
                            ref={cellRef}
                            key={pulse}
                            gap={Gap.None}
                            align={Align.Center}
                            role="group"
                            aria-label={`${embers.banked} embers banked`}
                            className={`ll-bank${pulse > 0 && !isHeld ? " ll-bank-pulse" : ""}${isNeeded ? " ll-needed" : ""}`}
                        >
                            {picture}
                            <Stack gap={Gap.None} align={Align.Start}>
                                <Row
                                    gap={Gap.None}
                                    align={Align.Center}
                                    className="ll-bank-label"
                                >
                                    <Icon
                                        name="lock"
                                        className="ll-bank-lock"
                                    />
                                    <Text className="hud-label">Banked</Text>
                                </Row>
                                <Text className="hud-number ll-bank-count">
                                    {banked}
                                </Text>
                            </Stack>
                        </Row>,
                    )}
                </DropTarget>
                {/*  What the bag carries, always beside the bank, so a
                     player reads the two apart, even with none carried. */}
                <Stack
                    gap={Gap.None}
                    align={Align.Start}
                    role="group"
                    aria-label={`${embers.carried} embers carried`}
                    className="ll-bank-carried"
                >
                    <Text className="hud-label">Carried</Text>
                    <Text className="hud-number ll-bank-carried-count">
                        {embers.carried}
                    </Text>
                </Stack>
                {isHere && embers.carried > 0 && (
                    <Button
                        variant={ButtonVariant.Plain}
                        onPress={() => bank(null)}
                        className="ll-bank-all"
                        label={`Bank all ${embers.carried} carried embers`}
                    >
                        <Text className="hud-label">Bank all</Text>
                    </Button>
                )}
            </Row>
            {!onLine && ownLine && (
                <Text as="p" className="ll-bank-line">
                    {ownLine}
                </Text>
            )}
            <Flights
                flights={flights}
                targetRef={cellRef}
                onLanded={(id) =>
                    setFlights((shown) =>
                        shown.filter((each) => each.id !== id),
                    )
                }
            />
        </Stack>
    );
}

/** The bag slot an inventory window drag carries where it carries a
 *  carried ember stack, read against `stacks`, the bag as shown. */
export function readInventoryEmberSlot(
    data: unknown,
    stacks: readonly ({ item: string } | null)[],
): number | null {
    if (
        typeof data !== "object" ||
        data === null ||
        !("kind" in data) ||
        data.kind !== "inventory-slot" ||
        !("slot" in data) ||
        typeof data.slot !== "number"
    )
        return null;
    return stacks[data.slot]?.item === Material.Ember ? data.slot : null;
}

/** The bag slots of `stacks` that hold embers. */
export const listEmberSlots = (
    stacks: readonly ({ item: string } | null)[],
): number[] =>
    stacks.flatMap((stack, slot) =>
        stack?.item === Material.Ember ? [slot] : [],
    );

/** The bank above the inventory window's bag, whatever its pane shows, so
 *  it stands beside an open chest too: a bag stack dragged onto it banks. */
export function InventoryBank() {
    const stacks = useInventory((state) => state.slots);
    return (
        <BankCell
            readDroppedSlot={(data) => readInventoryEmberSlot(data, stacks)}
            emberSlots={listEmberSlots(stacks)}
        />
    );
}
