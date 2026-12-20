import { Html } from "@react-three/drei";
import { Text } from "@spawnite/engine";
import { isSameTarget, useHud } from "../hud/hudStore";
import { IslandPicture } from "../hud/IslandPicture";
import { findTrailIndex } from "../workers/trailStops";
import { TapKind, type TapTarget } from "../controls/tap";
import { boardwalkDeck, hidingPlaceSpots, type Spot } from "../land/layout";
import { HidingPlace } from "../trail/trail";

//  The trail's marks over what a crew has left, in the grow ring's
//  parchment disc and at its size on screen, so each reads from the core
//  frame where the finds and their glints are too small: a question mark
//  over each hiding place still to search, which says where to look
//  without saying which holds the page, and the find's own picture over
//  each find waiting to be taken. Hay Day's bubbles over a waiting order
//  and Township's over a ready crop mark the thing to do, not the answer.

/** A find waiting to be taken: where it lies, its HUD picture, and the
 *  trail place that holds it. */
interface FindMarkFind {
    at: Spot;
    picture: string;
    target: TapTarget;
}

interface FindMarksProps {
    isWaiting: boolean;
    finds: FindMarkFind[];
    searched: readonly HidingPlace[];
}

/** One mark: a find's picture, or a hiding place's question mark. */
interface FindMark {
    at: Spot;
    picture?: string;
    label: string;
    /** The trail place it marks, whose open bubble it yields to. */
    target: TapTarget;
}

/** Metres a place's mark stands over the boardwalk's deck, clear of a
 *  player searching over the rail. */
const placeMarkHeight = 2.2;
/** Metres a find's mark stands over it, clear of a cutting's leaves. */
const findMarkHeight = 1.8;

/** The marks while a tide waits: every place not yet searched, and every
 *  find a player can see; none once the tide is walked. */
export function listFindMarks({
    isWaiting,
    finds,
    searched,
}: FindMarksProps): FindMark[] {
    if (!isWaiting) return [];
    const places = Object.values(HidingPlace)
        .filter((place) => !searched.includes(place))
        .map((place): FindMark => {
            const [x, z] = hidingPlaceSpots[place];
            return {
                at: [x, boardwalkDeck + placeMarkHeight, z],
                label: "A place still to search",
                target: { kind: TapKind.Trail, index: findTrailIndex(place) },
            };
        });
    return [
        ...places,
        ...finds.map(({ at: [x, y, z], picture, target }) => ({
            at: [x, y + findMarkHeight, z] satisfies Spot,
            picture,
            label: "A find to take",
            target,
        })),
    ];
}

export function FindMarks(look: FindMarksProps) {
    const selection = useHud((state) => state.selection);
    return listFindMarks(look)
        .filter(({ target }) => !isSameTarget(selection, target))
        .map(({ at, picture, label }) => (
            <Html key={at.join(",")} position={at} center zIndexRange={[10, 0]}>
                <Text as="div" className="island-bob">
                    <Text
                        as="div"
                        className={`island-find island-pop ${picture ? "island-find-ready" : ""}`}
                        aria-label={label}
                    >
                        {picture ? (
                            <IslandPicture
                                picture={picture}
                                label={label}
                                className="size-[1.9em]"
                            />
                        ) : (
                            <Text as="span" className="island-outlined">
                                ?
                            </Text>
                        )}
                    </Text>
                </Text>
            </Html>
        ));
}
