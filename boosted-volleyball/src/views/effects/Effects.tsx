import { useThree } from "@react-three/fiber";
import { Particles, WarmCopies } from "@spawnite/engine";
import { useEffect, useMemo, useState } from "react";
import { InstancedMesh, Mesh, MeshBasicMaterial, PlaneGeometry } from "three";
import { useGarageView } from "../../hud/carPreview/showroomState";
import { readBoostBeads, readCourtEffects } from "./courtEffects";
import { courtColors } from "../court/courtMaterials";
import { createBallRim } from "../ball/ballRim";
import { EndBursts } from "./EndBursts";
import { readGlow, readHotCore, readRing } from "./effectSprites";
import { createSandFanCopies, PointEffects } from "./PointEffects";
import { createPearlBloomCopies } from "./PearlBloomView";
import {
    createBellyGlowCopy,
    createCarFireCopy,
} from "../carEffects/CarFlashes";
import { createFlameRibbon } from "../ball/flameRibbon";
import { createContactCard } from "../ball/contactCard";
import { createSetLiftCard } from "../set/setColumn";
import { createHitRingCard } from "../ball/hitRing";
import { createSetRingMesh } from "../set/SetRing";
import { createSetRangeCopy } from "../set/SetRangeView";
import {
    createPlumeMaterial,
    createStockPlumes,
    flameFlow,
    waterFlow,
} from "../carEffects/Plumes";
import { createTrackRibbon } from "../carEffects/tyreTracks";
import { createSpeedTrailCopy } from "../carEffects/speedTrails";
import { createSkinLayerCopies } from "../carEffects/skinLayer";
import { createGlowCard, createGlowMaterial } from "./effectLook";

//  The court's effects that stand apart from any one view: the particles
//  every view plays through and the burst where a point lands, in the
//  scoring side's colour. Each car's contact shadow is its own view's.

/** The warm copies that draw with a material their view shares, which
 *  the copies never dispose. */
const sharedCopies = new WeakSet<Mesh>();

function keepMaterial<Copy extends Mesh>(mesh: Copy) {
    sharedCopies.add(mesh);
    return mesh;
}

/** A hidden copy of each effect material that draws only in play, the
 *  plume's, the glow cards', the landing's rings, the lit flight's tail
 *  and rim, the cars' jump and flip fire, the tyre tracks', the wall dot's,
 *  the set's reach rings, the cars' speed trails, the heavy hit's ring,
 *  the hit's contact cards, the set's column and the point's sand fan
 *  and pearl bloom, so the loading screen
 *  builds their shaders and uploads their sprites rather than the frame
 *  that first draws one. */
function WarmEffects() {
    const copies = useMemo(() => {
        //  A mesh that draws no triangles builds no pipeline.
        const tail = createFlameRibbon().mesh;
        tail.geometry.setDrawRange(0, Infinity);
        const orange = createStockPlumes(courtColors.orange);
        const blue = createStockPlumes(courtColors.blue);
        const meshes = [
            new Mesh(orange.boost, createPlumeMaterial()),
            //  The skins' plumes, their patterns running, and Apex GT's side
            //  flames instanced.
            new Mesh(blue.boost, createPlumeMaterial(flameFlow)),
            new Mesh(orange.lift, createPlumeMaterial(waterFlow)),
            Object.assign(
                new InstancedMesh(blue.lift, createPlumeMaterial(), 1),
                { count: 1 },
            ),
            new Mesh(new PlaneGeometry(1, 1), createGlowMaterial(readGlow())),
            keepMaterial(tail),
            keepMaterial(createBallRim({ isLow: false }).mesh),
            keepMaterial(createCarFireCopy()),
            keepMaterial(createBellyGlowCopy()),
            createGlowCard(readRing(), { renderOrder: 3 }),
            ...createSandFanCopies(),
            ...createPearlBloomCopies(),
            //  The ball's wall dot, opaque and hidden until a path turns off a
            //  wall.
            new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial()),
            keepMaterial(createTrackRibbon().mesh),
            keepMaterial(createSetRingMesh()),
            keepMaterial(createSetRangeCopy()),
            keepMaterial(createSpeedTrailCopy()),
            ...createSkinLayerCopies().map(keepMaterial),
            createHitRingCard(),
            createContactCard(readGlow()),
            createContactCard(readHotCore()),
            createSetLiftCard(),
        ];
        //  A compile passes a hidden mesh by, so each copy shows inside
        //  the hidden group, as the cards and the flame start hidden.
        for (const mesh of meshes) mesh.visible = true;
        return meshes;
    }, []);
    useEffect(
        () => () => {
            for (const mesh of copies) {
                mesh.geometry.dispose();
                if (!sharedCopies.has(mesh)) mesh.material.dispose();
            }
        },
        [copies],
    );
    return (
        <WarmCopies characterFade={false}>
            {copies.map((mesh) => (
                <primitive key={mesh.uuid} object={mesh} />
            ))}
        </WarmCopies>
    );
}

/** The scene's particles and the effects that belong to no one view. */
export function Effects() {
    const camera = useThree((state) => state.camera);
    // Changing the list warms every batch. Extend it once on the first
    // stock close-up and keep it stable through the handoff to play.
    const closeUp = useGarageView({ stockOnly: true });
    const [hasPreview, setHasPreview] = useState(closeUp);
    if (closeUp && !hasPreview) setHasPreview(true);
    const effects = useMemo(() => {
        const list = readCourtEffects(camera);
        if (hasPreview) list.push(readBoostBeads(camera, true));
        return list;
    }, [camera, hasPreview]);
    return (
        <>
            <Particles effects={effects} />
            <PointEffects />
            <EndBursts />
            <WarmEffects />
        </>
    );
}
