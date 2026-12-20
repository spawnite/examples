import {
    Align,
    Button,
    ButtonVariant,
    DropTarget,
    Gap,
    Justify,
    Row,
    sendCommand,
    Stack,
    takeCancel,
    Text,
    useCharacter,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import type { Entity } from "@spawnite/engine/core";
import {
    findItem,
    isBagSlotDrag,
    type BagSlotDrag,
    type HotbarSlotAsideContext,
} from "@spawnite/engine/inventory";
import { useEffect, useRef, useState } from "react";
import { HotbarGroup } from "../inventory/hotbar";
import { hudType } from "../hud/type";
import { paneText } from "../hud/paneLook";
import { ItemPicture } from "../items/ItemPicture";
import {
    findTierRound,
    isGunId,
    readFamily,
    readRoundItem,
    RoundKind,
    roundKinds,
    roundTiers,
    type WeaponId,
} from "./arms";
import { arms } from "./arms.plugin";
import {
    readAmmoSlot,
    readRoundGainLine,
    type AmmoSlotView,
} from "./slotRounds";
import {
    countRounds,
    readLoaded,
    readLoadedKind,
    readSelectedKind,
} from "./rules";

//  The ammo slot beside each gun in the inventory window: the kind of
//  round the gun fires now, at a glance. A round stack dragged onto it, or
//  a kind picked from the list a click opens, becomes the gun's kind: the
//  room keeps the choice, and the hand reloads to it. Sizes in HUD units,
//  provisional for the play check.

/** The picture a kind of round draws: its bag item's, or the retired
 *  counted round's for plain, which has none. */
const readRoundPicture = (gun: WeaponId, kind: RoundKind) =>
    readRoundItem(gun, kind) ?? "revolver-round";

/** The kind of `gun`'s round `item` is, or null for any other item, a
 *  round of another family's included. */
function readRoundKindOf(gun: WeaponId, item: string) {
    const round = findTierRound(item);
    return round && round.family === readFamily(gun) ? round.kind : null;
}

/** A kind's name on the slot, short enough for a cell. */
const readShortName = (kind: RoundKind) =>
    kind === RoundKind.HeartCharcoal ? "Heart" : roundTiers[kind].displayName;

const readCount = (count: number) => (count === Infinity ? "∞" : String(count));

/** What the slot reads of `gun` on `character`: what it shows, and each
 *  kind the list offers with its count, plain and every kind the bag or
 *  the gun holds. */
function readGunRounds(character: Entity, gun: WeaponId) {
    const loaded = readLoaded(character, gun);
    const loadedKind = readLoadedKind(character, gun);
    const inBag = (kind: RoundKind) => countRounds(character, gun, kind);
    const view = readAmmoSlot({
        loaded,
        loadedKind,
        chosen: readSelectedKind(character, gun),
        inBag,
    });
    const offered = roundKinds
        .filter(
            (kind) =>
                kind === RoundKind.Plain ||
                inBag(kind) > 0 ||
                (loaded > 0 && loadedKind === kind),
        )
        .map((kind) => ({ kind, count: inBag(kind) }));
    return { view, offered, chosen: readSelectedKind(character, gun) };
}

/** The slot's words for a screen reader, such as "Revolver rounds:
 *  Charcoal, 12 in the bag. Next reload: Heart-charcoal". */
export function readAmmoSlotLabel(gun: WeaponId, view: AmmoSlotView) {
    const gunName = findItem(gun)?.displayName ?? gun;
    const count =
        view.count === Infinity ? "endless" : `${view.count} in the bag`;
    const parts = [
        `${gunName} rounds: ${roundTiers[view.kind].displayName}, ${count}`,
    ];
    if (view.next !== null)
        parts.push(`Next reload: ${roundTiers[view.next].displayName}`);
    if (view.outOf !== null)
        parts.push(`No ${roundTiers[view.outOf].displayName} left`);
    return parts.join(". ");
}

/** The window's aside for a weapon slot: the gun's ammo slot, an empty
 *  plate for an empty weapon slot, so the column keeps its size, and
 *  nothing beside any other slot. */
export function renderAmmoSlot({ group, stack }: HotbarSlotAsideContext) {
    if (group !== HotbarGroup.Weapons) return null;
    return stack && isGunId(stack.item) ? (
        <AmmoSlot gun={stack.item} />
    ) : (
        <Stack className={`${plate} opacity-40`}>{null}</Stack>
    );
}

const plate =
    "absolute inset-0 rounded-[2px] border border-(--hud-edge) bg-[color-mix(in_srgb,var(--hud-plate),black_20%)]";

const u = (units: number) => `calc(var(--hud-unit) * ${units})`;

/** `gun`'s ammo slot. */
function AmmoSlot({ gun }: { gun: WeaponId }) {
    const world = useWorld();
    const character = useCharacter();
    const [isOpen, setOpen] = useState(false);
    const slotRef = useRef<HTMLButtonElement>(null);
    const rounds = useWorldRead(() =>
        character ? readGunRounds(character, gun) : null,
    );
    if (!character || !rounds) return null;
    const { view, offered, chosen } = rounds;
    //  The hand reloads only to a kind the room accepted.
    //  The room counts an accepted choice, and the trigger reloads the gun
    //  on that count, so a refused choice reloads nothing.
    const choose = (kind: RoundKind) => {
        setOpen(false);
        void sendCommand(
            world,
            arms.commands.chooseRounds,
            { gun, kind },
            { entity: character },
        );
    };
    const takesRound = (data: unknown): data is BagSlotDrag =>
        isBagSlotDrag(data) && readRoundKindOf(gun, data.stack.item) !== null;
    return (
        <DropTarget
            accepts={takesRound}
            onDrop={({ stack }) => {
                const kind = readRoundKindOf(gun, stack.item);
                if (kind !== null) choose(kind);
            }}
            className="absolute inset-0 rounded-[2px] data-[over]:outline-2 data-[over]:outline-offset-1 data-[over]:outline-(--hud-accent)"
        >
            <Button
                ref={slotRef}
                variant={ButtonVariant.Plain}
                label={readAmmoSlotLabel(gun, view)}
                onPress={() => setOpen((open) => !open)}
                className={`${plate} cursor-pointer p-0 outline-none focus-visible:outline-2 focus-visible:outline-(--hud-ink) pointer-fine:hover:border-[color-mix(in_srgb,var(--hud-ink)_55%,transparent)]`}
            >
                <Stack
                    gap={Gap.None}
                    justify={Justify.Center}
                    className="absolute inset-[18%_18%_26%]"
                >
                    <ItemPicture
                        item={readRoundPicture(gun, view.kind)}
                        flat="bullet"
                        glyphClassName="size-[70%] text-(--hud-ink)"
                        pictureClassName="size-full object-contain"
                    />
                </Stack>
                <Text
                    tabular
                    className={`${paneText} hud-number absolute`}
                    style={{
                        ...hudType(12, "var(--hud-ink)"),
                        top: u(4),
                        right: u(6),
                    }}
                >
                    {readCount(view.count)}
                </Text>
                <Text
                    className={`${paneText} hud-label absolute truncate`}
                    style={{
                        ...hudType(
                            10,
                            view.kind === RoundKind.Plain
                                ? "var(--hud-ink-muted)"
                                : "var(--hud-accent)",
                        ),
                        left: u(6),
                        right: u(6),
                        bottom: u(4),
                        textAlign: "center",
                    }}
                >
                    {readShortName(view.kind)}
                </Text>
                {(view.next !== null || view.outOf !== null) && (
                    <Stack
                        className={`absolute rounded-full ${
                            view.outOf !== null
                                ? "bg-(--hud-danger)"
                                : "bg-(--hud-accent)"
                        }`}
                        style={{
                            top: u(6),
                            left: u(6),
                            width: u(8),
                            height: u(8),
                        }}
                    >
                        {null}
                    </Stack>
                )}
            </Button>
            {isOpen && (
                <RoundList
                    gun={gun}
                    offered={offered}
                    chosen={chosen}
                    view={view}
                    onChoose={(kind) => {
                        choose(kind);
                        slotRef.current?.focus();
                    }}
                    onClose={(isKeyed) => {
                        setOpen(false);
                        if (isKeyed) slotRef.current?.focus();
                    }}
                />
            )}
        </DropTarget>
    );
}

/** The kinds a click on the slot offers, each with its count and what it
 *  deals beyond plain, the kind the next reload loads pressed. A list of
 *  plain buttons, so Tab walks it, opened with that kind focused. It opens upward,
 *  over the bag, so the window's foot never clips it, and closes on a
 *  pick, a press anywhere else or the engine's `cancel`, which it holds
 *  before the window and which puts the focus back on the slot. */
function RoundList({
    gun,
    offered,
    chosen,
    view,
    onChoose,
    onClose,
}: {
    gun: WeaponId;
    offered: readonly { kind: RoundKind; count: number }[];
    chosen: RoundKind;
    view: AmmoSlotView;
    onChoose: (kind: RoundKind) => void;
    onClose: (isKeyed: boolean) => void;
}) {
    //  The kind the next reload loads: the chosen kind, or plain once it
    //  ran out, which the list always offers.
    const loadsNext = view.outOf === null ? chosen : RoundKind.Plain;
    const listRef = useRef<HTMLDivElement>(null);
    const chosenRef = useRef<HTMLButtonElement>(null);
    const closeRef = useRef(onClose);
    useEffect(() => {
        closeRef.current = onClose;
    });
    useEffect(() => {
        chosenRef.current?.focus();
        const closeOutside = (event: PointerEvent) => {
            if (!listRef.current?.parentElement?.contains(event.target as Node))
                closeRef.current(false);
        };
        window.addEventListener("pointerdown", closeOutside, true);
        const giveBack = takeCancel(() => closeRef.current(true), {
            root: listRef.current,
        });
        return () => {
            window.removeEventListener("pointerdown", closeOutside, true);
            giveBack();
        };
    }, []);
    return (
        <Stack
            ref={listRef}
            role="group"
            aria-label={`${findItem(gun)?.displayName ?? gun} rounds`}
            gap={Gap.None}
            align={Align.Stretch}
            className="pointer-events-auto absolute bottom-full left-0 z-20 gap-px rounded-[2px] border border-(--hud-edge) bg-[color-mix(in_srgb,var(--hud-plate)_25%,black_75%)] backdrop-blur-sm shadow-[0_8px_24px_rgb(0_0_0/0.5)]"
            style={{ marginBottom: u(6), width: u(260), padding: u(4) }}
        >
            {offered.map(({ kind, count }) => {
                const gain = readRoundGainLine(kind);
                const isChosen = kind === loadsNext;
                return (
                    <Button
                        key={kind}
                        ref={isChosen ? chosenRef : undefined}
                        variant={ButtonVariant.Plain}
                        //  Pressed on the chosen kind alone: an unpressed
                        //  Button dims, and every kind here can be picked.
                        pressed={isChosen ? true : undefined}
                        onPress={() => onChoose(kind)}
                        className={`justify-start rounded-[2px] text-left outline-none focus-visible:bg-[color-mix(in_srgb,var(--hud-plate),var(--hud-ink)_16%)] pointer-fine:hover:bg-[color-mix(in_srgb,var(--hud-plate),var(--hud-ink)_16%)] ${
                            isChosen
                                ? "shadow-[0_0_0_1px_var(--hud-accent)]"
                                : ""
                        }`}
                        style={{
                            gap: u(8),
                            paddingInline: u(8),
                            paddingBlock: u(6),
                        }}
                    >
                        <Stack
                            gap={Gap.None}
                            justify={Justify.Center}
                            className="flex-none"
                            style={{ width: u(32), height: u(32) }}
                        >
                            <ItemPicture
                                item={readRoundPicture(gun, kind)}
                                flat="bullet"
                                glyphClassName="size-[70%] text-(--hud-ink)"
                                pictureClassName="size-full object-contain"
                            />
                        </Stack>
                        <Stack
                            gap={Gap.None}
                            align={Align.Stretch}
                            className="min-w-0 flex-1"
                        >
                            <Row
                                gap={Gap.None}
                                justify={Justify.Between}
                                className="items-baseline"
                                style={{ gap: u(8) }}
                            >
                                <Text
                                    className={`${paneText} hud-label`}
                                    style={hudType(13, "var(--hud-ink)")}
                                >
                                    {roundTiers[kind].displayName}
                                </Text>
                                <Text
                                    tabular
                                    className={`${paneText} hud-number`}
                                    style={hudType(13, "var(--hud-ink-muted)")}
                                >
                                    {readCount(count)}
                                </Text>
                            </Row>
                            {gain && (
                                <Text
                                    className={paneText}
                                    style={hudType(11, "var(--hud-accent)")}
                                >
                                    {gain}
                                </Text>
                            )}
                        </Stack>
                    </Button>
                );
            })}
        </Stack>
    );
}
