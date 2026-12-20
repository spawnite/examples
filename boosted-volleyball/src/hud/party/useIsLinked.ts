import { RoomStatus, useRoom } from "@spawnite/engine";

/** Whether the page's link to the lobby's room is joined. The party's
 *  controls and its ask show only while it is, since a page that lost its
 *  link, such as a removed player's with no app to take it on, reaches
 *  nobody and shows a roster that no longer holds. */
export function useIsLinked(): boolean {
    return useRoom((state) => state.status) === RoomStatus.Joined;
}
