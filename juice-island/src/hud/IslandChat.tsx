import { TextChat } from "@spawnite/engine";

/** The text chat on a desktop, narrower than the engine's: on a short
 *  window, such as a laptop's at 852 by 393, the engine's field spans
 *  the bottom left's plots, and a plot under it hides the planting step.
 *  A phone keeps its Chat button. */
export function IslandChat() {
    return <TextChat className="w-[min(16rem,calc(100vw-2rem))]" />;
}
