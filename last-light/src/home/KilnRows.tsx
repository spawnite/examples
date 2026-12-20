import {
    Align,
    DropTarget,
    Gap,
    Icon,
    Justify,
    Row,
    Stack,
    Text,
    useCoarsePointer,
    useEvent,
    useTrait,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import {
    readGameSeconds,
    readLocalPlayer,
    readPlayerId,
    readSecondsSince,
    readUnixSeconds,
    type Entity,
} from "@spawnite/engine/core";
import {
    findItem,
    isBagSlotDrag,
    OpenStorageGrid,
    StorageTrait,
    type BagSlotDrag,
} from "@spawnite/engine/inventory";
import { useState } from "react";
import { formatClock } from "../hud/clock";
import {
    burnableMaterials,
    Material,
    materialNames,
} from "../gathering/resources";
import { readCraftLevel } from "../lantern/bench";
import { paneHeading, paneLine, paneText } from "../hud/paneLook";
import { hudType } from "../hud/type";
import { ItemPicture } from "../items/ItemPicture";
import {
    KilnInput,
    kilnInputSlots,
    kilnRecipes,
    KilnReturn,
    KilnReturnedEvent,
    kilnSlots,
    readKilnFire,
    type KilnFire,
    type KilnFlame,
    type KilnReturned,
} from "./kiln";
import { KilnTrait } from "./traits";

//  The kiln's panel in the inventory window, beside the bag, as Rust's
//  furnace reads: INPUT over OUTPUT with one arrow between. Both are the
//  kiln's own slots, so a drag, a Shift-click or a tap loads it, takes wood
//  back out and takes what it made. What burns stays in INPUT, its cell
//  lit and filling along its foot. Under them, what it burns, as three
//  lines with nothing to press.

/** What one batch of `input` takes, as a player reads it: "4 wood", or
 *  "16 ore and 4 wood". */
export function writeKilnCost(input: KilnInput): string {
    return Object.entries(kilnRecipes[input].cost)
        .map(
            ([item, count]) =>
                `${count} ${materialNames[item as Material].displayName.toLowerCase()}`,
        )
        .join(" and ");
}

/** Why the kiln handed back what the player put in. */
export function readReturnLine({ input, reason }: KilnReturned): string {
    const { cost, level, output } = kilnRecipes[input];
    const made = materialNames[output].displayName;
    switch (reason) {
        case KilnReturn.Full:
            return "The kiln is full. Take out what it made, or let it burn down.";
        case KilnReturn.LevelTooLow:
            return `${made} opens at lantern level ${level}.`;
        case KilnReturn.NoWood:
            return `${made} needs Wood from your bag too: ${cost[Material.Wood]} for every ${cost[input]} Ore.`;
        case KilnReturn.TooFew:
            return `${made} takes ${writeKilnCost(input)} at a time.`;
    }
}

/** The inputs a home at `level` can load, by their item names, Wood
 *  alone below the kiln's own level. */
function listOpenInputs(level: number): string[] {
    const open = Object.values(KilnInput).filter(
        (input) => level >= kilnRecipes[input].level,
    );
    return (open.length > 0 ? open : [KilnInput.Wood]).map(
        (input) => materialNames[input].displayName,
    );
}

/** `names` as a list: "Wood", "Wood and Ore", "Wood, Ore and Heartwood". */
function joinNames(names: readonly string[], last: string): string {
    return names.length < 2
        ? names.join("")
        : `${names.slice(0, -1).join(", ")} ${last} ${names.at(-1)}`;
}

/** How to load the kiln, naming what a home at `level` can put in. */
export function writeKilnHint(level: number, isCoarse: boolean): string {
    const names = joinNames(listOpenInputs(level), "or");
    return isCoarse
        ? `Tap ${names} in your bag, then a cell here.`
        : `Drag ${names} here from your bag.`;
}

/** Why the kiln took no stack of `item`, dragged from the bag, and what a
 *  home at `level` can put in instead. */
export function writeRefusedLine(item: string, level: number): string {
    const name = findItem(item)?.displayName ?? item;
    return `The kiln does not burn ${name}. It takes ${joinNames(listOpenInputs(level), "and")}.`;
}

/** Whether `data` is a bag drag of an item the kiln does not burn, which
 *  its cells refuse without a word, so the pane says why.
 *  ponytail: the engine's drop target notes no refusal for a drag its
 *  `accepts` turns away; drop this pane-wide target once it does. */
function isRefusedDrag(data: unknown): data is BagSlotDrag {
    return (
        isBagSlotDrag(data) &&
        !burnableMaterials.has(data.stack.item as Material)
    );
}

/** Seconds the line that says why a stack came back stays up. */
const returnLineSeconds = 6;

/** A length in HUD units. */
const u = (units: number) => `calc(var(--hud-unit)*${units})`;

//  The inventory window's own cell and the gap between two, so the fire's
//  marks stand on INPUT's cells.
const windowCell =
    "size-[max(48px,calc(var(--hud-unit)*72))] pointer-coarse:size-12";
const windowCellGap = "gap-[max(4px,calc(var(--hud-unit)*4))]";

const inputSlots = Array.from({ length: kilnInputSlots }, (_, slot) => slot);

/** One input's or output's picture with its count, in a recipe's line. */
function Counted({ item, count }: { item: Material; count: number }) {
    return (
        <Row gap={Gap.None} style={{ gap: u(4) }}>
            <ItemPicture
                item={item}
                flat={materialNames[item].icon}
                glyphClassName="size-[calc(var(--hud-unit)*14)] min-h-3 min-w-3 stroke-[1.5] text-(--hud-ink) [filter:none]"
                pictureClassName="size-[calc(var(--hud-unit)*22)] min-h-4 min-w-4"
            />
            <Text
                className={`${paneText} hud-number`}
                style={hudType(13, "var(--hud-ink-muted)")}
            >
                {`${materialNames[item].displayName} ×${count}`}
            </Text>
        </Row>
    );
}

/** A section's heading: its name in capitals and a hairline. */
function KilnHeading({ name }: { name: string }) {
    return (
        <Row className={paneHeading.row}>
            <Text
                className={`${paneHeading.name} ${paneText}`}
                style={hudType(13)}
            >
                {name}
            </Text>
            <Text className={paneHeading.rule}> </Text>
        </Row>
    );
}

/** A flame in a burning cell's corner, and a bar along its foot that fills
 *  with the share of the batch done. */
function Burning({ flame }: { flame: KilnFlame }) {
    const percent = Math.round(flame.done * 100);
    return (
        <Stack
            gap={Gap.None}
            role="img"
            aria-label={`${materialNames[flame.input].displayName} burning, ${percent}% done`}
            className="absolute inset-0 items-end justify-between"
        >
            <Icon
                name="flame"
                className="mt-[calc(var(--hud-unit)*4)] mr-[calc(var(--hud-unit)*4)] size-[calc(var(--hud-unit)*16)] min-h-3 min-w-3 stroke-[2] text-(--hud-accent) [filter:none]"
            />
            <Row gap={Gap.None} className="w-full">
                <Row
                    gap={Gap.None}
                    className="h-[max(3px,calc(var(--hud-unit)*5))] bg-(--hud-accent)"
                    style={{ width: `${percent}%` }}
                >
                    {null}
                </Row>
            </Row>
        </Stack>
    );
}

/** The fire on INPUT's cells: the cell of each kind that burns, lit, with
 *  its soonest batch's flame and bar. */
function InputFire({ kiln, fire }: { kiln: Entity; fire: KilnFire }) {
    const stacks = useTrait(kiln, StorageTrait)?.stacks;
    const flames = inputSlots.map((slot): KilnFlame | undefined =>
        fire.burning.find(({ input }) => input === stacks?.[slot]?.item),
    );
    return (
        <Row
            gap={Gap.None}
            className={`pointer-events-none absolute inset-0 ${windowCellGap}`}
        >
            {flames.map((flame, slot) => (
                <Stack
                    key={slot}
                    gap={Gap.None}
                    className={`relative flex-none rounded-[2px] ${windowCell} ${flame ? "border border-(--hud-accent)" : ""}`}
                >
                    {flame && <Burning flame={flame} />}
                </Stack>
            ))}
        </Row>
    );
}

/** INPUT: what is in the fire and what waits for it, and how long it has
 *  left, or how to fill it. */
function InputSection({
    kiln,
    fire,
    level,
}: {
    kiln: Entity;
    fire: KilnFire;
    level: number;
}) {
    const isCoarse = useCoarsePointer();
    const soonest = fire.burning[0];
    return (
        <Stack
            gap={Gap.None}
            align={Align.Stretch}
            role="group"
            aria-label="Input"
            style={{ gap: u(8) }}
        >
            <KilnHeading name="Input" />
            <Stack gap={Gap.None} className="relative w-max self-center">
                <OpenStorageGrid
                    columns={kilnInputSlots}
                    slots={inputSlots}
                    title="Input"
                    heading={false}
                />
                <InputFire kiln={kiln} fire={fire} />
            </Stack>
            <Text
                as="p"
                className={`${paneLine} hud-number text-center`}
                style={hudType(13, "var(--hud-ink-muted)")}
            >
                {soonest
                    ? `${formatClock(soonest.secondsLeft)} to the next, ${formatClock(fire.secondsLeft)} for all`
                    : writeKilnHint(level, isCoarse)}
            </Text>
        </Stack>
    );
}

/** What the kiln made, in its own slots, with the engine's Take all, which
 *  leaves INPUT in the fire. */
function OutputSection({ kiln }: { kiln: Entity }) {
    //  Past its slots too: a stack a smaller store kept shows until it is
    //  taken out.
    const length = Math.max(
        useTrait(kiln, StorageTrait)?.stacks.length ?? 0,
        kilnInputSlots + kilnSlots,
    );
    return (
        <OpenStorageGrid
            columns={kilnSlots}
            slots={Array.from(
                { length: length - kilnInputSlots },
                (_, slot) => kilnInputSlots + slot,
            )}
            title="Output"
            heading={{ moveAll: true }}
            className="[&>.grid]:self-center"
        />
    );
}

/** One recipe's line: what it takes, what it gives and how long, or the
 *  level it opens at. */
function RecipeLine({ input, level }: { input: KilnInput; level: number }) {
    const recipe = kilnRecipes[input];
    const isLocked = level < recipe.level;
    const made = materialNames[recipe.output].displayName.toLowerCase();
    const takes = Object.entries(recipe.cost) as [Material, number][];
    return (
        <Row
            role="group"
            aria-label={`${writeKilnCost(input)} make 1 ${made} in ${formatClock(recipe.seconds)}`}
            gap={Gap.None}
            className={isLocked ? "opacity-60" : ""}
            style={{ gap: u(8) }}
        >
            {takes.map(([item, need], at) => (
                <Row key={item} gap={Gap.None} style={{ gap: u(8) }}>
                    {at > 0 && (
                        <Text
                            className={paneText}
                            style={hudType(13, "var(--hud-ink-muted)")}
                        >
                            +
                        </Text>
                    )}
                    <Counted item={item} count={need} />
                </Row>
            ))}
            <Icon
                name="arrow-big-right"
                aria-hidden
                className="size-[calc(var(--hud-unit)*14)] min-h-3 min-w-3 stroke-[2] text-(--hud-ink-muted) [filter:none]"
            />
            <Counted item={recipe.output} count={1} />
            <Row gap={Gap.None} justify={Justify.End} className="flex-1">
                <Text
                    className={`${paneText} ${isLocked ? "hud-label" : "hud-number"}`}
                    style={hudType(12, "var(--hud-ink-muted)")}
                >
                    {isLocked
                        ? `Level ${recipe.level}`
                        : formatClock(recipe.seconds)}
                </Text>
            </Row>
        </Row>
    );
}

/** The local player's home's lantern level, which opens each recipe. */
function useKilnLevel() {
    return useWorldRead((read) => {
        const player = readLocalPlayer(read);
        return player ? readCraftLevel(read, readPlayerId(player)) : 0;
    });
}

/** What the kiln burns, a line each. */
export function KilnRecipes() {
    const level = useKilnLevel();
    return (
        <Stack gap={Gap.None} align={Align.Stretch} style={{ gap: u(8) }}>
            <KilnHeading name="What it burns" />
            {Object.values(KilnInput).map((input) => (
                <RecipeLine key={input} input={input} level={level} />
            ))}
        </Stack>
    );
}

/** A line the pane shows and the game second it went up. */
interface ShownLine {
    line: string;
    atSeconds: number;
}

/** Why the kiln handed the player's stack back, or refused it, for
 *  `returnLineSeconds`. */
function ReturnLine({ shown }: { shown: ShownLine | null }) {
    const line = useWorldRead((read) =>
        shown && readSecondsSince(read, shown.atSeconds) < returnLineSeconds
            ? shown.line
            : "",
    );
    //  Its height stays with no line up, so nothing under it moves.
    return (
        <Stack
            gap={Gap.None}
            align={Align.Center}
            role="status"
            style={{ minHeight: u(18) }}
        >
            <Text
                as="p"
                className={paneLine}
                style={hudType(14, "var(--hud-accent)")}
            >
                {line}
            </Text>
        </Stack>
    );
}

/** The open kiln's panel: INPUT, an arrow, OUTPUT, and what it burns. It
 *  stands in an `<InventoryWindow>`'s pane, where its slots draw. */
export function KilnPanel({ kiln }: { kiln: Entity }) {
    const world = useWorld();
    const level = useKilnLevel();
    const [shown, setShown] = useState<ShownLine | null>(null);
    const show = (line: string) =>
        setShown({ line, atSeconds: readGameSeconds(world) });
    useEvent(KilnReturnedEvent, ({ entity, record }) => {
        if (entity === kiln) show(readReturnLine(record));
    });
    const record = useTrait(kiln, KilnTrait);
    const fire = useWorldRead((read): KilnFire =>
        record
            ? readKilnFire(record, readUnixSeconds(read))
            : { burning: [], secondsLeft: 0 },
    );
    //  The cells refuse an item the kiln does not burn before any move is
    //  sent, so the pane around them takes that drop and says why.
    return (
        <DropTarget
            accepts={isRefusedDrag}
            onDrop={({ stack }) => show(writeRefusedLine(stack.item, level))}
        >
            <Stack gap={Gap.None} align={Align.Stretch} style={{ gap: u(10) }}>
                <InputSection kiln={kiln} fire={fire} level={level} />
                <Icon
                    name="arrow-big-down"
                    aria-hidden
                    className="size-[calc(var(--hud-unit)*20)] min-h-4 min-w-4 flex-none self-center stroke-[2] text-(--hud-ink-muted) [filter:none]"
                />
                <OutputSection kiln={kiln} />
                <ReturnLine shown={shown} />
                <KilnRecipes />
            </Stack>
        </DropTarget>
    );
}
