import { useEffect } from "react";
import { useMenu } from "@spawnite/engine";

/** The pointer whose press closed a panel, while its click is owed. */
let swallowed: { pointerId: number; token: number } | null = null;
let nextToken = 0;

const swallowClick = (event: MouseEvent) => {
    //  A key's activation counts no clicks, and another pointer's click
    //  is its own.
    if (event.detail === 0) return;
    if (
        event instanceof PointerEvent &&
        event.pointerId !== swallowed?.pointerId
    )
        return;
    event.stopPropagation();
    event.preventDefault();
};

const dropSwallow = () => {
    swallowed = null;
    window.removeEventListener("click", swallowClick, true);
    window.removeEventListener("pointerdown", hearNextPress, true);
    window.removeEventListener("pointerup", hearRelease, true);
    window.removeEventListener("pointercancel", hearRelease, true);
    window.removeEventListener("blur", dropSwallow);
};

//  A release outside the page reaches no listener, so the pointer's next
//  press starts a gesture of its own.
function hearNextPress(event: PointerEvent) {
    if (event.pointerId === swallowed?.pointerId) dropSwallow();
}

//  A browser fires a press's click in the task its release ends, so the
//  swallow ends one task after that pointer's release.
function hearRelease(event: PointerEvent) {
    if (!swallowed || event.pointerId !== swallowed.pointerId) return;
    const { token } = swallowed;
    setTimeout(() => {
        if (swallowed?.token === token) dropSwallow();
    });
}

/** Swallows the click owed to `pointerId`'s press, until that pointer
 *  lets go or presses again, or the page loses its window. */
const swallowClickOf = (pointerId: number) => {
    dropSwallow();
    swallowed = { pointerId, token: nextToken++ };
    window.addEventListener("click", swallowClick, true);
    //  Added during this press, so it hears the pointer's next one only.
    window.addEventListener("pointerdown", hearNextPress, true);
    window.addEventListener("pointerup", hearRelease, true);
    window.addEventListener("pointercancel", hearRelease, true);
    window.addEventListener("blur", dropSwallow);
};

//  The world is R3F's box round the canvas three.js marks and renders to,
//  the box drei anchors each prompt in, whatever a game's class on its
//  plate. The HUD, the minimap and the world map stand outside it.
const isWorld = (target: EventTarget | null) =>
    target instanceof Node &&
    !!document
        .querySelector("canvas[data-engine]")
        ?.parentElement?.parentElement?.contains(target);

/** Closes a panel at a press outside each of its roots. A press on the
 *  world, a prompt's plate included, it keeps from play, so it neither
 *  swings the sword nor presses the plate. Every other surface, such as a sheet in
 *  front, a HUD tile or the stick, owns its press. The window's capture
 *  runs ahead of the document's, where the engine reads the mouse's
 *  buttons. Returns what gives the press back.
 *  ponytail: the engine gives a game no claim on an outside press ahead
 *  of play, so a game listens on the window itself. An engine piece that
 *  holds such a press would replace it. */
export function closeOnPressOutside(
    readRoots: () => readonly (Element | null | undefined)[],
    close: () => void,
): () => void {
    const onPress = (event: PointerEvent) => {
        const { target } = event;
        if (
            target instanceof Node &&
            readRoots().some((root) => root?.contains(target))
        )
            return;
        close();
        if (!isWorld(target)) return;
        event.stopPropagation();
        //  The press's click lands on whatever stood under it, such as a
        //  plate's button.
        swallowClickOf(event.pointerId);
    };
    window.addEventListener("pointerdown", onPress, true);
    return () => window.removeEventListener("pointerdown", onPress, true);
}

/** Closes a panel as the engine's menu opens over it, as Escape does.
 *  ponytail: the engine keeps `takeEscape`, which closes a panel ahead of
 *  the menu, to its own surfaces, so Escape both shuts the panel and opens
 *  the menu. Exporting it would let Escape shut the panel alone. */
export function useCloseUnderMenu(close: () => void) {
    useEffect(
        () =>
            useMenu.subscribe(({ open }, previous) => {
                if (open && !previous.open) close();
            }),
        [close],
    );
}
