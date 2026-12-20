//  The butterfly the guide dog snaps at: it flutters down over its nose,
//  slips the bite and flies off.
import { useFrame } from "@react-three/fiber";
import { usePixelTexture } from "@spawnite/engine";
import { useMemo, useRef, type RefObject } from "react";
import { Mesh, PlaneGeometry, Vector3 } from "three";
import { snapBiteSeconds } from "./dogActs";
import { createGuideCardMaterial, guideCardRenderOrder } from "./GladeCritters";
import {
    butterflyAtlas,
    butterflyFrame,
    butterflyRamps,
    critterPixelsPerMetre,
    WingFrame,
} from "./gladeCritterArt";
import { faceCamera, pull, setCell, smooth, useDisposal } from "./trailCards";

/** A flight over the dog's nose, or null with none. */
export interface SnapFlight {
    /** The dog's feet, and the way it faces: -1 left, 1 right. */
    at: Vector3;
    side: number;
    seconds: number;
}

const size = butterflyFrame / critterPixelsPerMetre;
/** The whole flight, and the part at each end it grows in and shrinks
 *  out over, in seconds. */
const flight = { seconds: 2.3, edge: 0.35 };
/** The brimstone, whose yellow reads on the grass and the blue flowers. */
const kind = 1;
const wingBeat = [
    WingFrame.Open,
    WingFrame.Half,
    WingFrame.Closed,
    WingFrame.Half,
] as const;
const flapHertz = 9;
const scaled = new Vector3();

/** Draws the flight `flown` holds, and steps it. */
export function SnapButterfly({
    flown,
}: {
    flown: RefObject<SnapFlight | null>;
}) {
    const { map } = usePixelTexture(butterflyAtlas);
    const card = useMemo(
        () =>
            Object.assign(
                new Mesh(
                    new PlaneGeometry(size, size),
                    createGuideCardMaterial(map, 0.6),
                ),
                { renderOrder: guideCardRenderOrder },
            ),
        [map],
    );
    useDisposal(card.geometry, card.material);
    const shown = useRef(-1);
    useFrame(({ camera }, deltaSeconds) => {
        const held = flown.current;
        card.visible = !!held;
        if (!held) return;
        held.seconds += deltaSeconds;
        const { at, side, seconds } = held;
        if (seconds >= flight.seconds) {
            flown.current = null;
            card.visible = false;
            return;
        }
        //  Down to the nose, up out of the bite, and away.
        const away = Math.max(seconds - snapBiteSeconds + 0.08, 0);
        const drop = 1 - smooth(0, snapBiteSeconds * 0.7, seconds);
        card.position.set(
            at.x +
                side * (0.66 + 0.7 * drop + 1.1 * away) +
                0.07 * Math.sin(seconds * 8),
            at.y +
                1.25 +
                0.5 * drop +
                0.9 * away +
                0.06 * Math.sin(seconds * 13),
            at.z,
        );
        scaled.setScalar(
            smooth(0, flight.edge, seconds) *
                (1 -
                    smooth(
                        flight.seconds - flight.edge,
                        flight.seconds,
                        seconds,
                    )),
        );
        pull(card.position, scaled, camera, 0.65);
        card.scale.copy(scaled);
        faceCamera(card, camera);
        const frame = wingBeat[Math.floor(seconds * flapHertz * 4) % 4];
        if (shown.current === frame) return;
        shown.current = frame;
        setCell(
            card.geometry,
            {
                width: butterflyFrame * 3,
                height: butterflyFrame * butterflyRamps.length,
            },
            {
                x: frame * butterflyFrame,
                y: kind * butterflyFrame,
                width: butterflyFrame,
                height: butterflyFrame,
            },
        );
    });
    return <primitive object={card} />;
}
