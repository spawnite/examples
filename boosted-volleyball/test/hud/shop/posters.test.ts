// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
    posterPaths,
    PosterState,
    preloadPosters,
    usePosters,
} from "../../../src/hud/shop/posters";

//  The Shop's pictures arrive decoded, after Home, and a missing one never
//  shows the browser's broken image.

interface FakeImage {
    src: string;
    settle: (isHere: boolean) => void;
}
let images: FakeImage[] = [];
let decoding = Promise.resolve();

beforeEach(() => {
    vi.stubGlobal(
        "Image",
        class {
            src = "";
            heard: Record<string, () => void> = {};
            constructor() {
                images.push(this);
            }
            addEventListener(name: string, hear: () => void) {
                this.heard[name] = hear;
            }
            settle(isHere: boolean) {
                this.heard[isHere ? "load" : "error"]();
            }
            decode() {
                return decoding;
            }
        },
    );
});
afterEach(() => {
    vi.unstubAllGlobals();
    images = [];
    decoding = Promise.resolve();
    usePosters.setState(usePosters.getInitialState(), true);
});

const states = () => usePosters.getState().states;

it("shows a poster only once it has decoded, and asks for each file once", async () => {
    preloadPosters();
    preloadPosters();
    expect(images.map(({ src }) => src)).toEqual(Object.values(posterPaths));
    expect(Object.values(states())).not.toContain(PosterState.Ready);
    let decode: () => void = () => undefined;
    decoding = new Promise((resolve) => (decode = resolve));
    images[1].settle(true);
    await Promise.resolve();
    expect(states().predator).toBe(PosterState.Loading);
    decode();
    await new Promise((resolve) => setTimeout(resolve));
    expect(states().predator).toBe(PosterState.Ready);
    expect(states().nightTide).toBe(PosterState.Loading);
});

it("asks again only for a poster that failed", async () => {
    preloadPosters();
    images[0].settle(false);
    images[1].settle(true);
    await new Promise((resolve) => setTimeout(resolve));
    expect(states().nightTide).toBe(PosterState.Failed);
    preloadPosters();
    expect(images).toHaveLength(4);
    expect(images[3].src).toBe(posterPaths.nightTide);
});
