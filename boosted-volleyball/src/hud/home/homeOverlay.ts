import { create } from "zustand";

//  Whether a prompt or a sheet covers the home: the plates over the cars
//  stand aside while one is open, so their text never shows through it.
//  The page's own state, which the room never sees.

interface HomeOverlayStore {
    isOpen: boolean;
    setOpen: (isOpen: boolean) => void;
}

export const useHomeOverlay = create<HomeOverlayStore>()((set) => ({
    isOpen: false,
    setOpen: (isOpen) => set({ isOpen }),
}));
