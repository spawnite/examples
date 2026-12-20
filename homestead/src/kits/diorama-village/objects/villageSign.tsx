import { useFrame } from "@react-three/fiber";
import type { Position } from "@spawnite/engine";
import { useEffect, useMemo, useRef } from "react";
import {
    CanvasTexture,
    NearestFilter,
    SRGBColorSpace,
    type Group,
} from "three";
import { KitMesh, KitStillContext } from "../kitMesh";
import { createMeshBuilder } from "../meshes";
import { signBoard, trimWood } from "../painters/furniture";
import { Lantern } from "./lantern";

//  Stardew Valley paints the farm's name on the sign by its gate, and
//  Animal Crossing's island name stands on the board by the plaza; a
//  painted board on two posts under two lanterns, the name painted pale
//  over its dark wood.
/** The village sign's metres: its posts, its board and its lanterns. */
export const villageSignShape = {
    width: 2.6,
    post: 2.2,
    board: { bottom: 1.15, top: 1.85 },
    riseSeconds: 1.6,
};

/** The pixels a metre of the board's name draws at, about the kit's
 *  painted textures' own. */
const namePixels = 48;

/** How much of its own colour the name glows: the crop card's, well
 *  under the lanterns' halos at night. */
const nameGlow = 0.35;

/** What `VillageSign` takes. */
export interface VillageSignProps {
    /** The name it reads. */
    name: string;
    /** The point on the ground it stands on, facing +z. */
    position: Position;
    /** Radians about up it turns.
     *  @defaultValue `0` */
    yawRadians?: number;
    /** Rises out of the ground as it mounts, over 1.6 s; left out, it
     *  stands, as a save brings it back.
     *  @defaultValue `false` */
    rises?: boolean;
}

/** The board and its posts, each texture's faces. */
function shapeSign() {
    const { width, post, board } = villageSignShape;
    const half = width / 2;
    const builder = createMeshBuilder();
    for (const x of [-half + 0.1, half - 0.1])
        builder.addBox(trimWood, [x - 0.08, 0, -0.08], [x + 0.08, post, 0.08]);
    builder.addBox(
        signBoard,
        [-half, board.bottom, 0.08],
        [half, board.top, 0.16],
    );
    builder.addBox(
        trimWood,
        [-half - 0.06, board.top, 0.06],
        [half + 0.06, board.top + 0.08, 0.18],
    );
    return builder.build();
}

/** `name` painted crisp into a texture the board's width, pale letters
 *  over a dark edge, each pixel whole as the kit's textures are, or null
 *  where the page has no canvas, as a headless world does. */
function paintName(name: string, metres: number) {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    const height = 20;
    canvas.width = Math.round(metres * namePixels);
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.font = `bold ${height - 5}px Georgia, serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    const [x, y] = [canvas.width / 2, height / 2];
    context.fillStyle = "#24140a";
    context.fillText(name, x, y + 1, canvas.width - 4);
    context.fillStyle = "#f6dfae";
    context.fillText(name, x, y, canvas.width - 4);
    //  Each pixel whole: no edge half drawn, as a painted card has none.
    const image = context.getImageData(0, 0, canvas.width, height);
    for (let alpha = 3; alpha < image.data.length; alpha += 4)
        image.data[alpha] = (image.data[alpha] ?? 0) >= 110 ? 255 : 0;
    context.putImageData(image, 0, 0);
    const texture = new CanvasTexture(canvas);
    texture.magFilter = NearestFilter;
    texture.minFilter = NearestFilter;
    texture.colorSpace = SRGBColorSpace;
    return texture;
}

const lanternLight = {
    color: "#ffb46b",
    intensity: 8,
    distance: 6,
    flicker: 0.2,
    priority: 1,
};

/** A village's sign: its name painted on a board between two posts,
 *  each post's lantern lit by day and night. Decoration: it hides
 *  nobody and stops nobody. */
export function VillageSign({
    name,
    position,
    yawRadians = 0,
    rises = false,
}: VillageSignProps) {
    const { width, post, board, riseSeconds } = villageSignShape;
    const parts = useMemo(() => shapeSign(), []);
    const nameMetres = width - 0.3;
    const nameTexture = useMemo(
        () => paintName(name, nameMetres),
        [name, nameMetres],
    );
    useEffect(() => () => nameTexture?.dispose(), [nameTexture]);
    const riseRef = useRef<Group>(null);
    const risenRef = useRef(rises ? 0 : riseSeconds);
    useFrame((_state, deltaSeconds) => {
        const group = riseRef.current;
        if (!group) return;
        risenRef.current = Math.min(
            riseSeconds,
            risenRef.current + deltaSeconds,
        );
        const share = risenRef.current / riseSeconds;
        //  Out of the ground fast, then settling, as a spring eases.
        group.position.y = -post * (1 - share) ** 3;
    });
    return (
        <group position={position} rotation-y={yawRadians}>
            <group ref={riseRef} position-y={rises ? -post : 0}>
                {/* Rising, it moves under the cached shadow, so it casts live. */}
                <KitStillContext value={!rises}>
                    {parts.map(({ texture, geometry }) => (
                        <KitMesh
                            key={texture.name}
                            texture={texture}
                            geometry={geometry}
                        />
                    ))}
                </KitStillContext>
                {nameTexture && (
                    <mesh position={[0, (board.bottom + board.top) / 2, 0.165]}>
                        <planeGeometry
                            args={[
                                nameMetres,
                                (nameMetres * 20) /
                                    Math.round(nameMetres * namePixels),
                            ]}
                        />
                        {/* The board faces the shaded side, so the pale
                            letters glow a little of their own, as a crop
                            plot's card does, and read by day and by night. */}
                        <meshLambertMaterial
                            map={nameTexture}
                            transparent
                            alphaTest={0.5}
                            emissive="#ffffff"
                            emissiveIntensity={nameGlow}
                            emissiveMap={nameTexture}
                        />
                    </mesh>
                )}
                {[-width / 2 + 0.1, width / 2 - 0.1].map((x) => (
                    <Lantern
                        key={x}
                        position={[x, post + 0.2, 0]}
                        light={lanternLight}
                        dayShare={1}
                    />
                ))}
            </group>
        </group>
    );
}
