import {
    Align,
    Button,
    ButtonVariant,
    formatHudLength,
    Gap,
    hasTrait,
    Justify,
    Panel,
    readLocalCharacter,
    Row,
    sendCommand,
    Slot,
    Stack,
    Text,
    useCharacter,
    useWorld,
    useWorldRead,
    type World,
} from "@spawnite/engine";
import type { Entity } from "@spawnite/engine/core";
import {
    findItem,
    HotbarTrait,
    inventory,
    ItemIcon,
    useInventory,
    useInventoryWindow,
    type EquipmentAmmo,
} from "@spawnite/engine/inventory";
import type { CSSProperties, ReactNode } from "react";
import { readSlotKey } from "../gathering/hotbarKeys";
import { GuideStep, useGuidedClass } from "../home/buildGuide";
import { hammerItem } from "../home/materials";
import { hudType } from "../hud/type";
import { HotbarGroup, slotGroups } from "../inventory/hotbar";
import { QuickCard } from "../quickUse/QuickCard";
import { readQuickItemInHand } from "../quickUse/quickHand";
import {
    roundKinds,
    RoundKind,
    roundTiers,
    weaponData,
    weaponIds,
    type WeaponId,
} from "./arms";
import { useGunPage } from "./gunStore";
import { useGunPictures } from "../items/gunPictures";
import { countRounds, readLoaded, readLoadedKind } from "./rules";

//  The bar at the bottom right: the two weapons in their own places, and
//  beside them the quick item over the three tools. A swap moves the light
//  and never a box, so a hand learns each place. The quick item in hand
//  dims the rest. Sizes in HUD units, every one provisional.

const weaponPositions = Array.from(
    { length: readGroupSlots(HotbarGroup.Weapons) },
    (_, index) => index,
);
const toolPositions = Array.from(
    { length: readGroupSlots(HotbarGroup.Tools) },
    (_, index) => weaponPositions.length + index,
);

function readGroupSlots(name: HotbarGroup) {
    return slotGroups.find((group) => group.name === name)?.slots ?? 0;
}

const gap = 6;
const tileSize = 58;
const columnGap = 8;
export const cardHeight = 88;
export const quickColumnWidth =
    toolPositions.length * tileSize + (toolPositions.length - 1) * 4;
const weaponWidth = 272;

/** Takes hotbar position `hotbarSlot` in hand, as its key does. */
function selectSlot(world: World, hotbarSlot: number) {
    const character = readLocalCharacter(world);
    if (!character || !hasTrait(character, HotbarTrait)) return;
    void sendCommand(
        world,
        inventory.commands.select,
        { hotbarSlot },
        { entity: character },
    );
}

export function WeaponBar() {
    const character = useCharacter() ?? null;
    const isWindowOpen = useInventoryWindow((state) => state.isOpen);
    const hasHotbar = useInventory((state) => state.hotbarSlots.length > 0);
    const isQuickInHand = useWorldRead(
        () => !!character && readQuickItemInHand(character) !== null,
    );
    //  The window draws the hotbar itself, so the bar steps aside.
    if (!character || !hasHotbar || isWindowOpen) return null;
    const dim: CSSProperties = {
        opacity: isQuickInHand ? 0.6 : 1,
        transition: "opacity 120ms ease-out",
    };
    return (
        <Panel
            slot={Slot.BottomRight}
            style={{
                margin: `0 ${formatHudLength(16)} ${formatHudLength(16)} 0`,
            }}
        >
            <Row
                role="toolbar"
                aria-label="Hotbar"
                gap={Gap.None}
                align={Align.End}
                className="pointer-events-none"
                style={{ gap: formatHudLength(columnGap) }}
            >
                <Stack
                    gap={Gap.None}
                    align={Align.Stretch}
                    style={{
                        gap: formatHudLength(gap),
                        width: formatHudLength(quickColumnWidth),
                    }}
                >
                    <QuickCard character={character} height={cardHeight} />
                    <Row
                        gap={Gap.None}
                        style={{ gap: formatHudLength(4), ...dim }}
                    >
                        {toolPositions.map((position) => (
                            <ToolTile key={position} position={position} />
                        ))}
                    </Row>
                </Stack>
                <Stack
                    gap={Gap.None}
                    align={Align.Stretch}
                    style={{
                        gap: formatHudLength(gap),
                        width: formatHudLength(weaponWidth),
                        ...dim,
                    }}
                >
                    {weaponPositions.map((position) => (
                        <WeaponCard
                            key={position}
                            character={character}
                            position={position}
                            isTall={position === 0}
                        />
                    ))}
                </Stack>
            </Row>
        </Panel>
    );
}

interface BarCellProps {
    position: number;
    name: string;
    isEmpty: boolean;
    /** The side the amber rule stands on, null while not in hand. */
    heldSide: "left" | "bottom" | null;
    /** The class that lights it as the first build's next press. */
    guided?: string;
    style: CSSProperties;
    children?: ReactNode;
}

/** A cell of the bar: its plate, its key, and the amber rule on the one in
 *  hand. A press takes it in hand, as its key does. */
function BarCell({
    position,
    name,
    isEmpty,
    heldSide,
    guided = "",
    style,
    children,
}: BarCellProps) {
    const world = useWorld();
    const key = readSlotKey(position);
    return (
        <Button
            variant={ButtonVariant.Plain}
            label={heldSide ? `${name}, in hand` : name}
            keyShortcuts={key}
            onPress={() => selectSlot(world, position)}
            className={`hud-plate hud-shadow ll-cell ${
                heldSide ? `ll-held-${heldSide}` : ""
            } ${guided} ${
                //  An empty slot keeps its place at half the plate.
                isEmpty
                    ? "bg-[color-mix(in_srgb,var(--hud-plate)_50%,transparent)]"
                    : ""
            }`}
            classNames={{ icon: "absolute inset-0 block" }}
            style={style}
        >
            <Text
                className="absolute hud-number"
                style={{
                    ...hudType(13, "var(--hud-ink-muted)"),
                    top: formatHudLength(5),
                    left: formatHudLength(8),
                }}
            >
                {key}
            </Text>
            {children}
        </Button>
    );
}

function ToolTile({ position }: { position: number }) {
    const stack = useInventory((state) => state.hotbarSlots[position] ?? null);
    const isSelected = useInventory(
        (state) => state.selectedHotbarSlot === position,
    );
    const guided = useGuidedClass(GuideStep.Hammer);
    return (
        <BarCell
            position={position}
            name={readItemName(stack?.item)}
            isEmpty={!stack}
            heldSide={isSelected ? "bottom" : null}
            guided={stack?.item === hammerItem ? guided : ""}
            style={{
                width: formatHudLength(tileSize),
                height: formatHudLength(tileSize),
            }}
        >
            {stack && (
                <Row
                    role="presentation"
                    gap={Gap.None}
                    justify={Justify.Center}
                    className="absolute"
                    style={{
                        inset: formatHudLength(13),
                        opacity: isSelected ? 1 : 0.85,
                    }}
                >
                    <ItemIcon item={stack.item} />
                </Row>
            )}
        </BarCell>
    );
}

const readItemName = (item: string | undefined) =>
    item === undefined ? "Empty slot" : (findItem(item)?.displayName ?? item);

/** What the bar's card reads of the page's guns: the gun drawn, its
 *  rounds loaded where the page holds them, its reserve, whether it
 *  reloads, and the kind loaded. */
export interface DrawnAmmoState {
    drawn: WeaponId | null;
    loaded: number | undefined;
    reserve: number;
    isReloading: boolean;
    kind: RoundKind;
}

/** The drawn gun's rounds for the bar's card: null with no gun drawn, and
 *  null too until the page holds the gun's real rounds, so a gun never
 *  reads 0 before the room's count reaches the page. The kind loaded is
 *  named only where `isKindNamed`. */
export function composeDrawnAmmo(
    { drawn, loaded, reserve, isReloading, kind }: DrawnAmmoState,
    isKindNamed: boolean,
): EquipmentAmmo | null {
    if (drawn === null || loaded === undefined) return null;
    return {
        loaded,
        magazine: weaponData[drawn].rounds.magazine,
        reserve,
        isReloading,
        ...(isKindNamed && { ammoType: roundTiers[kind].displayName }),
    };
}

/** Whether `character` carries a kind of `gun`'s round beside plain, in
 *  the bag or loaded: until then the one kind needs no name on the card. */
export function hasSecondKind(character: Entity, gun: WeaponId) {
    const loadedKind = readLoadedKind(character, gun);
    return roundKinds.some(
        (kind) =>
            kind !== RoundKind.Plain &&
            (countRounds(character, gun, kind) > 0 ||
                (kind === loadedKind && readLoaded(character, gun) > 0)),
    );
}

/** The weapon `item` names, or null. */
const readWeapon = (item: string | undefined) =>
    weaponIds.find((id) => id === item) ?? null;

/** The rounds of the weapon at `item`, as the page draws the gun in hand's
 *  and as the bag holds the other's. */
function useWeaponAmmo(
    character: Entity,
    item: string | undefined,
): EquipmentAmmo | null {
    const page = useGunPage();
    const gun = readWeapon(item);
    const put = useWorldRead(() => {
        if (gun === null) return null;
        const kind = readLoadedKind(character, gun);
        return {
            loaded: readLoaded(character, gun),
            reserve: countRounds(character, gun, kind),
            kind,
            isKindNamed: hasSecondKind(character, gun),
        };
    });
    if (gun === null || put === null) return null;
    if (page.drawn === gun)
        return composeDrawnAmmo(
            { ...page, loaded: page.loaded[gun], reserve: page.inBag },
            put.isKindNamed,
        );
    return {
        loaded: put.loaded,
        magazine: weaponData[gun].rounds.magazine,
        reserve: put.reserve,
        ...(put.isKindNamed && { ammoType: roundTiers[put.kind].displayName }),
    };
}

/** A weapon's card, in its own place: the first over the second, a little
 *  taller. */
function WeaponCard({
    character,
    position,
    isTall,
}: {
    character: Entity;
    position: number;
    isTall: boolean;
}) {
    const stack = useInventory((state) => state.hotbarSlots[position] ?? null);
    const isSelected = useInventory(
        (state) => state.selectedHotbarSlot === position,
    );
    const ammo = useWeaponAmmo(character, stack?.item);
    //  The guns' finish, which keys the picture so it draws again.
    const gunFinish = useGunPictures((state) => state.finish);
    return (
        <BarCell
            position={position}
            name={readItemName(stack?.item)}
            isEmpty={!stack}
            heldSide={isSelected ? "left" : null}
            style={{
                width: "100%",
                height: formatHudLength(isTall ? cardHeight : tileSize),
            }}
        >
            <Text
                className="absolute truncate hud-label"
                style={{
                    ...hudType(
                        14,
                        isSelected ? "var(--hud-ink)" : "var(--hud-ink-muted)",
                    ),
                    top: formatHudLength(5),
                    right: formatHudLength(10),
                    left: formatHudLength(28),
                    textAlign: "right",
                }}
            >
                {readItemName(stack?.item)}
            </Text>
            {stack && (
                <Row
                    role="presentation"
                    gap={Gap.None}
                    justify={Justify.Center}
                    className="absolute"
                    style={{
                        right: formatHudLength(10),
                        bottom: formatHudLength(4),
                        width: formatHudLength(isTall ? 120 : 76),
                        height: formatHudLength(isTall ? 58 : 32),
                        opacity: isSelected ? 1 : 0.6,
                    }}
                >
                    <ItemIcon key={gunFinish} item={stack.item} />
                </Row>
            )}
            {ammo && <Rounds ammo={ammo} isTall={isTall} />}
        </BarCell>
    );
}

/** Magazines this size or smaller show a pip a round, as Hunt: Showdown
 *  shows a revolver's chambers; a larger one shows its count alone. */
const maximumPips = 8;

/** A weapon's rounds: the loaded count large, the reserve and the kind
 *  beside it, and on the tall card a pip a round under them. An empty
 *  gun's count turns red. */
function Rounds({ ammo, isTall }: { ammo: EquipmentAmmo; isTall: boolean }) {
    return (
        <Stack
            gap={Gap.None}
            align={Align.Start}
            className="absolute"
            style={{
                left: formatHudLength(28),
                bottom: formatHudLength(isTall ? 8 : 6),
                gap: formatHudLength(4),
            }}
        >
            <Row
                gap={Gap.None}
                align={Align.Baseline}
                style={{ gap: formatHudLength(6) }}
            >
                <Text
                    tabular
                    className="hud-number"
                    style={{
                        ...hudType(
                            isTall ? 36 : 24,
                            ammo.loaded === 0
                                ? "var(--hud-danger)"
                                : "var(--hud-ink)",
                        ),
                        lineHeight: 1,
                    }}
                >
                    {ammo.loaded}
                </Text>
                <Text
                    tabular
                    className="hud-number"
                    style={hudType(16, "var(--hud-ink-muted)")}
                >
                    {`/ ${ammo.reserve === Infinity ? "∞" : ammo.reserve}`}
                </Text>
                {ammo.isReloading ? (
                    <Text
                        className="hud-label"
                        style={hudType(12, "var(--hud-accent)")}
                    >
                        Reloading
                    </Text>
                ) : (
                    ammo.ammoType !== undefined && (
                        <Text
                            className="hud-label"
                            style={hudType(12, "var(--hud-ink-muted)")}
                        >
                            {ammo.ammoType}
                        </Text>
                    )
                )}
            </Row>
            {isTall && ammo.magazine >= 2 && ammo.magazine <= maximumPips && (
                <Row
                    role="presentation"
                    gap={Gap.None}
                    style={{ gap: formatHudLength(3) }}
                >
                    {Array.from({ length: ammo.magazine }, (_, index) => (
                        <Row
                            key={index}
                            role="presentation"
                            className={`ll-round empty:flex ${
                                index < ammo.loaded ? "" : "ll-spent"
                            }`}
                        >
                            {null}
                        </Row>
                    ))}
                </Row>
            )}
        </Stack>
    );
}
