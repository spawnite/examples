import { useEffect, useRef, use } from "react";
import { useFrame } from "@react-three/fiber";
import {
    Entity,
    Faction,
    Health,
    readGameSeconds,
    readTrait,
    TargetableTrait,
    TransformTrait,
    useEntity,
    useParticles,
    useWorld,
    useWorldRead,
    Views,
    type EntityProps,
} from "@spawnite/engine";
import { Sprite } from "@spawnite/engine/2d";
import {
    EnemyTrait,
    isEnemyFallen,
    requireEnemyName,
    type EnemyName,
} from "../enemyGroups";
import { particles } from "../kits/diorama-village";
import {
    HayknotAct,
    HayknotTrait,
    HayknotVariant,
    hayknotVariants,
} from "../hayknots";
import { scarecrowBurstSeconds, trainingDummySheet } from "./DummySprite";
import { DummyBody, knotCollider } from "./Hayknot";
import { EnemyHealth } from "../views/EnemyHealth";
import { CharacterLightContext } from "../../views/characterLight";

const variant = HayknotVariant.Scarecrow;

/** A scarecrow and its group: where its post stands, the way it faces as
 *  the map opens, and the group and id the farm names it by. */
export interface ScarecrowProps
    extends Pick<EntityProps, "position">, EnemyName {
    /** Radians it turns from facing north, -z, toward the west, as a yaw
     *  turns: 0 unless set. */
    facing?: number;
}

/** The farm's straw scarecrow: the glade's training dummy fighting back.
 *  It turns to a player within 6 m, draws its arm back while the wedge
 *  before it fills, swipes, and reels open to cuts. It falls for good,
 *  dropping to bits round its post. */
export function Scarecrow({
    position = [0, 0, 0],
    facing = 0,
    group,
    id,
}: ScarecrowProps) {
    requireEnemyName({ group, id });
    const isFallen = useWorldRead((world) => isEnemyFallen(world, group, id));
    //  One fallen in a save is bare already; one felled now drops to bits.
    const wasFallen = useRef(isFallen).current;
    //  The engine takes the felled one's entity away, so a cosmetic one
    //  holds what is left, which blocks nothing and no cut meets.
    if (isFallen)
        return (
            <Views>
                <Entity cosmetic position={position}>
                    <Sprite
                        sheet={trainingDummySheet}
                        clip={wasFallen ? "fallen" : "fall"}
                        upright
                        lit={use(CharacterLightContext)}
                        castShadow
                        blobShadow
                    />
                    {!wasFallen && <StrawBurst />}
                </Entity>
            </Views>
        );
    return (
        <Entity
            name="Scarecrow"
            position={position}
            traits={[
                HayknotTrait({
                    variant,
                    facingX: -Math.sin(facing),
                    facingZ: -Math.cos(facing),
                }),
                EnemyTrait({ group, id }),
                TargetableTrait({ faction: Faction.Hostile }),
            ]}
            collider={knotCollider}
            ai={{
                is: "a straw scarecrow on its post, which swipes a marked wedge before it and reels after",
                actions: ["step out of its wedge", "cut it while it reels"],
            }}
        >
            <Health maximum={hayknotVariants[variant].health} />
            <Views>
                <DummyBody variant={variant} />
                <EnemyHealth />
                <ChaffWhirl />
            </Views>
        </Entity>
    );
}

const strawColours = ["#f2a33c", "#d98228", "#f8c466"];

/** Blades of straw the burst throws, three to a tuft. */
const burstTufts = 24;

/** Wisps of chaff a second, each an emitter of its own, the turns a second
 *  they set out round the post at, and the metres from it they start at as
 *  the arm draws back and as it lets go. */
const whirl = { rate: 45, turns: 1.6, from: 1.2, to: 0.5 };

/** The loose chaff that whirls in round the post as the arm draws back. */
function ChaffWhirl() {
    const entity = useEntity();
    const effects = useParticles();
    const owedRef = useRef(0);
    useFrame((_state, deltaSeconds) => {
        const crow = readTrait(entity, HayknotTrait);
        const at = entity.get(TransformTrait)?.position;
        if (!at || crow?.act !== HayknotAct.Tell || crow.pauseSeconds > 0)
            return;
        const share = crow.seconds / hayknotVariants[variant].tellSeconds;
        const out = whirl.from + (whirl.to - whirl.from) * share;
        owedRef.current += whirl.rate * deltaSeconds;
        for (; owedRef.current >= 1; owedRef.current--) {
            //  Two arms of it, on opposite sides of the post.
            const angle =
                (crow.seconds * whirl.turns + Math.round(Math.random()) / 2) *
                Math.PI *
                2;
            const x = Math.cos(angle);
            const z = Math.sin(angle);
            effects.spawn(particles.gustStreaks, {
                at: {
                    x: at.x + x * out,
                    y: at.y + 0.15 + 0.5 * share * Math.random(),
                    z: at.z + z * out,
                },
                count: 3,
                color: strawColours[
                    Math.floor(Math.random() * strawColours.length)
                ],
                //  Round the post, and in toward it.
                direction: { x: -z - 0.7 * x, y: 0.15, z: x - 0.7 * z },
            });
        }
    });
    return null;
}

/** The straw a felled scarecrow throws as its heap bursts. */
function StrawBurst() {
    const world = useWorld();
    const entity = useEntity();
    const effects = useParticles();
    const burstAtRef = useRef<number | null>(null);
    useEffect(() => {
        burstAtRef.current = readGameSeconds(world) + scarecrowBurstSeconds;
    }, [world]);
    useFrame(() => {
        const at = entity.get(TransformTrait)?.position;
        if (
            !at ||
            burstAtRef.current === null ||
            readGameSeconds(world) < burstAtRef.current
        )
            return;
        burstAtRef.current = null;
        for (let tuft = 0; tuft < burstTufts; tuft++) {
            const angle = (tuft / burstTufts) * Math.PI * 2;
            effects.spawn(particles.gustStreaks, {
                at: { x: at.x, y: at.y + 0.2 + 0.6 * Math.random(), z: at.z },
                color: strawColours[tuft % strawColours.length],
                count: 3,
                direction: {
                    x: Math.cos(angle),
                    y: 0.4 + 0.8 * Math.random(),
                    z: Math.sin(angle),
                },
            });
        }
    });
    return null;
}
