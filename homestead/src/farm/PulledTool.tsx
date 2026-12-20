import { useFrame } from "@react-three/fiber";
import { pickup, stumpPop, weedPull } from "@spawnite/assets/sounds";
import {
    readSecondsSince,
    TransformTrait,
    useParticles,
    usePixelTexture,
    useWorld,
    useWorldRead,
    type Position,
    type World,
} from "@spawnite/engine";
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import {
    DoubleSide,
    Euler,
    MeshLambertMaterial,
    Quaternion,
    Vector3,
    type Group,
    type Vector3Tuple,
} from "three";
import {
    DebrisKind,
    launchPickup,
    shapeBit,
    useOneShots,
    type PickupLook,
} from "../kits/diorama-village";
import { KitMesh } from "../kits/diorama-village/kitMesh";
import {
    createMeshBuilder,
    type TexturedPart,
} from "../kits/diorama-village/meshes";
import { bark } from "../kits/diorama-village/painters/nature";
import { axe, hoe } from "../kits/diorama-village/painters/tools";
import { dustPuff } from "../kits/diorama-village/particles";
import {
    isToolStanding,
    FarmTool,
    readToolPull,
    ToolPullStage,
    toolPullSeconds,
} from "./toolPull";

/** Seconds since `tool`'s pull's stage began, or null while no pull of
 *  it is under way. */
function readPullSince(world: World, tool: FarmTool) {
    const pull = readToolPull(world, tool);
    return pull ? readSecondsSince(world, pull.atSeconds) : null;
}

//  Stardew Valley shakes a tree a hit leaves standing; a tool here
//  strains the same way while the hands grip it, harder toward the heave.
/** How a tool strains where it stands while it is tugged: the radians it
 *  rocks either way at the most, how fast, and the metres it edges up. */
const strain = { radians: 0.12, rate: 48, lift: 0.05 };

/** What `TuggedTool` takes: the tool, and its look where it stands. */
export interface TuggedToolProps {
    tool: FarmTool;
    children: ReactNode;
}

/** Rocks its children, the tool where it stands, while its pull's tug
 *  grips it, still otherwise. */
export function TuggedTool({ tool, children }: TuggedToolProps) {
    const world = useWorld();
    const groupRef = useRef<Group>(null);
    useFrame(() => {
        const group = groupRef.current;
        if (!group) return;
        const isTugging =
            readToolPull(world, tool)?.stage === ToolPullStage.Tugging;
        const since = isTugging ? (readPullSince(world, tool) ?? 0) : 0;
        const share = Math.min(1, since / toolPullSeconds.free);
        const sway = Math.sin(since * strain.rate) * strain.radians * share;
        group.rotation.set(sway * 0.4, 0, sway);
        group.position.y = strain.lift * share;
    });
    return <group ref={groupRef}>{children}</group>;
}

/** The slit the blade leaves across the stump's top, the length and the
 *  width of the axe's sunk edge. */
function shapeCut() {
    const builder = createMeshBuilder();
    builder.addBox(bark, [-0.17, -0.004, -0.022], [0.17, 0.008, 0.022]);
    return builder.build();
}

/** What `StumpCut` takes: the turn of the card the blade stood in. */
export interface StumpCutProps {
    turnRadians: number;
}

/** The cut where the axe stood, across the stump's top at its card's
 *  turn. */
export function StumpCut({ turnRadians }: StumpCutProps) {
    const cut = useMemo(() => shapeCut(), []);
    return (
        <group rotation={[0, turnRadians, 0]}>
            {cut.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                />
            ))}
        </group>
    );
}

//  ponytail: the second lift over the same gap as SpriteHighlight's: no
//  public piece lights a kit card in shade, where it draws near black.
//  The held tool glows by its own colours at the highlight's share, with
//  no rim. An engine light-in-shade option on a card, beside the
//  highlight that piece's comment names, would lift both.
/** The share of its own colours a held tool glows by over the light
 *  that reaches it, its lit stand's, so it reads the same. */
const cardLift = 0.7;

/** One part of a tool's card, cut out and lifted by its own colours. */
function LiftedCard({ texture, geometry }: TexturedPart) {
    const maps = usePixelTexture(texture);
    const material = useMemo(() => {
        const lifted = new MeshLambertMaterial({
            ...maps,
            vertexColors: true,
            alphaTest: 0.5,
            side: DoubleSide,
        });
        lifted.emissiveMap = maps.map;
        lifted.emissive.setScalar(cardLift);
        return lifted;
    }, [maps]);
    useEffect(() => () => material.dispose(), [material]);
    return (
        <mesh
            geometry={geometry}
            material={material}
            castShadow
            receiveShadow
        />
    );
}

/** How a tool comes free and goes to the character: the bits it throws,
 *  the sound as it comes free, and its pickup after the held beat. */
interface PulledToolLook {
    bits: DebrisKind;
    freeSound: string;
    pickup: PickupLook;
}

/** Each tool's look: chips of the axe's stump, clods of the hoe's soil. */
const toolLooks: Record<FarmTool, PulledToolLook> = {
    [FarmTool.Axe]: {
        bits: DebrisKind.Stump,
        freeSound: stumpPop,
        pickup: {
            name: "axe",
            texture: axe,
            size: 0.8,
            popSound: pickup,
            landSound: pickup,
        },
    },
    [FarmTool.Hoe]: {
        bits: DebrisKind.Weed,
        freeSound: weedPull,
        pickup: {
            name: "hoe",
            texture: hoe,
            size: 0.8,
            popSound: pickup,
            landSound: pickup,
        },
    },
};

/** The chips a tool throws as it comes free: how many, how fast they fly
 *  out and up, and the seconds they show before they are gone. */
const chips = { count: 5, out: 1.5, up: 2.6, seconds: 0.75, size: 0.5 };
const gravity = 9.8;

/** The metres over the character's feet a tool is held, at the raised
 *  hands of the cheer, and toward the camera so it draws before the body. */
const overhead = { up: 1.3, toward: 0.12 };

/** The scale a tool is held at: a hand's tool beside the body, where its
 *  stand draws it a little larger to read over the cover. */
const heldScale = 1;

/** A held tool's turn: its handle straight down from the head, facing
 *  the farm's camera, which looks north. Both cards lay the handle from
 *  the bottom left to the head at the top right. */
const heldTurn = new Quaternion().setFromEuler(
    new Euler(-0.3, 0, (3 * Math.PI) / 4),
);

/** Seconds from a tool coming free to its arms-up hold, over the rest of
 *  the stoop's rise and the cheer's crouch. */
const riseSeconds =
    toolPullSeconds.tug - toolPullSeconds.free + toolPullSeconds.release / 3;

//  Scratch, written in place each frame.
const fromAt = new Vector3();
const toAt = new Vector3();
const standTurnQuaternion = new Quaternion();
const standTurnEuler = new Euler();

/** What `PulledTool` takes: the tool, its stand's foot, the metres up
 *  to where it stands, the scale and the turn its stand draws it at, the
 *  seed of the bits it throws, and the tool's card. */
export interface PulledToolProps {
    tool: FarmTool;
    position: Position;
    top: number;
    standScale: number;
    standTurn: Vector3Tuple;
    seed: number;
    card: readonly TexturedPart[];
}

/** A tool pulled free: bits, dust and a pop as it comes free, then the
 *  tool carried up over the character's head for the held beat, then off
 *  into the character on the pickups' arc. In the world's frame. */
export function PulledTool({
    tool,
    position,
    top,
    standScale,
    standTurn,
    seed,
    card,
}: PulledToolProps) {
    const world = useWorld();
    const particles = useParticles();
    const [play, sounds] = useOneShots();
    const heldRef = useRef<Group>(null);
    const chipsRef = useRef<Group>(null);
    /** The page's seconds the chips have flown, or null while none fly. */
    const chipSecondsRef = useRef<number | null>(null);
    const isHoldingRef = useRef(false);
    const isPulled = !useWorldRead(() => isToolStanding(world, tool));
    const isPulling = useWorldRead(() => !!readToolPull(world, tool));
    const look = toolLooks[tool];
    const wasPulledRef = useRef(isPulled);
    const chipParts = useMemo(
        () => shapeBit(look.bits, seed),
        [look.bits, seed],
    );
    const chipWays = useMemo(
        () =>
            Array.from({ length: chips.count }, (_, index) => {
                const angle =
                    (index / chips.count) * Math.PI * 2 + (index % 2) * 0.5;
                return {
                    x: Math.cos(angle),
                    z: Math.sin(angle),
                    rise: 0.7 + ((index * 0.618) % 1) * 0.6,
                };
            }),
        [],
    );
    const [x, y, z] = position;

    //  Only a pull frees the tool with a show: a load or a new farm that
    //  sets it pulled or back shows none.
    useEffect(() => {
        const wasPulled = wasPulledRef.current;
        wasPulledRef.current = isPulled;
        if (wasPulled || !isPulled || !isPulling) return;
        play(look.freeSound, [x, y + top, z]);
        particles.spawn(dustPuff, { at: { x, y: y + top, z } });
        chipSecondsRef.current = 0;
        isHoldingRef.current = true;
    }, [isPulled, isPulling, look, play, particles, x, y, z, top]);

    useFrame((_state, deltaSeconds) => {
        const chipGroup = chipsRef.current;
        const chipSeconds = chipSecondsRef.current;
        if (chipGroup) {
            const isFlying =
                chipSeconds !== null && chipSeconds < chips.seconds;
            chipGroup.visible = isFlying;
            if (isFlying) {
                const time = chipSeconds + deltaSeconds;
                chipSecondsRef.current = time;
                const fade = Math.max(0, 1 - Math.max(0, time - 0.5) / 0.25);
                chipGroup.children.forEach((child, index) => {
                    const way = chipWays[index];
                    if (!way) return;
                    const out = 0.2 + chips.out * time;
                    child.position.set(
                        way.x * out,
                        Math.max(
                            0.03 - top,
                            chips.up * way.rise * time -
                                (gravity / 2) * time * time,
                        ),
                        way.z * out,
                    );
                    child.rotation.set(time * 14, time * 9, time * 6);
                    child.scale.setScalar(chips.size * fade);
                });
            }
        }
        const held = heldRef.current;
        if (!held) return;
        const pull = readToolPull(world, tool);
        const since = readPullSince(world, tool) ?? 0;
        const by = pull?.by;
        const body = by?.get(TransformTrait)?.position;
        const isReleased =
            !pull ||
            !body ||
            (pull.stage === ToolPullStage.Raising &&
                since >= toolPullSeconds.release);
        if (isHoldingRef.current && isReleased) {
            isHoldingRef.current = false;
            launchPickup(look.pickup, {
                from: [held.position.x, held.position.y, held.position.z],
                ...(by && { into: by }),
            });
        }
        held.visible = isHoldingRef.current;
        if (!held.visible || !pull || !body) return;
        const risen =
            pull.stage === ToolPullStage.Tugging
                ? since - toolPullSeconds.free
                : toolPullSeconds.tug - toolPullSeconds.free + since;
        const share = Math.min(1, Math.max(0, risen / riseSeconds));
        //  Out of the stump fast, slowing into the hold.
        const eased = 1 - (1 - share) * (1 - share);
        fromAt.set(x, y + top, z);
        toAt.set(body.x, body.y + overhead.up, body.z + overhead.toward);
        held.position.lerpVectors(fromAt, toAt, eased);
        held.scale.setScalar(standScale + (heldScale - standScale) * eased);
        standTurnQuaternion.setFromEuler(standTurnEuler.set(...standTurn));
        held.quaternion.slerpQuaternions(standTurnQuaternion, heldTurn, eased);
    });

    return (
        <>
            <group ref={heldRef} name={`Pulled ${tool}`} visible={false}>
                {card.map((part) => (
                    <LiftedCard key={part.texture.name} {...part} />
                ))}
            </group>
            <group
                ref={chipsRef}
                name={`${tool} bits`}
                position={[x, y + top, z]}
                visible={false}
            >
                {chipWays.map((_, index) => (
                    <group key={index}>
                        {chipParts.map(({ texture, geometry }) => (
                            <KitMesh
                                key={texture.name}
                                texture={texture}
                                geometry={geometry}
                                castShadow={false}
                            />
                        ))}
                    </group>
                ))}
            </group>
            {sounds}
        </>
    );
}
