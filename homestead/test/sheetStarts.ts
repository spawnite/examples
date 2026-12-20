import type * as Engine2d from "@spawnite/engine/2d";

/** The engine's 2D module with `defineSpriteSheet` pushing each sheet image
 *  whose file it starts, a string image with preload not off, to `started`.
 *  For a test's `vi.mock("@spawnite/engine/2d", ...)`. */
export function recordSheetStarts(
    engine: typeof Engine2d,
    started: string[],
): typeof Engine2d {
    return {
        ...engine,
        defineSpriteSheet: ((options: {
            image: unknown;
            preload?: boolean;
        }) => {
            if (typeof options.image === "string" && options.preload !== false)
                started.push(options.image);
            return (engine.defineSpriteSheet as (o: unknown) => unknown)(
                options,
            );
        }) as typeof engine.defineSpriteSheet,
    };
}
