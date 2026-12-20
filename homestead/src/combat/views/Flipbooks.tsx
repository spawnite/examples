import { useSyncExternalStore } from "react";
import { Entity } from "@spawnite/engine";
import {
    Sprite,
    SpriteBlendMode,
    SpritePivot,
    type SpriteSheet,
} from "@spawnite/engine/2d";

//  ponytail: a game-side player of one-shot drawn effects. The engine piece
//  it stands in for plays a sheet's clip once at a point, facing the
//  camera, and frees its sprite when the clip ends, such as
//  `playSpriteEffect(world, sheet, clip, { at, opacity })`, as Unity's
//  particle flipbook and Godot's AnimatedSprite3D played once do. Every 2D
//  game with a hit or a cast repeats it.

/** Where and how a drawn effect plays. */
export interface FlipbookOptions {
    at: { x: number; y: number; z: number };
    /** From 1, whole, to 0, as Reduce effects tones it down. */
    opacity?: number;
    /** Over its drawn size, 1 by default. */
    scale?: number;
}

/** One drawn effect playing at a point. */
interface FlipbookPlay<Clip extends string> {
    id: number;
    clip: Clip;
    x: number;
    y: number;
    z: number;
    opacity: number;
    scale: number;
}

/** The sorting layer drawn effects take, over every body at their place,
 *  as a 2D game draws its hits over the sprites they land on. */
export const flipbookLayer = 2;

/** How a sheet's drawn effects stand: `upright` to the camera, or else
 *  flat on the ground. */
export interface FlipbooksOptions {
    upright?: boolean;
}

/** Declares the one-shot effects of `sheet`: `play` starts a clip once at a
 *  point, and `View`, mounted once in the scene, draws every one playing
 *  until its clip ends. */
export function defineFlipbooks<Clip extends string>(
    sheet: SpriteSheet<Clip>,
    { upright = false }: FlipbooksOptions = {},
) {
    let plays: readonly FlipbookPlay<Clip>[] = [];
    let nextId = 0;
    const listeners = new Set<() => void>();
    const emit = () => listeners.forEach((listener) => listener());
    const subscribe = (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
    };
    const readPlays = () => plays;
    const end = (id: number) => {
        plays = plays.filter((play) => play.id !== id);
        emit();
    };
    function play(clip: Clip, { at, opacity = 1, scale = 1 }: FlipbookOptions) {
        nextId += 1;
        plays = [
            ...plays,
            { id: nextId, clip, x: at.x, y: at.y, z: at.z, opacity, scale },
        ];
        emit();
    }
    function View() {
        const playing = useSyncExternalStore(subscribe, readPlays);
        return (
            <Entity cosmetic>
                {playing.map((shown) => (
                    <group
                        key={shown.id}
                        position={[shown.x, shown.y, shown.z]}
                        scale={shown.scale}
                    >
                        <Sprite
                            sheet={sheet}
                            clip={shown.clip}
                            pivot={SpritePivot.Center}
                            blend={SpriteBlendMode.Alpha}
                            opacity={shown.opacity}
                            sortingLayer={flipbookLayer}
                            upright={upright}
                            onClipEnd={() => end(shown.id)}
                        />
                    </group>
                ))}
            </Entity>
        );
    }
    return { play, View };
}
