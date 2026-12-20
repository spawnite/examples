import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { arrowLoose3, cardSlide } from "@spawnite/assets/sounds";
import {
    DownedTrait,
    Entity,
    Faction,
    playSound,
    readTrait,
    sphere,
    TargetableTrait,
    TransformTrait,
    useEntity,
    useParticles,
    Views,
    type EntityProps,
} from "@spawnite/engine";
import type { Entity as EntityHandle } from "@spawnite/engine/core";
import { particles } from "../kits/diorama-village";
import {
    HayknotAct,
    HayknotTrait,
    hayknotTuning,
    HayknotVariant,
    hayknotVariants,
    type HayknotKind,
    readKnotSwing,
    readPeaLanding,
    readPeaLine,
    readStrikeSeconds,
} from "../hayknots";
import { TellPhase, type TellReading } from "../groundTell";
import { GroundTell, type GroundTellProps } from "./GroundTell";
import { DummySprite } from "./DummySprite";

/** What the training dummy and the scarecrow sound like. */
export const dummySounds: readonly string[] = [cardSlide, arrowLoose3];

/** The body of what stands on the training dummy's post. */
export const knotCollider = {
    shape: sphere({ radius: hayknotTuning.radius }),
    offset: [0, hayknotTuning.radius, 0] as const,
};

/** What `HayknotDummy` takes: where its seedbed lies and the way it
 *  faces as the map opens. */
export interface HayknotDummyProps extends Pick<EntityProps, "position"> {
    /** Radians it turns from facing north, -z, toward the west, as a
     *  yaw turns: 0 unless set. */
    facing?: number;
}

/** A hayknot kept as a training dummy, resting until its lesson opens:
 *  then it turns to the player, tells and lashes its wedge as a hayknot
 *  does, but its lash only knocks back, it takes no health and it never
 *  falls, and no enemy group holds it. */
export function HayknotDummy({
    position = [0, 0, 0],
    facing = 0,
}: HayknotDummyProps) {
    const facingX = -Math.sin(facing);
    const facingZ = -Math.cos(facing);
    return (
        <Entity
            name="HayknotDummy"
            position={position}
            traits={[
                HayknotTrait({
                    variant: HayknotVariant.Dummy,
                    facingX,
                    facingZ,
                    isResting: true,
                }),
                TargetableTrait({ faction: Faction.Hostile }),
            ]}
            collider={knotCollider}
            ai={{
                is: "a training hayknot, which lashes a marked wedge before it and cannot be felled",
                actions: ["step out of its wedge"],
            }}
        >
            <Views>
                <DummyBody variant={HayknotVariant.Dummy} />
            </Views>
        </Entity>
    );
}

/** What each act of a blow is to its ground tell. */
const tellPhases: Partial<Record<HayknotAct, TellPhase>> = {
    [HayknotAct.Tell]: TellPhase.WindUp,
    [HayknotAct.Lash]: TellPhase.Strike,
    [HayknotAct.Recover]: TellPhase.Spent,
};

/** Whether `kind` shoots each of its peas down a line of its own. */
const isFan = ({ shot }: HayknotKind) => !!shot?.fanRadians;

/** Seconds the blow of the enemy `knot` strikes, or of its fan's line
 *  `index`. */
function readActiveSeconds(
    knot: EntityHandle,
    kind: HayknotKind,
    index: number,
) {
    const state = readTrait(knot, HayknotTrait);
    if (!state) return 0;
    return kind.shot && isFan(kind)
        ? readPeaLanding(kind.shot, index, state)
        : readStrikeSeconds(kind, state);
}

/** The tell of the enemy `knot` as its ground reads it: the way and the
 *  reach of its blow, or of its volley's line `index`. */
export function readKnotTell(
    knot: EntityHandle,
    kind: HayknotKind,
    index = 0,
): TellReading | null {
    const { shot } = kind;
    const state = readTrait(knot, HayknotTrait);
    const phase = state && tellPhases[state.act];
    if (!phase || knot.has(DownedTrait)) return null;
    const { x, z, reach } = shot
        ? readPeaLine(shot, index, state, { x: 0, z: 0, reach: 0 })
        : { x: state.facingX, z: state.facingZ, reach: state.reach };
    //  A wall at the pod shuts the whole line: nothing flies down it.
    if (reach <= 0) return null;
    const tell = {
        count: state.tells,
        aim: { x, z },
        reach,
        phase,
        seconds: state.seconds,
        isPaused: state.pauseSeconds > 0,
    };
    //  A fan's line is safe once its own pea has landed or struck, while
    //  the others still fly.
    const overSeconds = state.seconds - readActiveSeconds(knot, kind, index);
    const isStruck = (state.spentPeas & (1 << index)) !== 0;
    return isFan(kind) &&
        phase === TellPhase.Strike &&
        (isStruck || overSeconds >= 0)
        ? {
              ...tell,
              phase: TellPhase.Spent,
              seconds: Math.max(0, overSeconds),
          }
        : tell;
}

/** The ground tell of an enemy that runs on `HayknotTrait`, with the
 *  `matter` its stream carries over grass. Mount it in the enemy's
 *  `Views`. */
export function HayknotTell({
    variant,
    matter,
}: { variant: HayknotVariant } & Pick<GroundTellProps, "matter">) {
    const entity = useEntity();
    const kind = hayknotVariants[variant];
    const { shot } = kind;
    return Array.from(
        { length: shot && isFan(kind) ? shot.peas : 1 },
        (_, index) => (
            <GroundTell
                key={index}
                swing={readKnotSwing(kind)}
                tellSeconds={kind.tellSeconds}
                readActiveSeconds={() => readActiveSeconds(entity, kind, index)}
                readTell={() => readKnotTell(entity, kind, index)}
                matter={matter}
                isShot={shot !== undefined}
                reach={shot ? undefined : kind.reach}
            />
        ),
    );
}

/** The hay seeds a hayknot's tell pulls in over grass. */
const hayMatter = ["#d9b45a", "#b8913e", "#e8d08a"];

/** The dummy's view driven by its state, and the farm's scarecrow's: its
 *  sheet, a puff from a cut, its sounds and dust, and its ground tell. */
export function DummyBody({ variant }: { variant: HayknotVariant }) {
    const entity = useEntity();
    const effects = useParticles();
    const seenRef = useRef({ hits: 0, tells: 0, lashes: 0 });
    useFrame(() => {
        const knot = readTrait(entity, HayknotTrait);
        const seen = seenRef.current;
        if (!knot) return;
        const at = entity.get(TransformTrait)?.position;
        if (knot.hits !== seen.hits) {
            seen.hits = knot.hits;
            if (at)
                effects.spawn(particles.meleePuff, {
                    at: { x: at.x, y: at.y + 0.6, z: at.z },
                    count: 10,
                    color: "#e2c46e",
                });
        }
        if (knot.tells !== seen.tells) {
            seen.tells = knot.tells;
            playSound(cardSlide, { pitch: [0.55, 0.62], volume: 0.7 });
        }
        if (knot.lashes !== seen.lashes) {
            seen.lashes = knot.lashes;
            playSound(arrowLoose3, { pitch: [0.62, 0.7], volume: 0.9 });
            if (at)
                effects.spawn(particles.dustPuff, {
                    at: {
                        x: at.x + knot.facingX * 1.4,
                        y: at.y + 0.05,
                        z: at.z + knot.facingZ * 1.4,
                    },
                    count: 10,
                });
        }
    });
    return (
        <>
            <DummySprite />
            <HayknotTell variant={variant} matter={hayMatter} />
        </>
    );
}
