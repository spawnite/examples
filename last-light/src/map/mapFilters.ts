//  The map legend's filters: the layers a player turns on and off, kept in
//  the page's storage, as iZurvive keeps its filters (its app page, read
//  2026-11-08). Each is named for what it shows, in the words the map's
//  cards use. The ground, the roads, the water, the Pine and the PvP zone
//  with its cache are the base map and never hide.

/** Each filter the legend offers, in its order. */
export const mapFilters = [
    "homes",
    "siege",
    "group",
    "forts",
    "workings",
    "posts",
    "personal",
    "light",
] as const;

/** One of the legend's filters. */
export type MapFilter = (typeof mapFilters)[number];

/** Each filter's words in the legend. */
export const mapFilterWords: Readonly<Record<MapFilter, string>> = {
    homes: "Other homes",
    siege: "Homes under attack",
    group: "Your group",
    forts: "Forts and the Heart",
    workings: "Sulfur workings",
    posts: "Road posts",
    personal: "Your waypoint",
    light: "Lantern light",
};

/** Every filter on at first: a new player sees the whole map. */
export const mapFilterDefaults: Readonly<Record<MapFilter, boolean>> = {
    homes: true,
    siege: true,
    group: true,
    forts: true,
    workings: true,
    posts: true,
    personal: true,
    light: true,
};

/** The key the filters are kept under in the page's storage. */
export const mapFiltersKey = "last-light:map-filters";
