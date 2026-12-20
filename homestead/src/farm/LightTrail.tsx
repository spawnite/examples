import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { Color, Quaternion, Vector3 } from "three";
import type { TrailProps } from "./goalWay";
import {
    Cards,
    draw,
    fraction,
    paint,
    pull,
    smooth,
    useDisposal,
} from "./trailCards";

const at = new Vector3();
const size = new Vector3();
const turn = new Quaternion();

//  Fable's golden breadcrumb trail, as motes that fly on ahead.
const light = {
    reach: 8,
    motes: 34,
    lifeSeconds: 2.6,
    driftSpeed: 1.5,
    weave: 0.2,
    tail: 4,
    sizes: [0.2, 0.3],
};

/** Golden motes that fly on ahead of the player along the way. */
export function LightTrail({ near, way: wayRef, strength }: TrailProps) {
    const cards = useMemo(
        () =>
            new Cards({
                capacity: light.motes * light.tail,
                isGlowing: true,
                map: paint([".oo.", "oXXo", "oXXo", ".oo."], {
                    X: [255, 244, 200, 255],
                    o: [255, 176, 64, 110],
                }),
            }),
        [],
    );
    useDisposal(cards);
    const births = useRef<{ left: number; born: number }[]>([]);
    const warm = useMemo(() => new Color(), []);
    useFrame(({ camera }) => {
        const way = wayRef.current;
        cards.begin();
        if (way && strength.current > 0) {
            const { lifeSeconds, driftSpeed, weave, motes, tail } = light;
            const shown = smooth(near, near + 3, way.length) * strength.current;
            for (let index = 0; index < motes; index += 1) {
                const turnSeconds = way.seconds / lifeSeconds + index / motes;
                const life = fraction(turnSeconds);
                const born = Math.floor(turnSeconds);
                const mote = (births.current[index] ??= { left: 0, born: -1 });
                if (mote.born !== born) {
                    mote.born = born;
                    mote.left =
                        way.length -
                        (0.8 + draw(index + born * 31, 1) * light.reach);
                }
                const ahead =
                    way.length - mote.left + life * lifeSeconds * driftSpeed;
                const seed = index + born * 31;
                for (let link = 0; link < tail; link += 1) {
                    const along = ahead - link * 0.17;
                    if (along < 0.5 || along > way.length - 0.6) continue;
                    const heading = way.readAt(along, at);
                    //  On the route itself, so a mote off its middle never
                    //  reads a bridge's rail or the water past it.
                    const ground = way.readGround(at.x, at.z);
                    const phase = way.seconds * 2.2 + draw(seed, 2) * 6.28;
                    const side =
                        Math.sin(phase - link * 0.28) * weave +
                        (draw(seed, 3) - 0.5) * 0.35;
                    at.x += Math.cos(heading) * side;
                    at.z -= Math.sin(heading) * side;
                    at.y =
                        ground +
                        0.35 +
                        draw(seed, 4) * 0.3 +
                        Math.sin(phase * 0.8 - link * 0.28) * 0.1;
                    const fade =
                        Math.sin(life * Math.PI) *
                        smooth(0.5, 1.6, along) *
                        (1 - smooth(light.reach - 1, light.reach + 2, along));
                    const [small, large] = light.sizes;
                    const across =
                        (small + (large - small) * draw(seed, 5)) *
                        (1 - link * 0.2);
                    size.setScalar(across);
                    turn.copy(camera.quaternion);
                    pull(at, size, camera, 0.5);
                    const glow = 1.7 - link * 0.3;
                    warm.setRGB(glow, glow * 0.82, glow * 0.45);
                    cards.add(
                        at,
                        turn,
                        size,
                        warm,
                        fade * shown * (1 - link * 0.22),
                    );
                }
            }
        }
        cards.end();
    });
    return <primitive object={cards.mesh} />;
}
