import {
    FocusEdge,
    FocusGroup,
    GamepadButton,
    Hud,
    takeCancel,
    takeInput,
    Text,
    useFreeCursor,
    useMenu,
} from "@spawnite/engine";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { privateWords } from "../../lobby/homeContent";
import type { StripView } from "../../lobby/searchStrip";
import { HomeAction, useHome } from "../../lobby/useHome";
import {
    HeadingRole,
    KeyHints,
    MainButton,
    MainState,
    MenuFoot,
    MenuFrame,
    MenuHeading,
    MenuLine,
    MenuPress,
    menuPresses,
    QuietButton,
    SearchStrip,
    SettingsButton,
    SegmentForm,
    Segmented,
    type SegmentOption,
} from "../kit/menu";
import { PrivateBotSkill } from "../../lobby/matchRoomRecord";
import { useIsPad } from "../home/HintBar";
import { Toasts, useToasts } from "../home/Toasts";
import { sideNames, teamClass } from "../teams";
import { isPartyAskShown, PartyAskKind, usePartyAsk } from "../party/partyAsk";
import { useIsLinked } from "../party/useIsLinked";
import { LeaveAsk } from "./LeaveAsk";
import { StageGhosts } from "./StageGhosts";
import { StagePlates } from "./StagePlates";
import { focusHoveredPlate, isArrow, stepStageFocus } from "./stageFocus";
import { skillLabels, skillOrder, stageWords } from "./stageWords";
import { StageLeaveWay } from "./stageModel";
import { usePrivateStage, type PrivateStage } from "./usePrivateStage";
import "./privateStage.css";

//  The private match's setup as a staged view of the beach court: both
//  sides' cars side-on with the net between them, a plate on each, a
//  ghost car on each seat a bot will take, and the bar of this page's
//  controls along the bottom. The room parks the cars and the camera
//  frames them (`views/camera/privateStageCamera.ts`); this draws the rest.

/** The class the stage's root carries, which its focus is kept inside. */
const rootClass = "ss-stage";

/** Focuses the first open control of `selectors` inside the stage where
 *  the focus has fallen to the page or onto a closed control of the
 *  stage, and leaves it wherever else it stands, such as the chat or the
 *  Settings dialog. */
function keepFocus(root: Element | null, selectors: readonly string[]) {
    if (!root) return;
    const active = document.activeElement;
    const isLost =
        !active ||
        active === document.body ||
        (root.contains(active) &&
            (!(active instanceof HTMLButtonElement) || active.disabled));
    if (!isLost) return;
    for (const selector of selectors) {
        const button = root.querySelector<HTMLButtonElement>(
            `${selector}:not(:disabled)`,
        );
        if (button) {
            //  Drawn as focused whatever the last device, as the
            //  wireframe rings Start: a ring after a mouse press too.
            button.focus({ preventScroll: true, focusVisible: true });
            return;
        }
    }
}

/** The controls the focus comes back to, the first open one: Start for
 *  the leader, the other side's Join for a member. */
const focusOrder = [
    ".ss-stage-start button.ss-k-hit",
    ".ss-stage-join button",
    '.ss-stage-skill button[aria-checked="true"]',
    ".ss-stage-leave button",
    "button",
] as const;

/** Whether the stage is in front for a shortcut: no menu, Settings or
 *  party ask over it, the ask wherever the focus went, and no text field
 *  or dialog holding the focus. */
function isStageInFront(): boolean {
    const menu = useMenu.getState();
    if (menu.open || menu.settingsOpen || isPartyAskShown()) return false;
    const active = document.activeElement;
    if (!active || active === document.body) return true;
    return (
        !active.closest("dialog") &&
        !(active instanceof HTMLInputElement) &&
        !(active instanceof HTMLTextAreaElement) &&
        !(active instanceof HTMLElement && active.isContentEditable)
    );
}

/** The home's Invite, which the stage offers while a seat is open. */
export interface StageInvite {
    /** Whether the link to the platform is up, so the sheet can open. */
    isEnabled: boolean;
}

/** What the stage's screen draws, apart from the hooks that read it. */
export interface StageScreenProps {
    model: PrivateStage;
    strip: StripView | null;
    /** Null with the lobby full. */
    invite: StageInvite | null;
    /** The last press's sentence, such as a failed invite, or null. */
    notice: string | null;
    onCancelSearch: () => void;
    onInvite: () => void;
    onSettings: () => void;
}

/** The setup's screen over the court for `model`: the layout alone, so
 *  a test or a proof draws any state of it. */
export function StageScreen({
    model,
    strip,
    invite,
    notice,
    onCancelSearch,
    onInvite,
    onSettings,
}: StageScreenProps) {
    const { stage } = model;
    const { bar } = stage;
    const toasts = useToasts();
    useFreeCursor();
    useEffect(() => takeInput(), []);

    //  The way out asks once: the leader's while a friend is in the lobby,
    //  a member's always, since the party is left behind. A member's is
    //  the page's one Leave party ask.
    const [isAsking, setIsAsking] = useState(false);
    const { way, isConfirmed } = bar.leave;
    const openAsk = usePartyAsk((ask) => ask.openAsk);
    const openPartyAsk = () => openAsk({ kind: PartyAskKind.LeaveParty });
    const isWaiting = !model.isPressOpen;
    //  A member's Leave party opens the party's ask, which a page that
    //  lost its link never shows, so the way out hides with it.
    const isLinked = useIsLinked();
    const canLeave = way !== StageLeaveWay.LeaveParty || isLinked;
    const leaveRef = useRef({
        back: model.back,
        openParty: openPartyAsk,
        way,
        isConfirmed,
        isWaiting,
    });
    leaveRef.current = {
        back: model.back,
        openParty: openPartyAsk,
        way,
        isConfirmed,
        isWaiting,
    };
    const go = useCallback(() => leaveRef.current.back(), []);
    //  While another press waits, the leader's Leave goes to the gate,
    //  which holds it, rather than open an ask whose answer the gate would
    //  drop. A member's goes to their own lobby, which no press holds.
    const leave = useCallback(() => {
        const now = leaveRef.current;
        if (now.way === StageLeaveWay.LeaveParty) return now.openParty();
        if (now.isConfirmed && !now.isWaiting) setIsAsking(true);
        else go();
    }, [go]);
    const stay = useCallback(() => setIsAsking(false), []);
    const leaveNow = useCallback(() => {
        setIsAsking(false);
        go();
    }, [go]);
    //  The ask closes when it no longer applies, as when the friend leaves
    //  or leadership moves.
    useEffect(() => {
        if (!isConfirmed) setIsAsking(false);
    }, [isConfirmed]);
    useEffect(() => setIsAsking(false), [way]);

    useEffect(
        () => (canLeave ? takeCancel(leave) : undefined),
        [canLeave, leave],
    );

    //  Switch side on S and the pad's X, and Invite on I and the pad's Y,
    //  as on the home. The search strip's Cancel keeps the pad's X while
    //  it shows, as the strip owns its binding.
    //  A skill pick shows at once, but the room must answer it before
    //  a switch can go through. Keep the hint and both shortcuts in step.
    const canSwitch = model.isPressOpen && bar.side.canSwitch;
    const shortcuts = {
        switchSide() {
            if (!canSwitch) return false;
            model.switchSide();
            return true;
        },
        canCancel: strip?.canCancel ?? false,
        canInvite: invite?.isEnabled ?? false,
        onCancelSearch,
        onInvite,
    };
    const keysRef = useRef(shortcuts);
    keysRef.current = shortcuts;
    useEffect(
        () =>
            takeInput({
                onKey: (event) => {
                    if (event.type !== "keydown") return;
                    if (event.ctrlKey || event.altKey || event.metaKey)
                        return false;
                    if (!isStageInFront()) return false;
                    //  A held arrow walks on, as a held d-pad does.
                    if (stepStageFocus(event.key)) return true;
                    //  From the page, as after a chat line sent with
                    //  Enter, an arrow comes back to Start or Join.
                    const active = document.activeElement;
                    if (
                        isArrow(event.key) &&
                        (!active || active === document.body)
                    ) {
                        keepFocus(
                            document.querySelector(`.${rootClass}`),
                            focusOrder,
                        );
                        return true;
                    }
                    if (event.repeat) return;
                    const keys = keysRef.current;
                    if (event.code === menuPresses[MenuPress.SwitchSide].code)
                        return keys.switchSide();
                    if (event.code === menuPresses[MenuPress.Invite].code) {
                        if (keys.canInvite) keys.onInvite();
                        return keys.canInvite;
                    }
                    if (
                        event.code === menuPresses[MenuPress.CancelSearch].code
                    ) {
                        if (keys.canCancel) keys.onCancelSearch();
                        return keys.canCancel;
                    }
                    return false;
                },
                onGamepad: (button) => {
                    const keys = keysRef.current;
                    if (!isStageInFront()) return false;
                    if (button === GamepadButton.North) {
                        if (keys.canInvite) keys.onInvite();
                        return keys.canInvite;
                    }
                    if (button !== GamepadButton.West) return false;
                    if (keys.canCancel) {
                        keys.onCancelSearch();
                        return true;
                    }
                    return keys.switchSide();
                },
            }),
        [],
    );

    //  The focus comes back to an open control, Start for the leader and
    //  Join for a member, when it falls off the stage: on entry,
    //  when a side fills or when leadership moves.
    useEffect(() => {
        keepFocus(document.querySelector(`.${rootClass}`), focusOrder);
    });
    //  A press on the court or on the stage's bare plate moves the focus to
    //  the page, from a control of the stage or from the chat's field, and
    //  draws nothing again, so the focus comes back on the next frame,
    //  once the press has moved it, rather than at the stage's next draw.
    //  A chat line sent with Enter leaves the focus on the page, so a
    //  second Enter never lands on Start.
    useEffect(() => {
        let frame = 0;
        const pressed = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
                if (isStageInFront())
                    keepFocus(
                        document.querySelector(`.${rootClass}`),
                        focusOrder,
                    );
            });
        };
        document.addEventListener("pointerdown", pressed, { capture: true });
        return () => {
            document.removeEventListener("pointerdown", pressed, {
                capture: true,
            });
            cancelAnimationFrame(frame);
        };
    }, []);

    //  A pointer over a plate takes the focus only while the stage is in
    //  front, never from a text field, Settings or the menu.
    useEffect(() => {
        const hovered = (event: PointerEvent) => {
            if (isStageInFront()) focusHoveredPlate(event);
        };
        document.addEventListener("pointerover", hovered);
        return () => document.removeEventListener("pointerover", hovered);
    }, []);

    //  A friend who lands in the setup is named with the side they took,
    //  and a failed invite says why, each once as a toast.
    const { show } = toasts;
    useEffect(() => {
        if (notice) show(notice);
    }, [notice, show]);
    const arrivalKey = model.arrivals
        .map((arrival) => `${arrival.id}\t${arrival.name}\t${arrival.side}`)
        .join("\n");
    const shownRef = useRef(new Set<string>());
    //  The list is rebuilt each draw, so its words decide when it changed.
    const arrivalsRef = useRef(model.arrivals);
    arrivalsRef.current = model.arrivals;
    useEffect(() => {
        for (const arrival of arrivalsRef.current) {
            if (!arrival.side || shownRef.current.has(arrival.id)) continue;
            shownRef.current.add(arrival.id);
            show(stageWords.joinedSide(arrival.name, sideNames[arrival.side]));
        }
    }, [arrivalKey, show]);

    const isPad = useIsPad();
    const showSwitch = canSwitch && !(isPad && shortcuts.canCancel);
    const hints = stage.hints.filter(
        ({ press }) => press !== MenuPress.SwitchSide || showSwitch,
    );
    return (
        <Text as="div" className={`ss-home ss-k-scope ${rootClass}`}>
            {strip ? (
                <Text as="div" className="ss-stage-strip">
                    <SearchStrip strip={strip} onCancel={onCancelSearch} />
                </Text>
            ) : null}
            <MenuFrame className="ss-stage-frame">
                <Text as="header" className="ss-stage-title">
                    <MenuHeading role={HeadingRole.Page}>
                        {privateWords.title}
                    </MenuHeading>
                    <MenuLine>{privateWords.line}</MenuLine>
                </Text>
                <Text as="div" className="ss-stage-settings-button">
                    <SettingsButton onPress={onSettings} />
                </Text>
                {stage.sides.map((side) => (
                    <Text
                        as="div"
                        key={side.side}
                        className={`ss-stage-head is-${side.side} ${teamClass[side.side]}`}
                    >
                        <Text className="ss-stage-head-name">
                            {sideNames[side.side]}
                        </Text>
                        {side.canJoin ? (
                            <Text as="div" className="ss-stage-join">
                                <QuietButton
                                    label={stageWords.join}
                                    spokenName={stageWords.joinSide(
                                        sideNames[side.side],
                                    )}
                                    isCompact
                                    onPress={model.switchSide}
                                />
                            </Text>
                        ) : null}
                    </Text>
                ))}
                <StageSettings model={model} />
                <Text as="div" className="ss-stage-actions">
                    {canLeave ? (
                        <Text as="div" className="ss-stage-leave">
                            <QuietButton
                                label={bar.leave.label}
                                onPress={leave}
                            />
                        </Text>
                    ) : null}
                    <StageStart model={model} />
                </Text>
                <Text as="div" className="ss-stage-hints">
                    {/*  Leave's own press, with the question it asks. */}
                    <MenuFoot
                        backLabel={stageWords.back}
                        onBack={canLeave ? leave : null}
                    >
                        <KeyHints hints={hints} />
                    </MenuFoot>
                </Text>
            </MenuFrame>
            <Toasts toasts={toasts.list} />
            {/*  A member's is the page's one Leave party ask, which the
                lobby's menu draws. */}
            <LeaveAsk
                isOpen={isAsking && way === StageLeaveWay.EndForParty}
                title={bar.leave.ask}
                leaveLabel={bar.leave.askLeave}
                detail={privateWords.leaveDetail}
                onLeave={leaveNow}
                onStay={stay}
            />
        </Text>
    );
}

/** The bots' skill in the lower left, its value between two arrows,
 *  and the line that says why a press is held. */
function StageSettings({ model }: { model: PrivateStage }) {
    const { bar } = model.stage;
    //  The note holds a pending press or a refusal alone: Start says why
    //  it is held beside itself.
    const note = bar.status;
    return (
        <Text as="div" className="ss-stage-settings">
            <Text as="output" className="ss-stage-note">
                {note}
            </Text>
            <Text as="div" className="ss-stage-skill">
                {/*  The pad's Left past Rookie or Right past Pro keeps the
                     focus on the value, as the keys' step does. */}
                <FocusGroup
                    edges={{ left: FocusEdge.Stop, right: FocusEdge.Stop }}
                >
                    <Segmented
                        label={privateWords.botSkill}
                        options={skillOptions}
                        value={bar.skill.shown}
                        onChange={(skill) => model.chooseSkill(skill)}
                        readOnly={
                            bar.skill.picker === null
                                ? null
                                : { who: bar.skill.picker }
                        }
                        form={SegmentForm.Stepper}
                        isCompact
                    />
                </FocusGroup>
            </Text>
        </Text>
    );
}

/** Start for the leader, the one main button, or a member's wait. */
function StageStart({ model }: { model: PrivateStage }) {
    const { bar } = model.stage;
    if (bar.start) {
        const props = bar.start.isEnabled
            ? ({ state: MainState.Ready } as const)
            : ({
                  state: MainState.Locked,
                  reason: bar.start.reason ?? privateWords.start,
              } as const);
        return (
            <Text as="div" className="ss-stage-start">
                <MainButton
                    label={privateWords.start}
                    onPress={model.start}
                    {...props}
                />
            </Text>
        );
    }
    if (!bar.waiting) return null;
    return (
        <Text as="p" className="ss-stage-wait">
            {privateWords.waitingFor}{" "}
            <Text className="ss-stage-wait-name">{bar.waiting.leaderName}</Text>{" "}
            {privateWords.toStart}
        </Text>
    );
}

const skillOptions: readonly SegmentOption<PrivateBotSkill>[] = skillOrder.map(
    (skill) => ({ value: skill, label: skillLabels[skill] }),
);

/** The scene's part of the stage: each seat's plate and each bot seat's
 *  ghost car. */
export function StageScene({
    model,
    invite,
    onInvite,
}: {
    model: PrivateStage;
    invite: StageInvite | null;
    onInvite: () => void;
}) {
    const seats = model.stage.sides.flatMap((side) => side.seats);
    return (
        <>
            <StagePlates
                seats={seats}
                cars={model.cars}
                invite={invite}
                onInvite={onInvite}
            />
            <Suspense fallback={null}>
                <StageGhosts seats={seats} />
            </Suspense>
        </>
    );
}

/** The private match's setup for this page, under the lobby's
 *  `PrivateSetup` view. */
export function PrivateSetupStage() {
    const model = usePrivateStage();
    const home = useHome();
    const onInvite = () => home.press(HomeAction.Invite);
    return (
        <>
            <Hud>
                <StageScreen
                    model={model}
                    strip={home.strip}
                    invite={home.invite}
                    notice={home.notice}
                    onCancelSearch={() => home.press(HomeAction.CancelSearch)}
                    onInvite={onInvite}
                    onSettings={() => useMenu.getState().openSettings()}
                />
            </Hud>
            <StageScene
                model={model}
                invite={home.invite}
                onInvite={onInvite}
            />
        </>
    );
}
