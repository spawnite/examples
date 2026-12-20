import { Image, useSpriteTexture } from "@spawnite/engine";
import {
    type SpriteRecolor,
    type SpriteRecolorOption,
    type SpriteSheet,
} from "@spawnite/engine/2d";
import { Suspense, useEffect, useReducer } from "react";
import { DoubleSide } from "three";

//  Hay Day's order and Stardew Valley's request show the villager who
//  asks as a bust; RPG Maker's face sets are a second drawing. A portrait
//  here is cut from the character's own sheet, the head and shoulders of
//  its idle front frame, so a sheet that changes changes its face too.

/** A portrait's square in a sheet's image, in the image's pixels from its
 *  top left. */
export interface PortraitCrop {
    x: number;
    y: number;
    size: number;
}

/** An image's pixels, four bytes each, row by row: the whole image, or a
 *  rectangle of it `width` wide whose top left stands at `x`, `y`. */
export interface ImagePixels {
    data: ArrayLike<number>;
    width: number;
    x?: number;
    y?: number;
}

/** A frame's rectangle in its image and where it stands in its untrimmed
 *  frame, as a sheet's frames give them. */
export type PortraitFrame = Pick<
    SpriteSheet["frames"][number],
    | "x"
    | "y"
    | "width"
    | "height"
    | "offsetX"
    | "offsetY"
    | "sourceWidth"
    | "sourceHeight"
>;

/** `frame`'s untrimmed frame, as it would stand in the image. */
function readWholeFrame(frame: PortraitFrame) {
    return {
        x: frame.x - frame.offsetX,
        y: frame.y - frame.offsetY,
        width: frame.sourceWidth,
        height: frame.sourceHeight,
    };
}

/** The head and shoulders a portrait takes, as shares of the figure's
 *  height from crown to sole: the side of its square, the room it keeps
 *  over the crown, and the rows read for the head's middle. */
export const portraitShares = { size: 0.36, headroom: 0.03, head: 0.28 };

/** The square round the head and shoulders of the figure in `frame`: its
 *  crown and sole read from the first and last rows any pixel shows in,
 *  and its middle from the head's rows. A trimmed frame is read in its
 *  untrimmed frame, so it cuts the square its whole frame would. Throws
 *  for a frame that shows no pixel. */
export function measurePortrait(
    { data, width, x: left = 0, y: top = 0 }: ImagePixels,
    trimmed: PortraitFrame,
): PortraitCrop {
    const frame = readWholeFrame(trimmed);
    const isShown = (x: number, y: number) =>
        x >= trimmed.x &&
        x < trimmed.x + trimmed.width &&
        y >= trimmed.y &&
        y < trimmed.y + trimmed.height &&
        data[((y - top) * width + x - left) * 4 + 3] > 0;
    const rows: { left: number; right: number }[] = [];
    for (let y = frame.y; y < frame.y + frame.height; y += 1) {
        let left = Infinity;
        let right = -Infinity;
        for (let x = frame.x; x < frame.x + frame.width; x += 1)
            if (isShown(x, y)) {
                left = Math.min(left, x);
                right = Math.max(right, x);
            }
        rows.push({ left, right });
    }
    const crown = rows.findIndex(({ right }) => right >= 0);
    let sole = rows.length - 1;
    while (sole > crown && rows[sole].right < 0) sole -= 1;
    if (crown < 0)
        throw new Error(
            `The frame at ${frame.x}, ${frame.y} shows no pixel to cut a portrait from: name a frame the figure stands in.`,
        );
    const figure = sole - crown + 1;
    const head = rows.slice(
        crown,
        crown + Math.max(1, Math.round(figure * portraitShares.head)),
    );
    const middle =
        (Math.min(...head.map(({ left }) => left)) +
            Math.max(...head.map(({ right }) => right)) +
            1) /
        2;
    const size = Math.min(
        frame.width,
        frame.height,
        Math.round(figure * portraitShares.size),
    );
    const clamp = (value: number, min: number, max: number) =>
        Math.min(max, Math.max(min, value));
    return {
        x: clamp(
            Math.round(middle - size / 2),
            frame.x,
            frame.x + frame.width - size,
        ),
        y: clamp(
            frame.y + crown - Math.round(figure * portraitShares.headroom),
            frame.y,
            frame.y + frame.height - size,
        ),
        size,
    };
}

/** The part of `crop` a portrait copies from the image: what lies in
 *  `frame`'s own pixels, and where it lands in the cut. */
export function measurePortraitCut(crop: PortraitCrop, frame: PortraitFrame) {
    const x = Math.max(crop.x, frame.x);
    const y = Math.max(crop.y, frame.y);
    return {
        x,
        y,
        width: Math.min(crop.x + crop.size, frame.x + frame.width) - x,
        height: Math.min(crop.y + crop.size, frame.y + frame.height) - y,
        toX: x - crop.x,
        toY: y - crop.y,
    };
}

/** A portrait as read: its crop in the sheet, and the crop cut into an
 *  image of its own, which a HUD and a texture both show. */
export interface Portrait {
    crop: PortraitCrop;
    /** The cut image's address, a PNG in a data URL. */
    image: string;
}

//  A shop's or a wardrobe's card shows the whole figure, as Pocket Camp's
//  closet and Stardew Valley's dresser show the farmer head to boots.
/** How much of the figure a portrait takes. */
export enum PortraitFraming {
    /** The head and shoulders, as `measurePortrait` finds them. */
    HeadAndShoulders = "head-and-shoulders",
    /** The whole untrimmed frame, head to feet. */
    FullLength = "full-length",
}

/** The square a full-length portrait takes: the whole untrimmed frame,
 *  its longer side, from its top left. */
function measureFullLength(frame: PortraitFrame): PortraitCrop {
    const whole = readWholeFrame(frame);
    return {
        x: whole.x,
        y: whole.y,
        size: Math.max(whole.width, whole.height),
    };
}

/** A sheet's image decoded, which a 2D canvas draws with no decode of
 *  its own. */
type DecodedSheet = HTMLImageElement | ImageBitmap;

/** Whether this browser decodes a bitmap from an image's file off the
 *  page's thread, and a 2D canvas draws that bitmap with no decode of
 *  its own. Chromium does, and only Chromium has
 *  `navigator.userAgentData`. Firefox and WebKit decode such a bitmap on
 *  the page's thread, and decode an element off it, as its `decode()`
 *  asks. */
//  ponytail: names the engine by an API only it has, since no feature
//  says where a decode runs. Once Firefox and WebKit decode a file's
//  bitmap off the page's thread, every browser can take that route.
function isFileBitmapOffThread() {
    return (
        typeof createImageBitmap === "function" &&
        typeof fetch === "function" &&
        "userAgentData" in navigator
    );
}

/** `image`'s file decoded away from the page's thread where the browser
 *  can, so a portrait's first cut holds no frame for a whole sheet's
 *  decode: 47 to 62 ms for a 1,536 by 5,376 sheet in WebKit, against 8
 *  to 10 ms after its `decode()`. A browser with neither route decodes
 *  the sheet at the cut's draw, on the page's thread. */
async function decodeSheet(image: string): Promise<DecodedSheet> {
    //  A URL the fetch cannot reach still loads as an element, such as an
    //  inlined data: URL a page's connect-src refuses.
    const bitmap = isFileBitmapOffThread()
        ? await fetchSheetBitmap(image).catch(() => undefined)
        : undefined;
    return bitmap ?? loadSheetElement(image);
}

/** `image`'s file fetched and decoded as a bitmap, or undefined where
 *  the server refuses it. */
async function fetchSheetBitmap(image: string) {
    //  As the image element asks, so a sheet served from another origin
    //  leaves the canvas readable.
    const response = await fetch(image, { credentials: "same-origin" });
    return response.ok ? createImageBitmap(await response.blob()) : undefined;
}

/** `image` loaded as an element and decoded off the page's thread
 *  where its `decode()` does so. */
async function loadSheetElement(image: string) {
    const element = await new Promise<HTMLImageElement>((resolve, reject) => {
        const loading = document.createElement("img");
        loading.onload = () => resolve(loading);
        loading.onerror = () =>
            reject(
                new Error(
                    `The portrait's image ${image} did not load: check that the file exists at that path.`,
                ),
            );
        //  As the engine's texture loader asks, so a sheet served from
        //  another origin leaves the canvas readable.
        loading.crossOrigin = "anonymous";
        loading.src = image;
    });
    //  A decode that fails leaves the draw to decode, as it would
    //  without one.
    await element.decode?.().catch(() => undefined);
    return element;
}

/** The pixels of `frame`'s own rectangle of `sheet`, so a sheet of a
 *  hundred frames is read one frame's worth rather than whole. */
function readFramePixels(
    sheet: DecodedSheet,
    frame: PortraitFrame,
): ImagePixels {
    const canvas = document.createElement("canvas");
    canvas.width = frame.width;
    canvas.height = frame.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("No 2D canvas to read a portrait's pixels.");
    context.drawImage(
        sheet,
        frame.x,
        frame.y,
        frame.width,
        frame.height,
        0,
        0,
        frame.width,
        frame.height,
    );
    return {
        data: context.getImageData(0, 0, frame.width, frame.height).data,
        width: frame.width,
        x: frame.x,
        y: frame.y,
    };
}

const portraits = new Map<string, Promise<Portrait>>();
const settled = new Map<string, Portrait | Error>();

/** The portrait of `image`'s frame in `recolor`, read and cut once a
 *  page. */
function loadPortrait(
    image: string,
    frame: PortraitFrame,
    recolor: SpriteRecolorOption | undefined,
    framing: PortraitFraming,
) {
    const key = `${image} ${frame.x} ${frame.y} ${frame.width} ${frame.height} ${frame.offsetX} ${frame.offsetY} ${frame.sourceWidth} ${frame.sourceHeight} ${JSON.stringify(recolor ?? null)} ${framing}`;
    let portrait = portraits.get(key);
    if (!portrait) {
        portrait = decodeSheet(image).then((sheet) => {
            try {
                const crop =
                    framing === PortraitFraming.FullLength
                        ? measureFullLength(frame)
                        : measurePortrait(readFramePixels(sheet, frame), frame);
                const cut = document.createElement("canvas");
                cut.width = crop.size;
                cut.height = crop.size;
                const part = measurePortraitCut(crop, frame);
                //  On the CPU: a GPU canvas's toDataURL waits behind the
                //  scene's first pipelines on the GPU process.
                const cutContext = cut.getContext("2d", {
                    willReadFrequently: true,
                });
                cutContext?.drawImage(
                    sheet,
                    part.x,
                    part.y,
                    part.width,
                    part.height,
                    part.toX,
                    part.toY,
                    part.width,
                    part.height,
                );
                //  Dressed as its sprite is, in the colour its seed picked.
                if (cutContext && recolor) {
                    const pixels = cutContext.getImageData(
                        0,
                        0,
                        crop.size,
                        crop.size,
                    );
                    recolorPixels(pixels.data, recolor);
                    cutContext.putImageData(pixels, 0, 0);
                }
                const read = { crop, image: cut.toDataURL("image/png") };
                settled.set(key, read);
                return read;
            } finally {
                //  A bitmap's decoded sheet would otherwise wait for the
                //  garbage collector.
                if ("close" in sheet) sheet.close();
            }
        });
        portrait.catch((error: unknown) => {
            settled.set(
                key,
                error instanceof Error ? error : new Error(String(error)),
            );
        });
        portraits.set(key, portrait);
    }
    return { key, portrait };
}

/** A sheet drawn as an image file, which a portrait cuts from, and the
 *  recolor its sprite wears, which the portrait wears too; a painted
 *  sheet, whose pixels a view paints, has no file to read. */
export type DrawnSheet = SpriteSheet & {
    readonly image: string;
    readonly recolor?: SpriteRecolorOption;
};

/** What a portrait takes: the sheet it is cut from, and which frame. */
export interface PortraitOptions {
    sheet: DrawnSheet;
    /** The frame the figure faces the camera in, by its index.
     *  @defaultValue `0`, a drawn sheet's first idle frame facing down */
    frame?: number;
    /** @defaultValue `PortraitFraming.HeadAndShoulders` */
    framing?: PortraitFraming | `${PortraitFraming}`;
}

/** A sheet's portrait, or null until its image is read. Throws for a
 *  frame the sheet does not hold. */
export function usePortrait({
    sheet,
    frame = 0,
    framing = PortraitFraming.HeadAndShoulders,
}: PortraitOptions): Portrait | null {
    const rectangle = sheet.frames[frame];
    if (!rectangle)
        throw new Error(
            `Portrait: frame ${frame} is not one of ${sheet.name}'s ${sheet.frames.length} frames, from 0.`,
        );
    const { key, portrait } = loadPortrait(
        sheet.image,
        rectangle,
        sheet.recolor,
        //  A string framing is one of the enum's values, which its
        //  template type names.
        framing as PortraitFraming,
    );
    const [, rerender] = useReducer((count: number) => count + 1, 0);
    useEffect(() => {
        let isLive = true;
        const settle = () => {
            if (isLive) rerender();
        };
        portrait.then(settle, settle);
        return () => {
            isLive = false;
        };
    }, [portrait]);
    const read = settled.get(key);
    if (read instanceof Error) throw read;
    return read ?? null;
}

/** A clear pixel a HUD portrait holds its place with while it is read. */
const clearPixel =
    "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/** What `CharacterPortrait` takes. */
export interface CharacterPortraitProps extends PortraitOptions {
    /** Who it shows, which a screen reader reads, such as the villager's
     *  name. */
    label: string;
    /** Its side in CSS pixels. @defaultValue `32` */
    size?: number;
    className?: string;
}

/** A character's head and shoulders, or its whole figure with
 *  `framing`, in a HUD, cut from its sheet and
 *  drawn at whole texels: `<CharacterPortrait sheet={miller} label="Bram" />`. */
export function CharacterPortrait({
    label,
    size = 32,
    className = "",
    ...options
}: CharacterPortraitProps) {
    const portrait = usePortrait(options);
    return (
        <Image
            src={portrait?.image ?? clearPixel}
            label={label}
            className={`[image-rendering:pixelated] ${className}`}
            style={{ width: size, height: size }}
        />
    );
}

/** What `PortraitCard` takes. */
export interface PortraitCardProps extends PortraitOptions {
    /** Its side in metres. */
    width: number;
}

/** A character's head and shoulders on a square in the scene, such as on
 *  a card pinned to a board, lit and cut out at its pixels' edges. */
export function PortraitCard({ width, ...options }: PortraitCardProps) {
    const portrait = usePortrait(options);
    //  Its own boundary, so the cut image's first load holds back the
    //  square alone, not the entity it is drawn in.
    return portrait ? (
        <Suspense fallback={null}>
            <PortraitPlane
                image={portrait.image}
                width={width}
                filter={options.sheet.filter}
            />
        </Suspense>
    ) : null;
}

/** A cut portrait's square. */
function PortraitPlane({
    image,
    width,
    filter,
}: Pick<Portrait, "image"> &
    Pick<PortraitCardProps, "width"> &
    Pick<SpriteSheet, "filter">) {
    const texture = useSpriteTexture(image, { filter });
    return (
        <mesh>
            <planeGeometry args={[width, width]} />
            <meshLambertMaterial
                map={texture}
                alphaTest={0.5}
                side={DoubleSide}
            />
        </mesh>
    );
}

//  The sprite's shader reads the same three, in the engine's
//  src/maths/recolor.ts: change them with it, so a portrait and its
//  sprite take the same pixels.
/** The least HSV saturation a pixel takes a recolor at unless the range
 *  sets its own: below it the hue is a nearly grey pixel's noise, not a
 *  colour. */
const leastRecoloredSaturation = 0.08;
/** How far past either end of a hue range a hue still counts as in it,
 *  under one step of an 8-bit colour's hue. */
const recolorHueTolerance = 1e-4;
/** The steps a range's least saturation is read in: thousandths. */
const recolorSaturationSteps = 1000;

/** Recolors `pixels`, RGBA bytes as an image file stores them, in place,
 *  as a sprite's `recolor` draws its copy: a pixel whose hue falls in a
 *  range, the first it falls in, takes the range's hue and its brightness
 *  scaled, its saturation kept. For a picture cut from a sheet on a
 *  canvas, such as a portrait, so it wears the colour its sprite does.
 *  Throws on a recolor the sprite's check refuses, such as a brightness
 *  that is not finite or a third range. */
export function recolorPixels(
    pixels: Uint8ClampedArray,
    recolor: SpriteRecolorOption,
): void {
    //  `Array.isArray` narrows no readonly tuple, so the cast says what it
    //  found.
    const ranges = Array.isArray(recolor)
        ? (recolor as readonly SpriteRecolor[])
        : [recolor as SpriteRecolor];
    //  Untyped code may hand a list other than a pair, or a hole in one,
    //  which `Array.from` reads as undefined.
    if (
        (Array.isArray(recolor) && ranges.length !== 2) ||
        Array.from(ranges).some((range) => !range)
    )
        throw new Error(
            `recolorPixels: recolor takes one range or a pair, not ${ranges.length}, as the sprite's recolor does.`,
        );
    const read = ranges.map((range) => {
        const {
            hueRange,
            hue: target,
            brightness = 1,
            minSaturation = leastRecoloredSaturation,
        } = range;
        //  Untyped code may hand a range without its two hue ends.
        const isPair = Array.isArray(hueRange) && hueRange.length === 2;
        const [least, most] = isPair ? hueRange : [Number.NaN, Number.NaN];
        if (!(
            isPair &&
            [least, most, target, minSaturation].every(
                (turn) => typeof turn === "number" && turn >= 0 && turn <= 1,
            ) &&
            brightness >= 0 &&
            Number.isFinite(brightness)
        ))
            throw new Error(
                `recolorPixels: recolor { hueRange: [${least}, ${most}], hue: ${target}, brightness: ${brightness}, minSaturation: ${minSaturation} } needs each hue and the least saturation from 0 to 1, a hue round the wheel from red, and a finite brightness of 0 or more, as the sprite's recolor does.`,
            );
        return {
            least,
            most,
            target,
            brightness,
            //  To a thousandth, as the sprite's record holds it.
            minSaturation:
                Math.round(minSaturation * recolorSaturationSteps) /
                recolorSaturationSteps,
        };
    });
    for (let at = 0; at < pixels.length; at += 4) {
        const red = pixels[at] / 255;
        const green = pixels[at + 1] / 255;
        const blue = pixels[at + 2] / 255;
        const value = Math.max(red, green, blue);
        const chroma = value - Math.min(red, green, blue);
        const saturation = value > 0 ? chroma / value : 0;
        if (chroma === 0) continue;
        const sector =
            value === red
                ? ((((green - blue) / chroma) % 6) + 6) % 6
                : value === green
                  ? (blue - red) / chroma + 2
                  : (red - green) / chroma + 4;
        const hue = sector / 6;
        //  The wheel is round: a hue a turn on or back is the same hue,
        //  so an exact red, 0, is at a range's end of 1.
        const range = read.find(
            ({ least, most, minSaturation }) =>
                saturation >= minSaturation &&
                (least <= most
                    ? isHueBetween(hue, least, most) ||
                      isHueBetween(hue + 1, least, most) ||
                      isHueBetween(hue - 1, least, most)
                    : hue >= least - recolorHueTolerance ||
                      hue <= most + recolorHueTolerance),
        );
        if (!range) continue;
        const drawn = Math.min(value * range.brightness, 1);
        for (const [channel, offset] of [
            [0, 5],
            [1, 3],
            [2, 1],
        ] as const) {
            const turn = (range.target * 6 + offset) % 6;
            pixels[at + channel] =
                (drawn -
                    drawn *
                        saturation *
                        Math.max(0, Math.min(turn, 4 - turn, 1))) *
                255;
        }
    }
}

const isHueBetween = (hue: number, least: number, most: number) =>
    hue >= least - recolorHueTolerance && hue <= most + recolorHueTolerance;
