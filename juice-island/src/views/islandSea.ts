import type { SeaOptions } from "@spawnite/engine";

/** The island's sea. Its colours sit far darker than the colour it reads as,
 *  since the island's strong sun lifts them; the map's beds tint the shelf.
 *  The far sea turns turquoise, and keeps a quarter of the sun's highlight,
 *  whose pale peach would otherwise grey the far sea the frame keeps
 *  turquoise. */
export const islandSea: SeaOptions = {
    color: "#08b0c8",
    horizonColor: "#2ccad0",
    shallowColor: "#22cacc",
    shallowDepth: 2.4,
    shallowEdgeSoftness: 0.35,
    absorptionDistance: 1,
    facetSize: 6,
    facetContrast: 0.28,
    foamDepth: 0.4,
    contactFoamWidth: 0.7,
    contactShallowWidth: 1.5,
    //  A calm swell that runs in toward the dock's beach, up the dock's
    //  heading from the sea, slower than open water's for its length.
    waveHeight: 0.35,
    waveLength: 14,
    waveDirectionRadians: -2.3,
    waveSpeed: 0.7,
    directSpecularIntensity: 0.25,
    //  A flat painted turquoise: calm ripples under the facets, and the
    //  sky's mirror at under the physical strength, so the water's own
    //  colour carries the frame.
    roughness: 0.2,
    reflectionIntensity: 0.6,
    //  A wide white band at the shore, six times a thin 0.2 m line, on
    //  the island's beaches.
    shoreFoamWidth: 1.2,
};
