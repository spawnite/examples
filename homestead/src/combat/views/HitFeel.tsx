import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Vector3 } from "three";
import {
    bruteSlam,
    crit,
    fall1,
    hit1,
    hurt,
    impactRock1,
    impactRock2,
    impactRock3,
    impactWood1,
    impactWood2,
    impactWood3,
    rockCrack,
} from "@spawnite/assets/sounds";
import {
    cameraShakeSettings,
    playSound,
    readLocalCharacter,
    readTrait,
    shakeCamera,
    TransformTrait,
    useEvent,
    useParticles,
    useViewWriter,
    useWorld,
    type Entity,
    type World,
} from "@spawnite/engine";
import effectImpactDust from "../particles/impact-dust.json";
import effectWoodChips from "../particles/wood-chips.json";
import { particles } from "../kits/diorama-village";
import { GateRootTrait, gateRootTuning } from "../gateRoot";
import {
    dustPuffCount,
    hitEffects,
    hitFeel,
    readSparkCount,
    readStaffShare,
} from "../hitFeel";
import { HurtTrait, swings, SwordStruckEvent } from "../swordplay";
import { CleaveStruckEvent, CleaveTrait } from "../rootcleaver";
import { isStaffShotSkill, SkillName, SkillStruckEvent } from "../skillHits";

/** What a body's hit reads from the blow: its aim, whether it kills, and
 *  the combo level that empowered it, where one did. */
interface HitRecord {
    aimX: number;
    aimZ: number;
    isKill: boolean;
    level?: number;
}

/** The strikes the local character's Rootcleaver has landed, or -1. */
function readCleaveStrikes(world: World) {
    const character = readLocalCharacter(world);
    return (character && readTrait(character, CleaveTrait)?.strikes) ?? -1;
}

//  The library holds no blade on stone or wood, so each contact layers two:
//  Kenney's light plate impact, pitched up, for the blade's sharp edge,
//  over a rock or a wood knock for the body. A sound designer would
//  replace both with a steel scrape on stone and a blade biting wood.
const rocks = [impactRock1, impactRock2, impactRock3];
const woods = [impactWood1, impactWood2, impactWood3];
/** What a blow on a body sounds like. */
export const hitSounds: readonly string[] = [
    crit,
    hit1,
    hurt,
    fall1,
    rockCrack,
    bruteSlam,
    ...rocks,
    ...woods,
];

/** Pale stone, the Gate Root's chips. */
const stoneColor = "#d8d0bf";
/** Metres above the feet the blade meets a body. */
const contactHeight = 0.75;
/** The wood chips' own count, which a staff's shot takes its share of. */
const woodChipCount = 16;
/** A training post's radius, where the blade meets it. */
const postRadius = 0.18;

const contact = new Vector3();
const floor = new Vector3();
const along = new Vector3();

/** Every hit's sound, sparks, chips and kick, and the kill's beat, heard
 *  from the sword's strikes. */
export function HitEffects() {
    const world = useWorld();
    const effects = useParticles();
    const writer = useViewWriter();
    /** One body's hit: its sound, sparks, chips, dust and the camera's
     *  kick. A heavy hit is the diagonal's, and Rootcleaver's plays one low
     *  thud a cleave however many it crosses. */
    const playHit = (
        entity: Entity,
        record: HitRecord,
        isHeavySwing: boolean,
        isFirst: boolean,
        isStaffShot = false,
    ) => {
        const transform = entity.get(TransformTrait);
        if (!transform) return;
        const { position: at, scale } = transform;
        const isStone = entity.has(GateRootTrait);
        const radius = isStone ? gateRootTuning.radius : postRadius * scale.x;
        //  The near face of the body, toward the blade.
        contact.set(
            at.x - record.aimX * radius,
            at.y + contactHeight * scale.y,
            at.z - record.aimZ * radius,
        );
        floor.set(at.x, at.y + 0.05, at.z);
        along.set(record.aimX, 0.35, record.aimZ);
        if (hitEffects.sound) {
            playSound(crit, { pitch: [1.5, 1.7], volume: 0.35 });
            playSound(isStone ? rocks : woods, {
                pitch: isHeavySwing ? [0.75, 0.82] : [0.92, 1.05],
                volume: 0.75,
            });
            if ((isHeavySwing || record.isKill) && isFirst)
                playSound(hit1, { pitch: [0.62, 0.7], volume: 0.6 });
            if (record.isKill) {
                playSound(rockCrack, { pitch: [0.85, 0.95], volume: 0.8 });
                playSound(bruteSlam, { pitch: [1.1, 1.2], volume: 0.45 });
            }
        }
        if (hitEffects.spark) {
            effects.spawn(particles.meleePuff, {
                at: contact,
                count: readSparkCount(
                    isHeavySwing || record.isKill,
                    isStaffShot,
                ),
            });
            //  The library's wood chips are small blocks: in pale stone they
            //  read as the Gate Root's chips.
            effects.spawn(effectWoodChips, {
                at: contact,
                direction: along,
                ...(isStone && { color: stoneColor }),
                ...(record.isKill
                    ? { count: 28, scale: 1.6 }
                    : { count: readStaffShare(woodChipCount, isStaffShot) }),
            });
            effects.spawn(
                record.isKill ? effectImpactDust : particles.dustPuff,
                {
                    at: floor,
                    ...(!record.isKill && {
                        count: readStaffShare(dustPuffCount, isStaffShot),
                    }),
                },
            );
        }
        const isHeavy = isHeavySwing || record.isKill;
        if (hitEffects.shake && isFirst && (isHeavy || hitEffects.lightShake)) {
            //  The kick settles in the 100 to 150 ms the research asks: a
            //  page-wide fade, as no shake takes its own.
            cameraShakeSettings.recovery = hitFeel.shakeRecovery;
            //  An empowered finisher kicks as a kill does.
            shakeCamera(writer, {
                strength:
                    record.isKill || (record.level ?? 0) > 0
                        ? hitFeel.killShake
                        : isHeavySwing
                          ? hitFeel.heavyShake
                          : hitFeel.lightShake,
                at: contact,
            });
        }
    };
    useEvent(SwordStruckEvent, ({ entity, record }) => {
        if (!entity) return;
        playHit(entity, record, !!swings[record.swing - 1]?.isHeavy, true);
    });
    const cleaveSeenRef = useRef(-1);
    useEvent(CleaveStruckEvent, ({ entity, record }) => {
        if (!entity) return;
        const strikes = readCleaveStrikes(world);
        playHit(entity, record, true, strikes !== cleaveSeenRef.current);
        cleaveSeenRef.current = strikes;
    });
    //  A skill's blows in one step kick the camera and thud once.
    const skillSeenRef = useRef(-1);
    useEvent(SkillStruckEvent, ({ entity, record }) => {
        //  A burn's tick shows its number and no blow.
        if (!entity || record.skill === SkillName.Burn) return;
        const now = performance.now();
        playHit(
            entity,
            record,
            record.level > 0 ||
                record.pauseSeconds >= hitFeel.heavyPauseSeconds,
            now - skillSeenRef.current > 50,
            isStaffShotSkill(record.skill),
        );
        skillSeenRef.current = now;
    });
    //  The player's own blow: a thud as the pause holds.
    const seenRef = useRef(-1);
    useFrame(() => {
        const character = readLocalCharacter(world);
        const count =
            character === undefined
                ? undefined
                : readTrait(character, HurtTrait)?.count;
        if (count === undefined) return;
        if (
            seenRef.current >= 0 &&
            count > seenRef.current &&
            hitEffects.sound
        ) {
            playSound(hurt, { pitch: [0.8, 0.88], volume: 0.8 });
            playSound(fall1, { pitch: [0.9, 1], volume: 0.5 });
        }
        seenRef.current = count;
    });
    return null;
}
