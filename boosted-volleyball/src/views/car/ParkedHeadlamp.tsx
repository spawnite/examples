import { useMemo } from "react";
import { AdditiveBlending, Color, PlaneGeometry } from "three";
import { lobbyLight } from "../light/lobbyLight";
import { readGlow } from "../effects/effectSprites";

// Stretch the bright center over the buggy's 28 cm lens, leaving a
// soft end at either side. The bar and its trim move with the shell.
const fringe = new PlaneGeometry(0.36, 0.078, 3, 1).rotateY(Math.PI);
for (const i of [1, 2, 5, 6]) {
    fringe.attributes.position.setX(i, i % 4 === 1 ? 0.117 : -0.117);
    fringe.attributes.uv.setX(i, 0.5);
}
const light = new Color(...lobbyLight.lamp.linear);

/** At the front of the rally buggy's bezel, just clear of the bolts.
 *  The lobby sees a warm edge even at Low, where bloom is off. */
export function ParkedHeadlamp() {
    // The glow carries linear coverage. A map prop would make Fiber
    // tag the shared texture as sRGB, dimming the court lamps in play.
    const settings = useMemo(() => ({ map: readGlow() }), []);
    return (
        <mesh geometry={fringe} position={[0, 0.075, -0.612]}>
            <meshBasicMaterial
                args={[settings]}
                color={light}
                transparent
                blending={AdditiveBlending}
                depthWrite={false}
                fog={false}
            />
        </mesh>
    );
}
