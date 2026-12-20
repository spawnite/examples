import { create } from "zustand";

interface CameraSettingsStore {
    /** Whether the view moves after the player's islander as it walks. */
    isFollowing: boolean;
    setFollowing: (isFollowing: boolean) => void;
}

/** How the player likes the island's camera.
 *
 *  ponytail: kept for the visit only, since a room game's page may keep
 *  nothing in the browser; a player's save in the room would keep it
 *  between visits. */
export const useCameraSettings = create<CameraSettingsStore>()((set) => ({
    isFollowing: true,
    setFollowing: (isFollowing) => set({ isFollowing }),
}));
