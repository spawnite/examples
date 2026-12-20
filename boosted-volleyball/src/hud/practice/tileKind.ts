import { runAfterLoadingScreen } from "@spawnite/engine";
import { DrillKind } from "../../practice/drillKind";

/** What a tile opens beside the drills. */
export enum TileExtra {
    Learn = "learn",
    Course = "course",
}

export type TileKind = DrillKind | TileExtra;

/** The text-free picture for each mode and drill. */
export const posters: Record<TileKind, string> = {
    [DrillKind.FreePlay]: "assets/practice/free-play.webp",
    [TileExtra.Learn]: "assets/practice/learn-to-play.webp",
    [TileExtra.Course]: "assets/practice/flight-course.webp",
    [DrillKind.Dig]: "assets/practice/dig.webp",
    [DrillKind.Smash]: "assets/practice/smash.webp",
    [DrillKind.Hang]: "assets/practice/hanging-ball.webp",
    [DrillKind.WallRead]: "assets/practice/wall-read.webp",
    [DrillKind.Serve]: "assets/practice/serve.webp",
};

// Keep the decoded pictures reachable between the tutorial and Practice.
const pictures: HTMLImageElement[] = [];

// The first visit often follows a lesson. Let the court load first, then
// warm the same URLs the tiles use, without competing with play.
export function preloadPracticePosters() {
    if (pictures.length) return;
    return runAfterLoadingScreen(() => {
        for (const path of Object.values(posters)) {
            const picture = new Image();
            picture.fetchPriority = "low";
            picture.src = path;
            pictures.push(picture);
            // A failed preload leaves the tile's normal image request in charge.
            void picture.decode?.().catch(() => undefined);
        }
    });
}
