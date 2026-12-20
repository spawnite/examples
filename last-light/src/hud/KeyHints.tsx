import { useEffect, useState } from "react";
import {
    Align,
    DownedTrait,
    engineActions,
    formatHudLength,
    Hud,
    InputPrompt,
    Panel,
    Row,
    SettingKind,
    SettingRow,
    SettingsTab,
    Slot,
    Text,
    useCharacter,
    useCoarsePointer,
    useCursor,
    useDeviceSetting,
    useLoading,
    useMenu,
    useWorldRead,
    type PageActionHandle,
} from "@spawnite/engine";
import { inventory } from "@spawnite/engine/inventory";
import { groups } from "../group/groups.plugin";
import { lanterns } from "../lantern/lanterns.plugin";
import {
    freshStripClock,
    readStripLeftMs,
    tickStripClock,
    useKeyHints,
} from "./hintStrip";
import { useCardFlag } from "./openCard";
import { vitals, vitalsLabel } from "./StatusLine";
import { hudType } from "./type";

//  The keys of the menu and the windows, once a session at the foot of
//  the screen: at the first spawn the player controls, one line names
//  the menu, the group, the inventory, the map and the lantern's levels
//  for a few seconds of play, then fades whole, as Minecraft's first
//  toasts name the inventory's key. The Escape menu keeps each key on its
//  row after, and Settings, Controls lists them all.

/** Milliseconds the strip takes to fade once its seconds are spent. */
const fadeMilliseconds = 400;

/** HUD units between the strip and the screen's foot, over the notices
 *  the bottom's middle stands. */
const stripLift = 24;

/** The label's ink: the chat hint's, at 80%. */
const labelInk = "color-mix(in srgb, var(--hud-ink) 80%, transparent)";

/** One key and what it opens. */
function KeyHint({ input, label }: { input: PageActionHandle; label: string }) {
    return (
        <Row
            align={Align.Center}
            data-hint={label}
            style={{ gap: formatHudLength(8) }}
        >
            <Text style={hudType(15)}>
                <InputPrompt input={input} />
            </Text>
            <Text
                className={vitalsLabel}
                style={hudType(vitals.labelSize, labelInk)}
            >
                {label}
            </Text>
        </Row>
    );
}

/** Whether the player is in play: spawned, the cursor captured, with no
 *  loading screen, menu, open card or knockout over it. */
function useIsInPlay() {
    const character = useCharacter();
    const isCovered = useLoading((state) => state.covered);
    const isMenuOpen = useMenu((state) => state.open || state.settingsOpen);
    const isCaptured = useCursor((state) => state.captured);
    const card = useCardFlag();
    const isDowned = useWorldRead(() => !!character?.has(DownedTrait));
    return (
        !!character &&
        !isCovered &&
        !isMenuOpen &&
        isCaptured &&
        card === null &&
        !isDowned
    );
}

/** The strip: whether it stands, and whether it is fading out. It
 *  starts at the session's first controlled spawn, stands and runs in
 *  active play alone, and once its seconds are spent fades and never
 *  comes back on this page. */
function useStrip(isRunning: boolean) {
    const isDone = useKeyHints((state) => state.isStripDone);
    const finishStrip = useKeyHints((state) => state.finishStrip);
    const isInPlay = useIsInPlay();
    const [clock, setClock] = useState(freshStripClock);
    const [isFading, setIsFading] = useState(false);
    const hasStarted =
        clock.runsFromMs !== null || clock.leftMs < freshStripClock.leftMs;
    const isWanted = !isDone && (hasStarted || isInPlay);
    const isActive = isWanted && isRunning && isInPlay && !isFading;
    useEffect(() => {
        setClock((last) => tickStripClock(last, isActive, performance.now()));
    }, [isActive]);
    //  Wakes at the end of the run, to fade the strip.
    useEffect(() => {
        if (!isWanted || isFading) return;
        const atMs = performance.now();
        if (readStripLeftMs(clock, atMs) === 0) {
            setIsFading(true);
            return;
        }
        if (clock.runsFromMs === null) return;
        const timer = setTimeout(
            () =>
                setClock((last) =>
                    tickStripClock(last, true, performance.now()),
                ),
            Math.ceil(readStripLeftMs(clock, atMs)),
        );
        return () => clearTimeout(timer);
    }, [clock, isWanted, isFading]);
    useEffect(() => {
        if (!isFading) return;
        const timer = setTimeout(finishStrip, fadeMilliseconds);
        return () => clearTimeout(timer);
    }, [isFading, finishStrip]);
    //  Drawn only in play: a knockout's screen, a card or the menu stand
    //  where it would, and its clock holds under them.
    return { isShown: isWanted && isInPlay, isFading };
}

/** The session's strip of keys at the foot of the screen, and the
 *  Interface setting that hides it. The menu's rows keep their keys
 *  whatever the setting. */
export function KeyHints() {
    const [isShown, setShown] = useDeviceSetting("showShortcutHints", true);
    //  A touch screen draws the engine's Menu button and presses no key.
    const isTouch = useCoarsePointer();
    const isDrawn = isShown && !isTouch;
    const strip = useStrip(isDrawn);
    return (
        <>
            <SettingRow
                kind={SettingKind.Toggle}
                tab={SettingsTab.Interface}
                label="Show shortcut hints"
                description="Names the keys of the menu, the group, the inventory, the map and the lantern's levels for a few seconds as play starts. The menu lists each key either way."
                value={isShown}
                defaultValue={true}
                onChange={setShown}
            />
            {isDrawn && strip.isShown && (
                <Hud>
                    <Panel
                        slot={Slot.Bottom}
                        order={0}
                        className="ll-competes items-center"
                        style={{ margin: `0 0 ${formatHudLength(stripLift)}` }}
                    >
                        <Row
                            align={Align.Center}
                            role="group"
                            aria-label="Shortcut keys"
                            className="flex-wrap justify-center transition-opacity duration-[400ms] ease-out motion-reduce:transition-none"
                            style={{
                                gap: `${formatHudLength(6)} ${formatHudLength(22)}`,
                                opacity: strip.isFading ? 0 : 1,
                            }}
                        >
                            <KeyHint input={engineActions.menu} label="Menu" />
                            <KeyHint
                                input={groups.actions.open}
                                label="Group"
                            />
                            <KeyHint
                                input={inventory.actions.toggleInventory}
                                label="Inventory"
                            />
                            <KeyHint input={lanterns.actions.map} label="Map" />
                            <KeyHint
                                input={lanterns.actions.ladder}
                                label="Lantern levels"
                            />
                        </Row>
                    </Panel>
                </Hud>
            )}
        </>
    );
}
