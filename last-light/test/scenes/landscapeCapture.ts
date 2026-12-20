import { createElement, type ComponentType } from "react";
import type { LandscapeProps } from "@spawnite/engine";

/** The day clock and paths a scene's `<Landscape>` passes to the engine. */
export type CapturedLandscapeDay = Pick<
    LandscapeProps,
    | "dayLengthSeconds"
    | "startHour"
    | "sunPath"
    | "sunLightDirectionPath"
    | "sunDiscSource"
    | "moonPath"
>;

/** Copies the day clock and path props from a scene's `<Landscape>` render. */
export function pickLandscapeDay(props: LandscapeProps): CapturedLandscapeDay {
    return {
        dayLengthSeconds: props.dayLengthSeconds,
        startHour: props.startHour,
        sunPath: props.sunPath,
        sunLightDirectionPath: props.sunLightDirectionPath,
        sunDiscSource: props.sunDiscSource,
        moonPath: props.moonPath,
    };
}

/** Wraps an imported `@spawnite/engine` module so every `"forest-edge"`
 *  `<Landscape>` render reports its day clock and paths to `onCapture`,
 *  and its props whole beside them. */
export function wrapEngineLandscape<
    Engine extends { Landscape: ComponentType<LandscapeProps> },
>(
    engine: Engine,
    onCapture: (day: CapturedLandscapeDay, props: LandscapeProps) => void,
): Engine {
    return {
        ...engine,
        Landscape: (props: LandscapeProps) => {
            if (props.map === "forest-edge")
                onCapture(pickLandscapeDay(props), props);
            return createElement(engine.Landscape, props);
        },
    };
}
