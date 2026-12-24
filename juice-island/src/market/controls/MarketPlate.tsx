import {
    Billboard,
    BillboardUnits,
    findController,
    isPlayer,
    Nameplate,
    readPlayerId,
    useDisplayName,
    useSettings,
    useSpeaking,
    useWorldRead,
    type Entity,
    type NameplateProps,
} from "@spawnite/engine";
import { useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";
import {
    Color,
    Float32BufferAttribute,
    MathUtils,
    Shape,
    ShapeGeometry,
    type Group,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { ScreenSize } from "../guidance/marks";
import { readFrameHeight } from "./framing";
import { playerColours, readMarketColour } from "./marketColour";

/** Metres from the feet to the foot of a plate, clear of the sun hat. */
export const plateHeight = 2.75;
const longestName = 14;
const phoneLetters = 15;
const cream = "#fffbea";
const ink = "#3a2110";

/** `name` cut to what a phone can show beside another plate. */
export function shortenName(name: string) {
    // Whole letters as a reader sees them, so no emoji is cut in two.
    const characters = Array.from(
        new Intl.Segmenter().segment(name.trim()),
        ({ segment }) => segment,
    );
    return characters.length > longestName
        ? `${characters
              .slice(0, longestName - 1)
              .join("")
              .trimEnd()}…`
        : characters.join("");
}

/** The height of a plate's letters in pixels. They keep their size beside the
 *  character on a large screen, and never drop below a phone's. */
export function readLetters({ width, height }: ScreenSize) {
    const pixelsPerMetre = height / readFrameHeight(width / height);
    return Math.round(
        phoneLetters * MathUtils.clamp(pixelsPerMetre / 40, 1, 2),
    );
}

interface PillSize {
    width: number;
    height: number;
    rim: number;
}

function createPill({ width, height, rim }: PillSize, colour: string) {
    const layers = [
        { grow: rim, paint: new Color(cream) },
        { grow: 0, paint: new Color(colour) },
    ].map(({ grow, paint }) => {
        const radius = height / 2 + grow;
        const reach = Math.max(0, width / 2 + grow - radius);
        const shape = new Shape()
            .absarc(reach, 0, radius, -Math.PI / 2, Math.PI / 2, false)
            .absarc(-reach, 0, radius, Math.PI / 2, Math.PI * 1.5, false);
        const layer = new ShapeGeometry(shape, 10);
        const count = layer.getAttribute("position").count;
        layer.setAttribute(
            "color",
            new Float32BufferAttribute(
                Array.from({ length: count }, () => paint.toArray()).flat(),
                3,
            ),
        );
        return layer;
    });
    const pill = mergeGeometries(layers);
    for (const layer of layers) layer.dispose();
    return pill;
}

const ownOrder = 1000;
/** The order of a group drawn in front of every plate. */
export const aboveNames = ownOrder + 1;

interface MarketPlateProps extends NameplateProps {
    isOwn?: boolean;
}

/** A player's name on a pill of the player's own colour, the same over a
 *  friend and over the page's own player. */
export function MarketPlate({ isOwn, ...props }: MarketPlateProps) {
    const { player, name, speaking } = props;
    const colour = useWorldRead((world) =>
        isPlayer(player)
            ? readMarketColour(world, readPlayerId(player))
            : playerColours[0],
    );
    const text = shortenName(name);
    const letters = useThree(({ size }) => readLetters(size));
    const wordsRef = useRef<Group>(null);
    const [size, setSize] = useState({
        width: 0,
        height: 0,
        rim: 0,
        middle: 0,
    });
    // The engine measures the name and its microphone. The pill fits both.
    useLayoutEffect(() => {
        const plate = wordsRef.current?.children[0];
        if (!plate) return;
        setSize({
            width: plate.scale.x + letters,
            height: plate.scale.y,
            rim: (letters * 2) / phoneLetters,
            middle: plate.position.y,
        });
    }, [text, speaking, letters]);
    const pill = useMemo(() => createPill(size, colour), [size, colour]);
    useLayoutEffect(() => () => pill.dispose(), [pill]);
    const { r, g, b } = new Color(colour);
    const isPale = 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5;
    // A group draws whole, so two plates at one stall never mix their names.
    const order = isOwn ? ownOrder : 1 + (player.id() % (ownOrder - 1));
    return (
        <group renderOrder={order}>
            <mesh
                name="plate-pill"
                geometry={pill}
                position={[0, size.middle, -1]}
                renderOrder={999}
                raycast={() => false}
            >
                <meshBasicMaterial
                    vertexColors
                    transparent
                    depthTest={false}
                    depthWrite={false}
                    toneMapped={false}
                    fog={false}
                />
            </mesh>
            <group ref={wordsRef} renderOrder={order}>
                <Nameplate
                    {...props}
                    name={text}
                    size={letters}
                    background={false}
                    color={isPale ? ink : "#ffffff"}
                />
            </group>
        </group>
    );
}

interface LocalPlateProps {
    entity: Entity;
    /** The group the body's pose places at the feet. */
    ref: Ref<Group>;
}

/** The page's own player's plate, which the engine draws for others only. */
export function LocalPlate({ entity, ref }: LocalPlateProps) {
    const player = useWorldRead((world) => findController(world, entity));
    const name = useDisplayName(player ?? null);
    const isShown = useSettings((state) => state.showPlayerNames);
    const speaking = useSpeaking(player);
    if (!isPlayer(player) || !name || !isShown) return null;
    return (
        <group ref={ref} name="local-plate" visible={false}>
            <Billboard
                offset={[0, plateHeight, 0]}
                units={BillboardUnits.Pixels}
            >
                <MarketPlate
                    isOwn
                    entity={entity}
                    player={player}
                    name={name}
                    speaking={speaking}
                    teammate={false}
                    color="#ffffff"
                    size={phoneLetters}
                    background={false}
                />
            </Billboard>
        </group>
    );
}
