import {
    Button,
    ButtonVariant,
    CommandStatus,
    Text,
    useFreeCursor,
} from "@spawnite/engine";
import { useEffect, useState } from "react";
import { isLiveryChoiceOn } from "../../car/liveryChoice";
import {
    liveryKeys,
    paintColors,
    paintKeys,
    readLivery,
    type LiveryKey,
    type PaintKey,
} from "../../car/carLook";
import { bodySlot, pointEffectSlot } from "../../products";
import {
    useStudioChanging,
    useStudioPending,
} from "../carPreview/studioOpening";
import { BodyFile, usePreviewFile } from "../carPreview/bodyFiles";
import { clearTurn, useShowroom } from "../carPreview/showroomState";
import { StudioNote } from "../carPreview/StudioNote";
import { useStudioFocus } from "../carShop/useStudioFocus";
import { Showroom } from "../carPreview/Showroom";
import { PreviewPlay, type ShowroomPlay } from "../carPreview/showroomPlay";
import { isCarBodyKey, readDoorSetup } from "../carPreview/showroomLook";
import { ScreenGlyph, ScreenHints, ScreenPress } from "../carShop/glyphs";
import {
    focusCard,
    readCardClass,
    useCardFocus,
} from "../carShop/useCardFocus";
import { useScreenBack } from "../carShop/useScreenBack";
import { LossNotices } from "../carShop/LossNotices";
import { useLossNotices } from "../carShop/useLossNotices";
import { useCarShopSource, type ShopSlot } from "../carShop/source";
import {
    readOfferFacts,
    readStockTaskKey,
    useOfferTasks,
} from "../carShop/useOfferTasks";
import { garageWords, notInDeck, previewWords } from "../carShop/words";
import { NumberPanel } from "./GarageNumber";
import {
    GarageActionKind,
    GarageTab,
    readLiveryRows,
    readNumberChoice,
    readPaintRows,
    readPreviewOf,
    readProductRow,
    readStockRow,
    stockRowId,
    type GarageRow,
} from "./garageRows";
import {
    HeadingRole,
    MenuFoot,
    MenuHeading,
    MenuLine,
    MenuRow,
    Plate,
    PlateKind,
} from "../kit/menu";
import { GarageAction } from "./GarageAction";
import "../carShop/carShop.css";
import "./garage.css";

//  Focus previews a choice in the studio. Enter or A equips it.
//  Leaving the page restores the saved look.

interface GaragePageProps {
    onBack: () => void;
}

/** The tabs in order. */
const tabs: readonly { tab: GarageTab; label: string }[] = [
    { tab: GarageTab.Body, label: garageWords.body },
    { tab: GarageTab.Paint, label: garageWords.paint },
    { tab: GarageTab.Number, label: notInDeck.numberTab },
    { tab: GarageTab.Livery, label: notInDeck.liveryTab },
    { tab: GarageTab.PointEffect, label: garageWords.pointEffect },
];

/** The slot a product tab fills. */
const tabSlots: Readonly<
    Record<GarageTab.Body | GarageTab.PointEffect, ShopSlot>
> = {
    [GarageTab.Body]: bodySlot,
    [GarageTab.PointEffect]: pointEffectSlot,
};

export function GaragePage({ onBack }: GaragePageProps) {
    useFreeCursor();
    const pending = useStudioPending();
    const source = useCarShopSource();
    const offerTasks = useOfferTasks(source);
    const owned = source.offers.filter(
        ({ key }) => source.ownership(key) !== null,
    );
    const shownTabs = tabs.filter(({ tab }) => {
        if (tab === GarageTab.Livery) return isLiveryChoiceOn;
        if (tab === GarageTab.Body || tab === GarageTab.PointEffect)
            return owned.some(({ slot }) => slot === tabSlots[tab]);
        return true;
    });
    const [tab, setTab] = useState(GarageTab.Paint);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [paintPending, setPaintPending] = useState<PaintKey | null>(null);
    const [paintFailed, setPaintFailed] = useState<PaintKey | null>(null);
    const [liveryPending, setLiveryPending] = useState<LiveryKey | null>(null);
    const [liveryFailed, setLiveryFailed] = useState<LiveryKey | null>(null);
    //  The number the slider stands on, null for the saved one.
    const [numberDraft, setNumberDraft] = useState<number | null>(null);
    const [numberPending, setNumberPending] = useState<number | null>(null);
    const [numberFailed, setNumberFailed] = useState<number | null>(null);

    const wornBody = source.equipped(bodySlot) ?? stockRowId;
    const wornEffect = source.equipped(pointEffectSlot) ?? stockRowId;
    const readRows = (shown: GarageTab): GarageRow[] => {
        if (shown === GarageTab.Number) return [];
        if (shown === GarageTab.Livery)
            return readLiveryRows({
                livery: source.livery,
                isMatchFound: source.isMatchFound,
                pending: liveryPending,
                failed: liveryFailed,
            });
        if (shown === GarageTab.Paint)
            return readPaintRows({
                paint: source.paint,
                isMatchFound: source.isMatchFound,
                pending: paintPending,
                failed: paintFailed,
            });
        const slot = tabSlots[shown];
        return [
            readStockRow({
                tab: shown,
                isEquipped: source.equipped(slot) === null,
                isMatchFound: source.isMatchFound,
                task: offerTasks.tasks[readStockTaskKey(slot)] ?? null,
            }),
            ...owned
                .filter((offer) => offer.slot === slot)
                .map((offer) =>
                    readProductRow({
                        ...readOfferFacts(source, offer, offerTasks.tasks),
                        isMatchFound: source.isMatchFound,
                    }),
                ),
        ];
    };
    const rows = readRows(tab);
    const wornId =
        tab === GarageTab.Body
            ? wornBody
            : tab === GarageTab.Paint
              ? source.paint
              : tab === GarageTab.Livery
                ? readLivery(source.livery)
                : wornEffect;
    const selected =
        rows.find((row) => row.id === (selectedId ?? wornId)) ??
        rows[0] ??
        null;

    const {
        enterCard,
        holdFocusFor,
        isActingPress,
        needsActionHint,
        isFocusOnControl,
    } = useCardFocus(
        "ss-garage",
        selected?.id ?? null,
        (id) => {
            if (rows.some((row) => row.id === id)) setSelectedId(id);
        },
        { actsOnSlider: true },
    );
    const pressRow = (row: GarageRow) => {
        if (isActingPress(row.id)) act(row);
        else focusCard("ss-garage", row.id);
    };
    const act = (row: GarageRow) => {
        if (!row.action.isEnabled || isBodyAway) return;
        switch (row.action.kind) {
            case GarageActionKind.Equip: {
                if (tab !== GarageTab.Body && tab !== GarageTab.PointEffect)
                    break;
                if (row.id === stockRowId)
                    holdFocusFor(row.id, offerTasks.unequip(tabSlots[tab]));
                else {
                    const offer = owned.find((each) => each.key === row.id);
                    if (offer)
                        holdFocusFor(row.id, offerTasks.equip(offer.key));
                }
                break;
            }
            case GarageActionKind.EquipPaint: {
                const key = paintKeyOf(row.id);
                if (!key) break;
                const saved = settleLookChange({
                    key,
                    send: source.setPaint,
                    setPending: setPaintPending,
                    setFailed: setPaintFailed,
                });
                holdFocusFor(row.id, saved);
                break;
            }
            case GarageActionKind.EquipLivery: {
                const key = liveryKeys.find((livery) => livery === row.id);
                if (!key) break;
                const saved = settleLookChange({
                    key,
                    send: source.setLivery,
                    setPending: setLiveryPending,
                    setFailed: setLiveryFailed,
                });
                holdFocusFor(row.id, saved);
                break;
            }
            //  The number tab's Equip is its detail's own button.
            case GarageActionKind.EquipNumber:
            case GarageActionKind.Equipped:
            case GarageActionKind.None:
                break;
        }
    };

    //  The first focus lands on the worn choice.
    const focusStudio = useStudioFocus(pending);
    useEffect(
        () => focusStudio(() => enterCard(selected?.id ?? null)),
        [enterCard, selected?.id, focusStudio],
    );

    useScreenBack(onBack);

    const notices = useLossNotices(source);

    // If the last skin or effect goes away, keep a visible tab selected.
    const isTabShown = shownTabs.some((item) => item.tab === tab);
    useEffect(() => {
        if (!isTabShown) {
            setTab(GarageTab.Paint);
            setSelectedId(null);
        }
    }, [isTabShown]);

    const chooseTab = (next: GarageTab) => {
        if (next === tab) return;
        setTab(next);
        // The paint and the number are on the door, so it faces the player.
        if (next === GarageTab.Paint || next === GarageTab.Number) clearTurn();
        setSelectedId(null);
        setNumberDraft(null);
        setNumberFailed(null);
    };

    const preview = readPreviewOf({
        tab,
        focusedId: selected?.id ?? null,
        worn: {
            bodyKey: isCarBodyKey(wornBody) ? wornBody : stockRowId,
            paint: source.paint,
        },
    });
    const isFileHere = usePreviewFile(preview.bodyKey) === BodyFile.Ready;
    const isChanging = useStudioChanging();
    const hasCar = useShowroom((state) => state.hasCar);
    const isStageLate = !isFileHere || !hasCar || isChanging;
    // The lobby draws the stock car for a skin whose file is missing, so one is
    // equipped only once its file is here to show.
    const isBodyAway = tab === GarageTab.Body && !isFileHere;
    const previewName =
        preview.bodyKey === stockRowId
            ? garageWords.stockCar
            : source.product(preview.bodyKey).name;
    const play: ShowroomPlay =
        tab === GarageTab.PointEffect
            ? {
                  kind: PreviewPlay.Effect,
                  effectKey:
                      selected && selected.id !== stockRowId
                          ? (owned.find((offer) => offer.key === selected.id)
                                ?.key ?? null)
                          : null,
              }
            : { kind: PreviewPlay.Boost };
    const draft = numberDraft ?? source.number;
    const numberChoice = readNumberChoice({
        saved: source.number,
        draft,
        isMatchFound: source.isMatchFound,
        pending: numberPending,
        failed: numberFailed,
    });
    const equipNumber = () => {
        if (!numberChoice.action.isEnabled) return;
        // Equip closes as the save starts. Keep the next arrow on the number.
        document
            .querySelector<HTMLInputElement>(".ss-garage .ss-number-slider")
            ?.focus({ preventScroll: true });
        const sent = draft;
        void settleLookChange({
            key: sent,
            send: source.setNumber,
            setPending: setNumberPending,
            setFailed: setNumberFailed,
            //  A number the player moved to while this one saved stays.
            onAccepted: () =>
                setNumberDraft((current) =>
                    current === sent ? null : current,
                ),
        });
    };
    const choice =
        tab === GarageTab.Number
            ? { ...numberChoice, onEquip: equipNumber }
            : selected
              ? {
                    ...selected,
                    action: {
                        ...selected.action,
                        isEnabled: selected.action.isEnabled && !isBodyAway,
                    },
                    onEquip: () => act(selected),
                }
              : null;
    const editsMarks = tab === GarageTab.Paint || tab === GarageTab.Number;
    const selectLabel = isFocusOnControl
        ? notInDeck.select
        : needsActionHint && choice?.action.isEnabled
          ? choice.action.label
          : null;
    const hints = [
        ...(selectLabel === null
            ? []
            : [{ presses: [ScreenPress.Select], label: selectLabel }]),
        ...(play.kind === PreviewPlay.Effect
            ? [
                  {
                      presses: [ScreenPress.Preview],
                      label: previewWords.playEffect,
                  },
              ]
            : []),
    ];

    return (
        <Text
            as="div"
            className="ss-garage ss-k"
            aria-hidden={pending || undefined}
        >
            <Text as="div" className="ss-carshop-column">
                <Text as="div" className="ss-garage-heading">
                    <MenuHeading role={HeadingRole.Page}>
                        {garageWords.title}
                    </MenuHeading>
                    <ScreenGlyph press={ScreenPress.Tabs} />
                </Text>
                <Plate className="ss-garage-tabs">
                    {shownTabs.map((item) => (
                        <Button
                            key={item.tab}
                            variant={ButtonVariant.Plain}
                            className={`ss-k-hit ss-k-tab${item.tab === tab ? " is-current" : ""}`}
                            onPress={() => chooseTab(item.tab)}
                            label={item.label}
                            pressed={item.tab === tab}
                        >
                            <Text className="ss-k-face">{item.label}</Text>
                        </Button>
                    ))}
                </Plate>
                <Text
                    as="div"
                    className={
                        tab === GarageTab.Paint
                            ? "ss-k-click-focus ss-garage-cards is-swatches"
                            : "ss-k-click-focus ss-garage-cards"
                    }
                >
                    {tab === GarageTab.Number ? (
                        <Plate
                            className="ss-garage-note"
                            kind={PlateKind.Inform}
                        >
                            <MenuLine>{notInDeck.numberLine}</MenuLine>
                        </Plate>
                    ) : null}
                    {tab === GarageTab.Number ? (
                        <NumberPanel
                            saved={source.number}
                            draft={draft}
                            onEquip={equipNumber}
                            onDraft={(number) => {
                                setNumberDraft(number);
                                setNumberFailed(null);
                            }}
                        />
                    ) : null}
                    {rows.map((row) => {
                        const chosen = row.id === selected?.id;
                        const className =
                            readCardClass(row.id, chosen) +
                            (chosen && row.id !== wornId ? " is-preview" : "");
                        const paint =
                            tab === GarageTab.Paint ? paintKeyOf(row.id) : null;
                        if (paint === null && tab !== GarageTab.Body)
                            return (
                                <MenuRow
                                    key={row.id}
                                    className={className}
                                    title={row.name}
                                    tag={row.status || undefined}
                                    line={
                                        row.attribution ??
                                        row.detail ??
                                        undefined
                                    }
                                    isCurrent={row.id === wornId}
                                    onPress={() => pressRow(row)}
                                />
                            );
                        return (
                            <Button
                                key={row.id}
                                variant={ButtonVariant.Plain}
                                className={`ss-k-hit ${className}`}
                                onPress={() => pressRow(row)}
                                label={
                                    row.attribution
                                        ? `${row.name}, ${row.attribution}`
                                        : row.name
                                }
                                pressed={row.id === wornId}
                            >
                                <Text className="ss-k-face ss-swatch-face">
                                    {paint ? (
                                        <Text
                                            className="ss-swatch"
                                            style={{
                                                background: paintColors[paint],
                                            }}
                                        >
                                            {null}
                                        </Text>
                                    ) : (
                                        <Text
                                            className="ss-body-mark"
                                            aria-hidden="true"
                                        >
                                            {null}
                                        </Text>
                                    )}
                                    <Text className="ss-swatch-words">
                                        <Text className="ss-k-label">
                                            {row.name}
                                        </Text>
                                        {row.attribution ? (
                                            <Text className="ss-k-line">
                                                {row.attribution}
                                            </Text>
                                        ) : null}
                                    </Text>
                                    {row.id === wornId ? (
                                        <Text
                                            className="ss-saved-paint"
                                            aria-hidden="true"
                                        >
                                            ✓
                                        </Text>
                                    ) : null}
                                </Text>
                            </Button>
                        );
                    })}
                </Text>
                {tab === GarageTab.PointEffect || tab === GarageTab.Livery ? (
                    <Plate kind={PlateKind.Inform} className="ss-garage-note">
                        <MenuLine>
                            {tab === GarageTab.PointEffect
                                ? garageWords.effectLine
                                : notInDeck.liveryLine}
                        </MenuLine>
                    </Plate>
                ) : null}
                {choice ? (
                    <GarageAction
                        action={choice.action}
                        line={choice.line}
                        onEquip={choice.onEquip}
                    />
                ) : null}
                <LossNotices notices={notices} />
            </Text>
            <Showroom
                bodyKey={preview.bodyKey}
                setup={editsMarks ? readDoorSetup(preview.bodyKey) : undefined}
                paint={preview.paint}
                number={tab === GarageTab.Number ? draft : source.number}
                play={play}
                preview={null}
            />
            {isStageLate && !pending && (
                <StudioNote
                    bodyKey={preview.bodyKey}
                    name={previewName}
                    // Retry goes as the file loads. The car's own card stays.
                    onRetry={() => {
                        if (selected) focusCard("ss-garage", selected.id);
                    }}
                />
            )}
            <MenuFoot
                className="ss-garage-foot"
                backLabel={previewWords.back}
                onBack={onBack}
            >
                <ScreenHints hints={hints} />
            </MenuFoot>
        </Text>
    );
}

/** What `settleLookChange` sends and where it writes its state. */
interface LookChangeOptions<Key> {
    key: Key;
    send: (key: Key) => Promise<CommandStatus>;
    setPending: (key: Key | null) => void;
    setFailed: (key: Key | null) => void;
    onAccepted?: () => void;
}

/** Sends a free look change and settles its state: a refusal or a send
 *  that failed marks it failed, and a lost answer claims neither, since
 *  the replicated look shows whether it landed. */
function settleLookChange<Key>({
    key,
    send,
    setPending,
    setFailed,
    onAccepted,
}: LookChangeOptions<Key>): Promise<void> {
    setPending(key);
    setFailed(null);
    return send(key).then(
        (status) => {
            setPending(null);
            if (status === CommandStatus.Accepted) onAccepted?.();
            else if (status === CommandStatus.Refused) setFailed(key);
        },
        () => {
            setPending(null);
            setFailed(key);
        },
    );
}

/** The paint a row's id names, or null. */
function paintKeyOf(id: string): PaintKey | null {
    return paintKeys.find((paint) => paint === id) ?? null;
}
