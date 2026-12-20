import { useRef, useState, use } from "react";
import { useFrame } from "@react-three/fiber";
import { type Group } from "three";
import { arrowLoose3, cardSlide } from "@spawnite/assets/sounds";
import { monsterSnapPea } from "@spawnite/assets/sprites";
import snapPeaData from "@spawnite/assets/sprites/characters/monster-snap-pea.json";
import {
    CoverClearing,
    DownedTrait,
    Entity,
    Faction,
    Health,
    playSound,
    readTrait,
    sphere,
    TargetableTrait,
    TransformTrait,
    useEntity,
    useParticles,
    useWorldRead,
    Views,
    type EntityProps,
} from "@spawnite/engine";
import {
    ClipLoopMode,
    defineSpriteSheet,
    Sprite,
    type SpriteDataClipOptions,
    type SpriteRecolorOption,
} from "@spawnite/engine/2d";
import { particles } from "../kits/diorama-village";
import { measureStruckShake } from "../../kits/diorama-village/struck";
import {
    EnemyTrait,
    isEnemyFallen,
    requireEnemyName,
    type EnemyName,
} from "../enemyGroups";
import {
    HayknotAct,
    HayknotTrait,
    hayknotTuning,
    HayknotVariant,
    hayknotVariants,
} from "../hayknots";
import { HayknotTell } from "./Hayknot";
import { PeaVolley } from "./PeaVolley";
import { isFlashShown, readFlashColor, readFlashSeconds } from "../hitFeel";
import { EnemyHealth } from "../views/EnemyHealth";
import { CharacterLightContext } from "../../views/characterLight";

/** What a snap pea sounds like. */
export const snapPeaSounds: readonly string[] = [cardSlide, arrowLoose3];

/** Every act but the idle plays once and holds its last frame. */
const clips: Record<string, SpriteDataClipOptions> = {};
for (const { name } of snapPeaData.meta.frameTags)
    clips[name] = name.startsWith("idle") ? {} : { loop: ClipLoopMode.Once };
for (const way of ["down", "left", "right", "up"]) {
    //  A snap a pea, the pod gaping again before the next, then held shut.
    const snap = [`snap-${way}-0`, `snap-${way}-1`];
    const gape = `tell-${way}-1`;
    clips[`snap-${way}`] = {
        loop: ClipLoopMode.Once,
        frames: [...snap, gape, ...snap, gape, ...snap],
        durationSeconds: 0.05,
    };
    clips[`wilt-${way}`] = {
        loop: ClipLoopMode.Once,
        frames: [`snap-${way}-1`, `wilt-${way}-0`, `wilt-${way}-1`],
        durationSeconds: [0.15, 0.3, 0.75],
    };
}
//  Its drawn frames gape narrow, widest, middle: played narrow to widest.
clips["tell-up"] = {
    loop: ClipLoopMode.Once,
    frames: ["tell-up-0", "tell-up-2", "tell-up-1"],
    durationSeconds: [0.2, 0.2, 0.35],
};

const defineLook = (scale: number, recolor?: SpriteRecolorOption) => ({
    /** Its idle, tell, snap, wilt and hurt each way, and its pea scatter
     *  facing down. */
    sheet: defineSpriteSheet({
        image: monsterSnapPea,
        data: snapPeaData,
        pixelsPerMetre: 59 / scale,
        //  Started by the preload of the map that stands it, in app.tsx.
        preload: false,
        clips,
    }),
    recolor,
});

const greenLook = defineLook(1);
/** The purple pea's: its greens turned purple, and a size up. */
const purpleLook = defineLook(1.15, {
    hueRange: [0.12, 0.45],
    hue: 0.75,
    minSaturation: 0.1,
});
const readLook = (purple: boolean) => (purple ? purpleLook : greenLook);

/** The scatter's last frame, which a pea its group holds fallen shows. */
const fallenFrame = Object.keys(snapPeaData.frames).indexOf("death-down-3");

/** The row each act plays. */
const actRows: Record<HayknotAct, string> = {
    [HayknotAct.Idle]: "idle",
    [HayknotAct.Tell]: "tell",
    [HayknotAct.Lash]: "snap",
    [HayknotAct.Recover]: "wilt",
};

/** The drawn way nearest a facing on the ground: down faces the camera,
 *  south. */
const readWay = (facingX: number, facingZ: number) =>
    Math.abs(facingZ) >= Math.abs(facingX)
        ? facingZ > 0
            ? "down"
            : "up"
        : facingX > 0
          ? "right"
          : "left";

/** Seconds a cut's flinch shows before the act's row again. */
const hurtSeconds = 0.3;

/** Metres the flowers stand clear of the pod. */
const podClearing = 2.6;

/** How far it rocks on its stem after a volley that struck nobody, and how
 *  much slower than a struck prop. */
const missWobble = { leanRadians: 0.35, pace: 0.45 };

const collider = {
    shape: sphere({ radius: hayknotTuning.radius }),
    offset: [0, hayknotTuning.radius, 0] as const,
};

/** A snap pea and its group: where it is rooted, the way it faces as the
 *  map opens, and the group and id the farm names it by. */
export interface SnapPeaProps extends Pick<EntityProps, "position">, EnemyName {
    /** Radians it turns from facing north, -z, toward the west, as a yaw
     *  turns: 0 unless set. */
    facing?: number;
    /** Whether it is the purple one, a size up, which spits its three peas
     *  down a fan of lines. */
    purple?: boolean;
}

/** A snap pea rooted in the ground: it turns to a player within 5 m,
 *  gapes while the line before it fills, spits three peas down it and
 *  droops open to cuts. It falls for good, scattering its peas. */
export function SnapPea({
    position = [0, 0, 0],
    facing = 0,
    purple = false,
    group,
    id,
}: SnapPeaProps) {
    requireEnemyName({ group, id });
    const variant = purple
        ? HayknotVariant.PurpleSnapPea
        : HayknotVariant.SnapPea;
    const isFallen = useWorldRead((world) => isEnemyFallen(world, group, id));
    //  One fallen in a save lies still; one felled now scatters.
    const wasFallen = useRef(isFallen).current;
    const clearing = (
        <CoverClearing
            center={[position[0], position[2]]}
            radius={podClearing}
            falloff={0.35}
        />
    );
    if (isFallen)
        return (
            <>
                {clearing}
                <Views>
                    <FallenSnapPea
                        position={position}
                        purple={purple}
                        isFalling={!wasFallen}
                    />
                </Views>
            </>
        );
    return (
        <>
            {clearing}
            <Entity
                name="SnapPea"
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
                collider={collider}
                ai={{
                    is: purple
                        ? "a purple snap pea, which spits a pea down each of three marked lines that fan out toward the player and droops after"
                        : "a snap pea, which spits three peas down a marked line at the player and droops after",
                    actions: [
                        purple
                            ? "step between two of the lines"
                            : "step aside out of the line",
                        "cut it while it droops",
                    ],
                }}
            >
                <Health maximum={hayknotVariants[variant].health} />
                <Views>
                    <SnapPeaBody purple={purple} variant={variant} />
                    <EnemyHealth />
                </Views>
            </Entity>
        </>
    );
}

/** What a felled pea leaves: its scatter played once, or its last frame. The
 *  engine takes the pea's own entity away, so the sprite stands in a cosmetic
 *  one, which blocks nothing and no cut meets. */
function FallenSnapPea({
    position,
    purple,
    isFalling,
}: Pick<EntityProps, "position"> & { purple: boolean; isFalling: boolean }) {
    const look = readLook(purple);
    return (
        <Entity cosmetic position={position}>
            {isFalling ? (
                <Sprite
                    {...look}
                    clip="death-down"
                    upright
                    lit={use(CharacterLightContext)}
                />
            ) : (
                <Sprite
                    {...look}
                    frame={fallenFrame}
                    upright
                    lit={use(CharacterLightContext)}
                />
            )}
        </Entity>
    );
}

/** The snap pea's sprite on its act's row the way it faces, a flinch and
 *  a flash from a cut, its line parted through the ground's cover from the
 *  tell on, and the peas it spits down it. */
function SnapPeaBody({
    purple,
    variant,
}: {
    purple: boolean;
    variant: HayknotVariant;
}) {
    const entity = useEntity();
    const effects = useParticles();
    const podRef = useRef<Group>(null);
    const [shown, setShown] = useState({ clip: "idle-down", hits: 0 });
    const seenRef = useRef({ tells: 0, hurtSeconds: 0 });
    useFrame((_state, deltaSeconds) => {
        const pea = readTrait(entity, HayknotTrait);
        if (!pea) return;
        const seen = seenRef.current;
        const at = entity.get(TransformTrait)?.position;
        if (pea.tells !== seen.tells) {
            seen.tells = pea.tells;
            playSound(cardSlide, { pitch: [0.8, 0.9], volume: 0.7 });
        }
        if (pea.hits !== shown.hits) {
            seen.hurtSeconds = hurtSeconds;
            if (at)
                effects.spawn(particles.meleePuff, {
                    at: { x: at.x, y: at.y + 0.5, z: at.z },
                    count: 10,
                    color: purple ? "#c9a0f5" : "#a8d860",
                });
        }
        seen.hurtSeconds -= deltaSeconds;
        //  A flinch would hide the tell, the volley or the droop, so a cut
        //  there only flashes.
        const row =
            pea.act === HayknotAct.Idle &&
            seen.hurtSeconds > 0 &&
            !entity.has(DownedTrait)
                ? "hurt"
                : actRows[pea.act];
        const clip = `${row}-${readWay(pea.facingX, pea.facingZ)}`;
        if (clip !== shown.clip || pea.hits !== shown.hits)
            setShown({ clip, hits: pea.hits });
        if (podRef.current)
            podRef.current.rotation.z =
                pea.act === HayknotAct.Recover && !pea.isStruck
                    ? missWobble.leanRadians *
                      measureStruckShake(pea.seconds * missWobble.pace)
                    : 0;
    });
    return (
        <>
            <group ref={podRef}>
                <Sprite
                    {...readLook(purple)}
                    clip={shown.clip}
                    upright
                    lit={use(CharacterLightContext)}
                    castShadow
                    blobShadow
                    flash={
                        isFlashShown(false)
                            ? {
                                  color: readFlashColor(false),
                                  durationSeconds: readFlashSeconds(false),
                                  plays: shown.hits,
                              }
                            : undefined
                    }
                />
            </group>
            <HayknotTell variant={variant} matter={[]} />
            <PeaVolley purple={purple} />
        </>
    );
}
