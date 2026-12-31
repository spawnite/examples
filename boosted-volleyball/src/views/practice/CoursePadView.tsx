import { setFixedAnisotropy } from "@spawnite/engine";
import { cosine, sine } from "@spawnite/engine/core";
import { useEffect, useMemo } from "react";
import {
    AdditiveBlending,
    CanvasTexture,
    Color,
    DoubleSide,
    MeshBasicMaterial,
    RepeatWrapping,
    SRGBColorSpace,
} from "three";
import type { CoursePad } from "../../practice/activity";
import { makeDeckTrim } from "./coursePointerLook";

const padColor = new Color("#7fe6ff");
export const endPadColor = new Color("#ffcf7a");
/** Over the sand, so a pad or a mark never fights it. */
export const sandLift = 0.03;

/** A pad's outline: a frame of `inset` metres inside its edge, with three
 *  chevrons along `yaw` on a start pad, and an end pad checked as a
 *  finish, as the clock's last segment is. Drawn on a canvas once. */
function makePadSheet(
    size: readonly [number, number],
    facing: readonly [number, number] | null,
) {
    const perMetre = 32;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(size[0] * perMetre);
    canvas.height = Math.round(size[1] * perMetre);
    const context = canvas.getContext("2d");
    if (context) {
        const line = 0.18 * perMetre;
        context.strokeStyle = "#ffffff";
        context.lineWidth = line;
        context.strokeRect(
            line,
            line,
            canvas.width - 2 * line,
            canvas.height - 2 * line,
        );
        context.fillStyle = "rgba(255, 255, 255, 0.12)";
        context.fillRect(0, 0, canvas.width, canvas.height);
        if (!facing) {
            const check = 1.25 * perMetre;
            context.fillStyle = "rgba(255, 255, 255, 0.5)";
            for (let y = 0; y * check < canvas.height; y++)
                for (let x = y % 2; x * check < canvas.width; x += 2)
                    context.fillRect(x * check, y * check, check, check);
        }
        //  The canvas lies with its x along the world's x and its y along
        //  the world's z, so a chevron points the way the car starts.
        if (facing) {
            const [x, y] = facing;
            context.setTransform(
                x,
                y,
                -y,
                x,
                canvas.width / 2,
                canvas.height / 2,
            );
            context.lineWidth = line * 0.9;
            const step = perMetre * 0.9;
            for (let index = -1; index <= 1; index++) {
                const along = index * step;
                context.beginPath();
                context.moveTo(along - step * 0.35, -step * 0.55);
                context.lineTo(along + step * 0.25, 0);
                context.lineTo(along - step * 0.35, step * 0.55);
                context.stroke();
            }
        }
    }
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    // ponytail: keep the pad at 0.2.5's rate until the deck can mark
    // its paint as decoration.
    return setFixedAnisotropy(texture, 1);
}

/** Light added over the scene, both faces drawn in one pass: added light
 *  with no depth written sums the same in any order, where a transparent
 *  two-sided material otherwise draws its back faces and its front faces
 *  as two passes. */
export function makeGlow(color: Color, vertexColors = false) {
    return new MeshBasicMaterial({
        color,
        vertexColors,
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        side: DoubleSide,
        forceSinglePass: true,
    });
}

/** One pad on its deck: its frame, and chevrons along `yaw` on a start
 *  pad. */
/** The finish band's checks, metres, and its rows under the lit rim. */
const bandCheck = 0.7;
const bandRows = 2;
const bandRim = 0.22;
/** How far out from the deck's sides the band stands, metres. */
const bandOut = 0.03;

/** The finish band along a side `along` metres long: a tile of a lit rim
 *  over two rows of checks, two checks wide, repeated down the side. */
function makeFinishBand(along: number) {
    const perMetre = 32;
    const canvas = document.createElement("canvas");
    const check = bandCheck * perMetre;
    const rim = bandRim * perMetre;
    canvas.width = Math.round(2 * check);
    canvas.height = Math.round(rim + bandRows * check);
    const context = canvas.getContext("2d");
    if (context) {
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, rim);
        for (let row = 0; row < bandRows; row++)
            context.fillRect(
                (row % 2) * check,
                rim + row * check,
                check,
                check,
            );
    }
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.wrapS = RepeatWrapping;
    texture.repeat.set(along / (2 * bandCheck), 1);
    // ponytail: keep the checks at 0.2.5's rate until the deck can
    // mark the band as decoration.
    return setFixedAnisotropy(texture, 1);
}

/** The finish deck's band: its top edge lit and checks down each side,
 *  which the start sees where the deck's top is out of sight. */
export function FinishBand({ pad }: { pad: CoursePad }) {
    const [width, depth] = pad.size;
    const bands = useMemo(
        () => ({ width: makeFinishBand(width), depth: makeFinishBand(depth) }),
        [width, depth],
    );
    useEffect(
        () => () => {
            bands.width.dispose();
            bands.depth.dispose();
        },
        [bands],
    );
    const height = bandRim + bandRows * bandCheck;
    const y = pad.center[1] - height / 2;
    const sides = [
        {
            along: width,
            band: bands.width,
            at: [0, depth / 2 + bandOut],
            turn: 0,
        },
        {
            along: width,
            band: bands.width,
            at: [0, -depth / 2 - bandOut],
            turn: Math.PI,
        },
        {
            along: depth,
            band: bands.depth,
            at: [width / 2 + bandOut, 0],
            turn: Math.PI / 2,
        },
        {
            along: depth,
            band: bands.depth,
            at: [-width / 2 - bandOut, 0],
            turn: -Math.PI / 2,
        },
    ] as const;
    return (
        <group position={[pad.center[0], y, pad.center[2]]}>
            {sides.map(({ along, band, at, turn }) => (
                <mesh
                    key={turn}
                    position={[at[0], 0, at[1]]}
                    rotation={[0, turn, 0]}
                >
                    <planeGeometry args={[along, height]} />
                    <meshBasicMaterial
                        map={band}
                        color={endPadColor}
                        transparent
                        blending={AdditiveBlending}
                        depthWrite={false}
                        toneMapped={false}
                    />
                </mesh>
            ))}
        </group>
    );
}

/** The landing deck's trim, brighter than its pad. */
const landingTrimColor = endPadColor.clone().multiplyScalar(1.4);
/** The next circuit's deck's trim: the start pad's colour, dimmer than a
 *  landing's, so it reads as a deck ahead and never as the one to take. */
export const nextDeckColor = padColor.clone().multiplyScalar(0.6);

interface DeckTrimProps {
    pad: CoursePad;
    color?: Color;
}

/** A deck's lit edge and corner lamps, the landing deck's by default. */
export function DeckTrim({ pad, color = landingTrimColor }: DeckTrimProps) {
    const geometry = useMemo(() => makeDeckTrim(pad), [pad]);
    const material = useMemo(() => makeGlow(color), [color]);
    useEffect(
        () => () => {
            geometry.dispose();
            material.dispose();
        },
        [geometry, material],
    );
    return (
        <mesh
            geometry={geometry}
            material={material}
            position={[pad.center[0], pad.center[1] + trimLift, pad.center[2]]}
        />
    );
}

/** How far the trim's middle stands over the deck's top, metres. */
const trimLift = 0.02;

export function CoursePadView({
    pad,
    yaw,
}: {
    pad: CoursePad;
    yaw: number | null;
}) {
    const sheet = useMemo(
        () =>
            makePadSheet(
                pad.size,
                yaw === null ? null : [-sine(yaw), -cosine(yaw)],
            ),
        [pad.size, yaw],
    );
    useEffect(() => () => sheet.dispose(), [sheet]);
    return (
        <mesh
            position={[pad.center[0], pad.center[1] + sandLift, pad.center[2]]}
            rotation={[-Math.PI / 2, 0, 0]}
            renderOrder={2}
        >
            <planeGeometry args={[pad.size[0], pad.size[1]]} />
            <meshBasicMaterial
                map={sheet}
                color={yaw === null ? endPadColor : padColor}
                transparent
                blending={AdditiveBlending}
                depthWrite={false}
                toneMapped={false}
                polygonOffset
                polygonOffsetFactor={-2}
            />
        </mesh>
    );
}
