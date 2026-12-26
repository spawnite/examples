import { create } from "zustand";

//  What the picker of the farm's door to town shows, kept outside it for
//  what opens it and for what waits on its send.

/** The picker's own state. */
export const useTownDoor = create<{
    /** Whether the picker shows. */
    isOpen: boolean;
    /** Whether a press on Go waits for the page's save and the door's
     *  answer. */
    isGoing: boolean;
}>()(() => ({ isOpen: false, isGoing: false }));

/** Opens the farm's door to town, from the signpost or the menu. */
export const openTownDoor = () => useTownDoor.setState({ isOpen: true });
export const closeTownDoor = () => useTownDoor.setState({ isOpen: false });

/** Whether a load waits between the press on Go and the door's answer. */
export const isDoorGoing = () => useTownDoor.getState().isGoing;
export const setDoorGoing = (isGoing: boolean) =>
    useTownDoor.setState({ isGoing });
