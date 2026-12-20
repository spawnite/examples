import { useEffect, useRef } from "react";
import {
    easeMapCamera,
    type MapCameraDestination,
    MapCameraEaseResult,
    type MapCameraStart,
    readMapCamera,
    useMapCameraPlayerMove,
    useViewWriter,
    type ViewWriter,
} from "@spawnite/engine";

//  An upgrade grows the island under every player on it, so each page's
//  camera eases back to frame the new island, as Township and Hay Day pull
//  back at an expansion. It is a move of the game's own through the
//  engine's `easeMapCamera`, which the player's input wins over: a page
//  whose player is dragging, scrolling or walking the view keeps it, and
//  the move is not sent again, so the view is the player's either way.
//  Once the grown island has held a while, the view eases back to where
//  the player had it, as Township's expansion returns to the farm, unless
//  the player moved it meanwhile. A follow or a tap's framing that moved the
//  view across is no move of the player's: the view then zooms back in
//  where it now looks, and stays out only where something else zoomed it.

/** Seconds the grown island stays framed before the view goes back: long
 *  enough to see the island grew, short enough that the player is not
 *  left waiting zoomed out. */
export const levelHoldSeconds = 1.5;
/** Metres the view may stand off the framing and still count as one the
 *  player left alone. */
const framedSlack = 0.5;

/** The island's level and the view that frames it. */
export interface LevelPullBackProps {
    /** The island's level, or none while the lobby holds the view or
     *  before the room's record has come: a page that opens at a level
     *  stands at its opening view and eases nowhere. */
    level: number | undefined;
    /** The view that frames the island at `level`. */
    view: MapCameraStart | undefined;
}

/** Eases the map camera to frame the island each time its level changes. */
export function LevelPullBack(props: LevelPullBackProps) {
    useLevelPullBack({ ...props, writer: useViewWriter() });
    return null;
}

/** What `useLevelPullBack` reads beside the level and its view. */
export interface LevelPullBackOptions extends LevelPullBackProps {
    writer: ViewWriter;
}

/** Eases to `view` on a change of `level` after the first it reads, then,
 *  after `levelHoldSeconds` at rest there, back to the view the player had
 *  before the first of a run of levels. */
export function useLevelPullBack({
    writer,
    level,
    view,
}: LevelPullBackOptions) {
    const seen = useRef(level);
    const returnTo = useRef<Required<MapCameraDestination> | null>(null);
    //  Each move's number, so a move a newer level replaced leaves the
    //  return to the newer one.
    const moves = useRef(0);
    const hold = useRef<ReturnType<typeof setTimeout>>(undefined);
    //  A move still running when the view goes ends there too.
    useEffect(
        () => () => {
            clearTimeout(hold.current);
            moves.current++;
        },
        [],
    );
    //  The player took the view, held or on its way back: it stays theirs.
    useMapCameraPlayerMove(() => {
        clearTimeout(hold.current);
        returnTo.current = null;
        moves.current++;
    });
    useEffect(() => {
        const was = seen.current;
        seen.current = level;
        //  The lobby's camera stands over its own sea, where a move or a
        //  return toward the island would drag its view off its islands.
        if (level === undefined) {
            clearTimeout(hold.current);
            returnTo.current = null;
            moves.current++;
            return;
        }
        if (!view || was === undefined || was === level) return;
        clearTimeout(hold.current);
        returnTo.current ??= readMapCamera(writer.world);
        const framed = { x: view.x, z: view.z, distance: view.distance };
        const move = ++moves.current;
        void easeMapCamera(writer, framed).then((result) => {
            if (move !== moves.current) return;
            //  The player's own input bumps the count above, so a move that
            //  ended here was replaced by another of the game's, such as a
            //  tap's pan, which carries the zoom on: the hold still runs.
            if (result === MapCameraEaseResult.Refused) {
                returnTo.current = null;
                return;
            }
            hold.current = setTimeout(() => {
                const back = returnTo.current;
                const now = readMapCamera(writer.world);
                if (!back || !now) {
                    returnTo.current = null;
                    return;
                }
                //  Moved by a follow or a tap's framing, never the player:
                //  zoom back in where it looks now.
                const to = isAt(now, framed)
                    ? back
                    : { distance: back.distance };
                //  A level bought on the way back keeps the view from
                //  before the first to return to.
                const goBack = (destination: MapCameraDestination) => {
                    const going = ++moves.current;
                    void easeMapCamera(writer, destination).then((ended) => {
                        if (going !== moves.current) return;
                        //  A tap's pan took over, perhaps before the zoom
                        //  began: ask for the zoom again a frame on, once
                        //  the camera has started the pan, which then eases
                        //  on beside it rather than being replaced unstarted.
                        if (ended === MapCameraEaseResult.Ended) {
                            requestAnimationFrame(() => {
                                if (going === moves.current)
                                    goBack({ distance: back.distance });
                            });
                            return;
                        }
                        returnTo.current = null;
                    });
                };
                goBack(to);
            }, levelHoldSeconds * 1000);
        });
    }, [writer, level, view]);
}

function isAt(
    view: Required<MapCameraDestination>,
    framed: Required<MapCameraDestination>,
) {
    return (
        isNear(view.x, framed.x) &&
        isNear(view.z, framed.z) &&
        isNear(view.distance, framed.distance)
    );
}

function isNear(value: number, framed: number) {
    return Math.abs(value - framed) <= framedSlack;
}
