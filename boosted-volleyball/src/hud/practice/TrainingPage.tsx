import {
    FocusEdge,
    FocusGroup,
    Image,
    readBoundKeys,
    takeInput,
    Text,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import { CommandStatus, readLocalPlayer } from "@spawnite/engine/core";
import { use, useEffect, useLayoutEffect, useRef, useState } from "react";
import { hintWords } from "../../lobby/homeContent";
import { HomeLink, type HomeModel } from "../../lobby/useHome";
import { useHomePage } from "../../lobby/homePage";
import {
    drills,
    readEntryRefusal as readDrillEntryRefusal,
} from "../../practice/drills";
import { useCoursePicker } from "../coursePicker";
import {
    cancelStudioOpening,
    LeavingPageContext,
} from "../carPreview/studioOpening";
import { isDialogInFront } from "../home/dialog";
import type { RailScreenProps } from "../home/railScreens";
import { useCornerRowStyle } from "../home/useCornerRowEnd";
import {
    HeadingRole,
    KeyHints,
    MenuFoot,
    MenuFrame,
    MenuHeading,
    MenuPress,
    Plate,
    PlateKind,
    Tile,
    TileSize,
    type MenuHint,
} from "../kit/menu";
import { practiceWords } from "./practiceWords";
import { stepFocusInside } from "./cardFocus";
import { TakenInput } from "./TakenInput";
import { posters, TileExtra, type TileKind } from "./tileKind";
import {
    type HeardPick,
    readIsNewPlayer,
    readLastDrill,
    readPickNotice,
    sendTrainingPick,
} from "./trainingPick";
import {
    readTrainingTiles,
    type TrainingRows,
    type TrainingTile,
} from "./trainingTiles";
import "./trainingPage.css";

//  Practice sits under the lobby rail. Modes stand above Drills. Each
//  tile shows a poster and a title, with a shot count for a drill.
//  Screen readers announce what it teaches after its name. The menu kit
//  draws the tiles from trainingTiles.ts. A pick sends the room's own
//  commands. Each pick opens a court for one player.

export interface TrainingPageProps {
    tiles: TrainingRows;
    onPick: (kind: TileKind) => void;
    onBack: () => void;
    /** The drill the Practice key returns to, where that key opened the
     *  page from its court and the drill's tile is open, so the key
     *  toggles the page; Back still goes to the modes. */
    returnTo?: TileKind | null;
    /** Why the last pick did not start, or null. */
    notice: string | null;
}

/** The page for `tiles`, the layout alone. */
export function TrainingPage({
    tiles,
    onPick,
    onBack,
    returnTo = null,
    notice,
}: TrainingPageProps) {
    const cornerStyle = useCornerRowStyle();
    const [lead, setLead] = useState<HTMLElement | null>(null);
    //  Each tile's element, so a closed tile's focus finds the lead's.
    const tileOfRef = useRef(new Map<Element, TileKind>());
    const root = lead?.closest(".ss-train") ?? null;
    const all = [...tiles.first, ...tiles.packs];
    //  The key returns only to a tile a click could open.
    const isReturnOpen = all.some(
        (each) => each.kind === returnTo && !each.isDisabled,
    );
    usePageInput(
        root,
        onBack,
        returnTo !== null && isReturnOpen ? () => onPick(returnTo) : onBack,
    );
    //  A tile that closes in hand, as when a friend joins, holds a focus
    //  nothing presses: it goes to the tile the page would open on. Run
    //  after the tiles' refs, which a parent's layout effect follows.
    const leadKind = all.find((each) => each.isFirstFocus)?.kind ?? null;
    useLayoutEffect(() => {
        const active = document.activeElement;
        if (!(active instanceof HTMLButtonElement) || !active.disabled) return;
        if (!tileOfRef.current.has(active)) return;
        for (const [element, kind] of tileOfRef.current)
            if (kind === leadKind && element instanceof HTMLElement)
                element.focus();
    });
    const tile = (each: TrainingTile, size: TileSize) => (
        <Tile
            key={each.kind}
            size={size}
            isPoster
            art={<Image src={posters[each.kind]} label="" />}
            title={each.label}
            line={each.line ?? undefined}
            about={each.about}
            isLocked={each.isDisabled}
            onPress={() => onPick(each.kind)}
            ref={(element) => {
                if (each.isFirstFocus && !each.isDisabled) setLead(element);
                if (!element) return;
                tileOfRef.current.set(element, each.kind);
                return () => {
                    tileOfRef.current.delete(element);
                };
            }}
        />
    );
    return (
        <Text as="div" className="ss-train" style={cornerStyle}>
            {/*  The pad keeps the home's own route, so its shoulders step
                 the rail, X cancels the search and B goes back. */}
            <TakenInput
                lead={lead}
                rootSelector=".ss-train"
                isPadScoped={false}
                isTabKept={false}
            />
            <MenuFrame className="ss-train-frame">
                <Text as="div" className="ss-train-body">
                    <MenuHeading
                        role={HeadingRole.Page}
                        className="ss-train-title"
                    >
                        {practiceWords.trainingMenu}
                    </MenuHeading>
                    <FocusGroup edges={FocusEdge.Stop}>
                        <MenuHeading
                            role={HeadingRole.Title}
                            className="ss-train-head"
                        >
                            {practiceWords.modesHead}
                        </MenuHeading>
                        <Text as="div" className="ss-train-row is-first">
                            {tiles.first.map((each) =>
                                tile(each, TileSize.Large),
                            )}
                        </Text>
                        <MenuHeading
                            role={HeadingRole.Title}
                            className="ss-train-head"
                        >
                            {practiceWords.packsHead}
                        </MenuHeading>
                        <Text as="div" className="ss-train-row is-packs">
                            {tiles.packs.map((each) =>
                                tile(each, TileSize.Small),
                            )}
                        </Text>
                    </FocusGroup>
                    {notice ? (
                        <Plate
                            kind={PlateKind.Inform}
                            className="ss-train-notice"
                        >
                            {notice}
                        </Plate>
                    ) : null}
                </Text>
            </MenuFrame>
        </Text>
    );
}

/** Back on the page, as a key or a click presses it. While another page
 *  opens over this one, it gives that page up and keeps this one. */
function usePageBack(onBack: () => void) {
    return use(LeavingPageContext) ? cancelStudioOpening : onBack;
}

/** The page's own input. Back is Backspace and the pad's B, and the
 *  Practice key as the player bound it, with its pad button, Select,
 *  wherever the focus stands on the page. The Practice key returns to the
 *  court whose key opened the page, so a second press closes it. Esc is the platform's alone, a shifted Tab still steps the focus
 *  back, and a dialog in front keeps its keys. An arrow from outside
 *  the grid returns to its first tile. The engine handles the d-pad
 *  and the left stick, including held directions. */
function usePageInput(
    root: Element | null,
    onBack: () => void,
    onPracticeKey: () => void,
) {
    const back = usePageBack(onBack);
    const backRef = useRef(back);
    backRef.current = back;
    //  The page's own key does nothing while another page opens over it.
    const isLeaving = use(LeavingPageContext);
    const practiceKeyRef = useRef(onPracticeKey);
    practiceKeyRef.current = isLeaving ? () => undefined : onPracticeKey;
    const rootRef = useRef(root);
    rootRef.current = root;
    useEffect(
        () =>
            takeInput({
                //  Back is the engine's `cancel`, where the player's
                //  binding puts it.
                onCancel: () => backRef.current(),
                onKey: (event) => {
                    if (event.type !== "keydown" || isDialogInFront())
                        return false;
                    const isPracticeKey =
                        !event.shiftKey &&
                        readBoundKeys(drills.actions.lessonMenu).some(
                            (code) => code === event.code,
                        );
                    if (isPracticeKey) {
                        if (!event.repeat) practiceKeyRef.current();
                        return true;
                    }
                    //  Inside the grid the arrows are the card's own walk.
                    const grid = rootRef.current;
                    const active = document.activeElement;
                    if (!grid || (active && grid.contains(active)))
                        return false;
                    return stepFocusInside(grid, event.key);
                },
                onGamepad: (button) => {
                    const isPracticeKey =
                        drills.actions.lessonMenu.gamepad?.includes(button);
                    if (!isPracticeKey) return false;
                    practiceKeyRef.current();
                    return true;
                },
            }),
        [],
    );
}

/** The Training page as the home's, read from the room and the player's
 *  saved progress, with the home's hint bar. */
export function TrainingScreen({ home, onBack }: RailScreenProps) {
    const world = useWorld();
    const returnDrill = useHomePage((state) => state.returnDrill);
    const lastDrill = useWorldRead(readLastDrill);
    const isNewPlayer = useWorldRead(readIsNewPlayer);
    const isConnected = home.link === HomeLink.Connected;
    const isPartyOfMany = isConnected && home.facts.partySize > 1;
    const learnRefusal = useWorldRead((world) =>
        readDrillEntryRefusal(world, readLocalPlayer(world) ?? null, {
            opensOwnCourt: true,
        }),
    );
    const isCourseStarting = useCoursePicker((state) => state.isStarting);
    const [heard, setHeard] = useState<HeardPick | null>(null);
    const isPickingRef = useRef(false);
    const canCancel =
        isConnected &&
        home.facts.isSearching &&
        home.facts.isLeader &&
        home.facts.canCancelSearch;
    const tiles = readTrainingTiles({
        isLeader: isConnected && home.facts.isLeader,
        learnRefusal,
        isCourseStarting,
        lastDrill,
        isNewPlayer,
        isSearchCancellable: canCancel,
        isPartyOfMany,
    });
    const pick = (kind: TileKind) => {
        if (isPickingRef.current) return;
        isPickingRef.current = true;
        setHeard(null);
        //  The room holds the lesson and the course for a search, and
        //  starts a pack through one.
        const isSearchHeld =
            kind === TileExtra.Learn || kind === TileExtra.Course;
        const isDuringSearch = home.facts.isSearching;
        void sendTrainingPick(world, kind)
            .then((answer) => {
                //  A course start already waiting answers for itself.
                if (
                    answer.status !== CommandStatus.Accepted &&
                    answer.status !== CommandStatus.Pending
                )
                    setHeard({ answer, isSearchHeld, isDuringSearch });
            })
            .finally(() => {
                isPickingRef.current = false;
            });
    };
    return (
        <TrainingFrame
            home={home}
            tiles={tiles}
            onPick={pick}
            onBack={onBack}
            returnTo={returnDrill}
            notice={readPickNotice(heard, {
                isSearching: isConnected && home.facts.isSearching,
                isSearchCancellable: canCancel,
            })}
        />
    );
}

/** Cancel search's hint. Its button is the search strip's own. */
const cancelHints: readonly MenuHint[] = [
    { press: MenuPress.CancelSearch, label: hintWords.cancelSearch },
];

/** The Training page with its foot: Cancel search's hint while the search
 *  may be cancelled, and the Back button, as the Shop's. Select is printed
 *  in the focused tile. */
export function TrainingFrame({
    home,
    ...page
}: TrainingPageProps & { home: Pick<HomeModel, "link" | "strip"> }) {
    const isConnected = home.link === HomeLink.Connected;
    const canCancel = isConnected && (home.strip?.canCancel ?? false);
    const back = usePageBack(page.onBack);
    return (
        <>
            <TrainingPage {...page} />
            <MenuFrame className="ss-train-foot-frame">
                <MenuFoot
                    className="ss-train-foot"
                    backLabel={hintWords.back}
                    onBack={back}
                >
                    <KeyHints hints={canCancel ? cancelHints : []} />
                </MenuFoot>
            </MenuFrame>
        </>
    );
}
