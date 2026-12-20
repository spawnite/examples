import { ModalVariant, type ModalProps } from "@spawnite/engine";

//  The wood-and-parchment look every one of the HUD's sheets wears, over
//  the engine's Modal: a framed parchment pane under its name on a wooden
//  plaque, its buttons below it, over the island dimmed. A bare Modal keeps
//  its title for a screen reader alone, so the plaque undoes that.
//  The pane takes the dialog's width, and its content and its plaque no
//  more than the pane's, so neither a sheet's own width, such as 88vw, nor
//  a long island name runs past the browser's cap on a modal dialog, 100%
//  less 6px and 2em, and scrolls sideways inside the pane on a phone. The
//  title shrinks with a narrow screen, then wraps, rather than cut short.
export const islandModal: Pick<
    ModalProps,
    "variant" | "dialogClassName" | "classNames"
> = {
    variant: ModalVariant.Bare,
    dialogClassName: "island-hud backdrop:bg-black/45",
    classNames: {
        pane: "island-framed relative w-full px-5 pt-3 pb-4 [&>div]:max-w-full",
        title: "not-sr-only island-wood island-outlined mx-[2.6em] max-w-[calc(100%-5.2em)] self-center px-8 py-1 max-sm:px-2.5 text-center text-balance text-[min(1.6em,5.5vh,6vw)]",
        actions: "gap-3",
    },
};
