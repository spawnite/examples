//  The session's music order, as a game's radio plays it: the hero track,
//  the first in the list, opens each session, then the others play in a
//  shuffled order, a bag drawn empty before it fills again. The hero joins
//  the bag once every other track has played. No track plays twice in a
//  row, across bags too, while there is another to play.

/** Where a session's music order stands. */
export interface Playlist {
    trackCount: number;
    /** The tracks left in this pass, drawn from the end. */
    bag: number[];
    /** The track playing, or null before the first. */
    last: number | null;
    /** Whether the hero is back among the tracks a bag holds. */
    isHeroInBag: boolean;
}

/** A session's order over `trackCount` tracks, the hero at 0. */
export function createPlaylist(trackCount: number): Playlist {
    return { trackCount, bag: [], last: null, isHeroInBag: false };
}

/** Shuffles `tracks` in place, Fisher and Yates's way. */
function shuffle(tracks: number[], random: () => number) {
    for (let i = tracks.length - 1; i > 0; i -= 1) {
        const j = Math.floor(random() * (i + 1));
        const swapped = tracks[i];
        tracks[i] = tracks[j];
        tracks[j] = swapped;
    }
}

/** A new pass's bag: every track but the hero the first time, and every
 *  track after, its next draw never the track playing. */
function fillBag(playlist: Playlist, random: () => number) {
    const bag = Array.from({ length: playlist.trackCount }, (_, i) => i);
    if (!playlist.isHeroInBag) bag.shift();
    playlist.isHeroInBag = true;
    shuffle(bag, random);
    const next = bag.length - 1;
    if (bag[next] === playlist.last && next > 0) {
        bag[next] = bag[0];
        bag[0] = playlist.last;
    }
    playlist.bag = bag;
}

/** The next track to play, noted as playing. `random` gives a number from
 *  0 up to 1, as `Math.random` does. */
export function takeNextTrack(playlist: Playlist, random: () => number) {
    if (playlist.last === null || playlist.trackCount < 2) {
        playlist.last = 0;
        return 0;
    }
    if (playlist.bag.length === 0) fillBag(playlist, random);
    const next = playlist.bag.pop() as number;
    playlist.last = next;
    return next;
}

/** The track the next `takeNextTrack` plays, so its file can load while
 *  this one plays. Fills a new pass's bag where the last is drawn. */
export function peekNextTrack(playlist: Playlist, random: () => number) {
    if (playlist.last === null || playlist.trackCount < 2) return 0;
    if (playlist.bag.length === 0) fillBag(playlist, random);
    return playlist.bag[playlist.bag.length - 1];
}
