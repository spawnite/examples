import { createSeededRandom } from "@spawnite/engine";
import { useLiveReducedMotion } from "@spawnite/ui";
import { AnimatePresence, domAnimation, LazyMotion, m } from "motion/react";

//  Stardew Valley draws its shipping report over the farm's night sky; this
//  one is the farm's own night in its pixel look, drawn in code: flat bands
//  from deep blue to violet, pixel stars, the moon, and the farm's roofs,
//  mill and firs dark along the bottom.

/** Seconds the sky takes to come in over the sleep's black, and to clear
 *  once the farmer wakes, shorter than the black's own rise, so the sky is
 *  gone before the morning shows. */
export const nightSkyFade = { inSeconds: 0.4, outSeconds: 0.3 };

/** The sky's bands, top to horizon, as hard stops of one gradient. */
const bands = [
    ["#0f1430", 0],
    ["#151b3e", 22],
    ["#1c224d", 42],
    ["#26285a", 60],
    ["#332d66", 74],
    ["#41336f", 86],
] as const;
const skyBackground = `linear-gradient(${bands
    .map(([color, from], index) => {
        const to = bands[index + 1]?.[1] ?? 100;
        return `${color} ${from}% ${to}%`;
    })
    .join(", ")})`;

//  The stars and the moon are drawn on a 320 by 180 grid of the game's
//  pixels, scaled to cover the screen; the ridge along the bottom takes the
//  same scale, so its pixels and the sky's match on any screen.
const skyWidth = 320;
const skyHeight = 180;
const ridgeHeight = 48;
/** The ridge's height on the page: its grid rows at the sky's scale, which
 *  is the larger of the screen's width over 320 and its height over 180. */
const ridgeCss = `max(${(ridgeHeight / skyWidth) * 100}vw, ${(ridgeHeight / skyHeight) * 100}vh)`;

/** A box on the grid, as a path's piece. */
interface BoxOptions {
    x: number;
    y: number;
    width: number;
    height: number;
}
const drawBox = ({ x, y, width, height }: BoxOptions) =>
    `M${x} ${y}h${width}v${height}h${-width}z`;

/** One pixel at `x`, `y`. */
const drawPixel = (x: number, y: number) =>
    drawBox({ x, y, width: 1, height: 1 });

/** The faint stars, scattered once over the sky's upper part from a fixed
 *  seed, so every night shows the same sky. */
const faintStars = (() => {
    const next = createSeededRandom(12983);
    let path = "";
    for (let index = 0; index < 90; index += 1)
        path += drawPixel(
            Math.floor(next() * skyWidth),
            Math.floor(next() * 130),
        );
    return path;
})();

/** The bright stars, each a pixel cross, and the seconds of its twinkle. */
const brightStars = [
    { x: 34, y: 22, seconds: 4.2 },
    { x: 92, y: 48, seconds: 5.6 },
    { x: 128, y: 14, seconds: 3.8 },
    { x: 162, y: 58, seconds: 6.1 },
    { x: 214, y: 40, seconds: 4.9 },
    { x: 266, y: 18, seconds: 5.3 },
    { x: 298, y: 62, seconds: 4.5 },
] as const;

/** A bright star's cross: its middle and one pixel each way. */
const drawCross = (x: number, y: number) =>
    drawPixel(x, y) +
    drawPixel(x - 1, y) +
    drawPixel(x + 1, y) +
    drawPixel(x, y - 1) +
    drawPixel(x, y + 1);

/** A stepped triangle, one pixel row at a time from its tip at `x`, `top`
 *  down to `bottom`, each row `wideningPerRow` pixels wider on each side:
 *  a fir or a gable roof. */
interface SteppedTriangleOptions {
    x: number;
    top: number;
    bottom: number;
    wideningPerRow: number;
}
function drawSteppedTriangle({
    x,
    top,
    bottom,
    wideningPerRow,
}: SteppedTriangleOptions) {
    let path = "";
    for (let row = 0; top + row < bottom; row += 1) {
        const half = Math.round(row * wideningPerRow);
        path += drawBox({
            x: x - half,
            y: top + row,
            width: half * 2 + 1,
            height: 1,
        });
    }
    return path;
}

/** A disc of pixel rows round `x`, `y`, `radius` pixels across each way:
 *  the moon and its ring. */
interface DiscOptions {
    x: number;
    y: number;
    radius: number;
}
function drawDisc({ x, y, radius }: DiscOptions) {
    let path = "";
    for (let row = -radius; row < radius; row += 1) {
        const half = Math.round(Math.sqrt(radius ** 2 - (row + 0.5) ** 2));
        path += drawBox({
            x: x - half,
            y: y + row,
            width: half * 2,
            height: 1,
        });
    }
    return path;
}

/** The moon's middle on the sky's grid: above the card on a wide screen,
 *  and inside what a phone held upright shows of the grid's middle. */
const moon = { x: 172, y: 19 };
/** The moon's ring of light, its face and the face's darker marks. */
const moonGlow = drawDisc({ ...moon, radius: 12 });
const moonFace = drawDisc({ ...moon, radius: 9 });
const moonMarks =
    drawBox({ x: moon.x - 5, y: moon.y - 4, width: 3, height: 2 }) +
    drawBox({ x: moon.x + 2, y: moon.y + 2, width: 2, height: 2 }) +
    drawPixel(moon.x - 2, moon.y + 4);

/** The far hills, a shade over the sky's last band. */
const farHills = `M0 ${ridgeHeight}V34h12v-2h18v-2h22v2h20v2h30v-2h24v-2h30v2h26v2h28v-2h26v-2h24v2h22v2h18v2h20V${ridgeHeight}z`;

/** A fir at `x` standing `height` pixels over the ground at row 44. */
const drawFir = (x: number, height: number) =>
    drawSteppedTriangle({
        x,
        top: 44 - height,
        bottom: 42,
        wideningPerRow: 0.45,
    }) + drawBox({ x, y: 42, width: 1, height: 2 });

//  The farmhouse and the barn stand near the middle, where a phone held
//  upright still shows them; the mill and the firs run out to the sides.
const ridge = [
    //  The near ground, with a rise under the farmhouse.
    drawBox({ x: 0, y: 44, width: skyWidth, height: ridgeHeight - 44 }),
    drawBox({ x: 118, y: 42, width: 92, height: 2 }),
    //  The farmhouse: its walls, gable and chimney.
    drawBox({ x: 132, y: 30, width: 28, height: 12 }),
    drawSteppedTriangle({ x: 146, top: 17, bottom: 31, wideningPerRow: 1.1 }),
    drawBox({ x: 153, y: 19, width: 3, height: 8 }),
    //  The barn, lower, beside it.
    drawBox({ x: 170, y: 31, width: 24, height: 11 }),
    drawSteppedTriangle({ x: 182, top: 22, bottom: 32, wideningPerRow: 1.25 }),
    //  The mill: its tower and four sails.
    drawBox({ x: 98, y: 24, width: 7, height: 20 }),
    drawBox({ x: 97, y: 28, width: 9, height: 16 }),
    ...Array.from({ length: 9 }, (_, index) =>
        [
            drawPixel(101 - index, 23 - index),
            drawPixel(102 + index, 23 - index),
            drawPixel(101 - index, 24 + index),
            drawPixel(102 + index, 24 + index),
        ].join(""),
    ),
    //  A fence along the rise.
    ...Array.from({ length: 6 }, (_, index) =>
        drawBox({ x: 200 + index * 5, y: 39, width: 1, height: 5 }),
    ),
    drawBox({ x: 200, y: 40, width: 26, height: 1 }),
    //  The firs, the woods past the farm.
    ...[
        [4, 18],
        [14, 24],
        [24, 16],
        [44, 20],
        [56, 26],
        [68, 17],
        [80, 14],
        [118, 12],
        [234, 22],
        [246, 28],
        [258, 18],
        [276, 24],
        [290, 15],
        [304, 26],
        [316, 19],
    ].map(([x = 0, height = 0]) => drawFir(x, height)),
].join("");

/** The farmhouse's two lit windows. */
const windows =
    drawBox({ x: 137, y: 38, width: 3, height: 3 }) +
    drawBox({ x: 147, y: 38, width: 3, height: 3 });

/** The farm's night sky over the whole screen, behind the night report's
 *  card while `isShown`: it fades in over the sleep's black and out before
 *  the morning, and costs nothing while it is not shown. With reduced
 *  motion on, its stars hold still. It takes no press. */
export function NightSky({ isShown }: { isShown: boolean }) {
    const isReduced = useLiveReducedMotion();
    return (
        <LazyMotion features={domAnimation}>
            <AnimatePresence>
                {isShown && (
                    <m.div
                        key="sky"
                        data-night-sky
                        aria-hidden
                        //  Over the HUD, as the veil of the opening stands,
                        //  and under the report's dialog in the top layer.
                        //  Black at once, as the sleep's own black, so the
                        //  HUD never shows while the sky comes in.
                        className="pointer-events-none fixed inset-0 z-40 overflow-hidden bg-black"
                        exit={{
                            opacity: 0,
                            transition: { duration: nightSkyFade.outSeconds },
                        }}
                    >
                        <m.div
                            className="absolute inset-0"
                            style={{ background: skyBackground }}
                            initial={{ opacity: 0 }}
                            animate={{
                                opacity: 1,
                                transition: {
                                    duration: nightSkyFade.inSeconds,
                                },
                            }}
                        >
                            <svg
                                className="absolute inset-0 size-full"
                                viewBox={`0 0 ${skyWidth} ${skyHeight}`}
                                preserveAspectRatio="xMidYMin slice"
                                shapeRendering="crispEdges"
                            >
                                <path
                                    d={faintStars}
                                    fill="#c8d3e0"
                                    opacity={0.55}
                                />
                                {brightStars.map(({ x, y, seconds }) => (
                                    <path
                                        key={x}
                                        d={drawCross(x, y)}
                                        fill="#fff1cf"
                                    >
                                        {!isReduced && (
                                            <animate
                                                attributeName="opacity"
                                                values="1;1;0.3;1"
                                                keyTimes="0;0.6;0.8;1"
                                                calcMode="discrete"
                                                dur={`${seconds}s`}
                                                repeatCount="indefinite"
                                            />
                                        )}
                                    </path>
                                ))}
                                {/*  The moon, with a soft ring of its light. */}
                                <path
                                    d={moonGlow}
                                    fill="#f3ecd0"
                                    opacity={0.07}
                                />
                                <path d={moonFace} fill="#f3ecd0" />
                                <path d={moonMarks} fill="#d9cfae" />
                            </svg>
                            <svg
                                className="absolute inset-x-0 bottom-0 w-full"
                                style={{ height: ridgeCss }}
                                viewBox={`0 0 ${skyWidth} ${ridgeHeight}`}
                                preserveAspectRatio="xMidYMax slice"
                                shapeRendering="crispEdges"
                            >
                                <path d={farHills} fill="#22234a" />
                                <path d={ridge} fill="#0b0d1f" />
                                <path d={windows} fill="#ffd36a" />
                            </svg>
                        </m.div>
                    </m.div>
                )}
            </AnimatePresence>
        </LazyMotion>
    );
}
