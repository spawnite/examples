import { definePalette } from "@spawnite/engine";

//  The kit's one palette: every texture it paints shades from these
//  ramps, darkest first, so the village reads as one hand painted it.
export const palette = definePalette({
    ramps: {
        grass: [
            "#16291c",
            "#213f25",
            "#2f5a2b",
            "#477a32",
            "#6b9a3a",
            "#9cbc46",
            "#cfd862",
        ],
        //  The grass under the reference's tuft tints: a quarter of the
        //  tufts #e2f2a8, the paths' #d8e0a0, the tree cells' #b8c8a0.
        grassYellow: [
            "#132712",
            "#1d3c18",
            "#2a551c",
            "#3f7421",
            "#5f9226",
            "#8ab22e",
            "#b7cd41",
        ],
        grassPath: [
            "#132412",
            "#1c3717",
            "#284f1b",
            "#3c6b1f",
            "#5b8724",
            "#84a52c",
            "#afbe3d",
        ],
        grassMuted: [
            "#102012",
            "#183117",
            "#22471b",
            "#33601f",
            "#4d7924",
            "#71932c",
            "#95a93d",
        ],
        //  The outer scenery's and the tree cells' darker grass.
        grassDark: [
            "#12231d",
            "#1a3327",
            "#264b2f",
            "#386636",
            "#52833d",
            "#7da64c",
        ],
        dirt: [
            "#2a221f",
            "#43362f",
            "#5d4b3e",
            "#786150",
            "#937b66",
            "#ae977f",
        ],
        //  A beach's sand, from wet under the tide line to dry and sunlit.
        sand: [
            "#6f6047",
            "#8f7c5a",
            "#ad9a70",
            "#c4b083",
            "#d6c391",
            "#e6d6a8",
        ],
        stone: [
            "#22232f",
            "#343848",
            "#4b5163",
            "#677082",
            "#8d95a3",
            "#b9bec4",
        ],
        cliff: [
            "#221a1d",
            "#35292a",
            "#4c3a34",
            "#665043",
            "#836853",
            "#a28468",
        ],
        poppy: ["#4e1220", "#932530", "#d4432e", "#f9773f"],
        gold: ["#7a3f12", "#c27f1c", "#eab532", "#ffe07a"],
        daisy: ["#77778a", "#c9c4bc", "#f4efe2", "#fffdf4"],
        bluebell: ["#1b2560", "#2c43a6", "#5274dc", "#8fb0ff"],
        heather: ["#361942", "#61357f", "#9666b8"],
        bud: ["#7e3352", "#d66e92", "#ffb1c6"],
        cap: ["#4f0f10", "#a5281f", "#e3563f"],
        stem: ["#a8987c", "#d9ccb0", "#f2ead6"],
        reed: ["#33401f", "#55692a", "#82943c", "#b8b85a"],
        //  The buildings' ramps. roofRed is the reference's own; the
        //  rest are read from its frames.
        roofRed: [
            "#2a0f16",
            "#4d1a1f",
            "#7a2a26",
            "#a5402e",
            "#c9643c",
            "#e39a5a",
        ],
        slate: [
            "#141526",
            "#1f2340",
            "#2d3560",
            "#41507e",
            "#5f73a0",
            "#8c9fc2",
        ],
        thatch: [
            "#2e1d10",
            "#4f3214",
            "#7a5018",
            "#a8731f",
            "#d09a32",
            "#ecc464",
        ],
        wood: [
            "#1f1410",
            "#36231a",
            "#523424",
            "#704a30",
            "#91643f",
            "#b5875a",
        ],
        plaster: [
            "#5e5148",
            "#857565",
            "#a99886",
            "#c9b9a2",
            "#e0d3bc",
            "#f2e9d6",
        ],
        //  Dressed stone for walls, warmer than the ground's cobbles, so a
        //  shaded wall reads lilac grey as the reference's does.
        masonry: [
            "#2a2630",
            "#3d3845",
            "#565061",
            "#736c7c",
            "#968e9c",
            "#bdb5bd",
        ],
        brick: ["#2c1514", "#4a2220", "#6b3329", "#8c4836", "#ab6247"],
        glass: ["#0f1a33", "#1e3a6a", "#3767a8", "#77a6dc", "#d2e8ff"],
        cloth: ["#4a0f17", "#8a1e26", "#c0392b", "#e0653c"],
        //  A boat's blue, greyed as sea paint weathers.
        paintBlue: ["#2b4566", "#3f6489", "#5f86a8", "#86a9c6"],
        cream: ["#8f7e66", "#c8b897", "#efe2c4", "#fff6e2"],
        iron: ["#0f0e14", "#1c1b24", "#2c2a36", "#45434f"],
        //  The props' and the trees' ramps, from the reference's values.
        trim: [
            "#17110e",
            "#231915",
            "#33241c",
            "#453126",
            "#5b4230",
            "#74563d",
        ],
        crateWood: [
            "#2a1a10",
            "#4a2f1c",
            "#6e4a2c",
            "#91683f",
            "#b58a55",
            "#d4ac72",
        ],
        boulder: ["#3d4053", "#4f5468", "#626a7c", "#767e8d", "#8e97a3"],
        moss: ["#1c2f25", "#2e4a31", "#4b6b3a", "#6f8d45", "#93ad55"],
        bark: ["#321719", "#42281e", "#533923", "#8c745b", "#c8b698"],
        birch: ["#9c9a9a", "#c4c1bb", "#dedad2", "#eeebe3", "#f8f6ef"],
        leaves: [
            "#133a3a",
            "#235944",
            "#357a4d",
            "#489c55",
            "#5cbf5a",
            "#b9ecc7",
        ],
        leavesAutumn: [
            "#421c1d",
            "#743728",
            "#aa5431",
            "#e47238",
            "#f2a678",
            "#fcd8b3",
        ],
        //  A cherry's crown: deep rose in its shade to near white in the sun.
        leavesBlossom: [
            "#5a2338",
            "#8c3a55",
            "#c45f7c",
            "#e88aa4",
            "#f6bccb",
            "#fff0f3",
        ],
        pine: [
            "#071216",
            "#0e2024",
            "#163338",
            "#1f4c3d",
            "#2f6846",
            "#4b8752",
            "#78a95f",
            "#a9cf80",
        ],
        ash: ["#141116", "#221c20", "#352c2c", "#4a3f3b", "#6b5f58"],
        soil: [
            "#1d130f",
            "#2e1f17",
            "#45301f",
            "#5d4029",
            "#785335",
            "#936843",
            "#ae8255",
        ],
        fire: [
            "#451b1d",
            "#7e3428",
            "#bd4f30",
            "#ff6b35",
            "#ffa87c",
            "#ffdeba",
        ],
        paper: ["#8a7f6a", "#c9bd9f", "#ece2c6", "#fbf5e4"],
        //  A cave's rock, a violet grey, so its walls read cool against the
        //  warm earth of its floor and the torches' light, as Core Keeper's
        //  and Stardew Valley's mine walls do.
        caveRock: [
            "#16131a",
            "#262129",
            "#37303c",
            "#4a4252",
            "#615869",
            "#7c7384",
            "#9b92a2",
        ],
        //  A mine's floor: packed tan earth, warmer than a path's dirt.
        caveEarth: [
            "#3e2c20",
            "#5c4330",
            "#7d5d42",
            "#9a7653",
            "#b38e66",
            "#c9a67c",
        ],
        amethyst: [
            "#2a1240",
            "#4f2275",
            "#7d3fb0",
            "#a970e0",
            "#d4b0ff",
            "#f4e8ff",
        ],
        glowcap: ["#0d2f33", "#11605c", "#1a9a8a", "#4fe0c4", "#c4fff0"],
    },
});

/** Smooth noise, 0 to 1, repeating every `period` lattice cells, from a
 *  lattice drawn from a texture's own stream so the seed changes it. */
export function createNoise(random: () => number, period: number) {
    const lattice = Array.from({ length: period * period }, () => random());
    const at = (x: number, y: number) =>
        lattice[
            (((y % period) + period) % period) * period +
                (((x % period) + period) % period)
        ];
    return (x: number, y: number) => {
        const left = Math.floor(x);
        const top = Math.floor(y);
        const across = x - left;
        const down = y - top;
        const upper = at(left, top) * (1 - across) + at(left + 1, top) * across;
        const lower =
            at(left, top + 1) * (1 - across) + at(left + 1, top + 1) * across;
        return upper * (1 - down) + lower * down;
    };
}

/** A number from `min` up to `max`. */
export const drawBetween = (random: () => number, min: number, max: number) =>
    min + random() * (max - min);

/** A whole number from `min` to `max`, both kept. */
export const drawWhole = (random: () => number, min: number, max: number) =>
    min + Math.floor(random() * (max - min + 1));
