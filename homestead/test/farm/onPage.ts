import { createContext } from "react";

/** Whether a tree draws on a test's own page rather than in the scene, so
 *  a test's mock of the HUD reaches its page alone. */
export const OnPage = createContext(false);
