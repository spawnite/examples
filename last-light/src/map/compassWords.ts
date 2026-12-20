/** The eight points of the compass, from east, +x, turning toward south,
 *  +z, since north is -z. */
export const compassWords = [
    "East",
    "South-east",
    "South",
    "South-west",
    "West",
    "North-west",
    "North",
    "North-east",
] as const;

/** The compass word of a bearing, radians from +x toward +z. */
export function readCompass(bearing: number) {
    const step = Math.round((bearing / (Math.PI / 4)) % 8);
    return compassWords[(step + 8) % 8];
}
