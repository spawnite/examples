import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
    DoubleSide,
    PlaneGeometry,
    Vector3,
    type Mesh,
    type MeshBasicMaterial,
} from "three";
import {
    type Entity,
    readLocalCharacter,
    readTrait,
    useSpriteTexture,
    useWorld,
} from "@spawnite/engine";
import { ClipLoopMode, defineSpriteSheet } from "@spawnite/engine/2d";
import chainArcData from "../effects/chain-arc.json";
import {
    chainLinkCap,
    ChainBoltTrait,
    type ChainBoltState,
} from "../chainBolt";
import {
    layFacingStrip,
    readEffectOpacity,
    staffFlipbooks,
} from "./StaffEffects";
import { readCastOrigin } from "../staff";

//  Diablo IV's and Path of Exile's chain lightning draw each jump as a
//  thick jagged bolt that runs out from the last body to the next, with a
//  burst on each body (from memory). Each jump here is a drawn strip from
//  art/staff-effects.px.js laid between the two bodies, facing the camera.

const base = import.meta.env.BASE_URL;

/** The chain bolt's arc: a strip of four flickering frames. */
export const chainArcSheet = defineSpriteSheet({
    image: `${base}effects/chain-arc.png`,
    data: chainArcData,
    clips: { arc: { frames: [0, 1, 2, 3], loop: ClipLoopMode.Loop } },
});

/** How a jump's arc shows: its seconds on screen, the seconds it runs out
 *  from the last body to the next, the seconds each flicker frame holds,
 *  its thickness in metres, the strip's 28 pixels at 58 a metre, and its
 *  height over the body's feet. */
export const chainArcLook = {
    seconds: 0.32,
    growSeconds: 0.06,
    flickerSeconds: 0.04,
    thickness: 28 / 58,
    height: 0.6,
};

/** A jump's arc at one moment: the share of the jump it has run, its
 *  flicker frame and its opacity. */
export interface ChainArc {
    share: number;
    frame: number;
    opacity: number;
}

const arcFrameCount = chainArcSheet.clips.arc.frames.length;
const arcScratch: ChainArc = { share: 0, frame: 0, opacity: 0 };

/** The arc of a jump `seconds` after it struck, written into `out`: it
 *  runs out over its grow, flickers, and fades once it has reached. */
export function readChainArc(seconds: number, out = arcScratch): ChainArc {
    const { growSeconds, flickerSeconds } = chainArcLook;
    const total = chainArcLook.seconds;
    out.share = Math.min(1, Math.max(0, seconds / growSeconds));
    out.frame =
        Math.floor(Math.max(0, seconds) / flickerSeconds) % arcFrameCount;
    out.opacity =
        seconds >= total
            ? 0
            : seconds <= growSeconds
              ? 1
              : 1 - (seconds - growSeconds) / (total - growSeconds);
    return out;
}

const card = new PlaneGeometry(1, 1);
const from = new Vector3();
const to = new Vector3();
const reach = new Vector3();
const eye = new Vector3();

/** Writes into `out` where `bolt`'s first arc leaves `character`'s
 *  staff, the gem on its row's release frame, where its gather ends, and
 *  returns `out`, or undefined for a body with no place. */
export function readChainStart(
    character: Entity,
    bolt: Pick<ChainBoltState, "rowAimX" | "rowAimZ">,
    out: Vector3,
) {
    boltAim.x = bolt.rowAimX;
    boltAim.z = bolt.rowAimZ;
    return readCastOrigin(character, out, boltAim);
}
const boltAim = { x: 0, z: -1 };

/** The local character's chain bolts: a drawn arc running out along each
 *  jump, and a burst on each body as the arc reaches it. */
export function ChainBoltEffects() {
    const world = useWorld();
    const image = useSpriteTexture(chainArcSheet.image);
    //  A copy of the image each jump, so each shows its own frame.
    const textures = useMemo(
        () => Array.from({ length: chainLinkCap }, () => image.clone()),
        [image],
    );
    const meshesRef = useRef<(Mesh<PlaneGeometry, MeshBasicMaterial> | null)[]>(
        [],
    );
    const seenRef = useRef({
        count: -1,
        links: 0,
        startedAt: Array.from({ length: chainLinkCap }, () => -99),
        isBurstOwed: Array.from({ length: chainLinkCap }, () => false),
    });
    useFrame(({ clock, camera }) => {
        const character = readLocalCharacter(world);
        const bolt = character && readTrait(character, ChainBoltTrait);
        if (!bolt) return;
        const seen = seenRef.current;
        const now = clock.elapsedTime;
        const opacity = readEffectOpacity();
        camera.getWorldPosition(eye);
        if (seen.count < 0) seen.count = bolt.count;
        if (bolt.count !== seen.count) {
            seen.count = bolt.count;
            seen.links = 0;
        }
        for (let index = seen.links; index < bolt.links; index += 1) {
            seen.startedAt[index] = now;
            seen.isBurstOwed[index] = true;
        }
        seen.links = bolt.links;
        const { chain } = bolt;
        const { height } = chainArcLook;
        for (let index = 0; index < chainLinkCap; index += 1) {
            const mesh = meshesRef.current[index];
            if (!mesh) continue;
            const arc = readChainArc(now - seen.startedAt[index]);
            mesh.visible = index < bolt.links && arc.opacity > 0;
            if (!mesh.visible) continue;
            if (index === 0) {
                if (!readChainStart(character, bolt, from)) {
                    mesh.visible = false;
                    continue;
                }
            } else {
                const last = chain.links[index - 1];
                from.set(last.x, last.y + height, last.z);
            }
            const link = chain.links[index];
            to.set(link.x, link.y + height, link.z);
            reach.copy(from).lerp(to, Math.max(arc.share, 0.01));
            layFacingStrip(mesh, {
                from,
                to: reach,
                thickness: chainArcLook.thickness,
                eye,
            });
            //  The strip shows its frame, cut to the share it has run.
            const sheet = chainArcSheet;
            const rect = sheet.frames[sheet.clips.arc.frames[arc.frame].frame];
            const texture = textures[index];
            texture.repeat.set(
                (rect.width / sheet.imageWidth) * arc.share,
                rect.height / sheet.imageHeight,
            );
            texture.offset.set(
                rect.x / sheet.imageWidth,
                1 - (rect.y + rect.height) / sheet.imageHeight,
            );
            const material = mesh.material;
            if (material.map !== texture) {
                material.map = texture;
                material.needsUpdate = true;
            }
            material.opacity = arc.opacity * opacity;
            if (seen.isBurstOwed[index] && arc.share >= 1) {
                seen.isBurstOwed[index] = false;
                staffFlipbooks.play("chain-burst", { at: to, opacity });
            }
        }
    });
    return (
        <>
            {textures.map((_, index) => (
                <mesh
                    key={index}
                    ref={(mesh) => {
                        meshesRef.current[index] = mesh as Mesh<
                            PlaneGeometry,
                            MeshBasicMaterial
                        > | null;
                    }}
                    geometry={card}
                    visible={false}
                    frustumCulled={false}
                    matrixAutoUpdate={false}
                    renderOrder={10}
                >
                    <meshBasicMaterial
                        toneMapped={false}
                        transparent
                        depthWrite={false}
                        side={DoubleSide}
                    />
                </mesh>
            ))}
        </>
    );
}
