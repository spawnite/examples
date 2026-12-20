import { create } from "zustand";

//  The one member's card open on the home, by the member's id: opening
//  one closes any other. The page's own state, which the room never sees.

interface MemberCardStore {
    openId: string | null;
    /** What opened the card, such as the strip's mark, which takes the
     *  focus back as the card closes; null for the member's tag. */
    opener: HTMLElement | null;
    open: (id: string, opener?: HTMLElement | null) => void;
    close: () => void;
}

export const useMemberCard = create<MemberCardStore>()((set) => ({
    openId: null,
    opener: null,
    open: (openId, opener = null) => set({ openId, opener }),
    close: () => set({ openId: null, opener: null }),
}));
