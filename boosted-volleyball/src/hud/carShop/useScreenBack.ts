import { useMenuBack } from "../kit/menu";

/** Back to the previous destination on the lobby rail. */
export function useScreenBack(onBack: () => void) {
    useMenuBack(onBack);
}
