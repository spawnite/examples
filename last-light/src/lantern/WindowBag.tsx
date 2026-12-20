import { PressArea } from "./PressArea";
import {
    Align,
    Draggable,
    Gap,
    Heading,
    Row,
    Stack,
    Text,
    useWorld,
} from "@spawnite/engine";
import type { World } from "@spawnite/engine/core";
import {
    ItemSlot,
    readHotbarLayout,
    useInventory,
    type ItemStack,
    type SlotGroupResult,
} from "@spawnite/engine/inventory";
import type { ReactNode } from "react";
import { BankCell, listEmberSlots } from "../gathering/BankCell";
import { EmberSource, isMaterialName } from "../gathering/materials";
import {
    Material,
    materialNames,
    type Materials,
} from "../gathering/resources";
import { ItemPicture } from "../items/ItemPicture";

//  The bag in the lantern's window: the bank, then the bag as its own screen
//  draws it, the same cells, columns, headings and order. A click or a drag
//  asks how many to put in, opened on all the lantern still needs, embers
//  from the stack or the bank the player chose, and a right click takes
//  back what the player put in. A carried ember stack dragged onto the bank
//  banks.

/** What a drag from the bag carries: one material, from the bag's slot
 *  `slot`, or embers from the bank. */
export interface MaterialDrag {
    kind: "lantern-material";
    material: Material;
    from: EmberSource;
    slot?: number;
}

/** Whether a drag carries a material out of the window's bag. */
export const isMaterialDrag = (data: unknown): data is MaterialDrag =>
    typeof data === "object" &&
    data !== null &&
    "kind" in data &&
    data.kind === "lantern-material";

/** What the bag and the spots do with a material. */
export interface BagOrders {
    /** Asks how much of a material to put in, embers from `from`, so
     *  nothing leaves the bag before the player confirms an amount. */
    onAsk: (material: Material, from: EmberSource) => void;
    /** Takes back all the player put in. */
    onTakeAll: (material: Material) => void;
}

/** The fewest columns the bag's own screen gives its grid. */
const fewestColumns = 4;

/** One titled grid of the bag's screen. */
interface Section {
    name: string;
    title: string;
    slots: readonly number[];
    columns: number;
}

const readTitle = (group: SlotGroupResult) => {
    if (group.displayName) return group.displayName;
    const words = group.name.replaceAll("-", " ");
    return words.charAt(0).toUpperCase() + words.slice(1);
};

/** The bag's grids as its own screen orders them: the groups off the
 *  hotbar, the bag, then the hotbar's groups in one row.
 *  ponytail: a copy of the inventory window's rules, which the plugin does
 *  not export. Exporting the layout would remove this copy. */
export function readBagSections(
    groups: readonly SlotGroupResult[],
    hotbar: readonly number[],
): { above: Section[]; hotbar: Section[] } {
    const onHotbar = new Set(hotbar);
    const columns = Math.max(fewestColumns, hotbar.length);
    const bag = groups.at(-1);
    const others: Section[] = [];
    const bags: Section[] = [];
    const row: Section[] = [];
    for (const group of groups) {
        const all = Array.from(
            { length: group.slots },
            (_, place) => group.firstSlot + place,
        );
        const slots = all.filter((slot) => !onHotbar.has(slot));
        const bar = all.filter((slot) => onHotbar.has(slot));
        const title = group === bag ? "Bag" : readTitle(group);
        if (slots.length > 0)
            (group === bag ? bags : others).push({
                name: group.name,
                title,
                slots,
                columns,
            });
        if (bar.length > 0)
            row.push({
                name: group === bag ? "hotbar" : group.name,
                title: group === bag ? "Hotbar" : title,
                slots: bar,
                columns: bar.length,
            });
    }
    return { above: [...others, ...bags], hotbar: row };
}

const readHotbarSlots = (world: World) => readHotbarLayout(world)?.slots ?? [];

/** What a press or a drag on `children` does with `material`. */
function MaterialHandle({
    material,
    from,
    slot,
    isNeeded,
    isDraggable = isNeeded,
    preview,
    orders,
    children,
}: {
    material: Material;
    from: EmberSource;
    slot?: number;
    isNeeded: boolean;
    /** Takes a drag though the spot needs none, as a carried ember stack
     *  does on its way to the bank. */
    isDraggable?: boolean;
    preview: ReactNode;
    orders: BagOrders;
    children: ReactNode;
}) {
    return (
        <Draggable
            data={
                {
                    kind: "lantern-material",
                    material,
                    from,
                    ...(slot !== undefined && { slot }),
                } satisfies MaterialDrag
            }
            disabled={!isDraggable}
            preview={preview}
            className="data-dragging:opacity-35"
        >
            {/*  A click, not the press a cell fires, since a press may be a
                 drag's start; a key on the cell inside clicks it too. */}
            <PressArea
                className="ll-lw-handle"
                onClick={() => orders.onAsk(material, from)}
                onContextMenu={() => orders.onTakeAll(material)}
            >
                {children}
            </PressArea>
        </Draggable>
    );
}

/** One slot of the bag, drawn with the `data-bag-slot` the bank's flight
 *  reads. */
function BagCell({
    slot,
    stack,
    due,
    orders,
}: {
    slot: number;
    stack: ItemStack | null;
    due: Materials;
    orders: BagOrders;
}) {
    const cell = (isNeeded: boolean) => (
        <Stack gap={Gap.None} data-bag-slot={slot}>
            <ItemSlot stack={stack} size="window" selected={isNeeded} />
        </Stack>
    );
    if (!stack || !isMaterialName(stack.item)) return cell(false);
    const material = stack.item as Material;
    const isNeeded = (due[material] ?? 0) > 0;
    return (
        <MaterialHandle
            material={material}
            from={EmberSource.Carried}
            slot={slot}
            isNeeded={isNeeded}
            isDraggable={isNeeded || material === Material.Ember}
            preview={<ItemSlot stack={stack} size="window" />}
            orders={orders}
        >
            {cell(isNeeded)}
        </MaterialHandle>
    );
}

/** One titled grid. */
function BagGrid({
    section: { title, name, slots, columns },
    stacks,
    due,
    orders,
}: {
    section: Section;
    stacks: readonly (ItemStack | null)[];
    due: Materials;
    orders: BagOrders;
}) {
    const filled = slots.filter((slot) => stacks[slot]).length;
    return (
        <Stack
            gap={Gap.None}
            align={Align.Stretch}
            role="group"
            aria-label={title}
            className="ll-lw-grid"
        >
            <Row gap={Gap.None} className="ll-lw-grid-head">
                <Text className="hud-label hud-text-13 leading-none">
                    {title}
                </Text>
                <Text className="ll-lw-grid-rule">{null}</Text>
                <Text className="hud-number hud-text-13 ll-lw-grid-count leading-none">
                    {`${filled}/${slots.length}`}
                </Text>
            </Row>
            <Row
                gap={Gap.None}
                className="ll-lw-cells"
                style={{ gridTemplateColumns: `repeat(${columns}, auto)` }}
            >
                {slots.map((slot) => (
                    <BagCell
                        key={`${name}-${slot}`}
                        slot={slot}
                        stack={stacks[slot] ?? null}
                        due={due}
                        orders={orders}
                    />
                ))}
            </Row>
        </Stack>
    );
}

/** The slot a drag carries where it carries a carried ember stack out of
 *  the window's bag. */
const readCarriedEmberSlot = (data: unknown): number | null =>
    isMaterialDrag(data) &&
    data.material === Material.Ember &&
    data.from === EmberSource.Carried &&
    data.slot !== undefined
        ? data.slot
        : null;

/** The bank over the bag: carried embers dragged onto it bank, and a drag
 *  or a click on it puts banked embers in. */
function WindowBank({
    banked,
    isNeeded,
    emberSlots,
    orders,
    onLine,
}: {
    banked: number;
    isNeeded: boolean;
    emberSlots: readonly number[];
    orders: BagOrders;
    onLine: (line: string | null) => void;
}) {
    const canPut = isNeeded && banked > 0;
    return (
        <BankCell
            readDroppedSlot={readCarriedEmberSlot}
            emberSlots={emberSlots}
            onLine={onLine}
            isNeeded={canPut}
            wrapCell={(cell) => (
                <MaterialHandle
                    material={Material.Ember}
                    from={EmberSource.Banked}
                    isNeeded={canPut}
                    preview={
                        <Text className="ll-lw-ember-drag">
                            <ItemPicture
                                item={Material.Ember}
                                flat={materialNames[Material.Ember].icon}
                                glyphClassName="ll-bank-glyph"
                                pictureClassName="ll-bank-picture"
                            />
                        </Text>
                    }
                    orders={orders}
                >
                    {cell}
                </MaterialHandle>
            )}
        />
    );
}

/** What each press of a stack does. */
const hints = [
    { press: "Click", does: "Put in" },
    { press: "Right click", does: "Take back" },
];

/** The bag's plate. */
export function WindowBag({
    banked,
    due,
    orders,
    onLine,
}: {
    banked: number;
    due: Materials;
    orders: BagOrders;
    onLine: (line: string | null) => void;
}) {
    const world = useWorld();
    const stacks = useInventory((state) => state.slots);
    const groups = useInventory((state) => state.slotGroups);
    const sections = readBagSections(groups, readHotbarSlots(world));
    const grid = (section: Section) => (
        <BagGrid
            key={section.name}
            section={section}
            stacks={stacks}
            due={due}
            orders={orders}
        />
    );
    return (
        <Stack
            gap={Gap.None}
            align={Align.Stretch}
            className="ll-card ll-lw-plate ll-lw-plate-bag"
        >
            <Heading level={2} className="ll-display ll-lw-title">
                Bag
            </Heading>
            <WindowBank
                banked={banked}
                isNeeded={(due[Material.Ember] ?? 0) > 0}
                emberSlots={listEmberSlots(stacks)}
                orders={orders}
                onLine={onLine}
            />
            <Stack gap={Gap.None} align={Align.Stretch} className="ll-lw-bag">
                {sections.above.map(grid)}
                <Row gap={Gap.None} align={Align.End} className="ll-lw-hotbar">
                    {sections.hotbar.map(grid)}
                </Row>
            </Stack>
            <Row gap={Gap.None} className="ll-lw-hints">
                {hints.map(({ press, does }) => (
                    <Row key={press} gap={Gap.None} className="ll-lw-hint">
                        <Text className="ll-lw-press">{press}</Text>
                        <Text className="ll-body">{does}</Text>
                    </Row>
                ))}
            </Row>
        </Stack>
    );
}
