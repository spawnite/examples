import { create } from "zustand";
import {
    transitionScene,
    TransitionCover,
    type WorldId,
} from "@spawnite/engine";

//  Whether the lobby shows, and the island its player picked. A page opens
//  on the island it joined, whatever sent it there: Play, Browse, a link,
//  a friend, a Sail or a reload. The lobby shows where the player opens
//  Other islands, or where Go home was refused.

/** Where the island's camera looks while the lobby shows: the ground box
 *  its point may pan over, where it starts, its distance, how far it looks
 *  down from the horizon, and its lens's height. */
export interface LobbyCameraStand {
    bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
    start: { x: number; z: number };
    distance: number;
    pitchDegrees: number;
    fovDegrees: number;
}

interface LobbyState {
    isOpen: boolean;
    /** The camera's stand over the lobby's sea, once the lobby is laid
     *  out; null before. */
    camera: LobbyCameraStand | null;
    /** The screen's width over its height, which the camera's stand was
     *  framed for. */
    aspect: number;
    /** The island lifted with its gold ring, which a second tap sails to;
     *  null for none. */
    picked: WorldId | null;
    /** Whether Create new's name form shows. */
    isNaming: boolean;
    /** Why the last Sail was refused, such as a full island; null for
     *  none. */
    refusal: string | null;
    /** Whether Sign in stands beside the refusal, for one that signing
     *  in answers, such as a guest's make while the trial islands are
     *  full. */
    isSignInOffered: boolean;
    /** Whether the island list has kept the lobby waiting past the
     *  loading screen's hold, so the lobby's sea shows without it. */
    isListLate: boolean;
    open: () => void;
    close: () => void;
    /** Picks `island` as the lobby opens on it. It is no press of the
     *  player's, so a refusal's line stays. */
    pick: (island: WorldId | null) => void;
    /** A tap on `island`: picks it, or, on the picked island, answers
     *  true for a sail there. */
    tapIsland: (island: WorldId) => boolean;
    startNaming: () => void;
    stopNaming: () => void;
    refuse: (refusal: string | null) => void;
    /** Refuses with `refusal` and Sign in beside it. */
    refuseForSignIn: (refusal: string) => void;
    setCamera: (camera: LobbyCameraStand | null, aspect: number) => void;
    markListLate: () => void;
}

export const useLobby = create<LobbyState>()((set, get) => ({
    isOpen: false,
    camera: null,
    aspect: 1,
    picked: null,
    isNaming: false,
    refusal: null,
    isSignInOffered: false,
    isListLate: false,
    open: () => set({ isOpen: true, refusal: null, isSignInOffered: false }),
    close: () =>
        set({
            isOpen: false,
            picked: null,
            isNaming: false,
            refusal: null,
            isSignInOffered: false,
        }),
    pick: (picked) => set({ picked }),
    tapIsland: (island) => {
        if (get().picked === island) return true;
        set({ picked: island, refusal: null, isSignInOffered: false });
        return false;
    },
    startNaming: () => set({ isNaming: true }),
    stopNaming: () => set({ isNaming: false }),
    refuse: (refusal) => set({ refusal, isSignInOffered: false }),
    refuseForSignIn: (refusal) => set({ refusal, isSignInOffered: true }),
    setCamera: (camera, aspect) => set({ camera, aspect }),
    markListLate: () => set({ isListLate: true }),
}));

/** Opens the lobby over the island the page plays in, with `refusal`'s
 *  line where a sail was refused. The room stays joined. Its first opening
 *  builds its shaders, so the cover rises only where that is slow. */
export function openLobby(refusal: string | null = null) {
    const { isOpen, refuse } = useLobby.getState();
    if (isOpen) {
        refuse(refusal);
        return;
    }
    transitionScene(
        () => {
            useLobby.getState().open();
            refuse(refusal);
        },
        { screen: { title: "Other islands" }, cover: TransitionCover.IfSlow },
    ).catch((error: unknown) => console.error(error));
}

/** Closes the lobby over the island the page plays in. */
export function closeLobby() {
    transitionScene(useLobby.getState().close, {
        cover: TransitionCover.IfSlow,
    }).catch((error: unknown) => console.error(error));
}
