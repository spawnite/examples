import { create } from "zustand";

//  The reopen of the last held night's result, which G presses, held here
//  while it is valid so the menu's row presses the same.

export const useResultReopen = create<{
    /** Reopens the result, or null while no held result can reopen. */
    reopen: (() => void) | null;
}>(() => ({ reopen: null }));
