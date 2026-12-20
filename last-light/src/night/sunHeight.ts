import { daylightSettings } from "@spawnite/engine";
import { cycleSeconds, forestSunPath, readCycleSecond } from "./clock";

//  How high the sun stands at a second of the cycle, read from the game's
//  own sun path the way the engine draws it: the arc's keys joined on the
//  same monotone cubic, stood at `peak * sin(2 pi arc)`. Read once into a
//  table of one entry a second, so a read costs a lookup and every lamp
//  reads the same sun the sky draws.
//  ponytail: the engine keeps its path's reader out of its entries, so the
//  cubic is kept here and a test holds it to the engine's own; an exported
//  reader of a path's height at an hour lifts it.

/** Seconds between the table's entries. */
const tableStep = 1;

/** The sun's height in degrees at each whole second of the cycle, and the
 *  first again at its end, so a read between the last two needs no wrap.
 *  Built at the first read, since the clock's module reads this one. */
let heights: Float32Array | undefined;

function buildHeights() {
    const keys = forestSunPath
        .map(({ hour, arc }) => ({ second: readCycleSecond(hour), arc }))
        .sort((first, second) => first.second - second.second);
    const count = keys.length;
    const seconds = new Float64Array(count + 1);
    const arcs = new Float64Array(count + 1);
    keys.forEach(({ second, arc }, index) => {
        seconds[index] = second;
        arcs[index] = arc;
    });
    //  The last key climbs to the first a turn on, as the engine lifts it.
    seconds[count] = seconds[0] + cycleSeconds;
    arcs[count] = arcs[0] + 1;
    const widths = new Float64Array(count);
    const rises = new Float64Array(count);
    for (let index = 0; index < count; index++) {
        widths[index] = seconds[index + 1] - seconds[index];
        rises[index] = (arcs[index + 1] - arcs[index]) / widths[index];
    }
    //  The Fritsch-Butland slopes the engine's keyed path takes.
    const slopes = new Float64Array(count + 1);
    for (let index = 0; index < count; index++) {
        const before = (index - 1 + count) % count;
        const weightBefore = 2 * widths[index] + widths[before];
        const weightAfter = widths[index] + 2 * widths[before];
        slopes[index] =
            (weightBefore + weightAfter) /
            (weightBefore / rises[before] + weightAfter / rises[index]);
    }
    slopes[count] = slopes[0];
    const peakDegrees =
        (daylightSettings.dayCycle.peakElevation * 180) / Math.PI;
    const entries = Math.round(cycleSeconds / tableStep);
    const table = new Float32Array(entries + 1);
    for (let entry = 0; entry <= entries; entry++) {
        let at = entry * tableStep;
        if (at < seconds[0]) at += cycleSeconds;
        let span = 0;
        while (span < count - 1 && at >= seconds[span + 1]) span++;
        const width = widths[span];
        const along = (at - seconds[span]) / width;
        const along2 = along * along;
        const along3 = along2 * along;
        const arc =
            (2 * along3 - 3 * along2 + 1) * arcs[span] +
            (along3 - 2 * along2 + along) * width * slopes[span] +
            (-2 * along3 + 3 * along2) * arcs[span + 1] +
            (along3 - along2) * width * slopes[span + 1];
        table[entry] = peakDegrees * Math.sin(2 * Math.PI * arc);
    }
    return table;
}

/** How many degrees the sun stands over the horizon at `cycleSecond`,
 *  under it where negative. */
export function readSunDegrees(cycleSecond: number) {
    const at =
        (((cycleSecond % cycleSeconds) + cycleSeconds) % cycleSeconds) /
        tableStep;
    const entry = Math.floor(at);
    const along = at - entry;
    heights ??= buildHeights();
    return heights[entry] + (heights[entry + 1] - heights[entry]) * along;
}
