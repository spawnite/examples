import { deepDrone, deepWind, edgeWindDrone } from "@spawnite/assets/sounds";
import type { Vector3Like } from "three";
import { Band, readBand } from "../gathering/bands";

//  The Deep's beds: one for each band past the line, darker and stranger
//  deeper. The edge's wind in the pines over a low drone, so the first
//  band never sounds like a windy bowl, the deeper wood's heavier wind
//  with its creaks, and from the third band on a drone with a groan in
//  it. The fourth band, the grove's, has no bed of its own yet and plays
//  the third's. The files are the library's `dark-forest` pack.

/** The band whose bed plays at `position`: the woods inside the line, a
 *  band past it, and the third from the third band on. Read along the
 *  ground, so a jump or a camera above it changes nothing. */
export function readBedBand(position: Vector3Like): Band {
    const band = readBand(position.x, position.z);
    return band === Band.Fourth ? Band.Third : band;
}

/** One band's bed: its band, its file and its level. */
export interface BandBed {
    band: Band.First | Band.Second | Band.Third;
    url: string;
    /** 0 is silent and 1 the file as recorded. Each band's bed sits 3 dB
     *  over the band before it, from about -44 dBFS RMS on the edge to -38
     *  in the third, under a walk's steps at -33 and the revolver's report.
     *  Estimates to tune by ear on the play check. */
    volume: number;
}

//  Each file's RMS, read over the whole file: edge-wind-drone -25.9 dBFS
//  (ffmpeg), deep-wind -23.7 and deep-drone -22.0 (Chromium).
export const bandBeds: readonly BandBed[] = [
    { band: Band.First, url: edgeWindDrone, volume: 0.13 },
    { band: Band.Second, url: deepWind, volume: 0.14 },
    { band: Band.Third, url: deepDrone, volume: 0.16 },
];
