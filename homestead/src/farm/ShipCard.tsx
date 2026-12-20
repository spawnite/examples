import {
    Bar,
    Button,
    ButtonVariant,
    Counter,
    engineActions,
    Image,
    InputPrompt,
    InputType,
    Panel,
    Row,
    Stack,
    Text,
    usePreferredInput,
} from "@spawnite/engine";
import { useState } from "react";
import { useReleasePointerFocus } from "../kits/diorama-village";
import { readCount, readCountClass } from "./countLooks";
import { farm } from "./farm.plugin";
import { formatHour } from "./HarbourQuay";
import type { FarmItem } from "./items";
import { PadCardRow } from "./PadCardRow";
import { coinName } from "./Pickups";
import {
    farmPromptClass,
    GoalColumnCard,
    useGoalColumnPlace,
    useIsLargeText,
} from "./prompt";
import { findShipOrder, readShipCoins, type DockedShip } from "./quay";

//  Hay Day's boat and Township's orders lay a ship's crates out as a grid
//  of tiles, each its good, its count and how full, and the reward once
//  under them: an order, not a recipe, so no sign joins the crates.

/** What `ShipCard` takes: the ship at the quay. */
export interface ShipCardProps {
    ship: Pick<DockedShip, "order" | "loaded" | "sailsAtHours">;
}

/** What `CrateTile` takes: the good, what is loaded and what the crate
 *  holds. */
interface CrateTileProps {
    item: FarmItem;
    have: number;
    need: number;
}

/** One crate at large text: the good's picture, its name and its count on
 *  one line, so the order stays short beside the controls. */
function CrateLine({ item, have, need }: CrateTileProps) {
    const { image, label } = readCount(item);
    return (
        <Row gap="sm" align="center">
            {image && (
                <Image src={image} label="" className="size-[24px] shrink-0" />
            )}
            <Text size="sm" className="font-semibold text-inherit">
                {label}
            </Text>
            <Text size="sm" tabular className={readCountClass(have, need)}>
                {`${have}/${need}`}
            </Text>
        </Row>
    );
}

/** One crate: the good's picture and name, its count, and a thin bar. */
function CrateTile({ item, have, need }: CrateTileProps) {
    const { image, label } = readCount(item);
    return (
        <Stack
            gap="xs"
            align="stretch"
            //  An order of one good spans the card.
            className="rounded-md bg-[#1a0f08]/40 px-2 py-1 only:col-span-2"
        >
            <Row gap="sm" align="center">
                {image && (
                    <Image src={image} label="" className="size-7 shrink-0" />
                )}
                <Stack gap="none" align="start" className="min-w-0">
                    <Text
                        size="sm"
                        className="leading-tight font-semibold text-inherit"
                    >
                        {label}
                    </Text>
                    <Text
                        size="sm"
                        tabular
                        className={readCountClass(have, need)}
                    >
                        {`${have}/${need}`}
                    </Text>
                </Stack>
            </Row>
            <Bar
                label={label}
                value={Math.min(have, need)}
                maximum={need}
                color="#ffe08a"
                hitFeedback={false}
                className="h-1 w-full"
            />
        </Stack>
    );
}

/** The ship's order over it while the farmer is near: its title and the
 *  hour it sails, a tile per crate two to a row, and what a full ship
 *  pays under them. At large text each crate is one line instead, and the
 *  card's spacing is in px, so only its words grow.
 *  The quay hand's wage comes off what reaches the wallet, which the
 *  night's report counts. */
export function ShipCard({ ship }: ShipCardProps) {
    const isLargeText = useIsLargeText();
    const order = findShipOrder(ship.order);
    if (!order) return null;
    return (
        <Stack
            gap={isLargeText ? "xs" : "sm"}
            align="stretch"
            className="w-[18rem] max-w-full py-[4px]"
        >
            <Row gap="sm" justify="between" align="center">
                <Text className="font-semibold text-inherit">
                    {order.title}
                </Text>
                <Text
                    size="sm"
                    tabular
                    className="rounded-full bg-[#1a0f08]/60 px-2 py-0.5 text-inherit"
                >
                    {`Sails ${formatHour(ship.sailsAtHours)}`}
                </Text>
            </Row>
            <ShipGoods ship={ship} />
        </Stack>
    );
}

/** The ship's goods and what a full ship pays: a tile per crate, or a
 *  line per crate at large text. */
function ShipGoods({ ship }: ShipCardProps) {
    const isLargeText = useIsLargeText();
    const order = findShipOrder(ship.order);
    if (!order) return null;
    //  Typed by the order's own record, whose keys are farm items.
    const crates = Object.entries(order.items) as [FarmItem, number][];
    return (
        <>
            {isLargeText ? (
                <Stack gap="none" align="stretch">
                    {crates.map(([item, need]) => (
                        <CrateLine
                            key={item}
                            item={item}
                            have={ship.loaded[item] ?? 0}
                            need={need}
                        />
                    ))}
                </Stack>
            ) : (
                /* Two crates to a row, or one where the column under the goal
                plate is too narrow for two names side by side. */
                <Stack
                    align="stretch"
                    className="grid grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))] gap-1.5"
                >
                    {crates.map(([item, need]) => (
                        <CrateTile
                            key={item}
                            item={item}
                            have={ship.loaded[item] ?? 0}
                            need={need}
                        />
                    ))}
                </Stack>
            )}
            {/*  One number: what a full ship pays. */}
            <Row justify="center" align="center">
                <Counter
                    {...readCount(coinName)}
                    value={String(readShipCoins(order))}
                    size="sm"
                />
            </Row>
        </>
    );
}

/** The ship's order folded to one line: its title, what is loaded of all
 *  it asks, and the hour it sails, then with a pad in hand the d-pad's
 *  glyph that steps onto the line. A long title is cut short, so the line
 *  never grows to a second row. */
function ShipLine({ ship }: ShipCardProps) {
    const isPad = usePreferredInput() === InputType.Gamepad;
    const order = findShipOrder(ship.order);
    if (!order) return null;
    const crates = Object.entries(order.items);
    const need = crates.reduce((sum, [, count]) => sum + count, 0);
    const have = crates.reduce(
        //  Typed by the order's own record, whose keys are farm items.
        (sum, [item, count]) =>
            sum + Math.min(ship.loaded[item as FarmItem] ?? 0, count),
        0,
    );
    return (
        <Row gap="sm" align="center" className="w-full whitespace-nowrap">
            <Text className="min-w-0 flex-1 truncate text-left font-semibold text-inherit">
                {order.title}
            </Text>
            <Text size="sm" tabular className={readCountClass(have, need)}>
                {`${have}/${need}`}
            </Text>
            <Text size="sm" tabular className="text-inherit">
                {formatHour(ship.sailsAtHours)}
            </Text>
            {/*  Gives way to the press's own glyph, which the card row
                 draws in the line's corner once the pad stands on it. The
                 press's glyph stands hidden in the same cell, so the line
                 keeps room for it at any text size: the cross snaps to
                 18 px steps and the press's badge does not. */}
            {isPad && (
                <Stack className="grid justify-items-end *:col-start-1 *:row-start-1">
                    <InputPrompt
                        input={farm.actions.chooseCard}
                        className="in-focus-visible:invisible"
                    />
                    <InputPrompt
                        input={engineActions.interact}
                        className="invisible"
                    />
                </Stack>
            )}
        </Row>
    );
}

/** What a reader hears of the folded order's press, which shows its goods. */
export const showShipOrderLabel = "Show the ship's order";

/** What a reader hears of the opened order's press, which folds it. */
export const hideShipOrderLabel = "Hide the ship's order";

/** The ship's order in the goal plate's column while the player is at the
 *  berth: under the goal, where the stick, the attack button, the farmer
 *  and the prompt over the berth all stay clear. At large text the list
 *  would reach down over the farmer and the berth's press plate, on a
 *  desktop beside the goal plate as on an upright phone across the whole
 *  row under the coins, so it stands folded to one line and a press opens
 *  its goods under the line. It folds again at a
 *  second press, and starts folded each time the player comes to the
 *  berth. A pad steps onto the line as onto any card row, so A opens it
 *  there and loads the ship everywhere else. */
export function ShipOrderPanel({ ship }: ShipCardProps) {
    const place = useGoalColumnPlace(GoalColumnCard.Ship);
    const isLargeText = useIsLargeText();
    const [isOpen, setIsOpen] = useState(false);
    const releasePointerFocus = useReleasePointerFocus();
    return (
        <Panel
            slot={place.slot}
            order={place.order}
            className={`${farmPromptClass} ${place.className} px-[12px] py-[8px]`}
        >
            {isLargeText ? (
                <Stack gap="xs" align="stretch" className="w-full">
                    <PadCardRow>
                        <Button
                            variant={ButtonVariant.Plain}
                            label={
                                isOpen ? hideShipOrderLabel : showShipOrderLabel
                            }
                            onPress={() => {
                                setIsOpen(!isOpen);
                                releasePointerFocus();
                            }}
                            className="w-full p-0 text-inherit"
                            //  The line fills the button, so its width caps at
                            //  the row's rather than spilling past both edges.
                            classNames={{ icon: "w-full min-w-0" }}
                        >
                            <ShipLine ship={ship} />
                        </Button>
                    </PadCardRow>
                    {isOpen && <ShipGoods ship={ship} />}
                </Stack>
            ) : (
                <ShipCard ship={ship} />
            )}
        </Panel>
    );
}
