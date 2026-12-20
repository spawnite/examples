import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import {
    AdditiveBlending,
    BufferAttribute,
    BufferGeometry,
    CanvasTexture,
    PointsMaterial,
} from "three";
import { hashPoint } from "./scatter";

//  Glints: a four-pointed star at each point every `glintSeconds`, each
//  at its own moment from where it stands, one draw for them all. Golden
//  fruit throws them from its trees, and the mangrove trail from each
//  find waiting to be taken.

/** Seconds between a point's glints, and the share of it each shows. */
const glintSeconds = 1.5;
const glintShare = 0.3;
/** Metres a glint's star spans, against a fruit of a fifth of a metre. */
const glintSize = 0.9;

/** A four-pointed star, white at its heart, on a clear ground, tinted by
 *  its points' colour. */
function drawGlintStar() {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const paint = canvas.getContext("2d");
    if (!paint) return null;
    const glow = paint.createRadialGradient(32, 32, 0, 32, 32, 32);
    glow.addColorStop(0, "rgba(255,255,255,1)");
    glow.addColorStop(0.15, "rgba(255,255,255,0.7)");
    glow.addColorStop(1, "rgba(255,255,255,0)");
    paint.fillStyle = glow;
    paint.fillRect(0, 0, 64, 64);
    paint.fillStyle = "rgba(255,255,255,0.9)";
    paint.beginPath();
    paint.moveTo(32, 0);
    paint.lineTo(35, 29);
    paint.lineTo(64, 32);
    paint.lineTo(35, 35);
    paint.lineTo(32, 64);
    paint.lineTo(29, 35);
    paint.lineTo(0, 32);
    paint.lineTo(29, 29);
    paint.closePath();
    paint.fill();
    return new CanvasTexture(canvas);
}

export interface GlintPointsProps {
    /** Each glint's point, x, y and z in turn. */
    at: readonly number[];
    /** The glint's colour at its brightest, red, green and blue. */
    tint: readonly [red: number, green: number, blue: number];
}

export function GlintPoints({ at, tint }: GlintPointsProps) {
    const geometry = useMemo(() => {
        const made = new BufferGeometry();
        made.setAttribute(
            "position",
            new BufferAttribute(new Float32Array(at), 3),
        );
        made.setAttribute(
            "color",
            new BufferAttribute(new Float32Array(at.length), 3),
        );
        return made;
    }, [at]);
    useEffect(() => () => geometry.dispose(), [geometry]);
    const material = useMemo(
        () =>
            new PointsMaterial({
                map: drawGlintStar(),
                size: glintSize,
                vertexColors: true,
                transparent: true,
                depthWrite: false,
                blending: AdditiveBlending,
            }),
        [],
    );
    useEffect(
        () => () => {
            material.map?.dispose();
            material.dispose();
        },
        [material],
    );
    useFrame(({ clock }) => {
        const colours = geometry.getAttribute("color");
        for (let glint = 0; glint < colours.count; glint++) {
            //  Each point's own moment, from where it stands.
            const phase =
                (clock.elapsedTime / glintSeconds +
                    hashPoint(at[glint * 3], at[glint * 3 + 2], 7)) %
                1;
            const light =
                phase < glintShare
                    ? Math.sin((phase / glintShare) * Math.PI)
                    : 0;
            colours.setXYZ(
                glint,
                light * tint[0],
                light * tint[1],
                light * tint[2],
            );
        }
        colours.needsUpdate = true;
    });
    if (at.length === 0) return null;
    return <points geometry={geometry} material={material} />;
}
