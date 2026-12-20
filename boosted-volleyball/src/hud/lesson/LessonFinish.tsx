import {
    Heading,
    Modal,
    ModalVariant,
    Text,
    takeCancel,
    useWorldRead,
} from "@spawnite/engine";
import { CommandStatus, sendCommand, type World } from "@spawnite/engine/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { HomePage, useHomePage } from "../../lobby/homePage";
import { lobbies } from "../../lobby/lobby";
import {
    PrivateBotSkill,
    PrivateMatchRefusal,
    readPrivateMatch,
} from "../../lobby/matchRoomRecord";
import { readLobbyParty } from "../../lobby/party";
import { noteTutorialContest } from "../../lobby/tutorialContest";
import { lessonWords } from "../../practice/lessonWords";
import {
    MainButton,
    MainState,
    MenuPress,
    Plate,
    PlateKind,
    QuietButton,
} from "../kit/menu";
import { useHoldsPartyAsks } from "../party/partyAsk";
import { stageWords } from "../private/stageWords";

/** The normal private match, without asking a newcomer to pick sides or a tier.
 * Opening setup closes the lesson. If Start fails the setup stays playable. */
export async function startFirstBotMatch(world: World) {
    const record = readPrivateMatch(world);
    if (!record || readLobbyParty(world).memberIds.length !== 1)
        return PrivateMatchRefusal.Busy;
    const expectedEpoch = record.contestEpoch;
    const opened = await sendCommand(
        world,
        lobbies.commands.openPrivateMatchSetup,
        {},
    );
    if (opened.status !== CommandStatus.Accepted) {
        const reason = "reason" in opened ? opened.reason : null;
        return (
            Object.values(PrivateMatchRefusal).find(
                (value) => value === reason,
            ) ?? PrivateMatchRefusal.Busy
        );
    }
    const started = await sendCommand(
        world,
        lobbies.commands.startPrivateMatch,
        { botSkill: PrivateBotSkill.Rookie, expectedEpoch },
    );
    if (started.status === CommandStatus.Accepted)
        noteTutorialContest(world, expectedEpoch + 1);
    return null;
}

/** The court waits on the player's choice, even when the player skipped the last step. */
export function LessonFinish({
    world,
    onExit,
}: {
    world: World;
    onExit: () => void;
}) {
    useHoldsPartyAsks(true);
    const isSolo = useWorldRead(
        (current) => readLobbyParty(current).memberIds.length === 1,
    );
    const [isStarting, setIsStarting] = useState(false);
    const [refusal, setRefusal] = useState<PrivateMatchRefusal | null>(null);
    function play() {
        if (isStarting) return;
        setIsStarting(true);
        void startFirstBotMatch(world).then((reason) => {
            if (reason) {
                setRefusal(reason);
                setIsStarting(false);
            }
        });
    }
    function leave(page: HomePage) {
        if (isStarting) return;
        useHomePage.getState().setPage(page);
        onExit();
    }
    return (
        <LessonFinishView
            isSolo={isSolo}
            isStarting={isStarting}
            refusal={refusal}
            onPlay={play}
            onLeave={leave}
        />
    );
}

export function LessonFinishView({
    isSolo,
    isStarting,
    refusal,
    onPlay,
    onLeave,
}: {
    isSolo: boolean;
    isStarting: boolean;
    refusal: PrivateMatchRefusal | null;
    onPlay: () => void;
    onLeave: (page: HomePage) => void;
}) {
    const firstRef = useRef<HTMLButtonElement | null>(null);
    const markFirst = useCallback((button: HTMLButtonElement | null) => {
        firstRef.current = button;
        button?.setAttribute("autofocus", "");
        button?.focus({ preventScroll: true });
    }, []);
    const home = useCallback(() => onLeave(HomePage.Modes), [onLeave]);
    useEffect(() => takeCancel(home, { root: firstRef.current }), [home]);
    return (
        <Modal
            open
            variant={ModalVariant.Bare}
            title={lessonWords.ready}
            onCancel={home}
            dialogClassName="ss-dialog ss-k ss-lesson-finish-dialog"
            classNames={{ hint: "hidden" }}
        >
            <Plate
                kind={PlateKind.Ask}
                className="ss-lesson-finish ss-k-move-focus"
            >
                <Heading level={2} className="ss-lesson-ready">
                    {lessonWords.ready}
                </Heading>
                {refusal && (
                    <Text as="output">{stageWords.refusals[refusal]}</Text>
                )}
                {isSolo && (
                    <MainButton
                        ref={markFirst}
                        isCompact
                        label={lessonWords.play}
                        state={isStarting ? MainState.Busy : MainState.Ready}
                        onPress={onPlay}
                    />
                )}
                <QuietButton
                    ref={isSolo ? undefined : markFirst}
                    label={lessonWords.practice}
                    isBusy={isStarting}
                    onPress={() => onLeave(HomePage.Training)}
                />
                <QuietButton
                    label={lessonWords.home}
                    isBusy={isStarting}
                    shortcut={MenuPress.Back}
                    onPress={home}
                />
            </Plate>
        </Modal>
    );
}
