//  The goal card's pictures of places, where a pickup's card pictures an
//  item: a building's outline reads at 24 px where a painted card of it
//  would not, as Hay Day's order board draws its buildings flat.

/** A picture's outline, in a 32 by 32 box, filled cream under a dark
 *  edge. */
export const drawPicture = (shapes: string) =>
    `data:image/svg+xml,${encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="#fff1cf" stroke="#2a1a10" stroke-width="2" stroke-linejoin="round">${shapes}</svg>`,
    )}`;

/** The pictures of the places the farm's goals end at. */
export const goalPictures = {
    /** The market stall: a striped awning over a counter. */
    stall: drawPicture(
        `<path d="M4 12 L8 5 H24 L28 12 Z" fill="#e2574c"/><path d="M12 5 L11 12 M20 5 L21 12" fill="none"/><rect x="6" y="12" width="20" height="4"/><path d="M8 16 V27 M24 16 V27" fill="none"/><rect x="6" y="20" width="20" height="7"/>`,
    ),
    /** The mill: a tower under a cap, its sails crossed. */
    mill: drawPicture(
        `<path d="M11 29 L13 13 H19 L21 29 Z"/><path d="M12 13 L16 8 L20 13 Z" fill="#b5503c"/><path d="M16 10 L5 3 M16 10 L27 3 M16 10 L6 20 M16 10 L26 20" stroke-width="3"/><rect x="14.5" y="23" width="3" height="6" fill="#2a1a10"/>`,
    ),
    /** The bakery: a house with a chimney and a domed oven. */
    bakery: drawPicture(
        `<path d="M4 16 L13 7 L22 16 Z" fill="#b5503c"/><rect x="5" y="16" width="16" height="12"/><rect x="17" y="6" width="3" height="6"/><path d="M21 28 V22 A5 5 0 0 1 31 22 V28 Z"/><rect x="11" y="21" width="4" height="7" fill="#2a1a10"/>`,
    ),
    /** A bed: a headboard, a pillow and a blanket, for the farmhouse
     *  door's sleep. */
    bed: drawPicture(
        `<path d="M3 26 V9 M29 26 V17" fill="none" stroke-width="3"/><rect x="3" y="17" width="26" height="6"/><rect x="5" y="12" width="7" height="5" rx="1.5"/><path d="M12 17 V13 H29 V17 Z" fill="#7aa0d8"/>`,
    ),
    /** The barn: a red barn under a pitched roof, its door crossed. */
    barn: drawPicture(
        `<path d="M3 15 L16 5 L29 15 Z" fill="#8e3a2e"/><rect x="5" y="15" width="22" height="13" fill="#c2523f"/><rect x="11" y="18" width="10" height="10"/><path d="M11 18 L21 28 M21 18 L11 28" fill="none"/>`,
    ),
    /** An orchard tree: a round crown on a trunk, its fruit red. */
    orchard: drawPicture(
        `<rect x="14" y="19" width="4" height="10" fill="#8a5a32"/><circle cx="16" cy="12" r="10" fill="#6fae4f"/><circle cx="12" cy="10" r="2" fill="#e2574c"/><circle cx="19" cy="14" r="2" fill="#e2574c"/><circle cx="14" cy="16" r="2" fill="#e2574c"/>`,
    ),
    /** A woodlot tree: a pointed crown over a trunk. */
    tree: drawPicture(
        `<rect x="14" y="21" width="4" height="8" fill="#8a5a32"/><path d="M16 3 L26 21 H6 Z" fill="#4f8a3c"/>`,
    ),
    /** A plot: furrowed soil behind a fence's posts. */
    plot: drawPicture(
        `<rect x="3" y="11" width="26" height="16" fill="#8a5a32"/><path d="M3 16 H29 M3 21 H29" fill="none"/><path d="M6 6 V12 M16 6 V12 M26 6 V12 M4 8 H28" fill="none"/>`,
    ),
    /** A ship: a hull under one mast, its sail set. */
    ship: drawPicture(
        `<path d="M3 20 H29 L25 27 H7 Z" fill="#3f6489"/><path d="M15 4 V20" fill="none" stroke-width="2.5"/><path d="M16 5 L26 18 H16 Z"/><path d="M14 7 L6 18 H14 Z"/>`,
    ),
    /** The cottage: a small house under thatch, its window lit. */
    cottage: drawPicture(
        `<path d="M3 17 L16 6 L29 17 Z" fill="#d9b25f"/><rect x="6" y="17" width="20" height="11"/><rect x="9" y="20" width="5" height="4" fill="#ffd36a"/><rect x="18" y="20" width="4" height="8" fill="#2a1a10"/>`,
    ),
    /** A greeting: a speech bubble with three dots, for a map's greeter
     *  and the line they say. */
    greeting: drawPicture(
        `<path d="M4 6 H28 V21 H14 L8 27 V21 H4 Z"/><circle cx="10" cy="13.5" r="1.8" fill="#2a1a10" stroke="none"/><circle cx="16" cy="13.5" r="1.8" fill="#2a1a10" stroke="none"/><circle cx="22" cy="13.5" r="1.8" fill="#2a1a10" stroke="none"/>`,
    ),
    /** Tobin's cart: a bed of loaves over two spoked wheels, its shafts
     *  forward. */
    cart: drawPicture(
        `<path d="M3 13 H23 L21 21 H5 Z" fill="#a8743f"/><path d="M23 15 L30 19" fill="none" stroke-width="2.5"/><ellipse cx="9" cy="11.5" rx="3.5" ry="2.5" fill="#d9a45a"/><ellipse cx="16" cy="11.5" rx="3.5" ry="2.5" fill="#d9a45a"/><circle cx="9" cy="24" r="5"/><path d="M9 19 V29 M4 24 H14" fill="none" stroke-width="1.5"/><circle cx="18" cy="24" r="5"/><path d="M18 19 V29 M13 24 H23" fill="none" stroke-width="1.5"/>`,
    ),
    /** The road to the village: a signpost's arrow over a path. */
    road: drawPicture(
        `<path d="M10 29 L14 17 H18 L22 29 Z" fill="#c9a26a"/><rect x="15" y="4" width="2.5" height="14" fill="#8a5a32"/><path d="M6 6 H22 L27 9.5 L22 13 H6 Z"/>`,
    ),
    /** The larder: shelves of jars and a loaf. */
    larder: drawPicture(
        `<rect x="4" y="4" width="24" height="25" fill="#a8743f"/><path d="M4 12 H28 M4 20 H28" fill="none"/><rect x="7" y="7" width="4" height="5" fill="#e8d8a8"/><rect x="13" y="7" width="4" height="5" fill="#e8d8a8"/><ellipse cx="22" cy="17.5" rx="4" ry="2.5" fill="#e0a64a"/><rect x="7" y="15" width="4" height="5" fill="#fff1cf"/><circle cx="10" cy="25" r="2.2" fill="#fff1cf"/><circle cx="16" cy="25" r="2.2" fill="#fff1cf"/>`,
    ),
    /** A crate: planks across a frame. */
    crate: drawPicture(
        `<rect x="4" y="8" width="24" height="19" fill="#c08a4a"/><path d="M4 14.5 H28 M4 21 H28" fill="none"/><path d="M4 8 L28 27" fill="none" stroke-width="3"/>`,
    ),
    /** A sprinkler: a brass head on a spike in the soil, drops fanned
     *  out from it. */
    sprinkler: drawPicture(
        `<rect x="3" y="25" width="26" height="4" fill="#8a5a32"/><rect x="15" y="15" width="2.5" height="10" fill="#8a8a8a"/><circle cx="16.2" cy="13" r="3.2" fill="#d8a83a"/><g fill="#5aa0d8" stroke="none"><circle cx="8" cy="10" r="1.6"/><circle cx="5" cy="15" r="1.6"/><circle cx="11" cy="6" r="1.6"/><circle cx="16.2" cy="4" r="1.6"/><circle cx="21.5" cy="6" r="1.6"/><circle cx="24.5" cy="10" r="1.6"/><circle cx="27.5" cy="15" r="1.6"/></g>`,
    ),
    /** A pickaxe: an iron head on a handle. */
    pickaxe: drawPicture(
        `<path d="M7 27 L22 12" stroke="#8a5a32" stroke-width="3.5" fill="none"/><path d="M8 9 Q19 3 28 14 L25 15 Q18 8 10 11 Z" fill="#9aa4ad"/>`,
    ),
    /** An axe: a bit on a handle. */
    axe: drawPicture(
        `<path d="M9 28 L21 6" stroke="#8a5a32" stroke-width="3.5" fill="none"/><path d="M17 8 L27 5 L28 15 L20 14 Z" fill="#9aa4ad"/>`,
    ),
    /** A hoe as the player's till frames draw it, as a 7: an orange
     *  handle up to a grey neck, and a grey blade hung down from it to
     *  one side, its edge white. */
    hoe: drawPicture(
        `<path d="M6 29 L19 8" stroke-width="6.5" stroke-linecap="round" fill="none"/><path d="M6 29 L19 8" stroke="#e2923c" stroke-width="3" stroke-linecap="round" fill="none"/><path d="M15.5 4 H29 V18 L27 20 H23.5 L22 18 V10 H15.5 Z" fill="#b3a184"/><path d="M23.5 18 H27.5" stroke="#fdfcf8" stroke-width="2.4" fill="none"/>`,
    ),
    /** A watering can: a body, a spout and a rose, each in a light blue
     *  with a dark edge, so the whole can shows on the goal's dark plate. */
    wateringCan: drawPicture(
        `<path d="M9 14 Q16 3 23 14" stroke-width="6" fill="none"/><path d="M9 14 Q16 3 23 14" stroke="#a9c8dc" stroke-width="2.5" fill="none"/><path d="M21 17 L27 9 L30 11.5 L23.5 21 Z" fill="#a9c8dc"/><circle cx="28.5" cy="9" r="3" fill="#a9c8dc"/><rect x="5" y="14" width="18" height="14" rx="1.5" fill="#6f9ab8"/><path d="M8 18 H20" stroke="#a9c8dc" stroke-width="2" fill="none"/>`,
    ),
    /** The menu's gear: a cog round its axle. */
    settings: drawPicture(
        `<path d="M14 2 H18 L18.8 6 L22 7.4 L25.4 5.2 L27.8 7.6 L25.6 11 L27 14.2 L31 15 V17 L27 17.8 L25.6 21 L27.8 24.4 L25.4 26.8 L22 24.6 L18.8 26 L18 30 H14 L13.2 26 L10 24.6 L6.6 26.8 L4.2 24.4 L6.4 21 L5 17.8 L1 17 V15 L5 14.2 L6.4 11 L4.2 7.6 L6.6 5.2 L10 7.4 L13.2 6 Z" fill="#d9b25f"/><circle cx="16" cy="16" r="4.5" fill="#2a1a10"/>`,
    ),
    /** The production book: two pages open over a spine. */
    book: drawPicture(
        `<path d="M16 8 Q10 5 3 6 V26 Q10 25 16 28 Q22 25 29 26 V6 Q22 5 16 8 Z" fill="#d9b25f"/><path d="M16 8 V28" fill="none"/><path d="M7 11 H12 M7 15 H12 M20 11 H25 M20 15 H25" fill="none" stroke-width="1.5"/>`,
    ),
    /** The forge: an anvil on its block, a hammer's glow over its face. */
    forge: drawPicture(
        `<path d="M6 11 H26 Q24 16 19 16 V21 H22 V26 H10 V21 H13 V16 Q8 15 6 11 Z" fill="#45434f"/><path d="M9 7 L14 9 M16 5 V8 M23 7 L18 9" stroke="#ff7a2e" stroke-width="1.8" fill="none"/>`,
    ),
    /** Ore: a lump of rock flecked with metal. */
    ore: drawPicture(
        `<path d="M5 22 L9 11 L18 7 L27 13 L26 24 L15 28 Z" fill="#6e6a66"/><circle cx="12" cy="17" r="2" fill="#d08a4a"/><circle cx="20" cy="14" r="1.8" fill="#d08a4a"/><circle cx="19" cy="22" r="2" fill="#d08a4a"/>`,
    ),
};
