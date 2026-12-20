import {
    Button,
    ButtonVariant,
    Gap,
    Hud,
    MenuItem,
    MenuItemPlacement,
    menuPane,
    Panel,
    Slot,
    Stack,
    takeInput,
    Text,
    useAction,
} from "@spawnite/engine";
import { useIsMatchOver } from "./MatchEnd";
import { useEffect, useState, type ReactNode } from "react";
import { HomePlates } from "./home/HomePlates";
import { useDrawnTab } from "./carPreview/studioOpening";
import { LeadNotice } from "./party/LeadNotice";
import { useProofHome } from "./proof/proofHome";
import { LeavePartyItem } from "./party/LeavePartyItem";
import { isPartyAskShown } from "./party/partyAsk";
import { PartyAskHost } from "./party/PartyAskHost";
import { LeaveAsk } from "./private/LeaveAsk";
import { useHomeOverlay } from "./home/homeOverlay";
import { HomeScreen } from "./home/HomeScreen";
import { PrivateSetupStage } from "./private/PrivateSetupStage";
import { MenuFrame, SearchStrip } from "./kit/menu";
import { RailTab, useHomeTabOffMenu } from "../lobby/homeRail";
import { HomePage, useHomePage, useHomePageOffMenu } from "../lobby/homePage";
import { HomeAction, useHome, type HomeModel } from "../lobby/useHome";
import { PracticeScreen } from "./practice/PracticeScreen";
import { PracticeActivity } from "../practice/activity";
import { drills } from "../practice/drills";
import { MenuAction, menuWords } from "../lobby/menuContent";
import {
    MenuScreen,
    useIsMenuShown,
    useLobbyMenu,
    type LobbyMenuModel,
} from "../lobby/useLobbyMenu";

//  The lobby's screens over the court, by the lobby's view: the home
//  (`home/`), Practice with the search strip, the private match's setup,
//  and the pane for the trip home. Their behaviour is
//  `useLobbyMenu` and `useHome`, and their words are `menuContent` and
//  `homeContent`.

/** One solid pane that takes the player's input while it shows, so the
 *  keys and a gamepad walk its buttons and Escape or Start still opens
 *  the engine's menu and Settings. */
function MenuPane({ slot, children }: { slot: Slot; children: ReactNode }) {
    useEffect(() => takeInput(), []);
    return (
        <Panel slot={slot} freeCursor className={`${menuPane} ss-lobby`}>
            {children}
        </Panel>
    );
}

/** The engine menu's Cancel search for the leader, while a search the
 *  party may cancel runs. */
function CancelSearchItem({ model }: { model: LobbyMenuModel }) {
    return model.isLeader && model.search.isActive && model.search.canCancel ? (
        <MenuItem
            label={menuWords.cancelSearch}
            onPress={() => model.press(MenuAction.CancelSearch)}
        />
    ) : null;
}

/** The engine menu's Leave match while a match plays or its room
 *  assembles, which says what leaving costs. Its press opens one ask, in
 *  the words `leaveAsk` gives, with Stay focused, and only the ask's
 *  Leave match leaves. The item and its
 *  ask go together once the leave is no longer offered, such as at the
 *  match's result, so the ask never outlives the match it was opened in. */
function LeaveMatchItem({
    model,
    cost,
}: {
    model: LobbyMenuModel;
    /** The model's `leaveMatch` while it is offered. */
    cost: string;
}) {
    const [isAsking, setIsAsking] = useState(false);
    const leave = () => model.press(MenuAction.LeaveMatch);
    return (
        <>
            {/* Right under Resume, as the lesson's and the course's
                exits stand, and far from the app's Leave game. */}
            <MenuItem
                label={menuWords.leaveMatch}
                detail={cost}
                placement={MenuItemPlacement.Top}
                order={0}
                onPress={() => {
                    if (model.leaveAsk === null) leave();
                    //  Never over the party's own ask.
                    else if (!isPartyAskShown()) setIsAsking(true);
                }}
            />
            {model.leaveAsk !== null ? (
                <LeaveAsk
                    isOpen={isAsking}
                    title={model.leaveAsk}
                    leaveLabel={menuWords.leaveMatch}
                    detail={cost}
                    onStay={() => setIsAsking(false)}
                    onLeave={() => {
                        setIsAsking(false);
                        leave();
                    }}
                />
            ) : null}
        </>
    );
}

/** The search strip over practice. X cancels a search because driving
 *  leaves that key free. */
export function PracticeSearch({ home }: { home: HomeModel }) {
    const onCancel = () => home.press(HomeAction.CancelSearch);
    useAction(drills.actions.cancelSearch, {
        onPress: onCancel,
        enabled: home.strip?.canCancel ?? false,
    });
    return home.strip ? (
        <Text as="div" className="ss-home is-overlay">
            <MenuFrame>
                <SearchStrip
                    strip={home.strip}
                    isPadShortcutShown={false}
                    onCancel={onCancel}
                />
            </MenuFrame>
        </Text>
    ) : null;
}

/** Draws `children`, a screen of the driven court such as the practice's
 *  readout or the boost dial, except under the lobby's menu, whose cars
 *  wait parked. */
export function OffUnderMenu({ children }: { children: ReactNode }) {
    return useIsMenuShown() ? null : children;
}

/** Draws `children` while the rail shows Home's modes: a destination such
 *  as the shop frames its own shot, and the Training page its own tiles,
 *  with no plates over them. */
function OnHomeTab({ children }: { children: ReactNode }) {
    const isHome = useDrawnTab() === RailTab.Home;
    const isModes = useHomePage((state) => state.page) === HomePage.Modes;
    return isHome && isModes ? children : null;
}

/** Draws `children` while no prompt or sheet covers the home. */
function OnOpenHome({ children }: { children: ReactNode }) {
    return useHomeOverlay((state) => state.isOpen) ? null : children;
}

/** The lobby's screen over the court, with the shared party confirmation
 *  and lead notice on every screen. */
export function LobbyMenu() {
    const model = useLobbyMenu();
    const home = useProofHome(useHome());
    useHomeTabOffMenu(model.screen === MenuScreen.Menu);
    useHomePageOffMenu(model.screen);
    //  The practice drill list leaves the screen for a match's end, and
    //  the engine's menu keeps only Cancel search, as a drill or Back
    //  would break into the result.
    const isOver = useIsMatchOver();
    return (
        <>
            <LeavePartyItem />
            <PartyAskHost screen={model.screen} isMatchOver={isOver} />
            <LeadNotice />
            {isOver && model.screen === MenuScreen.Practice ? (
                <CancelSearchItem model={model} />
            ) : (
                <LobbyMenuView model={model} home={home} />
            )}
        </>
    );
}

/** The lobby's screen for `model`, in each of its states: the layout
 *  alone, so a look pass replaces this function and keeps the model. */
export function LobbyMenuView({
    model,
    home,
}: {
    model: LobbyMenuModel;
    home: HomeModel;
}) {
    switch (model.screen) {
        case MenuScreen.None:
            //  Unmounted while no leave is offered, so an ask open at the
            //  match's end is gone for good.
            return model.leaveMatch === null ? null : (
                <LeaveMatchItem model={model} cost={model.leaveMatch} />
            );
        case MenuScreen.Menu:
            return (
                <>
                    <Hud>
                        <HomeScreen home={home} />
                    </Hud>
                    <OnHomeTab>
                        <OnOpenHome>
                            <HomePlates
                                home={home}
                                onInvite={() => home.press(HomeAction.Invite)}
                            />
                        </OnOpenHome>
                    </OnHomeTab>
                </>
            );
        case MenuScreen.PrivateSetup:
            return <PrivateSetupStage />;
        case MenuScreen.Practice: {
            //  A lesson or a flight course draws its own screen and its own
            //  Exit, so practice's screen and its Back would end it from
            //  under it: only the search strip and its Cancel stay.
            //  Practice's screen also gives way to a match on the practice
            //  court.
            const isOpenPlay =
                (model.practice?.activity ?? PracticeActivity.Open) ===
                PracticeActivity.Open;
            return (
                <Hud>
                    <PracticeSearch home={home} />
                    <CancelSearchItem model={model} />
                    {isOpenPlay ? <PracticeScreen model={model} /> : null}
                </Hud>
            );
        }
        case MenuScreen.Assembling:
            //  The court shows while the party loads in. The engine's
            //  loading screen covers each page until its first frame, and
            //  the engine's menu keeps Leave match for the way back.
            return model.leaveMatch === null ? null : (
                <LeaveMatchItem model={model} cost={model.leaveMatch} />
            );
        case MenuScreen.GoingHome:
            //  The pane takes the input, so a pad reaches Try again.
            return (
                <Hud>
                    <MenuPane slot={Slot.Center}>
                        <Stack gap={Gap.Small}>
                            {model.lastMatch ? (
                                <Text size="lg">{model.lastMatch}</Text>
                            ) : null}
                            {model.ratingChange ? (
                                <Text size="sm">{model.ratingChange}</Text>
                            ) : null}
                            {model.leftEarly ? (
                                <Text size="sm">{model.leftEarly}</Text>
                            ) : null}
                            <Text>{model.notice ?? menuWords.goingHome}</Text>
                            {model.isHomeRefused ? (
                                <Button
                                    variant={ButtonVariant.Accent}
                                    onPress={() =>
                                        model.press(MenuAction.GoHome)
                                    }
                                >
                                    {menuWords.goHomeAgain}
                                </Button>
                            ) : null}
                        </Stack>
                    </MenuPane>
                </Hud>
            );
    }
}
