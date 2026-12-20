import { takeInput } from "@spawnite/engine";
import { useEffect, useEffectEvent } from "react";

/** Back on a page follows the engine's cancel binding. A dialog above
 *  the page takes the press first. */
export function useMenuBack(onBack: () => void) {
    const back = useEffectEvent(onBack);
    useEffect(() => takeInput({ onCancel: () => back() }), []);
}
