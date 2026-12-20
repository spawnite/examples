import { create } from "zustand";

/** Whether the world map is open: the minimap's press and the map's key
 *  open it, and its close button shuts it. */
export const useWorldMapOpen = create<{ isOpen: boolean }>(() => ({
    isOpen: false,
}));

export const openWorldMap = () => useWorldMapOpen.setState({ isOpen: true });
export const closeWorldMap = () => useWorldMapOpen.setState({ isOpen: false });
export const toggleWorldMap = () =>
    useWorldMapOpen.setState(({ isOpen }) => ({ isOpen: !isOpen }));
