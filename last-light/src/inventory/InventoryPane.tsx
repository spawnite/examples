import {
    Align,
    Button,
    ButtonVariant,
    CommandStatus,
    engineActions,
    Gap,
    Hud,
    Icon,
    Justify,
    Row,
    sendCommand,
    Slot,
    Stack,
    Text,
    readGameSeconds,
    readSecondsSince,
    useCharacter,
    useHas,
    useEvent,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import {
    commandRefusalLines,
    DownedTrait,
    readLocalPlayer,
    readUnixSeconds,
    Refusal,
    type Entity,
    type RefusalOf,
} from "@spawnite/engine/core";
import {
    InventoryRefusal,
    InventoryWindow,
    inventory,
    OpenStorageGrid,
    StorageTrait,
    useInventory,
} from "@spawnite/engine/inventory";
import { characters } from "@spawnite/engine/characters";
import { useState, type ReactNode } from "react";
import { downedLine } from "../deep/downed";
import { Notice } from "../hud/Notice";
import { readLeadRecipe } from "../hud/starterChain";
import { paneControl, paneLine, paneSize, paneText } from "../hud/paneLook";
import { hudType } from "../hud/type";
import { InventoryBank } from "../gathering/BankCell";
import { StashTrait } from "../gathering/stash";
import { useGunPictures } from "../items/gunPictures";
import { refusalLineSeconds } from "../night/NightRefusalLine";
import { OpenRefusal, OpenRefusedEvent } from "./openRefused";
import {
    CraftingHeading,
    CraftingPane,
    CraftingPlace,
    ReadySlots,
} from "../lantern/CraftingPane";
import { CargoBagTrait } from "../pvp/traits";
import { KilnPanel } from "../home/KilnRows";
import { KilnTrait, TableWorkTrait } from "../home/traits";
import { LanternCrateTrait } from "../lantern/packed";
import { crateLine, readWayBackLine, travelsLine } from "../lantern/packLines";
import { readLocalGroupView } from "../group/view";
import { readPlayerCounts } from "../board/playerCounts";
import { useBagTab } from "./bagTab";
import { useLooksDoor } from "../outfits/useLooksDoor";
import { renderAmmoSlot } from "../weapons/AmmoSlot";

//  Last Light's own pane in the engine's inventory window, beside the bag.
//  The player's own column, heals, bag, weapons and tools, never moves:
//  what the player opens stands here alone, as Rust draws a box or a
//  furnace beside its still inventory. A chest's or a stash's slots,
//  a cargo bag's owner and time left, a kiln's fire and recipes, crafting,
//  and a door to the looks in the engine's shop.

/** The columns an open storage's slots take: the bag's own, so a chest's
 *  rows line up with the bag's beside them. */
const bagColumns = 5;

/** "m:ss" for `seconds`, whole seconds down. */
function formatMinutes(seconds: number) {
    const whole = Math.max(Math.floor(seconds), 0);
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** A line for every refusal of Store every material, the engine's own,
 *  such as too-fast, among them. */
const storeLines: Readonly<
    Record<RefusalOf<typeof inventory.commands.transferAll>, string>
> = {
    ...commandRefusalLines,
    [InventoryRefusal.NotOpen]: "Walk back to the chest to move your things.",
    [InventoryRefusal.EmptySlot]: "No material in your bag to store.",
    [InventoryRefusal.Full]: "Your stash has no room for it.",
    [InventoryRefusal.NotAccepted]: "Your stash has no room for it.",
    [InventoryRefusal.Locked]: "Your stash has no room for it.",
    [InventoryRefusal.NotStorable]: "It stays in your bag.",
    [Refusal.OutOfRange]: "Walk back to the chest to move your things.",
    [Refusal.Downed]: downedLine,
};

/** Moves every material in the bag into the open stash, through the
 *  engine's `transferAll` with the materials' tag. */
function StoreMaterials({ stash }: { stash: Entity }) {
    const world = useWorld();
    const character = useCharacter();
    const [line, setLine] = useState<string | null>(null);
    if (!character) return null;
    const store = () =>
        void sendCommand(
            world,
            inventory.commands.transferAll,
            { holder: character, target: stash, tags: ["material"] },
            { entity: character },
        ).then((result) =>
            setLine(
                result.status === CommandStatus.Accepted
                    ? null
                    : result.status === CommandStatus.Refused
                      ? storeLines[result.reason]
                      : "No answer came: look in your stash before trying again.",
            ),
        );
    return (
        <>
            <Button
                variant={ButtonVariant.Plain}
                onPress={store}
                className={paneControl}
            >
                <Text className={paneText} style={hudType(13)}>
                    Store every material
                </Text>
            </Button>
            {line && (
                <Text
                    as="p"
                    className={paneLine}
                    style={hudType(13, "var(--hud-ink-muted)")}
                >
                    {line}
                </Text>
            )}
        </>
    );
}

/** The open cargo bag's owner and the time it has left. */
function CargoBagLine({ bag }: { bag: Entity }) {
    const left = useWorldRead((read) =>
        Math.floor(
            (bag.get(CargoBagTrait)?.expiresAtSeconds ?? 0) -
                readUnixSeconds(read),
        ),
    );
    //  The bag's clock beside a timer, as Arc Raiders times a container's
    //  search: in the HUD's numbers, so the seconds never shift.
    return (
        <Row className="gap-[calc(var(--hud-unit)*6)]">
            <Icon
                name="timer"
                className="size-[calc(var(--hud-unit)*14)] min-h-3 min-w-3 stroke-[1.5] text-(--hud-ink-muted) [filter:none]"
            />
            <Text
                as="p"
                className={`${paneLine} hud-number`}
                style={hudType(13, "var(--hud-ink-muted)")}
            >{`It goes in ${formatMinutes(left)}.`}</Text>
        </Row>
    );
}

/** The group's packed lantern, beside the bag: no item and no cargo, so
 *  nothing drops it, and L plants it. */
function PackedLanternRow() {
    const line = useWorldRead((read) => {
        const view = readLocalGroupView(read);
        if (view?.packed)
            return `Packed lantern: ${travelsLine} L plants it, at your level with a full tank.`;
        if (view?.waiting)
            return `Your old level-${view.waiting.level} home waits packed for you alone. ${readWayBackLine(view.waiting.isInGroup)}`;
        return null;
    });
    if (line === null) return null;
    return (
        <Text as="p" className={paneLine} style={hudType(13)}>
            {line}
        </Text>
    );
}

/** The pane's body under its head, one size whatever it shows. It scrolls
 *  down only: a hovered control grows past its side, which would otherwise
 *  add a sideways bar. */
const paneBody =
    "gap-[calc(var(--hud-unit)*8)] overflow-x-hidden overflow-y-auto";

/** The body's size, `paneSize` in HUD units. */
const paneBodyStyle = {
    width: `calc(var(--hud-unit)*${paneSize.width})`,
    height: `calc(var(--hud-unit)*${paneSize.height})`,
};

/** A tab of the pane with no storage open: the packed lantern's, crafting,
 *  or the player's record. */
enum PaneTab {
    Station = "station",
    Crafting = "crafting",
    Record = "record",
}

/** The pane: the one station the player opened, as Rust shows a furnace or
 *  a box alone beside its inventory, or with none open the tabs, Crafting,
 *  the player's record and the Looks door, on the tab last pressed. */
export function InventoryPane() {
    const storage = useInventory((state) => state.storage);
    const isStash = storage?.has(StashTrait) ?? false;
    const isBag = storage?.has(CargoBagTrait) ?? false;
    const isKiln = storage?.has(KilnTrait) ?? false;
    const isCrate = storage?.has(LanternCrateTrait) ?? false;
    const isTable = storage?.has(TableWorkTrait) ?? false;
    const isPacked = useWorldRead((read) => {
        const view = readLocalGroupView(read);
        return !!view?.packed || !!view?.waiting;
    });
    const hasRecord = useWorldRead((read) => readLocalPlayer(read) != null);
    //  The Looks door shows to a player on their feet alone, so the bag
    //  never opens the shop at a knockout.
    const character = useCharacter();
    const isDowned = useHas(character, DownedTrait);
    const canDress = !!character && !isDowned;
    const storageName = useWorldRead(
        () => storage?.get(StorageTrait)?.displayName ?? null,
    );
    //  An open storage's slots lead its tab, with what the storage adds
    //  under them; a kiln's panel places its slots itself.
    const withSlots = (rows: ReactNode) => (
        <>
            <OpenStorageGrid columns={bagColumns} />
            {rows}
        </>
    );
    const station =
        storage && isKiln
            ? {
                  label: storageName ?? "Kiln",
                  rows: <KilnPanel kiln={storage} />,
              }
            : storage && isStash
              ? {
                    label: "Stash",
                    rows: withSlots(<StoreMaterials stash={storage} />),
                }
              : storage && isBag
                ? {
                      label: "Cargo bag",
                      rows: withSlots(<CargoBagLine bag={storage} />),
                  }
                : storage && isCrate
                  ? {
                        label: "Crate",
                        rows: withSlots(
                            <Text
                                as="p"
                                className={paneLine}
                                style={hudType(13)}
                            >
                                {crateLine}
                            </Text>,
                        ),
                    }
                  : storage
                    ? { label: storageName ?? "Chest", rows: withSlots(null) }
                    : isPacked
                      ? { label: "Lantern", rows: null }
                      : null;
    if (storage && station)
        return (
            <StationPane
                key={String(storage.id())}
                label={station.label}
                isTable={isTable}
            >
                {isPacked && !isTable && <PackedLanternRow />}
                {station.rows}
            </StationPane>
        );
    return (
        <PaneTabs
            station={station}
            isPacked={isPacked}
            hasRecord={hasRecord}
            hasLooks={hasRecord && canDress}
        />
    );
}

/** An open station alone: its name, where a tab strip stands with none
 *  open, over what it holds, in the tabs' own size. A crafting table draws
 *  the crafting pane, and the recipe list leads it. */
function StationPane({
    label,
    isTable,
    children,
}: {
    label: string;
    isTable: boolean;
    children: ReactNode;
}) {
    const lead = useWorldRead(readLeadRecipe);
    return (
        <Stack
            gap={Gap.None}
            align={Align.Stretch}
            className="gap-[calc(var(--hud-unit)*10)]"
        >
            <Row
                gap={Gap.None}
                className="h-[calc(var(--hud-unit)*33)] gap-[calc(var(--hud-unit)*8)] border-b border-(--hud-edge)"
            >
                <Text
                    as="h3"
                    className={`${paneText} hud-label`}
                    style={hudType(14)}
                >
                    {label}
                </Text>
                {isTable && (
                    <Row
                        gap={Gap.None}
                        justify={Justify.End}
                        className="flex-1"
                    >
                        <CraftingPlace />
                    </Row>
                )}
            </Row>
            {isTable ? (
                <CraftingPane lead={lead} ready={<ReadySlots />} />
            ) : (
                <Stack
                    gap={Gap.None}
                    align={Align.Stretch}
                    className={paneBody}
                    style={paneBodyStyle}
                >
                    {children}
                </Stack>
            )}
        </Stack>
    );
}

/** The tab strip with the Looks door at its end, and the tab shown, in
 *  one size whichever it is, so the bag beside it never moves. */
function PaneTabs({
    station,
    isPacked,
    hasRecord,
    hasLooks,
}: {
    station: { label: string; rows: ReactNode } | null;
    isPacked: boolean;
    hasRecord: boolean;
    hasLooks: boolean;
}) {
    const [tab, setTab] = useState(() =>
        station?.rows
            ? PaneTab.Station
            : ((useBagTab.getState().last as PaneTab | null) ??
              PaneTab.Crafting),
    );
    const tabs = [
        ...(station ? [{ key: PaneTab.Station, label: station.label }] : []),
        { key: PaneTab.Crafting, label: "Crafting" },
        ...(hasRecord ? [{ key: PaneTab.Record, label: "Record" }] : []),
    ];
    const shown = tabs.some(({ key }) => key === tab) ? tab : PaneTab.Crafting;
    //  A tab that went, such as the record when a storage opens, does not
    //  come back on its own.
    if (shown !== tab) setTab(shown);
    const lead = useWorldRead(readLeadRecipe);
    const openLooks = useLooksDoor();
    const tabStyle = (isShown: boolean) =>
        `-mb-px h-[calc(var(--hud-unit)*32)] rounded-none border-b-2 px-[calc(var(--hud-unit)*12)] ${
            isShown
                ? "border-(--hud-accent) text-(--hud-ink)"
                : "border-transparent text-(--hud-ink-muted) pointer-fine:hover:text-(--hud-ink)"
        }`;
    return (
        <Stack
            gap={Gap.None}
            align={Align.Stretch}
            className="gap-[calc(var(--hud-unit)*10)]"
        >
            {tabs.length === 1 ? (
                <CraftingHeading />
            ) : (
                <Row
                    role="group"
                    aria-label="Beside the bag"
                    gap={Gap.None}
                    className="gap-[calc(var(--hud-unit)*4)] border-b border-(--hud-edge)"
                >
                    {tabs.map(({ key, label }) => (
                        <Button
                            key={key}
                            variant={ButtonVariant.Plain}
                            pressed={shown === key}
                            label={label}
                            onPress={() => {
                                setTab(key);
                                if (key !== PaneTab.Station)
                                    useBagTab.setState({ last: key });
                            }}
                            className={tabStyle(shown === key)}
                        >
                            <Text
                                className={`${paneText} hud-label`}
                                style={hudType(14, "inherit")}
                            >
                                {label}
                            </Text>
                        </Button>
                    ))}
                    {/*  A door, never the tab shown: it closes the bag
                         and opens the engine's shop. */}
                    {hasLooks && (
                        <Button
                            variant={ButtonVariant.Plain}
                            label="Looks"
                            onPress={openLooks}
                            className={tabStyle(false)}
                        >
                            <Text
                                className={`${paneText} hud-label`}
                                style={hudType(14, "inherit")}
                            >
                                Looks
                            </Text>
                        </Button>
                    )}
                    {shown === PaneTab.Crafting && (
                        <Row
                            gap={Gap.None}
                            justify={Justify.End}
                            className="flex-1"
                        >
                            <CraftingPlace />
                        </Row>
                    )}
                </Row>
            )}
            {shown === PaneTab.Crafting ? (
                <CraftingPane lead={lead} />
            ) : (
                <Stack
                    gap={Gap.None}
                    align={Align.Stretch}
                    className={paneBody}
                    style={paneBodyStyle}
                >
                    {shown === PaneTab.Record ? (
                        <PlayerCountsCard />
                    ) : (
                        <>
                            {isPacked && <PackedLanternRow />}
                            {station?.rows}
                        </>
                    )}
                </Stack>
            )}
        </Stack>
    );
}

/** The player's own record, beside their bag. */
function PlayerCountsCard() {
    const counts = useWorldRead((world) => {
        const player = readLocalPlayer(world);
        return player ? readPlayerCounts(player) : null;
    });
    if (!counts) return null;
    const rows = [
        { label: "Nights helped", count: counts.nightsHelped },
        { label: "Caches taken", count: counts.cachesTaken },
        { label: "Pine wins", count: counts.pineWins },
    ];
    return (
        <Stack
            gap={Gap.None}
            role="group"
            aria-label="Your record"
            style={hudType(13)}
        >
            {rows.map(({ label, count }) => (
                <Row key={label} justify={Justify.Between}>
                    <Text>{label}</Text>
                    <Text className="tabular-nums">{count}</Text>
                </Row>
            ))}
        </Stack>
    );
}

/** What a player reads when a press opened no storage, by the room's
 *  reason, as the old panels said it. */
const openRefusalLines: Readonly<Record<OpenRefusal, string>> = {
    [OpenRefusal.NotKeeper]: "Only this home's members open it",
    [OpenRefusal.NotOpener]: "Only its owner's group opens it here",
    [OpenRefusal.OwnerOnly]: "Only its owner opens this bag",
    [OpenRefusal.Gone]: "The bag is gone",
    [OpenRefusal.OutOfRange]: "Walk closer to open it",
};

/** The line the room's refusal of an open shows and the tick it came. */
interface Shown {
    line: string;
    atSeconds: number;
}

/** A line under the screen's middle when the room says the player's press
 *  on a chest, a cargo bag or a stash chest opened nothing, for
 *  `refusalLineSeconds`. */
function RefusedOpenLine() {
    const world = useWorld();
    const [shown, setShown] = useState<Shown | null>(null);
    useEvent(OpenRefusedEvent, ({ record }) =>
        setShown({
            line: openRefusalLines[record.reason],
            atSeconds: readGameSeconds(world),
        }),
    );
    const line = useWorldRead((read) =>
        shown && readSecondsSince(read, shown.atSeconds) < refusalLineSeconds
            ? shown.line
            : null,
    );
    if (line === null) return null;
    return (
        <Hud>
            <Notice slot={Slot.Bottom}>{line}</Notice>
        </Hud>
    );
}

/** The keys that close the window: Tab, and E, which opens a stash. */
const windowCloseActions = [
    inventory.actions.toggleInventory,
    engineActions.interact,
];

/** The walk, which still moves the keeper while the window shows. */
const windowKeepInputs = [characters.inputs.move];

/** The engine's inventory window with Last Light's pane: it takes over
 *  from the plugin's own while mounted. E closes it as Tab does, and the
 *  movement keys walk on under it. Beside it, the line a refused press
 *  shows. */
export function LastLightInventoryWindow() {
    //  The engine's cells read an item's picture as they draw, so a change
    //  of the guns' finish draws the window again.
    useGunPictures((state) => state.finish);
    return (
        <>
            <InventoryWindow
                closeActions={windowCloseActions}
                keepInputs={windowKeepInputs}
                renderHotbarSlotAside={renderAmmoSlot}
                aboveBag={<InventoryBank />}
            >
                <InventoryPane />
            </InventoryWindow>
            <RefusedOpenLine />
        </>
    );
}
