import { runAfterLoadingScreen, type ProductKey } from "@spawnite/engine";
import { create } from "zustand";

//  The Shop's pictures. Each loads and decodes once Home is in view, so
//  neither the loading screen nor Home waits on them, and the board draws
//  a picture whole or leaves its plate.

export const posterPaths: Readonly<Record<ProductKey, string>> = {
    nightTide: "posters/night-tide.webp",
    predator: "posters/predator.webp",
    pearlBloom: "posters/pearl-bloom.webp",
};

const posterKeys = Object.keys(posterPaths) as ProductKey[];

export enum PosterState {
    Loading = "loading",
    Ready = "ready",
    Failed = "failed",
}

interface Posters {
    states: Partial<Record<ProductKey, PosterState>>;
}

export const usePosters = create<Posters>(() => ({ states: {} }));

/** Holds each decoded picture, so a browser keeps it between visits. */
const pictures = new Map<ProductKey, HTMLImageElement>();

function setPoster(key: ProductKey, state: PosterState) {
    usePosters.setState(({ states }) => ({
        states: { ...states, [key]: state },
    }));
}

/** Loads every poster not yet here. A failed one gets another try. */
export function preloadPosters() {
    for (const key of posterKeys) {
        const state = usePosters.getState().states[key];
        if (state === PosterState.Loading || state === PosterState.Ready)
            continue;
        setPoster(key, PosterState.Loading);
        const picture = new Image();
        const fail = () => setPoster(key, PosterState.Failed);
        picture.addEventListener("error", fail);
        picture.addEventListener("load", () => {
            picture
                .decode()
                .then(() => setPoster(key, PosterState.Ready), fail);
        });
        picture.src = posterPaths[key];
        pictures.set(key, picture);
    }
}

runAfterLoadingScreen(preloadPosters);
