import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { RoomStatus, useRoom } from "@spawnite/engine";

/** Seconds after a view mounts, or after the page joins or rejoins a
 *  room, in which what it sees is the record arriving and the room's
 *  state settling, not the player. */
const openingSeconds = 1;

/** Whether the opening is over: a ref, so a callback reads it as an
 *  event lands. */
export function useIsPastOpening() {
    const watchedSeconds = useRef(0);
    const isPast = useRef(false);
    //  A subscription, not a render, so the reset lands before the
    //  events the join streams.
    useEffect(
        () =>
            useRoom.subscribe((state, previous) => {
                if (
                    state.status !== RoomStatus.Joined ||
                    previous.status === RoomStatus.Joined
                )
                    return;
                watchedSeconds.current = 0;
                isPast.current = false;
            }),
        [],
    );
    useFrame((_, delta) => {
        if (isPast.current) return;
        watchedSeconds.current += delta;
        isPast.current = watchedSeconds.current > openingSeconds;
    });
    return isPast;
}
