import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
    Color,
    DoubleSide,
    PlaneGeometry,
    type Group,
    type Mesh,
    type Texture,
} from "three";
import { texture, uniform } from "three/tsl";
import { MeshBasicNodeMaterial, type UniformNode } from "three/webgpu";
import {
    readLocalCharacter,
    useParticles,
    useSpriteTexture,
    useWorld,
} from "@spawnite/engine";
import { readTrait, TransformTrait } from "@spawnite/engine/core";
import {
    characterAdventurer,
    characterAdventurerSword,
} from "@spawnite/assets/sprites";
import adventurerSheet from "@spawnite/assets/sprites/characters/character-adventurer.json";
import swordSheet from "@spawnite/assets/sprites/characters/character-adventurer-sword.json";
import { particles } from "../kits/diorama-village";
import { DashAct, DashTrait } from "../dashCut";

//  Hyper Light Drifter, Celeste and Dead Cells each leave afterimages of
//  the body's own frame along a dash, tinted one colour and gone in a
//  blink, and Hades puffs dust where its dash leaves (from memory). So the
//  trail is the body itself, its own height and outline, never wider.

/** The trail's look: the sheet's pixels a metre, the seconds into the
 *  dash each afterimage is left at, the seconds each lives, its opacity
 *  as it is left, and its tint. */
export const dashTrailLook = {
    pixelsPerMetre: 58,
    dropSeconds: [0.03, 0.08, 0.13] as readonly number[],
    lifeSeconds: 0.12,
    opacity: 0.55,
    /** Metres behind the body each is left, where it was a moment
     *  before, so none covers the body it trails. */
    lagMetres: 0.5,
    /** The tunic's teal; the blade's pale white is `#e6f1ff`. */
    tint: "#4fc6b8",
};

/** A frame's record in a TexturePacker hash, as the sheets' JSON holds. */
interface PackedFrame {
    frame: { x: number; y: number; w: number; h: number };
    spriteSourceSize: { x: number; y: number };
    sourceSize: { w: number; h: number };
}

/** A TexturePacker hash: its frames by name and its image's size. */
interface PackedSheet {
    frames: Record<string, PackedFrame>;
    meta: { size: { w: number; h: number } };
}

/** A frame's quad about the feet, in metres: its middle and its size. */
export interface GhostQuad {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** The dash's row the way (`aimX`, `aimZ`) runs on the screen: the
 *  camera looks along -z and never turns, so +z runs down it. */
export function readGhostClip(aimX: number, aimZ: number) {
    if (Math.abs(aimX) >= Math.abs(aimZ))
        return aimX < 0 ? "dash-left" : "dash-right";
    return aimZ < 0 ? "dash-up" : "dash-down";
}

/** The dash row's frame `seconds` into the dash: the 40 ms launch, then
 *  the run. */
export const readGhostFrame = (seconds: number) => (seconds < 0.04 ? 0 : 1);

//  ponytail: the engine's sprite quad, a bottom-centre pivot and no snap,
//  rebuilt here, since the engine draws no sprite's past frame; an
//  afterimage option on CharacterSprite would retire this view.
/** Writes `frame`'s quad into `out`, its trimmed pixels where its source
 *  frame puts them, about the feet at its bottom middle. */
export function measureGhostQuad(frame: PackedFrame, out: GhostQuad) {
    const { w, h } = frame.frame;
    const ppm = dashTrailLook.pixelsPerMetre;
    out.x = (frame.spriteSourceSize.x + w / 2 - frame.sourceSize.w / 2) / ppm;
    out.y = (frame.sourceSize.h - frame.spriteSourceSize.y - h / 2) / ppm;
    out.width = w / ppm;
    out.height = h / ppm;
    return out;
}

const tint = uniform(new Color(dashTrailLook.tint));
const quad: GhostQuad = { x: 0, y: 0, width: 0, height: 0 };
const puffAt = { x: 0, y: 0, z: 0 };
const ghostCount = dashTrailLook.dropSeconds.length;

/** Shows `name`'s frame of `sheet` on `mesh`: its texels in the UVs, its
 *  quad about the feet. */
function showFrame(mesh: Mesh | null, sheet: PackedSheet, name: string) {
    const frame = sheet.frames[name];
    if (!mesh) return;
    mesh.visible = !!frame;
    if (!frame) return;
    const { w: width, h: height } = sheet.meta.size;
    const { x, y, w, h } = frame.frame;
    const uv = mesh.geometry.getAttribute("uv");
    const left = x / width;
    const right = (x + w) / width;
    const top = 1 - y / height;
    const bottom = 1 - (y + h) / height;
    uv.setXY(0, left, top);
    uv.setXY(1, right, top);
    uv.setXY(2, left, bottom);
    uv.setXY(3, right, bottom);
    uv.needsUpdate = true;
    measureGhostQuad(frame, quad);
    mesh.position.set(quad.x, quad.y, 0);
    mesh.scale.set(quad.width, quad.height, 1);
}

function makeGhostMaterial(map: Texture, fade: UniformNode<"float", number>) {
    const material = new MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
    });
    //  One flat colour through the frame's own outline.
    material.colorNode = tint;
    material.opacityNode = texture(map).a.mul(fade);
    return material;
}

/** The dash cut's trail: an afterimage of the body's own frame and its
 *  sword, tinted, left a few times along the dash and fading fast, and a
 *  puff of dust where it leaves and where it stops. A fixed pool of three,
 *  written in place: nothing is allocated a frame. */
export function DashStreak() {
    const world = useWorld();
    const effects = useParticles();
    const bodyMap = useSpriteTexture(characterAdventurer);
    const swordMap = useSpriteTexture(characterAdventurerSword);
    const ghosts = useMemo(
        () =>
            dashTrailLook.dropSeconds.map(() => {
                const fade = uniform(0);
                return {
                    fade,
                    leftAt: -1,
                    bodyGeometry: new PlaneGeometry(1, 1),
                    swordGeometry: new PlaneGeometry(1, 1),
                    bodyMaterial: makeGhostMaterial(bodyMap, fade),
                    swordMaterial: makeGhostMaterial(swordMap, fade),
                };
            }),
        [bodyMap, swordMap],
    );
    const holdersRef = useRef<(Group | null)[]>([]);
    const bodiesRef = useRef<(Mesh | null)[]>([]);
    const swordsRef = useRef<(Mesh | null)[]>([]);
    const seenRef = useRef({
        count: -1,
        act: DashAct.Idle,
        startedAt: 0,
        dropped: ghostCount,
    });
    useFrame(({ clock }) => {
        const character = readLocalCharacter(world);
        const dash = character && readTrait(character, DashTrait);
        const at = character?.get(TransformTrait)?.position;
        if (!dash || !at) return;
        const seen = seenRef.current;
        const now = clock.elapsedTime;
        if (seen.count < 0) seen.count = dash.count;
        if (dash.count !== seen.count) {
            seen.count = dash.count;
            seen.startedAt = now;
            seen.dropped = 0;
            puffAt.x = dash.fromX;
            puffAt.y = dash.fromY + 0.05;
            puffAt.z = dash.fromZ;
            effects.spawn(particles.dustPuff, { at: puffAt });
        }
        const isRunning = dash.act === DashAct.Dash;
        if (seen.act === DashAct.Dash && !isRunning) {
            puffAt.x = at.x;
            puffAt.y = at.y + 0.05;
            puffAt.z = at.z;
            effects.spawn(particles.dustPuff, { at: puffAt });
        }
        seen.act = dash.act;
        const elapsed = now - seen.startedAt;
        while (
            isRunning &&
            seen.dropped < ghostCount &&
            elapsed >= dashTrailLook.dropSeconds[seen.dropped]
        ) {
            const index = seen.dropped;
            const clip = readGhostClip(dash.aimX, dash.aimZ);
            const name = `${clip}-${readGhostFrame(dashTrailLook.dropSeconds[index])}`;
            showFrame(bodiesRef.current[index], adventurerSheet, name);
            showFrame(swordsRef.current[index], swordSheet, name);
            const run = Math.hypot(at.x - dash.fromX, at.z - dash.fromZ);
            const lag = Math.min(dashTrailLook.lagMetres, run);
            holdersRef.current[index]?.position.set(
                at.x - dash.aimX * lag,
                at.y,
                at.z - dash.aimZ * lag,
            );
            ghosts[index].leftAt = now;
            seen.dropped += 1;
        }
        for (let index = 0; index < ghostCount; index += 1) {
            const ghost = ghosts[index];
            const holder = holdersRef.current[index];
            if (!holder) continue;
            const age = ghost.leftAt < 0 ? 1 : now - ghost.leftAt;
            const share = 1 - age / dashTrailLook.lifeSeconds;
            holder.visible = share > 0;
            ghost.fade.value = Math.max(0, share) * dashTrailLook.opacity;
        }
    });
    return (
        <>
            {ghosts.map((ghost, index) => (
                <group
                    key={index}
                    visible={false}
                    ref={(holder) => {
                        holdersRef.current[index] = holder;
                    }}
                >
                    <mesh
                        ref={(mesh) => {
                            bodiesRef.current[index] = mesh;
                        }}
                        geometry={ghost.bodyGeometry}
                        material={ghost.bodyMaterial}
                        renderOrder={9}
                    />
                    <mesh
                        ref={(mesh) => {
                            swordsRef.current[index] = mesh;
                        }}
                        geometry={ghost.swordGeometry}
                        material={ghost.swordMaterial}
                        renderOrder={9}
                    />
                </group>
            ))}
        </>
    );
}
