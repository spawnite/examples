import {
    Align,
    Button,
    ButtonVariant,
    formatHudLength,
    Gap,
    Heading,
    isMotionReduced,
    Justify,
    Modal,
    ModalVariant,
    RoomStatus,
    Row,
    sendCommand,
    Stack,
    takeInput,
    Text,
    useCoarsePointer,
    useRoom,
    useSettings,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import {
    CommandStatus,
    DownedTrait,
    isAuthoritative,
    readLocalCharacter,
    readLocalPlayer,
    readPlayerId,
    type World,
} from "@spawnite/engine/core";
import {
    useCallback,
    useEffect,
    useEffectEvent,
    useRef,
    useState,
} from "react";
import { create } from "zustand";
import { deep } from "../deep/deep.plugin";
import { findHomeLantern } from "../deep/knockout";
import {
    readFreeRespawnRemainingSeconds,
    readRespawnMode,
    respawnHoldSeconds,
    RespawnMode,
    RespawnRefusal,
} from "../deep/respawn";
import { findPlayerGroup } from "../group/group";
import { useGroupPanel } from "../group/GroupPanel";
import { useLanternPanel } from "../lantern/LanternPanel";
import { PressArea } from "../lantern/PressArea";
import { HitFlash, useMapScreen } from "../map/MapScreen";
import { readNightKnobs } from "../night/knobs";
import { LitCard } from "./Card";
import { useLadderScreen } from "./LadderScreen";

//  Last Light's own confirm card for the Esc menu's Respawn row: holds for
//  three seconds by mouse, touch or Space with a circular progress ring,
//  cancels on early release, focus change, blur or a rule change, closes
//  on the engine's `cancel` through its Modal, and keeps holding through non-lethal damage so a stuck player under attack
//  can still get out.

const holdDurationMs = respawnHoldSeconds * 1_000;
const ringRadius = 16;
const ringCircumference = 2 * Math.PI * ringRadius;
const dialogClass = "ll-respawn-dialog";
const holdButtonClass = "ll-respawn-button";

/** Whether this page has a room connection that is not currently `Joined`.
 *  Single-player worlds (`isAuthoritative`) leave `useRoom` at `Closed`. */
function isRoomDisconnected(world: World, status: RoomStatus): boolean {
    if (status === RoomStatus.Joined) return false;
    if (status === RoomStatus.Closed) return !isAuthoritative(world);
    return true;
}

const disconnectedNotice = "Connection lost. Hold again once reconnected.";

/** The Esc menu row's label for `mode`. */
export function readRespawnRowLabel(mode: RespawnMode): string {
    return mode === RespawnMode.Free || mode === RespawnMode.PineFight
        ? "Respawn: keep everything"
        : "Respawn: your cargo drops here";
}

/** State of the Respawn confirm card and the live mode for the Esc menu row. */
export interface RespawnConfirmState {
    isOpen: boolean;
    /** Active respawn mode while the local player stands alive, else null. */
    mode: RespawnMode | null;
}

/** Store for the Respawn confirm card and the Esc menu row's live mode. */
export const useRespawnConfirm = create<RespawnConfirmState>(() => ({
    isOpen: false,
    mode: null,
}));

/** Opens the Respawn confirm card. */
export function openRespawnConfirm() {
    useRespawnConfirm.setState({ isOpen: true });
}

/** Closes the Respawn confirm card. */
export function closeRespawnConfirm() {
    useRespawnConfirm.setState({ isOpen: false });
}

/** Live facts the confirm card needs for the local standing player. */
interface RespawnCardFacts {
    mode: RespawnMode;
    place: string;
    remainingSeconds: number;
    pineStandSeconds: number;
    pineStandHealth: number;
}

/** Reads the local standing player's respawn mode, or null if unavailable or down. */
function readStandingMode(world: World): RespawnMode | null {
    const player = readLocalPlayer(world);
    const character = readLocalCharacter(world);
    if (!player || !character || character.has(DownedTrait)) return null;
    return readRespawnMode(world, player, character);
}

/** Reads where a standing player will stand up on respawn. */
function readRespawnPlace(world: World): string {
    const player = readLocalPlayer(world);
    if (!player) return "at the valley start";
    const home = findHomeLantern(world, player);
    if (home?.isLit) return "at your home lantern";
    if (home || findPlayerGroup(world, readPlayerId(player)))
        return "at the Pine";
    return "at the valley start";
}

/** Reads all live facts for the open confirm card, or null if down. */
function readCardFacts(world: World): RespawnCardFacts | null {
    const player = readLocalPlayer(world);
    const character = readLocalCharacter(world);
    if (!player || !character || character.has(DownedTrait)) return null;
    const mode = readRespawnMode(world, player, character);
    const { outsideStand } = readNightKnobs(world);
    return {
        mode,
        place: readRespawnPlace(world),
        remainingSeconds: Math.ceil(
            readFreeRespawnRemainingSeconds(world, player),
        ),
        pineStandSeconds: outsideStand.seconds,
        pineStandHealth: outsideStand.health,
    };
}

/** Formats remaining cooldown seconds as compact hours and minutes. */
function formatCooldown(seconds: number): string {
    if (seconds <= 60) return `${Math.max(1, seconds)} s`;
    const totalMinutes = Math.ceil(seconds / 60);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (hours <= 0) return `${totalMinutes} min`;
    return minutes > 0 ? `${hours} h ${minutes} min` : `${hours} h`;
}

/** Consequence sentence shown inside the confirm card for `facts`. */
function readCardLine({
    mode,
    place,
    remainingSeconds,
    pineStandSeconds,
    pineStandHealth,
}: RespawnCardFacts): string {
    switch (mode) {
        case RespawnMode.Free:
            return `Stand ${place} at full health with everything you carry. One free respawn every 4 hours.`;
        case RespawnMode.ValleyDrop:
            return `Stand ${place}. Your cargo drops here in a bag only you can open for 10 minutes, running crafts cancel, and tools and gear stay. Free respawn in ${formatCooldown(remainingSeconds)}.`;
        case RespawnMode.DeepDrop:
            return `Stand ${place}. Your cargo drops here in a bag your group can open for 10 minutes, running crafts cancel if you carry cargo, and tools and gear stay.`;
        case RespawnMode.PvpDrop:
            return `Stand ${place}. Your cargo drops here in a bag anyone can open for 10 minutes, running crafts cancel if you carry cargo, and tools and gear stay.`;
        case RespawnMode.HomeNight:
            return "You go down in this night's arena, cargo drops here, and running crafts cancel if you carry cargo. Your free respawn is not spent.";
        case RespawnMode.PineFight:
            return `You fall in the Pine fight, keep your bag, and stand at the Pine in ${pineStandSeconds} s at ${pineStandHealth} health.`;
    }
}

/** Whether `mode` drops the player's cargo on respawn. */
function isCargoDroppingMode(mode: RespawnMode): boolean {
    return (
        mode === RespawnMode.ValleyDrop ||
        mode === RespawnMode.DeepDrop ||
        mode === RespawnMode.PvpDrop ||
        mode === RespawnMode.HomeNight
    );
}

/** Circular SVG progress ring drawn inside the hold button. */
function HoldRing({
    progress,
    isHolding,
}: {
    progress: number;
    isHolding: boolean;
}) {
    const offset = ringCircumference * (1 - progress);
    const secondsLeft = Math.max(
        1,
        Math.ceil((1 - progress) * respawnHoldSeconds),
    );
    return (
        <Text className="ll-respawn-ring" aria-hidden>
            <svg
                viewBox="0 0 40 40"
                className="ll-respawn-ring-svg"
                aria-hidden
            >
                <circle
                    cx="20"
                    cy="20"
                    r={ringRadius}
                    fill="none"
                    stroke="currentColor"
                    strokeOpacity={0.25}
                    strokeWidth={3.2}
                />
                <circle
                    cx="20"
                    cy="20"
                    r={ringRadius}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={3.2}
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={offset}
                    transform="rotate(-90 20 20)"
                />
            </svg>
            <Text className="ll-number ll-respawn-ring-count" aria-hidden>
                {isHolding ? secondsLeft : `${respawnHoldSeconds} s`}
            </Text>
        </Text>
    );
}

/** Content of the open Respawn confirm card. */
function RespawnCardContent({ facts }: { facts: RespawnCardFacts }) {
    const world = useWorld();
    const isTouch = useCoarsePointer();
    const [isHolding, setIsHolding] = useState(false);
    const [progress, setProgress] = useState(0);
    const [notice, setNotice] = useState<string | null>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    const startedAtRef = useRef<number | null>(null);
    const holdModeRef = useRef<RespawnMode | null>(null);
    const modeRef = useRef<RespawnMode>(facts.mode);
    modeRef.current = facts.mode;
    const timerRef = useRef<number | null>(null);
    const frameRef = useRef<number | null>(null);
    const sentRef = useRef(false);
    const mountedRef = useRef(true);

    const stopTimers = useCallback(() => {
        if (timerRef.current !== null) {
            window.clearTimeout(timerRef.current);
            timerRef.current = null;
        }
        if (frameRef.current !== null) {
            window.cancelAnimationFrame(frameRef.current);
            frameRef.current = null;
        }
        startedAtRef.current = null;
        holdModeRef.current = null;
    }, []);

    const cancelHold = useCallback(() => {
        stopTimers();
        setIsHolding(false);
        setProgress(0);
    }, [stopTimers]);

    const completeHold = useCallback(() => {
        if (sentRef.current) return;
        if (isRoomDisconnected(world, useRoom.getState().status)) {
            cancelHold();
            setNotice(disconnectedNotice);
            return;
        }
        sentRef.current = true;
        const confirmedMode = holdModeRef.current ?? modeRef.current;
        stopTimers();
        setIsHolding(false);
        setProgress(1);
        void sendCommand(world, deep.commands.respawn, {
            mode: confirmedMode,
        }).then(
            (result) => {
                if (!mountedRef.current) return;
                if (
                    result.status === CommandStatus.Refused &&
                    result.reason === RespawnRefusal.Changed
                ) {
                    sentRef.current = false;
                    setProgress(0);
                    setNotice("Rules changed. Hold again to confirm.");
                    return;
                }
                closeRespawnConfirm();
            },
            () => {
                if (mountedRef.current) {
                    closeRespawnConfirm();
                }
            },
        );
    }, [cancelHold, stopTimers, world]);

    const startHold = useCallback(() => {
        if (sentRef.current || startedAtRef.current !== null) return;
        if (isRoomDisconnected(world, useRoom.getState().status)) {
            setNotice(disconnectedNotice);
            return;
        }
        const startedAt = performance.now();
        startedAtRef.current = startedAt;
        holdModeRef.current = modeRef.current;
        setNotice(null);
        setIsHolding(true);
        setProgress(0);
        timerRef.current = window.setTimeout(
            () => completeHold(),
            holdDurationMs,
        );
        const tick = () => {
            if (startedAtRef.current === null) return;
            const next = Math.min(
                (performance.now() - startedAtRef.current) / holdDurationMs,
                1,
            );
            setProgress(next);
            if (next < 1) frameRef.current = window.requestAnimationFrame(tick);
        };
        frameRef.current = window.requestAnimationFrame(tick);
    }, [completeHold, world]);

    //  Cancel any pending hold on unmount (such as disconnect or going down).
    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            stopTimers();
        };
    }, [stopTimers]);

    //  Cancel an active hold immediately when a room socket drops away from
    //  `Joined`, even if the same seat reconnects before the three seconds
    //  expire while this card stays mounted.
    useEffect(() => {
        return useRoom.subscribe((next, prev) => {
            if (
                prev.status === RoomStatus.Joined &&
                next.status !== RoomStatus.Joined &&
                startedAtRef.current !== null
            ) {
                cancelHold();
                setNotice(disconnectedNotice);
            }
        });
    }, [cancelHold]);

    //  If the governing rule changes mid-hold (for example moving into PvP,
    //  a home night starting, or the free clock changing), cancel the hold so
    //  the player confirms the active rule explicitly. Non-lethal damage leaves
    //  `facts.mode` unchanged and does not cancel the hold.
    useEffect(() => {
        if (
            holdModeRef.current !== null &&
            facts.mode !== holdModeRef.current
        ) {
            cancelHold();
            setNotice("Rules changed. Hold again to confirm.");
        }
    }, [facts.mode, cancelHold]);

    useEffect(() => {
        const rise = isMotionReduced(useSettings.getState())
            ? "none"
            : `translateY(${formatHudLength(8)})`;
        rootRef.current?.animate?.(
            [
                { opacity: 0, transform: rise },
                { opacity: 1, transform: "none" },
            ],
            { duration: 150, easing: "ease-out" },
        );
    }, []);

    const onKey = useEffectEvent((event: KeyboardEvent) => {
        if (event.ctrlKey || event.altKey || event.metaKey) return false;
        if (
            event.target instanceof Element &&
            event.target.closest("dialog") !== null &&
            event.target.closest(`.${dialogClass}`) === null
        )
            return false;
        if (event.code !== "Space") return false;
        //  Let Space press a Tab-focused button other than the hold button
        //  (such as Cancel) instead of starting a respawn hold.
        if (
            event.target instanceof HTMLButtonElement &&
            !event.target.classList.contains(holdButtonClass)
        )
            return false;
        if (!event.repeat) startHold();
        return true;
    });
    useEffect(
        () =>
            takeInput({
                onKey: (event) => onKey(event),
                onCancel: closeRespawnConfirm,
            }),
        [],
    );

    const onLetGo = useEffectEvent(() => cancelHold());
    useEffect(() => {
        const onKeyUp = (event: KeyboardEvent) => {
            if (event.code === "Space") onLetGo();
        };
        const onBlur = () => onLetGo();
        const onFocusIn = (event: FocusEvent) => {
            if (
                event.target instanceof HTMLButtonElement &&
                !event.target.classList.contains(holdButtonClass)
            )
                onLetGo();
        };
        window.addEventListener("keyup", onKeyUp, true);
        window.addEventListener("blur", onBlur);
        window.addEventListener("focusin", onFocusIn, true);
        return () => {
            window.removeEventListener("keyup", onKeyUp, true);
            window.removeEventListener("blur", onBlur);
            window.removeEventListener("focusin", onFocusIn, true);
        };
    }, []);

    const isDanger = isCargoDroppingMode(facts.mode);

    return (
        <>
            <Stack
                gap={Gap.None}
                align={Align.Center}
                justify={Justify.Center}
                className="ll-respawn-wrap"
            >
                <LitCard
                    ref={rootRef}
                    width={520}
                    padding={[28, 30, 24]}
                    label="Respawn"
                    className={`ll-respawn-card${isDanger ? " ll-respawn-danger" : ""}`}
                >
                    <Heading level={2} className="ll-display ll-respawn-title">
                        Respawn
                    </Heading>
                    <Text className="ll-body ll-respawn-line">
                        {readCardLine(facts)}
                    </Text>
                    <Stack gap={Gap.None} role="status">
                        {notice && (
                            <Text className="ll-label ll-respawn-notice">
                                {notice}
                            </Text>
                        )}
                    </Stack>
                    <PressArea
                        className="ll-respawn-hold"
                        onPressStart={startHold}
                        onPressEnd={cancelHold}
                        onContextMenu={() => undefined}
                    >
                        <Button
                            variant={ButtonVariant.Plain}
                            label="Hold to respawn"
                            keyShortcuts="Space"
                            className={`ll-action ${holdButtonClass}${isDanger ? " ll-respawn-button-danger" : ""}${isHolding ? " ll-held" : ""}`}
                            classNames={{ icon: "ll-action-face" }}
                            onPress={() => undefined}
                        >
                            <HoldRing
                                progress={progress}
                                isHolding={isHolding}
                            />
                            {!isTouch && <Text className="ll-key">Space</Text>}
                            <Text className="ll-respawn-button-label">
                                Hold to respawn
                            </Text>
                        </Button>
                    </PressArea>
                    <svg
                        className="sr-only"
                        role="progressbar"
                        aria-label="Respawn hold progress"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(progress * 100)}
                    />
                    <Row
                        gap={Gap.None}
                        justify={Justify.Between}
                        align={Align.Center}
                        className="ll-respawn-foot"
                    >
                        <Button
                            variant={ButtonVariant.Plain}
                            label="Cancel"
                            className="ll-quiet"
                            classNames={{ icon: "ll-action-face" }}
                            onPress={closeRespawnConfirm}
                        >
                            Cancel
                        </Button>
                    </Row>
                </LitCard>
            </Stack>
            <HitFlash />
        </>
    );
}

/** Reads the open confirm card's live facts while mounted. */
function OpenRespawnConfirm() {
    const facts = useWorldRead(readCardFacts);
    useEffect(() => {
        if (!facts) closeRespawnConfirm();
    }, [facts]);
    return facts && <RespawnCardContent facts={facts} />;
}

/** Syncs the Esc menu's Respawn row state and shows the 3-second hold
 *  confirm card when opened from the Esc menu. */
export function RespawnConfirm() {
    const world = useWorld();
    const isOpen = useRespawnConfirm((state) => state.isOpen);
    const mode = useWorldRead(readStandingMode);

    useEffect(() => {
        useRespawnConfirm.setState((state) => {
            if (mode === null && state.isOpen)
                return { mode: null, isOpen: false };
            if (state.mode === mode) return state;
            return { mode };
        });
    }, [mode]);

    //  Clear state on world change or unmount.
    useEffect(
        () => () => useRespawnConfirm.setState({ isOpen: false, mode: null }),
        [world],
    );

    useEffect(() => {
        if (!isOpen) return;
        useMapScreen.setState({ isOpen: false });
        useGroupPanel.setState({ isOpen: false });
        useLanternPanel.setState({ lantern: null });
        useLadderScreen.setState({ isOpen: false, level: null, refusal: null });
        const stops = [
            useMapScreen.subscribe(
                (state) => state.isOpen && closeRespawnConfirm(),
            ),
            useGroupPanel.subscribe(
                (state) => state.isOpen && closeRespawnConfirm(),
            ),
            useLanternPanel.subscribe(
                (state) => state.lantern !== null && closeRespawnConfirm(),
            ),
            useLadderScreen.subscribe(
                (state) => state.isOpen && closeRespawnConfirm(),
            ),
        ];
        return () => stops.forEach((stop) => stop());
    }, [isOpen]);

    return (
        <Modal
            open={isOpen}
            title="Respawn"
            variant={ModalVariant.Bare}
            onClose={closeRespawnConfirm}
            dialogClassName={`${dialogClass} !inset-0 !m-0 !h-dvh !max-h-none !w-screen !max-w-none !p-0 backdrop:bg-transparent`}
            className="relative size-full"
        >
            {isOpen && <OpenRespawnConfirm />}
        </Modal>
    );
}
