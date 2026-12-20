import { useFrame } from "@react-three/fiber";
import { useState } from "react";
import {
    CoreLayers,
    GroundTrait,
    useQuery,
    useQueryFirst,
    useTrait,
    useWorld,
} from "@spawnite/engine";
import { CastingTrait, readCastProgress } from "@spawnite/engine/abilities";
import {
    readSecondsUntil,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { GroundRing } from "../lantern/GroundRing";
import { pineBossSlam } from "../night/claw";
import {
    pineBossArrivalSeconds,
    pineBossBlow,
    pineBossScale,
    readSlamTell,
} from "./bossRules";
import { PineBossTrait, PineEventTrait } from "./eventTrait";
import { readPineFightPlaces } from "./locations";

//  The Pine's boss's slam drawn on the ground through its tell: the edge
//  of its reach, and a ring that grows from its middle to that edge as the
//  blow comes, both brightening, so a player reads from 20 m where to step
//  out of and when. Raid bosses in World of Warcraft and FFXIV draw an area
//  blow's reach on the ground the same way (from memory). The boss plants
//  its feet through the tell, and the rings lie round where it stands, as
//  its slam does as it lands.

/** The tell's red, the HUD's danger colour. */
const tellColor = "#e2483d";
/** Steps of the tell's progress the rings are laid again at, so a tell
 *  lays them about 20 times rather than every frame. */
const progressSteps = 20;
/** Where a scene has no terrain height to read, the rays that lay the
 *  rings meet the ground's layer alone. That layer holds a placed model's
 *  copies too, so there a ring can still climb the trunk. */
const groundOnly = [CoreLayers.ground];

/** The terrain's height, which the rings lie on: the Warden stands by the
 *  Pine, and a ray down meets its trunk, which stands on the ground's
 *  layer as a placed model does, and stands the ring up it. */
function useTerrainHeight() {
    return useTrait(useQueryFirst(GroundTrait), GroundTrait)?.surface
        ?.readHeightAt;
}

/** The Warden's arrival at the tree and the tell of each slam. */
export function PineBossTell() {
    const event = useQueryFirst(PineEventTrait);
    const arrival = useTrait(event, PineEventTrait);
    const boss = useQuery(PineBossTrait, CastingTrait)[0];
    return (
        <>
            {event &&
                arrival?.end === "" &&
                arrival.bossArrivesAtSeconds >= 0 && (
                    <ArrivalRing
                        event={event}
                        arrivesAt={arrival.bossArrivesAtSeconds}
                    />
                )}
            {boss && <SlamTell boss={boss} />}
        </>
    );
}

/** An outer warning at the rise and an inner ring closing as it nears. */
function ArrivalRing({
    event,
    arrivesAt,
}: {
    event: Entity;
    arrivesAt: number;
}) {
    const world = useWorld();
    const readHeightAt = useTerrainHeight();
    const [step, setStep] = useState(progressSteps);
    useFrame(() => {
        const left = readSecondsUntil(event, PineEventTrait, arrivesAt);
        const next = Math.ceil(
            Math.min(1, left / pineBossArrivalSeconds) * progressSteps,
        );
        if (next !== step) setStep(next);
    });
    const center = readPineFightPlaces(world).boss;
    const radius = pineBossBlow.reach;
    const remaining = step / progressSteps;
    return (
        <group position={[center.x, center.y, center.z]}>
            <GroundRing
                center={center}
                radius={radius}
                width={0.3 * pineBossScale}
                color={tellColor}
                opacity={0.65}
                readHeightAt={readHeightAt}
                collisionMask={groundOnly}
            />
            {remaining > 0 && (
                <GroundRing
                    center={center}
                    radius={Math.max(0.15, remaining) * radius}
                    width={0.2 * pineBossScale}
                    color={tellColor}
                    opacity={1 - 0.45 * remaining}
                    readHeightAt={readHeightAt}
                    collisionMask={groundOnly}
                />
            )}
        </group>
    );
}

/** The rings under `boss` through its slam's wind-up. */
function SlamTell({ boss }: { boss: Entity }) {
    const cast = useTrait(boss, CastingTrait);
    const at = boss.get(TransformTrait)?.position;
    const readHeightAt = useTerrainHeight();
    const [step, setStep] = useState(0);
    useFrame(() => {
        const progress = readCastProgress(boss)?.progress ?? 0;
        const next = Math.round(progress * progressSteps);
        if (next !== step) setStep(next);
    });
    if (cast?.ability !== pineBossSlam.name || !at) return null;
    const { edgeRadius, fillRadius, opacity } = readSlamTell(
        step / progressSteps,
    );
    //  Round the boss as each render reads it: it plants its feet through
    //  its tell, and the slam lands round it where a shove leaves it.
    const center = { x: at.x, y: at.y, z: at.z };
    return (
        <group position={[center.x, center.y, center.z]}>
            <GroundRing
                center={center}
                radius={edgeRadius}
                width={0.3 * pineBossScale}
                color={tellColor}
                opacity={opacity}
                ignore={[boss]}
                readHeightAt={readHeightAt}
                collisionMask={groundOnly}
            />
            {fillRadius > 0.2 * pineBossScale && (
                <GroundRing
                    center={center}
                    radius={fillRadius}
                    width={0.2 * pineBossScale}
                    color={tellColor}
                    opacity={opacity * 0.8}
                    ignore={[boss]}
                    readHeightAt={readHeightAt}
                    collisionMask={groundOnly}
                />
            )}
        </group>
    );
}
