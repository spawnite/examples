import {
    GamepadButton,
    takeInput,
    Text,
    useFreeCursor,
    useLoading,
} from "@spawnite/engine";
import {
    type ComponentType,
    type ReactNode,
    useCallback,
    useEffect,
    useId,
    useRef,
    useState,
} from "react";
import { modeWords } from "../../lobby/homeContent";
import { HomeMode, LearnPress } from "../../lobby/homeModes";
import { HomePage, useHomePage } from "../../lobby/homePage";
import {
    RailStep,
    RailTab,
    readSteppedRailTab,
    useRailTab,
} from "../../lobby/homeRail";
import { takeNextMode } from "../../lobby/searchIntent";
import { HomeAction, HomeLink, type HomeModel } from "../../lobby/useHome";
import { notInDeck } from "../carShop/words";
import {
    cancelStudioOpening,
    isStudioOpening,
    LeavingPageContext,
    openStudio,
    useDrawnTab,
    useStudioPending,
} from "../carPreview/studioOpening";
import { StudioFiles } from "../carPreview/bodyFiles";
import { StudioWarmth } from "../carPreview/StudioWarmth";
import { CancelSearchContext } from "../carPreview/showroomPlay";
import { moveShopFocus } from "../shop/posterWalk";
import { moveGarageFocus } from "../garage/garageFocus";
import { MenuFrame, MenuPress, menuPresses, SearchStrip } from "../kit/menu";
import { TrainingScreen } from "../practice/TrainingPage";
import { preloadPracticePosters } from "../practice/tileKind";
import { ControlsSheet } from "./ControlsSheet";
import { isDialogInFront } from "./dialog";
import { FirstRunPrompt } from "./FirstRunPrompt";
import { takeJoinWelcome } from "./joinWelcome";
import {
    awayRemoveClass,
    modeButtonSelector,
    modeClass,
    ModeColumn,
} from "./ModeColumn";
import { withModifiers } from "./modifiers";
import { Rail } from "./Rail";
import {
    openRailTabs,
    railScreens,
    shownRailTabs,
    type RailScreenProps,
    type RailScreens,
} from "./railScreens";
import { LinkStrip } from "./LinkStrip";
import { PartyStrip } from "../party/PartyStrip";
import { Toasts, useToasts } from "./Toasts";
import { useHomeOverlay } from "./homeOverlay";
import { WornCarNotice } from "./WornCarNotice";

//  The home over the lobby's staged court: the rail, the modes on the
//  left, and the search or the lost link at the top center. The party
//  stands on the cars in the scene behind it (HomePlates).

/** The class on the live home's root, which the lobby's frame and a
 *  proof read. */
const liveClass = "ss-home-live";

/** Focuses the control `selector` finds inside `root`, unless the focus
 *  already stands on an open control inside it or in a dialog. A button
 *  that closed under the focus, such as the Play a search closes, holds
 *  it no longer: the browser drops it there. */
function focusFirst(root: Element | null, selector: string) {
    if (!root) return;
    const active = document.activeElement;
    //  The searched mode's row stays open to the focus but presses
    //  nothing, so it counts as closed here and the focus moves on.
    const isClosed =
        active instanceof HTMLButtonElement &&
        (active.disabled || active.closest(".ss-mode-slot.is-off") !== null);
    if (
        active &&
        active !== document.body &&
        root.contains(active) &&
        !isClosed
    )
        return;
    // Chat lives outside Home. Enter must still send the message when
    // a teammate leaves or returns while the leader is typing.
    if (active?.closest("dialog, input, textarea, [contenteditable]")) return;
    const face = root.querySelector(selector);
    const button = face?.closest("button");
    if (button && !button.disabled) button.focus({ preventScroll: true });
}

/** Focuses `mode`'s button inside `root` where it is open, wherever the
 *  focus stands: a dialog that closes keeps its focus until it unmounts. */
function focusMode(root: Element | null, mode: HomeMode) {
    const button = root?.querySelector<HTMLButtonElement>(
        modeButtonSelector(mode),
    );
    if (!button || button.disabled) return false;
    button.focus({ preventScroll: true });
    return true;
}

/** The mode a focused control in the home stands for, or null. */
function readFocusedMode(target: EventTarget | null): HomeMode | null {
    if (!(target instanceof HTMLElement)) return null;
    const slot = target.closest(".ss-mode-slot");
    return (
        Object.values(HomeMode).find((mode) =>
            slot?.classList.contains(modeClass(mode)),
        ) ?? null
    );
}

/** The rail's step for a key, Q or E, or null. */
function readRailKeyStep(code: string): RailStep | null {
    if (code === menuPresses[MenuPress.PreviousTab].code)
        return RailStep.Previous;
    if (code === menuPresses[MenuPress.NextTab].code) return RailStep.Next;
    return null;
}

/** The rail's step for a pad's shoulder, or null. */
function readRailPadStep(button: GamepadButton): RailStep | null {
    if (button === menuPresses[MenuPress.PreviousTab].pad)
        return RailStep.Previous;
    if (button === menuPresses[MenuPress.NextTab].pad) return RailStep.Next;
    return null;
}

/** Steps the rail to the next of `openTabs` that way, and says whether it
 *  moved: the rail owns the shoulders on every screen. */
function stepRail(step: RailStep, openTabs: ReadonlySet<RailTab>): boolean {
    const { tab } = useRailTab.getState();
    const next = readSteppedRailTab({ current: tab, step, openTabs });
    if (next === tab) return false;
    showRailTab(next);
    return true;
}

/** Shows a destination. The Garage draws its studio first, under the page
 *  the player leaves. A press that changes the player's mind meanwhile
 *  starts over from that page. */
function showRailTab(tab: RailTab) {
    cancelStudioOpening();
    const { tab: left, setTab } = useRailTab.getState();
    if (tab === left) return;
    if (tab === RailTab.Garage)
        openStudio(
            () => setTab(tab),
            () => setTab(left),
        );
    else setTab(tab);
}

/** The rail's step for the left and right arrows, or null. */
function readRailArrowStep(code: string): RailStep | null {
    if (code === "ArrowLeft") return RailStep.Previous;
    if (code === "ArrowRight") return RailStep.Next;
    return null;
}

/** The way the up and down arrows move through the rows, or null. */
function readRowArrowStep(code: string): -1 | 1 | null {
    if (code === "ArrowUp") return -1;
    if (code === "ArrowDown") return 1;
    return null;
}

const shopArrows: Partial<Record<GamepadButton, string>> = {
    [GamepadButton.DpadLeft]: "ArrowLeft",
    [GamepadButton.DpadRight]: "ArrowRight",
    [GamepadButton.DpadUp]: "ArrowUp",
    [GamepadButton.DpadDown]: "ArrowDown",
};

/** The open controls under the rail, top to bottom: the strip's, the
 *  column's or the destination's. The party strip in the corner is the
 *  party key's to walk, not the arrows'. */
function listRows(root: Element) {
    return [
        ...root.querySelectorAll<HTMLButtonElement | HTMLInputElement>(
            '.ss-frame button, .ss-frame input[type="range"]',
        ),
    ].filter(
        (button) =>
            !button.disabled &&
            !button.hidden &&
            !button.closest("[inert]") &&
            !button.closest(".ss-party-strip"),
    );
}

/** The rail's button for `tab`, in the rail's order. */
function findRailButton(root: Element, tab: RailTab): HTMLElement | null {
    const buttons = root.querySelectorAll<HTMLElement>(".ss-rail-tabs button");
    return buttons[shownRailTabs.indexOf(tab)] ?? null;
}

/** How an arrow moves the focus among the home's rows. */
interface RowMove {
    /** Up, -1, or down, 1. */
    step: -1 | 1;
    /** The card the focus lands on where it stands on no row or tab. */
    firstMode: HomeMode | null;
    /** The destination the rail draws, whose tab Up from the top row and
     *  a destination with no open row return to. */
    tab: RailTab;
}

/** Moves the focus one row up or down `root`'s rows, and from the top row
 *  up onto the rail's drawn tab. Down from the rail lands on the top row.
 *  Where the focus stands on neither, it lands on the first mode's card,
 *  else the top row, and on the rail's tab where no row is open.
 *  ponytail: the engine moves gamepad focus by control bounds. The home
 *  handles keyboard focus in row order because keys cannot call that move.
 *  A public focus move for keyboard input would replace this one. */
function moveRow(root: Element, { step, firstMode, tab }: RowMove) {
    const rows = listRows(root);
    const active = document.activeElement;
    // An Up that leaves the posters crosses the entire top row.
    const from =
        step < 0
            ? (active?.closest(".ss-posters")?.querySelector(".ss-card") ??
              active)
            : active;
    const at = rows.findIndex((row) => row === from);
    const isOnRail = active?.closest(".ss-rail") != null;
    if (rows.length === 0) {
        if (!isOnRail)
            findRailButton(root, tab)?.focus({
                preventScroll: true,
            });
        return;
    }
    if (isOnRail) {
        if (step > 0) rows[0]?.focus({ preventScroll: true });
        return;
    }
    if (at === -1) {
        const face = firstMode
            ? root.querySelector(`.ss-frame ${modeButtonSelector(firstMode)}`)
            : null;
        const button = face?.closest("button");
        const landing =
            button instanceof HTMLButtonElement && rows.includes(button)
                ? button
                : rows[0];
        landing?.focus({ preventScroll: true });
        return;
    }
    if (step < 0 && at === 0) {
        findRailButton(root, tab)?.focus({
            preventScroll: true,
        });
        return;
    }
    rows[Math.min(rows.length - 1, at + step)]?.focus({ preventScroll: true });
}

/** The Shop takes its own arrows before a vertical step can leave it.
 * Both input devices cross the same boundary at the top of the board. */
function moveShopArrow(root: Element, code: string) {
    const shop = root.querySelector(".ss-shop");
    if (!shop) return false;
    const handled = moveShopFocus(shop, code);
    if (handled !== undefined) return handled;
    const step = readRowArrowStep(code);
    if (step === null) return;
    moveRow(root, { step, firstMode: null, tab: RailTab.Shop });
    return true;
}

/** A destination's page under the rail. The one the player leaves stays on
 *  the screen, closed to a press, until the next one has been drawn. */
function RailPage({
    isLeaving,
    children,
}: {
    isLeaving: boolean;
    children: ReactNode;
}) {
    return (
        <LeavingPageContext value={isLeaving}>
            <Text
                as="div"
                className={withModifiers("ss-rail-page", {
                    leaving: isLeaving,
                })}
            >
                {children}
            </Text>
        </LeavingPageContext>
    );
}

/** The screen a destination draws under the rail, or nothing for one not
 *  yet built. */
function RailScreen({
    tab,
    home,
    screens,
    onBack,
}: RailScreenProps & {
    tab: RailTab;
    screens: RailScreens;
}) {
    if (tab === RailTab.Home) return null;
    const Screen = screens[tab];
    return Screen ? <Screen home={home} onBack={onBack} /> : null;
}

/** Back from a destination: Home, or the page still on the screen while the
 *  next one opens. */
function backToHome() {
    if (isStudioOpening()) cancelStudioOpening();
    else useRailTab.getState().setTab(RailTab.Home);
}

/** The mode the column's focus returns to once the modes show again, or
 *  null. */
let heldMode: HomeMode | null = null;

/** Back from the Training page: the modes, with the focus on Practice,
 *  whose press opened it. */
function backToModes() {
    heldMode = HomeMode.Practice;
    useHomePage.getState().setPage(HomePage.Modes);
}

/** A rail press: the destination it names, on its first page. */
function pressRailTab(tab: RailTab) {
    if (isStudioOpening() && isDialogInFront()) return;
    if (tab === RailTab.Home) useHomePage.getState().setPage(HomePage.Modes);
    if (tab !== useRailTab.getState().tab) showRailTab(tab);
}

/** A held destination's rail press and Back: taken, so the live home
 *  under a proof never hears them, and nothing moves. */
const keepHeldTab = () => undefined;

/** The home for `home`. */
export function HomeScreen({
    home,
    screens = railScreens,
    tab: heldTab,
    page: heldPage,
    training: Training = TrainingScreen,
}: {
    home: HomeModel;
    /** The destinations' screens: the built ones, or a proof's fixtures
     *  of them for its stills. */
    screens?: RailScreens;
    /** A destination held apart from the rail's store, for a proof's
     *  still, so the live home keeps its own. */
    tab?: RailTab;
    /** Home's page held apart from its store, for a proof's still. */
    page?: HomePage;
    /** The Training page: the built one, or a proof's fixture of it. */
    training?: ComponentType<RailScreenProps>;
}) {
    useEffect(preloadPracticePosters, []);
    const openTabs = openRailTabs;
    const pending = useStudioPending();
    const storedTab = useRailTab((state) => state.tab);
    const isTabHeld = heldTab !== undefined;
    const shownTab = heldTab ?? storedTab;
    const tab = openTabs.has(shownTab) ? shownTab : RailTab.Home;
    //  The page on the screen, which stays until the next one has its stage.
    const storedDrawnTab = useDrawnTab();
    const drawnTab = isTabHeld ? tab : storedDrawnTab;
    const storedPage = useHomePage((state) => state.page);
    const isPageHeld = heldPage !== undefined;
    //  The Training page stands in Home's place.
    const isTraining =
        drawnTab === RailTab.Home &&
        (heldPage ?? storedPage) === HomePage.Training;
    //  This instance's own class, so its lookups stay in its own page
    //  where a proof draws a second home over the live one.
    const instanceClass = `ss-home-${useId().replace(/[^\w-]/g, "")}`;
    //  The home mounts under the loading cover, and takes the focus only
    //  as the cover lifts.
    const isWaitingForCover = useLoading((state) => state.covered);
    //  The home's buttons take a click, under the car camera that would
    //  capture the cursor.
    useFreeCursor();
    const [isSheetOpen, setIsSheetOpen] = useState(false);
    const toasts = useToasts();
    const showToast = toasts.show;
    const { press, pressMode } = home;
    const isConnected = home.link === HomeLink.Connected;
    const canInvite = home.invite?.isEnabled ?? false;
    // Keep the match announcement across the handoff. A closed room
    // cannot take Cancel, and Retry would reload the departing page.
    const leaving = home.link === HomeLink.Leaving;
    const strip =
        isConnected || (leaving && home.facts.isMatchFound) ? home.strip : null;
    const canCancel = strip?.canCancel ?? false;

    const startLesson = useCallback(
        () => press(HomeAction.StartLesson),
        [press],
    );
    const skippedRef = useRef(false);
    const skipFirstRun = useCallback(() => {
        skippedRef.current = true;
        press(HomeAction.SkipFirstRun);
    }, [press]);
    const closeSheet = useCallback(() => setIsSheetOpen(false), []);

    const pressColumn = useCallback(
        (mode: HomeMode) => {
            if (mode === HomeMode.Learn && home.learnPress === LearnPress.Sheet)
                setIsSheetOpen(true);
            //  The Training page is the view's own, as the sheet is: a
            //  pick on it sends the room's commands.
            else if (mode === HomeMode.Practice)
                useHomePage.getState().setPage(HomePage.Training);
            else pressMode(mode);
        },
        [home.learnPress, pressMode],
    );

    //  The home's own presses beside the focus route: Invite and Cancel, on
    //  the keys and pad buttons the controls show. Cancel keeps
    //  the Play button the strip's line names as the second press
    //  (`useSearchIntent`), which takes the focus once the strip closes.
    const cancelSearch = useCallback(
        () => press(HomeAction.CancelSearch),
        [press],
    );
    // A teammate can disconnect during a queue cooldown, when neither
    // state has a preferred mode. The available primary still changes.
    const primaryMode = home.column.buttons.find((row) => row.isPrimary)?.mode;
    const firstFocus = home.column.focus ?? primaryMode ?? null;
    const keysRef = useRef({
        canInvite,
        canCancel,
        press,
        cancelSearch,
        openTabs,
        isTabHeld,
        instanceClass,
        firstFocus,
        tab,
        isTraining,
    });
    keysRef.current = {
        canInvite,
        canCancel,
        press,
        cancelSearch,
        openTabs,
        isTabHeld,
        instanceClass,
        firstFocus,
        tab,
        isTraining,
    };
    useEffect(
        () =>
            takeInput({
                onKey: (event) => {
                    if (event.type !== "keydown") return;
                    //  A dialog in front, such as a party ask, takes every
                    //  key the home would act on behind it.
                    if (isDialogInFront()) return false;
                    const keys = keysRef.current;
                    if (
                        isStudioOpening() &&
                        readRailKeyStep(event.code) === null &&
                        !(
                            readRailArrowStep(event.code) !== null &&
                            document.activeElement?.closest(".ss-rail")
                        ) &&
                        event.code !==
                            menuPresses[MenuPress.CancelSearch].code &&
                        event.code !== "Escape" &&
                        event.code !== menuPresses[MenuPress.Back].code
                    )
                        return true;
                    //  The arrows: up and down through the rows, left and
                    //  right through the rail, and Enter presses the
                    //  focused control, as the pad's d-pad and A do.
                    const rowStep = readRowArrowStep(event.code);
                    const arrowStep = readRailArrowStep(event.code);
                    if (rowStep !== null || arrowStep !== null) {
                        //  The Training page walks its own grid.
                        if (keys.isTraining) return false;
                        const root = document.querySelector(
                            `.${keys.instanceClass}`,
                        );
                        if (!root) return false;
                        if (
                            keys.tab === RailTab.Garage ||
                            keys.tab === RailTab.Shop
                        ) {
                            const handled =
                                keys.tab === RailTab.Shop
                                    ? moveShopArrow(root, event.code)
                                    : moveGarageFocus(root, event.code);
                            if (handled !== undefined) return handled;
                        }
                        if (rowStep !== null)
                            moveRow(root, {
                                step: rowStep,
                                firstMode: keys.firstFocus,
                                tab: keys.tab,
                            });
                        else if (
                            arrowStep &&
                            !event.repeat &&
                            !keys.isTabHeld
                        ) {
                            const isOnRail =
                                document.activeElement?.closest(".ss-rail") !=
                                null;
                            if (stepRail(arrowStep, keys.openTabs) && isOnRail)
                                findRailButton(
                                    root,
                                    useRailTab.getState().tab,
                                )?.focus({ preventScroll: true });
                        }
                        return true;
                    }
                    if (event.repeat) return;
                    if (event.code === menuPresses[MenuPress.Invite].code) {
                        if (keys.canInvite) keys.press(HomeAction.Invite);
                        return keys.canInvite;
                    }
                    const step = readRailKeyStep(event.code);
                    if (step)
                        return keys.isTabHeld || stepRail(step, keys.openTabs);
                    if (
                        event.code === menuPresses[MenuPress.CancelSearch].code
                    ) {
                        if (keys.canCancel) keys.cancelSearch();
                        return keys.canCancel;
                    }
                    return false;
                },
                onGamepad: (button) => {
                    if (isDialogInFront()) return false;
                    const keys = keysRef.current;
                    if (
                        isStudioOpening() &&
                        readRailPadStep(button) === null &&
                        button !== GamepadButton.West &&
                        button !== GamepadButton.East &&
                        button !== GamepadButton.Start
                    )
                        return true;
                    const arrow = shopArrows[button];
                    if (keys.tab === RailTab.Shop && arrow) {
                        const root = document.querySelector(
                            `.${keys.instanceClass}`,
                        );
                        if (!root || !root.contains(document.activeElement))
                            return false;
                        return moveShopArrow(root, arrow) ?? false;
                    }
                    const step = readRailPadStep(button);
                    if (step)
                        return keys.isTabHeld || stepRail(step, keys.openTabs);
                    if (
                        button === GamepadButton.North &&
                        keys.tab !== RailTab.Garage &&
                        keys.tab !== RailTab.Shop
                    ) {
                        if (keys.canInvite) keys.press(HomeAction.Invite);
                        return keys.canInvite;
                    }
                    if (button === GamepadButton.West && keys.canCancel) {
                        keys.cancelSearch();
                        return true;
                    }
                    return false;
                },
            }),
        [],
    );

    //  The first focus: the strip's Cancel while it shows, else the
    //  column's primary, else its first open button, so a pad's
    //  first press lands on the one action that works. A cancel the queue
    //  never answered brings Cancel back, and the focus with it.
    const hasStrip = strip !== null;
    const wasPromptOpenRef = useRef(home.isFirstRunShown);
    const wasSheetOpenRef = useRef(isSheetOpen);
    const focusKey = home.column.focus ?? "none";
    const lastFocusKeyRef = useRef(focusKey);
    useEffect(() => {
        //  The Training page focuses its own tile.
        if (isWaitingForCover || isTraining || isStudioOpening()) return;
        //  The open controls sheet holds the focus, and the next Play waits
        //  for it to close.
        const wasSheetOpen = wasSheetOpenRef.current;
        wasSheetOpenRef.current = isSheetOpen;
        if (isSheetOpen) return;
        const root = document.querySelector(`.${instanceClass}`);
        const held = heldMode;
        heldMode = null;
        //  The first-run prompt closing gives the focus to the first mode,
        //  wherever the dialog left it.
        const wasPromptOpen = wasPromptOpenRef.current;
        wasPromptOpenRef.current = home.isFirstRunShown;
        const firstMode = Object.values(HomeMode).find(
            (mode) => mode === focusKey,
        );
        //  The first mode moving on, such as Learn to play losing Start
        //  here, takes the focus it left, so only the new one reads focused.
        const lastFocusKey = lastFocusKeyRef.current;
        lastFocusKeyRef.current = focusKey;
        const isLeftOnLast =
            lastFocusKey !== focusKey &&
            readFocusedMode(document.activeElement) === lastFocusKey;
        //  A frame on, past the dialog's own return of the focus.
        if (wasPromptOpen && !home.isFirstRunShown) {
            const skipped = skippedRef.current;
            skippedRef.current = false;
            if (!firstMode) return;
            const frame = requestAnimationFrame(() => {
                if (!skipped || !focusMode(root, HomeMode.Casual))
                    focusMode(root, firstMode);
            });
            return () => cancelAnimationFrame(frame);
        }
        //  Kept for the home's column, wherever the search ended.
        const isColumnShown = tab === RailTab.Home;
        const next =
            hasStrip || !isColumnShown ? null : takeNextMode(home.endPlay);
        //  A frame on, past the sheet's own return of the focus.
        if (next && wasSheetOpen) {
            const frame = requestAnimationFrame(() => focusMode(root, next));
            return () => cancelAnimationFrame(frame);
        }
        if (next) focusMode(root, next);
        if (held) focusMode(root, held);
        if (hasStrip && canCancel) focusFirst(root, ".ss-strip button");
        else {
            if (firstMode && isLeftOnLast) focusMode(root, firstMode);
            if (firstMode) focusFirst(root, modeButtonSelector(firstMode));
            if (primaryMode) focusFirst(root, modeButtonSelector(primaryMode));
            focusFirst(
                root,
                `.ss-mode-slot:not(.is-off) button:not(.${awayRemoveClass})`,
            );
        }
        return undefined;
    }, [
        focusKey,
        primaryMode,
        home.facts.isMatchFound,
        hasStrip,
        canCancel,
        isSheetOpen,
        home.isFirstRunShown,
        isWaitingForCover,
        instanceClass,
        tab,
        isTraining,
        home.endPlay,
    ]);

    //  Announce a controller when it connects.
    useEffect(() => {
        const connected = () => {
            showToast(modeWords.controllerConnected);
        };
        window.addEventListener("gamepadconnected", connected);
        return () => window.removeEventListener("gamepadconnected", connected);
    }, [showToast]);

    // The room keeps the last refusal even after a return from Practice.
    // Only a fresh press on a page offering Ranked should prompt sign-in.
    const previousAttemptRef = useRef(home.signInAttemptSeconds);
    const offersRanked =
        tab === RailTab.Rank || (tab === RailTab.Home && !isTraining);
    useEffect(() => {
        const attempt = home.signInAttemptSeconds;
        const isFresh = previousAttemptRef.current !== attempt;
        previousAttemptRef.current = attempt;
        if (attempt !== undefined && isFresh && offersRanked && home.endNotice)
            return showToast(home.endNotice);
        return undefined;
    }, [home.signInAttemptSeconds, home.endNotice, offersRanked, showToast]);
    useEffect(() => {
        if (home.endNotice && home.signInAttemptSeconds === undefined)
            showToast(home.endNotice);
    }, [home.endNotice, home.signInAttemptSeconds, showToast]);
    useEffect(() => {
        if (home.notice) showToast(home.notice);
    }, [home.notice, showToast]);
    const isInvited = !home.facts.isLeader && home.facts.leaderName !== "";
    //  Only a real join welcomes: not the return from the party's match,
    //  nor a lead that passes. Unknown while the page has no leader yet.
    const membership = isInvited ? true : home.facts.isLeader ? false : null;
    const leaderName = home.facts.leaderName;
    useEffect(() => {
        if (membership === null) return;
        if (takeJoinWelcome(membership))
            showToast(modeWords.joinedParty(leaderName));
        //  The leader's name rides along, and its change welcomes nobody.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [membership, showToast]);

    //  Retry takes the focus as it appears, so Select presses it: every mode
    //  but Learn to play is closed then.
    const canRetryLink = home.link === HomeLink.Lost;
    //  The open controls sheet keeps the focus, and Retry takes it as the
    //  sheet closes, a frame on, past the sheet's own return of the focus.
    useEffect(() => {
        if (!canRetryLink || isWaitingForCover || isSheetOpen) return;
        if (document.activeElement?.closest("dialog")) return;
        const focusRetry = () =>
            document
                .querySelector<HTMLButtonElement>(
                    `.${instanceClass} .ss-strip .ss-k-main`,
                )
                ?.focus({ preventScroll: true });
        focusRetry();
        const frame = requestAnimationFrame(focusRetry);
        return () => cancelAnimationFrame(frame);
    }, [canRetryLink, isWaitingForCover, isSheetOpen, instanceClass]);

    //  The plates over the cars stand aside under the prompt and the sheet.
    const isOverlayOpen = home.isFirstRunShown || isSheetOpen;
    const setOverlayOpen = useHomeOverlay((state) => state.setOpen);
    useEffect(() => {
        setOverlayOpen(isOverlayOpen);
        return () => setOverlayOpen(false);
    }, [isOverlayOpen, setOverlayOpen]);

    //  Last of the focus effects: a destination that unmounts the focused
    //  control and offers none of its own, such as Rank with its action
    //  closed, leaves the focus on its rail tab, so Enter and the arrows
    //  keep a control.
    const lastTab = useRef(tab);
    useEffect(() => {
        if (lastTab.current === tab) return;
        lastTab.current = tab;
        const active = document.activeElement;
        if (active && active !== document.body) return;
        if (isDialogInFront()) return;
        const root = document.querySelector(`.${instanceClass}`);
        if (root) findRailButton(root, tab)?.focus({ preventScroll: true });
    }, [tab, instanceClass]);
    //  A step of the rail by its keys leaves the Training page, as a press
    //  of a tab does.
    useEffect(() => {
        if (isPageHeld || drawnTab === RailTab.Home) return;
        useHomePage.getState().setPage(HomePage.Modes);
    }, [isPageHeld, drawnTab]);
    return (
        <Text
            as="div"
            className={`ss-home ss-k-scope ${liveClass} ${instanceClass}`}
        >
            <Rail
                current={tab}
                onTab={isTabHeld ? keepHeldTab : pressRailTab}
                onSettings={() => press(HomeAction.Settings)}
            />
            <StudioFiles />
            <StudioWarmth
                isPaused={
                    home.isFirstRunShown ||
                    isTraining ||
                    home.facts.isSearching ||
                    home.facts.isMatchFound ||
                    !isConnected
                }
            />
            <WornCarNotice show={showToast} />
            <MenuFrame className="ss-frame">
                {!isConnected && !leaving ? (
                    <LinkStrip
                        isConnecting={home.link === HomeLink.Connecting}
                        onRetry={() => press(HomeAction.Retry)}
                    />
                ) : strip ? (
                    <SearchStrip strip={strip} onCancel={cancelSearch} />
                ) : null}
                <CancelSearchContext
                    value={
                        canCancel && !isSheetOpen && !isWaitingForCover
                            ? cancelSearch
                            : null
                    }
                >
                    {(drawnTab === tab ? [tab] : [drawnTab, tab]).map(
                        (shown) => (
                            <RailPage key={shown} isLeaving={shown !== tab}>
                                {shown !== RailTab.Home ? (
                                    <RailScreen
                                        tab={shown}
                                        home={home}
                                        screens={screens}
                                        onBack={
                                            isTabHeld ? keepHeldTab : backToHome
                                        }
                                    />
                                ) : isTraining ? (
                                    <Training
                                        home={home}
                                        onBack={
                                            isPageHeld
                                                ? keepHeldTab
                                                : backToModes
                                        }
                                    />
                                ) : (
                                    <ModeColumn
                                        column={home.column}
                                        onPress={pressColumn}
                                    />
                                )}
                            </RailPage>
                        ),
                    )}
                </CancelSearchContext>
                {pending && (
                    <Text
                        as="output"
                        className="ss-studio-progress ss-k"
                        aria-label={
                            tab === RailTab.Garage
                                ? notInDeck.openingGarage
                                : notInDeck.preparingPreview
                        }
                    >
                        {tab === RailTab.Garage
                            ? notInDeck.openingGarage
                            : notInDeck.preparingPreview}
                    </Text>
                )}
                <Toasts toasts={toasts.list} />
                {drawnTab === RailTab.Home && !isTraining ? (
                    <PartyStrip
                        home={home}
                        onFriends={() => press(HomeAction.Friends)}
                    />
                ) : null}
            </MenuFrame>
            <FirstRunPrompt
                isOpen={home.isFirstRunShown && !isSheetOpen}
                onStart={startLesson}
                onSkip={skipFirstRun}
            />
            <ControlsSheet isOpen={isSheetOpen} onClose={closeSheet} />
        </Text>
    );
}
