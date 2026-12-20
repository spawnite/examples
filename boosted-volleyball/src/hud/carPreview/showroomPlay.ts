import type { ProductKey } from "@spawnite/engine";
import { createContext, use, type KeyboardEvent } from "react";
import { isDialogInFront } from "../home/dialog";
import { MenuPress, menuPresses } from "../kit/menu/press";
import {
    pointEffects,
    readPointEffectName,
} from "../../views/effects/pointEffectDefinitions";
import { screenControls, ScreenPress } from "../carShop/glyphs";
import { startBoost, useShowroom } from "./showroomState";
import { isStudioBusy } from "./studioOpening";

//  What the showroom's play button runs: the car's boost, or a point
//  effect by its product, or the stock effect where the key is null.

/** What the showroom plays. */
export enum PreviewPlay {
    Boost = "boost",
    Effect = "effect",
}

/** The play the showroom offers for the focused item. */
export type ShowroomPlay =
    | { kind: PreviewPlay.Boost }
    | { kind: PreviewPlay.Effect; effectKey: ProductKey | null };

/** Runs the play button's preview. */
export function runPlay(play: ShowroomPlay) {
    if (play.kind === PreviewPlay.Effect) {
        const effect = pointEffects[readPointEffectName(play.effectKey)];
        useShowroom.setState(({ effectCount }) => ({
            effectCount: effectCount + 1,
            effectUntil: performance.now() + 1000 * effect.seconds,
        }));
    } else startBoost();
}

/** The way each key turns the car. They leave the menu its arrows. */
const turnKeys: Readonly<Record<string, number>> = { KeyJ: -1, KeyL: 1 };

/** A tap turns for at least this long, ms, so the shortest press shows. */
const tapMs = 70;

interface KeyTurn {
    code: string;
    startedAt: number;
    /** When the turn stops, in page ms, or null while the key is down. */
    endsAt: number | null;
}

/** The turn keys down, the latest last, and a tap that still plays out. */
let keyTurns: KeyTurn[] = [];

/** Starts the turn of a J or L press and says whether it was one. The
 *  system's own repeat of a held key adds nothing. */
export function turnFromKey(event: globalThis.KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing)
        return false;
    const { code } = event;
    if (!(code in turnKeys)) return false;
    if (!event.repeat)
        keyTurns = [
            ...keyTurns.filter((turn) => turn.code !== code),
            { code, startedAt: performance.now(), endsAt: null },
        ];
    return true;
}

function releaseTurnKey(event: globalThis.KeyboardEvent) {
    const now = performance.now();
    keyTurns = keyTurns.map((turn) =>
        turn.code === event.code && turn.endsAt === null
            ? { ...turn, endsAt: Math.max(now, turn.startedAt + tapMs) }
            : turn,
    );
}

/** Stops every held turn key, until its next press. */
export function stopKeyTurn() {
    keyTurns = [];
}

/** The pages that follow the turn keys: two while one opens over another. */
let followers = 0;

/** Lets go of the turn keys wherever the focus stands, since a chat line or
 *  another window takes the key's release. Returns the undo.
 *
 *  The pages share one pair of listeners, which the last to go removes. A
 *  key held from the page before ends as the next one mounts. */
export function followTurnKeys() {
    stopKeyTurn();
    if (followers === 0) {
        window.addEventListener("keyup", releaseTurnKey, true);
        window.addEventListener("blur", stopKeyTurn);
    }
    followers += 1;
    return () => {
        followers -= 1;
        if (followers > 0) return;
        stopKeyTurn();
        window.removeEventListener("keyup", releaseTurnKey, true);
        window.removeEventListener("blur", stopKeyTurn);
    };
}

function isTyping() {
    return !!document.activeElement?.matches(
        'input:not([type="range"]), textarea, [contenteditable="true"]',
    );
}

/** The way the held key turns the car this frame, from -1 to 1. A dialog, a
 *  chat line or a studio that changes ends the turn. */
export function readKeyTurn() {
    if (keyTurns.length === 0) return 0;
    if (isDialogInFront() || isTyping() || isStudioBusy()) {
        stopKeyTurn();
        return 0;
    }
    const now = performance.now();
    keyTurns = keyTurns.filter(({ endsAt }) => endsAt === null || now < endsAt);
    return turnKeys[keyTurns.at(-1)?.code ?? ""] ?? 0;
}

/** Only the active Home strip offers Cancel to the number slider. */
export const CancelSearchContext = createContext<(() => void) | null>(null);

/** The engine sends a focused range its keys directly, past takeInput.
 * Keep the page's shortcuts here and leave the arrows to the browser. */
export function useSliderKey(play: ShowroomPlay, onEquip?: () => void) {
    const cancelSearch = use(CancelSearchContext);
    return (event: KeyboardEvent<HTMLInputElement>) => {
        if (
            event.repeat ||
            event.ctrlKey ||
            event.metaKey ||
            event.altKey ||
            event.nativeEvent.isComposing ||
            event.defaultPrevented ||
            isDialogInFront()
        )
            return;
        if (turnFromKey(event.nativeEvent)) event.preventDefault();
        else if (
            event.code === menuPresses[MenuPress.CancelSearch].code &&
            cancelSearch
        ) {
            event.preventDefault();
            cancelSearch();
        } else if (event.code === screenControls[ScreenPress.Preview].code) {
            event.preventDefault();
            runPlay(play);
        } else if (
            event.code === screenControls[ScreenPress.Select].code &&
            onEquip
        ) {
            event.preventDefault();
            onEquip();
        }
    };
}
