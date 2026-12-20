import { inverseExposure } from "@spawnite/engine/nodes";
import { AdditiveBlending, DoubleSide, Mesh, PlaneGeometry } from "three";
import {
    materialColor,
    materialOpacity,
    positionWorld,
    smoothstep,
    texture,
} from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { readThinRing } from "../effects/effectSprites";

//  A heavy hit's ring in the air: the ring sprite on an additive card that
//  fades out over its last stretch above the sand, so the ground never cuts
//  its lower arc in a straight line. One draw.

/** The court's sand height, and the height over it under which the ring
 *  fades out, metres. */
const sandY = 0;
const groundFade = 1.1;

/** The ring's colour and opacity nodes, built once and shared by every
 *  card, so the loading screen's copy builds the program play draws: a
 *  node material's program follows its nodes. Each card's own colour and
 *  opacity are its material's. */
let nodes:
    | {
          colorNode: MeshBasicNodeMaterial["colorNode"];
          opacityNode: MeshBasicNodeMaterial["opacityNode"];
      }
    | undefined;

function readRingNodes() {
    if (nodes) return nodes;
    const sprite = texture(readThinRing());
    nodes = {
        //  Held through the frame's exposure, as the glow cards are.
        colorNode: sprite.rgb.mul(materialColor).mul(inverseExposure),
        opacityNode: sprite.a
            .mul(materialOpacity)
            .mul(smoothstep(sandY, sandY + groundFade, positionWorld.y)),
    };
    return nodes;
}

/** A hidden ring card a metre square facing +z, drawn among the hit's
 *  glow cards and never culled, since its owner moves and scales it each
 *  frame. Its owner sets its colour and opacity. */
export function createHitRingCard() {
    const material = new MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
        toneMapped: false,
        //  Both faces in one submission, as the glow cards draw.
        forceSinglePass: true,
        name: "Hit ring",
    });
    Object.assign(material, readRingNodes());
    const mesh = new Mesh(new PlaneGeometry(1, 1), material);
    mesh.renderOrder = 3;
    mesh.frustumCulled = false;
    mesh.visible = false;
    return mesh;
}
