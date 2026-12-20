import { useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group } from "three";
import {
    arrowLoose3,
    impactDirt1,
    impactDirt2,
    impactDirt3,
} from "@spawnite/assets/sounds";
import {
    Entity,
    playSound,
    readLocalCharacter,
    useEvent,
    useParticles,
    useWorld,
} from "@spawnite/engine";
import { readTrait, TransformTrait } from "@spawnite/engine/core";
import { Sprite, SpriteBlendMode, SpritePivot } from "@spawnite/engine/2d";
import { hitEffects } from "../hitFeel";
import { particles } from "../kits/diorama-village";
import { comboColors, ComboTrait, readComboLevel } from "../combo";
import {
    HopStrikeAct,
    hopStrikeRow,
    HopStrikeTrait,
    hopStrikeTuning,
    readHopStrikeFrame,
    type HopState,
} from "../hopStrike";
import { SkillName, SkillStruckEvent, SkillSwungEvent } from "../skillHits";
import { flipbookLayer } from "./Flipbooks";
import { isReduced } from "./Rootcleaver";
import { swordEffectsSheet, swordFlipbooks } from "./Swordplay";

const landings = [impactDirt1, impactDirt2, impactDirt3];

//  Hyper Light Drifter's and Dead Cells' heavy overheads draw the cut as
//  one wide crescent over the body's own frames, gone a beat after the
//  hit, and mark the ground only where the blade meets it (from memory).
//  The arc is drawn into the body's own 192 by 176 cell, from
//  art/sword-effects.px.js, so it stands over the body at its feet.

/** The way the hop strike faces on the screen, its arc's suffix. */
export enum HopArcWay {
    Right = "right",
    Left = "left",
    Down = "down",
    Up = "up",
}

/** The arc the hop strike shows: the way and its frame, from 0. */
export interface HopArc {
    way: HopArcWay;
    frame: number;
}

//  ponytail: the way from the aim's larger axis, as the body's four rows
//  pick it; a diagonal aim at exactly 45 degrees may disagree with the
//  body's turn. Reading the body's drawn row would lift it.
const readHopArcWay = (aimX: number, aimZ: number) =>
    Math.abs(aimX) >= Math.abs(aimZ)
        ? aimX >= 0
            ? HopArcWay.Right
            : HopArcWay.Left
        : aimZ >= 0
          ? HopArcWay.Down
          : HopArcWay.Up;

/** The first body frame the arc draws over: the blade's turn down. */
const arcFirstFrame = 3;
const arcFrames = 4;

/** The arc over the body's frame of `hop`, or none: with frames 3 and 4
 *  as the blade comes down, 5 as it lands with the hit, and fading on 6. */
export function readHopArc(
    hop: Pick<HopState, "act" | "seconds" | "aimX" | "aimZ">,
): HopArc | undefined {
    let bodyFrame = -1;
    if (hop.act === HopStrikeAct.Fall)
        bodyFrame = hop.seconds < hopStrikeTuning.turnSeconds ? 3 : 4;
    else if (hop.act === HopStrikeAct.Land)
        bodyFrame = readHopStrikeFrame(
            hopStrikeRow.frameSeconds[hopStrikeRow.strikeFrame] + hop.seconds,
        );
    const frame = bodyFrame - arcFirstFrame;
    if (frame < 0 || frame >= arcFrames) return undefined;
    return { way: readHopArcWay(hop.aimX, hop.aimZ), frame };
}

/** Metres along the screen's right and up from the feet. */
interface ScrapeOffset {
    x: number;
    y: number;
}

/** The arc frame drawn, and its tint. */
interface ShownArc {
    clip: `hop-arc-${HopArcWay}`;
    frame: number;
    tint: string;
}

/** Where the scrape's middle stands as the strike ends, in metres from
 *  the feet along the screen's right and up, so its gouge lies under the
 *  tip of the sword's grip on the body's last frame in
 *  packages/assets/scripts/weapon-layers/adventurer.json. */
const hopScrapeAt: Record<HopArcWay, ScrapeOffset> = {
    [HopArcWay.Right]: { x: 0.4, y: 0.36 },
    [HopArcWay.Left]: { x: -0.4, y: 0.36 },
    [HopArcWay.Down]: { x: 0.72, y: 0.36 },
    [HopArcWay.Up]: { x: -0.21, y: 0.46 },
};

/** Seconds after a hit that the scrape plays again: the hit's sparks and
 *  dust burst over the tip as it lands and bury the first, so a strike
 *  that hits shows its scrape as they clear. */
export const hopScrapeReplaySeconds = 0.18;

/** Whether the frame that moves a hit's clock from `sinceHitSeconds` by
 *  `deltaSeconds` is the one that plays the scrape again. */
export const isScrapeReplayDue = (
    sinceHitSeconds: number,
    deltaSeconds: number,
) =>
    sinceHitSeconds < hopScrapeReplaySeconds &&
    sinceHitSeconds + deltaSeconds >= hopScrapeReplaySeconds;

/** The opacity Reduce effects leaves the arc and the scrape. */
const reducedOpacity = 0.5;

/** The hop strike's staging: the arc over the body as the blade comes
 *  down, the scrape where its tip grazes the ground, and dust as the hop
 *  leaves. Moves its group in place each frame. */
export function HopStrikeEffects() {
    const world = useWorld();
    const effects = useParticles();
    const holderRef = useRef<Group>(null);
    const hopsRef = useRef(-1);
    const [shown, setShown] = useState<ShownArc | undefined>(undefined);
    const scrapeAtRef = useRef({ x: 0, y: 0, z: 0 });
    /** Seconds since the strike hit, or -1 once its scrape has replayed. */
    const sinceHitRef = useRef(-1);
    const playScrape = () =>
        swordFlipbooks.play("tip-scrape", {
            at: scrapeAtRef.current,
            opacity: isReduced() ? reducedOpacity : 1,
        });
    useEvent(SkillStruckEvent, ({ record }) => {
        if (record.skill === SkillName.HopStrike && hitEffects.slash)
            sinceHitRef.current = 0;
    });
    useEvent(SkillSwungEvent, ({ record }) => {
        if (record.skill !== SkillName.HopStrike) return;
        if (hitEffects.sound)
            playSound(landings, { volume: 0.7, pitch: [0.5, 0.6] });
        if (!hitEffects.slash) return;
        const scrape = hopScrapeAt[readHopArcWay(record.aimX, record.aimZ)];
        scrapeAtRef.current = {
            x: record.fromX + scrape.x,
            y: record.fromY + scrape.y,
            z: record.fromZ,
        };
        playScrape();
    });
    useFrame((_, deltaSeconds) => {
        if (sinceHitRef.current >= 0) {
            if (isScrapeReplayDue(sinceHitRef.current, deltaSeconds))
                playScrape();
            sinceHitRef.current += deltaSeconds;
            if (sinceHitRef.current >= hopScrapeReplaySeconds)
                sinceHitRef.current = -1;
        }
        const character = readLocalCharacter(world);
        const hop = character && readTrait(character, HopStrikeTrait);
        const at = character?.get(TransformTrait)?.position;
        if (hop && at) {
            if (hopsRef.current < 0) hopsRef.current = hop.hops;
            if (hop.hops !== hopsRef.current) {
                hopsRef.current = hop.hops;
                if (hitEffects.sound)
                    playSound(arrowLoose3, { volume: 0.5, pitch: [0.8, 0.85] });
                for (const side of [-0.25, 0.25])
                    effects.spawn(particles.dustPuff, {
                        at: { x: at.x + side, y: at.y + 0.05, z: at.z },
                    });
            }
            holderRef.current?.position.copy(at);
        }
        const arc = hop && hitEffects.slash ? readHopArc(hop) : undefined;
        const clip = arc && (`hop-arc-${arc.way}` as const);
        if (shown?.clip === clip && shown?.frame === arc?.frame) return;
        if (!arc || !clip) return setShown(undefined);
        const level = readComboLevel(
            (character && readTrait(character, ComboTrait)?.stacks) ?? 0,
        );
        setShown({ clip, frame: arc.frame, tint: comboColors[level] });
    });
    return (
        <Entity cosmetic>
            <group ref={holderRef}>
                {shown && (
                    <Sprite
                        sheet={swordEffectsSheet}
                        frame={
                            swordEffectsSheet.clips[shown.clip].frames[
                                shown.frame
                            ].frame
                        }
                        pivot={SpritePivot.BottomCenter}
                        blend={SpriteBlendMode.Alpha}
                        tint={shown.tint}
                        opacity={isReduced() ? reducedOpacity : 1}
                        sortingLayer={flipbookLayer}
                        upright
                        lean={0}
                    />
                )}
            </group>
        </Entity>
    );
}
