import { Image, Text, useFreeCursor, type ProductKey } from "@spawnite/engine";
import { useLiveReducedMotion } from "@spawnite/ui";
import {
    use,
    useEffect,
    useEffectEvent,
    useLayoutEffect,
    useRef,
    useState,
} from "react";
import { bodySlot } from "../../products";
import {
    cancelStudioOpening,
    isStudioOpening,
    LeavingPageContext,
    openStudio,
    useStudioPending,
    useStudioChanging,
} from "../carPreview/studioOpening";
import { Showroom } from "../carPreview/Showroom";
import { isCarBodyKey } from "../carPreview/showroomLook";
import {
    BodyFile,
    retryBodyFile,
    usePreviewFile,
} from "../carPreview/bodyFiles";
import { useShowroom } from "../carPreview/showroomState";
import { StudioNote } from "../carPreview/StudioNote";
import { PreviewPlay, type ShowroomPlay } from "../carPreview/showroomPlay";
import {
    focusCard,
    readCardClass,
    useCardFocus,
} from "../carShop/useCardFocus";
import { useStudioFocus } from "../carShop/useStudioFocus";
import { useScreenBack } from "../carShop/useScreenBack";
import { LossNotices } from "../carShop/LossNotices";
import { useLossNotices } from "../carShop/useLossNotices";
import {
    ActionKind,
    isWaitingForOffer,
    readOfferView,
    StatusKind,
    type OfferFacts,
    type OfferView,
} from "../carShop/offers";
import { useCarShopSource, type ShopOffer } from "../carShop/source";
import { readOfferFacts, useOfferTasks } from "../carShop/useOfferTasks";
import { garageWords, notInDeck, previewWords } from "../carShop/words";
import {
    HeadingRole,
    MainButton,
    MainState,
    MenuHeading,
    MenuPress,
    Plate,
    QuietButton,
    Tile,
} from "../kit/menu";
import { isDialogInFront } from "../home/dialog";
import { CatalogRetry, readClosedLine, readClosedPlate } from "./catalogRetry";
import { inspectionSetups } from "./inspectionSetups";
import {
    posterPaths,
    PosterState,
    preloadPosters,
    usePosters,
} from "./posters";
import "../carShop/carShop.css";
import "./shop.css";

/** The rail opens the board. Proofs can enter an inspection directly. */
export interface ShopPageProps {
    initialKey?: ProductKey;
    onBack: () => void;
}

interface PosterProps {
    offerKey: ProductKey;
    label: string;
    isStill: boolean;
}

/** An offer's picture once it is whole. The tile keeps its plate and its
 *  words without one. */
function Poster({ offerKey, label, isStill }: PosterProps) {
    const isReady = usePosters(
        ({ states }) => states[offerKey] === PosterState.Ready,
    );
    const [isLate] = useState(!isReady);
    if (!isReady) return null;
    return (
        <Image
            src={posterPaths[offerKey]}
            label={label}
            className={isLate && !isStill ? "is-late" : undefined}
        />
    );
}

function readKind(offer: ShopOffer) {
    return offer.slot === bodySlot
        ? notInDeck.skinAndBoost
        : garageWords.pointEffect;
}

function readDetail(offer: ShopOffer, facts: OfferFacts): string {
    if (offer.slot !== bodySlot) return notInDeck.pointDetail;
    if (facts.isPlusOnly) return notInDeck.plusAccess;
    return facts.isForSale || facts.ownership !== null
        ? notInDeck.kept
        : notInDeck.withdrawnSkinDetail;
}

function readStatus({ status }: OfferView) {
    if (status.kind === StatusKind.Loading) return notInDeck.loading;
    return status.text;
}

/** The gallery and inspection share the answers for the entire visit.
 * A poster press can only inspect. Only the detail action can pay. */
export function ShopPage({ initialKey, onBack }: ShopPageProps) {
    useFreeCursor();
    const isLeaving = use(LeavingPageContext);
    //  A leaving page keeps its own screen while another page's opens.
    const isOpeningStudio = useStudioPending() && !isLeaving;
    useEffect(preloadPosters, []);
    const isStill = useLiveReducedMotion();
    const source = useCarShopSource();
    const offerTasks = useOfferTasks(source);
    const notices = useLossNotices(source);
    // Keep withdrawn items for owners and keep any receipt visible if the
    // last sale closes while the sheet is open.
    const isShelfClosed =
        source.offers.length === 0 ||
        (source.isReady &&
            !source.offers.some(({ key }) => {
                const product = source.product(key);
                return (
                    product.isForSale ||
                    product.subscribers !== undefined ||
                    source.ownership(key) !== null ||
                    offerTasks.tasks[key] !== undefined
                );
            }));
    const [hasRetried, setHasRetried] = useState(false);
    const catalogFacts = {
        catalogState: source.catalogState,
        isReady: source.isReady,
        isShelfClosed,
        isSoldOut:
            source.isReady &&
            !source.offers.some(({ key }) => {
                const product = source.product(key);
                return product.isForSale || product.subscribers !== undefined;
            }),
        hasOpenTask: source.offers.some(
            ({ key }) => offerTasks.tasks[key] !== undefined,
        ),
        hasRetried,
    };
    const { isShown: isUnavailable, retry } = readClosedPlate(catalogFacts);
    //  "Still not available" speaks of this visit's presses alone.
    if (hasRetried && !isUnavailable) setHasRetried(false);
    const retryCatalog = () => {
        setHasRetried(true);
        source.fetchCatalog();
    };
    const offers = isUnavailable ? [] : source.offers;
    const [choice, setChoice] = useState(initialKey);
    const selected = offers.find((offer) => offer.key === choice) ?? offers[0];
    const selectedKey = selected?.key ?? null;
    const [companion, setCompanion] = useState(1);
    const [isInspecting, setIsInspecting] = useState(initialKey !== undefined);
    //  The pressed skin opens once its file is here. The board stays meanwhile.
    const [awaitedKey, setAwaitedKey] = useState<ProductKey | null>(null);
    const isAwaited = awaitedKey !== null && awaitedKey === selectedKey;
    const wornKey = source.equipped(bodySlot);
    const worn = wornKey && isCarBodyKey(wornKey) ? wornKey : "stock";
    const previewBody =
        selected && isCarBodyKey(selected.key) ? selected.key : worn;
    const isFileHere = usePreviewFile(previewBody) === BodyFile.Ready;
    const hasCar = useShowroom((state) => state.hasCar);
    const isChanging = useStudioChanging();
    // The offer stands beside its own car, never an empty stage.
    const isStageEmpty =
        isInspecting &&
        !isLeaving &&
        selected?.slot === bodySlot &&
        (!isFileHere || !hasCar || isChanging);
    const pending = isOpeningStudio || isStageEmpty;
    //  The board stays until the canvas has drawn the pressed item.
    const isBoardShown = !isInspecting || isOpeningStudio;
    const scrollRef = useRef(0);
    const backRef = useRef<HTMLButtonElement>(null);
    const retryRef = useRef<HTMLButtonElement>(null);
    const { holdFocusFor } = useCardFocus(
        "ss-shop",
        selectedKey,
        (id, from) => {
            // The engine's spatial pad walk and Tab enter via a real button,
            // often the nearest print. Rejoin the choice unless it was a click.
            if (
                selectedKey &&
                selectedKey !== id &&
                from instanceof Element &&
                from.closest(".ss-rail, .ss-strip")
            ) {
                focusCard("ss-shop", selectedKey);
                return;
            }
            const index = offers.findIndex((offer) => offer.key === id);
            if (index < 0 || isStudioOpening()) return;
            if (index === 1 || index === 2) setCompanion(index);
            const { key } = offers[index];
            setAwaitedKey((awaited) => (awaited === key ? key : null));
            setChoice(key);
        },
    );
    const inspect = () => {
        setAwaitedKey(null);
        openStudio(
            () => setIsInspecting(true),
            () => setIsInspecting(false),
        );
    };
    const open = (key: ProductKey) => {
        if (isStudioOpening()) return;
        const board = backRef.current
            ?.closest(".ss-shop")
            ?.querySelector(".ss-posters");
        scrollRef.current = board?.scrollTop ?? 0;
        const index = offers.findIndex((offer) => offer.key === key);
        if (index === 1 || index === 2) setCompanion(index);
        setChoice(key);
        if (!isCarBodyKey(key)) return inspect();
        retryBodyFile(key);
        setAwaitedKey(key);
    };
    const openAwaited = useEffectEvent(inspect);
    useEffect(() => {
        if (isAwaited && isFileHere && !isLeaving) openAwaited();
    }, [isAwaited, isFileHere, isLeaving]);
    const back = () => {
        if (isStudioOpening()) cancelStudioOpening();
        else if (isAwaited) setAwaitedKey(null);
        else if (isInspecting && selected) setIsInspecting(false);
        else onBack();
    };
    useScreenBack(back);

    // Focus once per screen. Later price and ownership changes must not
    // pull a player off a preview control or an open platform sheet.
    const focusStudio = useStudioFocus(pending, isInspecting);
    useLayoutEffect(
        () =>
            focusStudio(() => {
                const page = backRef.current?.closest(".ss-shop");
                if (!page) return;
                const board = page.querySelector(".ss-posters");
                if (board) board.scrollTop = scrollRef.current;
                const first = page.querySelector<HTMLElement>(
                    ".ss-card.is-chosen, .ss-detail-button:enabled:not(.ss-k-quiet), [role=radio][tabindex='0'], .ss-showroom-bar button:enabled",
                );
                (first ?? backRef.current)?.focus({ preventScroll: true });
            }),
        [isInspecting, isUnavailable, focusStudio],
    );

    //  A browser drops the focus from Retry while it is closed for the
    //  read, and the read's answer can take Retry away, so the plate hands
    //  the focus back once the read ends.
    useLayoutEffect(() => {
        if (!isUnavailable || retry === CatalogRetry.Reading) return;
        const target =
            retry === CatalogRetry.Offered ? retryRef.current : backRef.current;
        const page = target?.closest(".ss-shop");
        const active = document.activeElement;
        if (active && active !== document.body && page?.contains(active))
            return;
        target?.focus({ preventScroll: true });
    }, [isUnavailable, retry]);

    const facts = selected
        ? readOfferFacts(source, selected, offerTasks.tasks)
        : null;
    const view = facts ? readOfferView(facts) : null;
    const act = () => {
        if (
            pending ||
            !selected ||
            !view?.action.isEnabled ||
            isDialogInFront()
        )
            return;
        const key = selected.key;
        switch (view.action.kind) {
            case ActionKind.SignIn:
                holdFocusFor(key, offerTasks.signIn(key));
                break;
            case ActionKind.GetPlus:
                holdFocusFor(key, offerTasks.subscribe(key));
                break;
            case ActionKind.Buy:
                holdFocusFor(key, offerTasks.buy(key));
                break;
            case ActionKind.Equip:
                holdFocusFor(key, offerTasks.equip(key));
                break;
            case ActionKind.Equipped:
            case ActionKind.None:
                break;
        }
    };
    const readBodyName = (key: typeof worn) =>
        key === "stock" ? garageWords.stockCar : source.product(key).name;
    const preview =
        previewBody === worn
            ? null
            : {
                  wornName: readBodyName(worn),
                  shownName: readBodyName(previewBody),
              };
    const play: ShowroomPlay =
        selected && selected.slot !== bodySlot
            ? { kind: PreviewPlay.Effect, effectKey: selected.key }
            : { kind: PreviewPlay.Boost };
    return (
        <Text as="div" className="ss-shop ss-k">
            <Text as="div" className="ss-shelf">
                {!selected || !facts || !view ? (
                    <Plate className="ss-shop-closed">
                        <Text as="output" className="ss-shop-closed-line">
                            {readClosedLine(retry, catalogFacts)}
                        </Text>
                        {retry === CatalogRetry.None ? (
                            <MainButton
                                ref={backRef}
                                className="ss-detail-button"
                                onPress={onBack}
                                label={notInDeck.backToHome}
                            />
                        ) : (
                            <>
                                <MainButton
                                    ref={retryRef}
                                    className="ss-detail-button"
                                    onPress={retryCatalog}
                                    label={
                                        retry === CatalogRetry.Reading
                                            ? notInDeck.checking
                                            : notInDeck.retry
                                    }
                                    state={
                                        retry === CatalogRetry.Reading
                                            ? MainState.Busy
                                            : MainState.Ready
                                    }
                                />
                                <QuietButton
                                    ref={backRef}
                                    shortcut={MenuPress.Back}
                                    className="ss-detail-button"
                                    onPress={onBack}
                                    label={notInDeck.backToHome}
                                />
                            </>
                        )}
                    </Plate>
                ) : (
                    <>
                        {isBoardShown && (
                            <Text
                                as="div"
                                className={
                                    "ss-posters ss-k-click-focus" +
                                    (isOpeningStudio ? " is-opening" : "") +
                                    (isStill ? " is-still" : "") +
                                    (offers.length > 3 ? " has-more" : "")
                                }
                            >
                                {offers.map((offer, index) => {
                                    const product = source.product(offer.key);
                                    const status = readStatus(
                                        readOfferView(
                                            readOfferFacts(
                                                source,
                                                offer,
                                                offerTasks.tasks,
                                            ),
                                        ),
                                    );
                                    return (
                                        <Tile
                                            key={offer.key}
                                            isPoster
                                            className={
                                                readCardClass(
                                                    offer.key,
                                                    offer.key === selectedKey,
                                                ) +
                                                (index === companion
                                                    ? " is-last"
                                                    : "")
                                            }
                                            title={product.name}
                                            line={
                                                readKind(offer) + "\n" + status
                                            }
                                            confirmLabel={notInDeck.inspect}
                                            art={
                                                <Poster
                                                    offerKey={offer.key}
                                                    label={product.name}
                                                    isStill={isStill}
                                                />
                                            }
                                            onPress={() => open(offer.key)}
                                        />
                                    );
                                })}
                            </Text>
                        )}
                        {isInspecting && (
                            <Text
                                as="div"
                                className="ss-inspect"
                                aria-hidden={pending || undefined}
                            >
                                <Plate className="ss-offer">
                                    <MenuHeading role={HeadingRole.Hero}>
                                        {facts.name}
                                    </MenuHeading>
                                    <Text as="p" className="ss-offer-kind">
                                        {readKind(selected)}
                                    </Text>
                                    <Text as="p">
                                        {readDetail(selected, facts)}
                                    </Text>
                                    {selected.slot === bodySlot && (
                                        <Text as="p">
                                            {garageWords.skinMarks}
                                        </Text>
                                    )}
                                    {view.status.kind === StatusKind.Owned ||
                                    view.status.kind ===
                                        StatusKind.IncludedWithPlus ||
                                    view.status.kind ===
                                        StatusKind.NotForSale ? (
                                        <Text as="p">{view.status.text}</Text>
                                    ) : null}
                                    <Text
                                        as="output"
                                        className="ss-detail-line"
                                    >
                                        {view.line ?? ""}
                                    </Text>
                                    {view.action.label !== null &&
                                        (view.isActionQuiet ? (
                                            <QuietButton
                                                className="ss-detail-button ss-k-click-focus"
                                                label={view.action.label}
                                                isBusy={!view.action.isEnabled}
                                                onPress={act}
                                            />
                                        ) : (
                                            <MainButton
                                                className={
                                                    view.action.kind ===
                                                    ActionKind.Equip
                                                        ? "ss-detail-button is-equip"
                                                        : "ss-detail-button"
                                                }
                                                label={view.action.label}
                                                state={
                                                    view.action.isEnabled
                                                        ? MainState.Ready
                                                        : MainState.Busy
                                                }
                                                onPress={act}
                                            />
                                        ))}
                                </Plate>
                                <Showroom
                                    bodyKey={previewBody}
                                    paint={source.paint}
                                    number={source.number}
                                    play={play}
                                    preview={preview}
                                    isInspection
                                    autoReplay={
                                        !isStill && !isWaitingForOffer(facts)
                                    }
                                    setup={inspectionSetups[selected.key]}
                                />
                            </Text>
                        )}
                    </>
                )}
                <LossNotices notices={notices} />
            </Text>
            {(isAwaited || (isStageEmpty && !isOpeningStudio)) && (
                <StudioNote
                    bodyKey={previewBody}
                    name={readBodyName(previewBody)}
                />
            )}
            {!isUnavailable && (
                <QuietButton
                    ref={backRef}
                    isCompact
                    shortcut={MenuPress.Back}
                    label={previewWords.back}
                    className="ss-shop-back"
                    onPress={back}
                />
            )}
        </Text>
    );
}
