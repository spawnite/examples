import type { CoursePad } from "../../practice/activity";
import type { CourseLayout } from "../../practice/courses";

//  What the course view draws of a circuit's decks. A deck is solid from
//  its top down to the sea's floor (`readPlatformBox`), so every side a car
//  can meet is drawn: a timber skirt down past the water and the ground,
//  with posts standing round it.

/** How far under the water or the ground a deck's skirt reaches, metres. */
const deckSink = 2;
/** The most metres between two posts along a deck's side. */
export const deckPostSpacing = 4;

function isSameFootprint(a: CoursePad, b: CoursePad) {
    return (
        a.center.every((value, index) => value === b.center[index]) &&
        a.size.every((value, index) => value === b.size[index])
    );
}

/** The circuit's decks, each once: a lap that ends on its start deck
 *  draws that deck alone, and the next circuit's end deck stands from
 *  the start, so the player sees where the course goes on. */
export function readDrawnDecks(layout: CourseLayout): CoursePad[] {
    const decks: CoursePad[] = [layout.startPad];
    for (const pad of [layout.endPad, layout.nextPad])
        if (pad && !decks.some((drawn) => isSameFootprint(drawn, pad)))
            decks.push(pad);
    return decks;
}

/** The next circuit's end deck where it stands apart from this circuit's
 *  own decks, which the view trims so it reads as a deck from afar, or
 *  null where there is none. */
export function readNextDeck(layout: CourseLayout): CoursePad | null {
    const next = layout.nextPad;
    return next &&
        !isSameFootprint(next, layout.startPad) &&
        !isSameFootprint(next, layout.endPad)
        ? next
        : null;
}

/** Which pad's markings show. The start's arrows show only while the
 *  clock waits. A deck that is both start and finish shows the finish's
 *  checks once the landing is the one to take, a separate end deck from
 *  the start. */
export function readPadCues(
    layout: CourseLayout,
    gateIndex: number,
    isWaiting: boolean,
) {
    const isShared = isSameFootprint(layout.startPad, layout.endPad);
    return {
        start: isWaiting,
        end: !isShared || gateIndex >= layout.gates.length,
    };
}

/** A deck's skirt, from its top down past the water and any ground under
 *  it. */
export function readDeckSkirt({ center }: CoursePad) {
    return { top: center[1], bottom: -deckSink };
}

/** The posts round a deck's sides: one at each corner and the rest even
 *  along each side, at most `deckPostSpacing` apart, as `[x, z]`. */
export function readDeckPosts({ center, size }: CoursePad) {
    const [x, , z] = center;
    const [width, depth] = size;
    const corners = [
        [x - width / 2, z - depth / 2],
        [x + width / 2, z - depth / 2],
        [x + width / 2, z + depth / 2],
        [x - width / 2, z + depth / 2],
    ] as const;
    const posts: [number, number][] = [];
    for (let side = 0; side < 4; side++) {
        const [fromX, fromZ] = corners[side];
        const [toX, toZ] = corners[(side + 1) % 4];
        const length = side % 2 === 0 ? width : depth;
        const steps = Math.ceil(length / deckPostSpacing);
        //  Each side takes its first corner, so every corner stands once.
        for (let step = 0; step < steps; step++)
            posts.push([
                fromX + ((toX - fromX) * step) / steps,
                fromZ + ((toZ - fromZ) * step) / steps,
            ]);
    }
    return posts;
}

/** How far over the deck's top its corner lamps stand, metres. */
export const deckLampHeight = 1.2;

/** The landing deck's corner lamps, each over a corner of its top, as
 *  `[x, y, z]`, so the deck reads on dark water as the start deck's edge
 *  does. */
export function readDeckLamps({ center, size }: CoursePad) {
    const [x, y, z] = center;
    const [width, depth] = size;
    return [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
    ].map(
        ([across, along]) =>
            [
                x + (across * width) / 2,
                y + deckLampHeight,
                z + (along * depth) / 2,
            ] as const,
    );
}
