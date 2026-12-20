import { useEffect } from "react";
import { watchMenuHighlights } from "./kit/menu/highlights";
import { useCapturedCursor, useWorldRead } from "@spawnite/engine";
import {
    isInputIgnored,
    readControlled,
    readLocalPlayer,
    type World,
} from "@spawnite/engine/core";
import { isInActiveCourt, isOnPrivateCourt } from "../arena/courts";
import { CarTrait } from "../car/car";
import { findLobby, LobbyTrait, LobbyView } from "../lobby/lobbyRecord";
import { ArrivalTrait } from "../lobby/matchRoom";
import {
    findMatchRoom,
    isOutOfPrivateContest,
    MatchRoomPhase,
    MatchRoomTrait,
} from "../lobby/matchRoomRecord";
import {
    FlightCourseTrait,
    LessonTrait,
    PracticeActivity,
    readPracticeActivity,
} from "../practice/activity";
import { isHeldForEnd } from "../rules/celebration";
import { isMatchActive } from "../rules/matchState";
import { SideTrait } from "../rules/sides";

/** Whether the mouse is the local player's car's: a seat in a match, through
 *  each point and count, a flight course through each result, or a
 *  practice court with no card over it. */
export function isLocalDriver(world: World): boolean {
    const player = readLocalPlayer(world);
    if (
        !player ||
        isInputIgnored(player) ||
        player.get(ArrivalTrait)?.isLeaving
    )
        return false;
    const room = findMatchRoom(world)?.get(MatchRoomTrait);
    if (room && room.phase !== MatchRoomPhase.Playing) return false;
    const view = findLobby(world)?.get(LobbyTrait)?.view;
    const isPrivateCourt = isOnPrivateCourt(world);
    if (
        view === LobbyView.PrivateSetup ||
        (!isPrivateCourt && view === LobbyView.Menu)
    )
        return false;

    const [car] = readControlled(world, player, CarTrait);
    if (!car || !isInActiveCourt(world, car)) return false;
    if (isMatchActive(world))
        return (
            car.has(SideTrait) &&
            !isOutOfPrivateContest(world, player) &&
            !isHeldForEnd(world, player)
        );

    if (!isPrivateCourt && view !== LobbyView.Practice) return false;
    switch (readPracticeActivity(world).activity) {
        case PracticeActivity.Open:
            return true;
        case PracticeActivity.Lesson: {
            //  The car drives on through a rep's result, and freeing the
            //  mouse there would show the cursor and cut a held Boost.
            //  Only the finish card needs the mouse.
            const lesson = world.queryFirst(LessonTrait)?.get(LessonTrait);
            return lesson !== undefined && lesson.endsAtTick === null;
        }
        case PracticeActivity.FlightCourse:
            //  The car flies on through a circuit's result, and the next
            //  circuit starts by itself, so nothing there needs the mouse.
            //  The circuit list and the Escape menu lend it as panels.
            return world.queryFirst(FlightCourseTrait) !== undefined;
        case PracticeActivity.PrivateMatch:
            return false;
    }
}

/** Keep the driver's mouse in the window. Panels lend it through the engine. */
export function PlayCursor() {
    useEffect(watchMenuHighlights, []);
    useCapturedCursor(useWorldRead(isLocalDriver));
    return null;
}
