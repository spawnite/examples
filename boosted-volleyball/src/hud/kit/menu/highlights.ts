// Preferred input groups the keyboard and mouse. Track which one paints
// the menus without moving focus or changing the engine's pad preference.
export function watchMenuHighlights() {
    const root = document.documentElement;
    const pointer = (event: PointerEvent) => {
        if (!document.pointerLockElement && event.pointerType !== "touch")
            root.toggleAttribute("data-ss-pointer", true);
    };
    const keyboard = (event: KeyboardEvent) => {
        if (!event.repeat && !document.pointerLockElement)
            root.removeAttribute("data-ss-pointer");
    };
    // A menu that handles an arrow can stop it before it reaches the document.
    window.addEventListener("keydown", keyboard, true);
    window.addEventListener("pointermove", pointer, true);
    window.addEventListener("pointerdown", pointer, true);
    return () => {
        window.removeEventListener("keydown", keyboard, true);
        window.removeEventListener("pointermove", pointer, true);
        window.removeEventListener("pointerdown", pointer, true);
        root.removeAttribute("data-ss-pointer");
    };
}
