import {
    box,
    CoverClearing,
    createSeededRandom,
    Entity,
    LeafCards,
    usePixelTexture,
    useWorldRead,
    Views,
    type LeafCard,
    type PixelTexture,
} from "@spawnite/engine";
import { useEffect, useMemo } from "react";
import { useCutClearings } from "../combat/views/cutClearings";
import {
    isCleared,
    WorldMarksTrait,
    type CutClearing,
} from "../combat/worldDamage";
import { KitMesh } from "../kits/diorama-village/kitMesh";
import { createMeshBuilder } from "../kits/diorama-village/meshes";
import { addStone } from "../kits/diorama-village/objects/rock";
import {
    flowerStrip,
    mushroomStrip,
} from "../kits/diorama-village/painters/cover";
import { stumpTop } from "../kits/diorama-village/painters/crops";
import { bark } from "../kits/diorama-village/painters/nature";
import { drawBetween } from "../kits/diorama-village/palette";
import { gladeDecor } from "../maps/gladeDecor";
import { gladeGroundHeight } from "../maps/gladePlaces";

//  Stones, twigs, a log, mushrooms and a few flowers on the glade's grass,
//  in the kit's own textures. Each texture's pieces are one draw.

/** The log's thickness, and how far a spot's pieces lie from its middle. */
const logRadius = 0.17;
const spotReach = 0.42;
/** The grass parted round a spot, so its low pieces show over it. */
const spotClearing = { radius: 0.75, falloff: 0.4 } as const;

/** A place round a spot's middle for its piece `index` of `count`. */
function placeRound(
    random: () => number,
    [x, z]: readonly [number, number],
    index: number,
    count: number,
) {
    const angle = ((index + random() * 0.6) / count) * Math.PI * 2;
    const reach = drawBetween(random, 0.5, 1) * spotReach;
    return [x + Math.cos(angle) * reach, z + Math.sin(angle) * reach] as const;
}

/** The glade's solid pieces by texture, and its mushrooms' cards. */
function shapeDecor() {
    const builder = createMeshBuilder();
    const mushrooms: LeafCard[] = [];
    gladeDecor.spots.forEach((spot, order) => {
        const { at, stones = 0, mushrooms: caps = 0, twigs = 0 } = spot;
        const random = createSeededRandom(900 + order);
        const count = stones + caps + twigs;
        let index = 0;
        const next = () => placeRound(random, at, index++, count);
        for (let stone = 0; stone < stones; stone += 1) {
            const [x, z] = next();
            const size = drawBetween(random, 0.16, 0.3);
            addStone(builder, {
                center: [x, 0, z],
                halfExtents: [size, size * 0.75, size * 0.85],
                yawRadians: random() * Math.PI,
                seed: order * 10 + stone,
            });
        }
        for (let twig = 0; twig < twigs; twig += 1) {
            const [x, z] = next();
            const turn = random() * Math.PI;
            const half = drawBetween(random, 0.3, 0.45);
            const along = (share: number, turned = turn) =>
                [
                    Math.cos(turned) * half * share,
                    Math.sin(turned) * half * share,
                ] as const;
            const [dx, dz] = along(1);
            const [forkX, forkZ] = along(0.7, turn + 0.7);
            for (const [from, to] of [
                [
                    [x - dx, 0.04, z - dz],
                    [x + dx, 0.07, z + dz],
                ],
                [
                    [x, 0.05, z],
                    [x + forkX, 0.12, z + forkZ],
                ],
            ] as const)
                builder.addRings(bark, {
                    rings: [
                        { center: from, radius: 0.04 },
                        { center: to, radius: 0.02 },
                    ],
                    sides: 5,
                });
        }
        for (let cap = 0; cap < caps; cap += 1) {
            const [x, z] = next();
            mushrooms.push(
                createCard(x, z, drawBetween(random, 0.42, 0.62), 0),
            );
        }
    });
    return { parts: builder.build(), mushrooms };
}

/** The log along its own x, from its middle on the ground. */
function shapeLog() {
    const builder = createMeshBuilder();
    const { length } = gladeDecor.log;
    const radius = logRadius;
    const ends = [
        [-length / 2, radius * 0.9, 0],
        [length / 2, radius * 0.85, 0],
    ] as const;
    builder.addRings(bark, {
        rings: [
            { center: ends[0], radius },
            { center: ends[1], radius: radius * 0.88 },
        ],
        sides: 8,
    });
    builder.addDisc(stumpTop, {
        center: ends[0],
        normal: [-1, 0, 0],
        radius,
        sides: 8,
    });
    builder.addDisc(stumpTop, {
        center: ends[1],
        normal: [1, 0, 0],
        radius: radius * 0.88,
        sides: 8,
    });
    return builder.build();
}

/** A card standing on the ground at `x`, `z`, lit as the cover's are. */
function createCard(
    x: number,
    z: number,
    size: number,
    windWeight: number,
): LeafCard {
    const position = [x, size / 2, z] as [number, number, number];
    return { position, crownCenter: position, size, windWeight, rooted: true };
}

interface StripCardsProps {
    cards: readonly LeafCard[];
    strip: PixelTexture;
    /** The strip's frames, and the one these cards show. */
    frames: number;
    frame: number;
}

/** Cards of one frame of a cover strip, in one draw. */
function StripCards({ cards, strip, frames, frame }: StripCardsProps) {
    const { map } = usePixelTexture(strip);
    const framed = useMemo(() => {
        const copy = map.clone();
        copy.repeat.set(1 / frames, 1);
        copy.offset.set(frame / frames, 0);
        return copy;
    }, [map, frames, frame]);
    useEffect(() => () => framed.dispose(), [framed]);
    return (
        <LeafCards
            cards={cards}
            map={framed}
            upNormalBlend={0.6}
            rootDarkening={0.35}
            castShadow={false}
            decoration
        />
    );
}

const flowerCards = (places: readonly (readonly [number, number])[]) =>
    places.map(([x, z], index) => createCard(x, z, 0.8 + (index % 3) * 0.1, 1));

/** Metres round its root a flower's bloom stands. */
const flowerFootprint = 0.25;

interface FlowersProps {
    places: readonly (readonly [number, number])[];
    /** The flower strip's frame they show. */
    frame: number;
    /** The cover the standing cuts part. */
    clearings: readonly CutClearing[];
}

/** Flowers planted by hand, each gone while a cut shows where it stood. */
function Flowers({ places, frame, clearings }: FlowersProps) {
    const standing = useMemo(
        () =>
            flowerCards(places).filter((_, index) => {
                const [x, z] = places[index];
                return !isCleared(clearings, {
                    x,
                    z,
                    footprint: flowerFootprint,
                });
            }),
        [places, clearings],
    );
    if (standing.length === 0) return null;
    return (
        <StripCards
            cards={standing}
            strip={flowerStrip}
            frames={5}
            frame={frame}
        />
    );
}

/** The glade's small natural pieces, as gladeDecor.ts places them. */
export function GladeDecor() {
    const { parts, mushrooms } = useMemo(() => shapeDecor(), []);
    const logParts = useMemo(() => shapeLog(), []);
    const clearings = useCutClearings(
        useWorldRead((world) => world.queryFirst(WorldMarksTrait)),
    );
    const { at, yaw, length } = gladeDecor.log;
    return (
        <>
            {gladeDecor.spots.map((spot) => (
                <CoverClearing
                    key={spot.at.join()}
                    center={spot.at}
                    {...spotClearing}
                />
            ))}
            <CoverClearing center={at} radius={1.1} falloff={0.5} />
            <Entity
                name="Fallen log"
                position={[at[0], gladeGroundHeight, at[1]]}
                rotation={[0, yaw, 0]}
                collider={{
                    shape: box({
                        size: [length, logRadius * 2, logRadius * 2],
                    }),
                    offset: [0, logRadius, 0],
                }}
            >
                <Views>
                    {logParts.map((part) => (
                        <KitMesh key={part.texture.name} {...part} />
                    ))}
                </Views>
            </Entity>
            <Views>
                <group position-y={gladeGroundHeight}>
                    {parts.map((part) => (
                        <KitMesh key={part.texture.name} {...part} />
                    ))}
                    <StripCards
                        cards={mushrooms}
                        strip={mushroomStrip}
                        frames={2}
                        frame={0}
                    />
                    <Flowers
                        places={gladeDecor.bluebells}
                        frame={3}
                        clearings={clearings}
                    />
                    <Flowers
                        places={gladeDecor.daisies}
                        frame={2}
                        clearings={clearings}
                    />
                </group>
            </Views>
        </>
    );
}
