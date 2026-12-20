import { useFrame } from "@react-three/fiber";
import { useEvent, useWorld, WelcomesTrait } from "@spawnite/engine";
import {
    createQuery,
    readEach,
    readGameSeconds,
    readLocalPlayer,
    readPlayerId,
    readUnixSeconds,
    ReadOnly,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { useMemo } from "react";
import { findPlayerGroup } from "../group/group";
import { LanternTrait } from "../lantern/lantern";
import { isHeavyBodied, ShadeTrait } from "../night/shades";
import {
    isSealedOn,
    SiegeShadeTrait,
    SiegeTrait,
    SideOpenedEvent,
    type SiegeRecord,
} from "../night/siege";
import { readSiegeRadius } from "../night/WardRim";
import { isPineSiege } from "../pine/eventTrait";
import { playEndCue, playPlacedCue, playWardBlow } from "./wardCues";
import { playArrivalStrike } from "./arrivalSounds";
import {
    createHeardBlow,
    createHeardSiege,
    createHearingStart,
    readWardPoint,
    stepHeardBlow,
    stepHeardSiege,
    stepHearingStart,
    WardCue,
    type HeardBlow,
    type HeardSiege,
} from "./wardNight";

//  The ward night heard on every page, from the siege's records every page
//  holds (`Relevance.Always` on the siege, `src/night/siege.ts`): the bell
//  as the night is called, each side a wave opens from its lane (the
//  room's event), a heavy's blow on the ward, the flame
//  running low, and the night held or lost on the pages of that night.
//  The Pine's event is no ward night and sounds none of these.

const siegeReads = createQuery(ReadOnly(SiegeTrait));
const siegeCreatures = createQuery(
    ReadOnly(SiegeShadeTrait, ShadeTrait, TransformTrait),
);

/** Metres over a post's ground the bell hangs and the flame burns. */
const flameHeight = 1.6;
/** Metres over the ground a wave's cue and a blow sound from. */
const groundHeight = 0.6;

/** Whether `record`'s end is the local player's to hear: on its sealed
 *  roster, or of its lantern's group, as its result card shows it. */
function isOwnNight(world: World, record: SiegeRecord) {
    const player = readLocalPlayer(world);
    if (!player) return false;
    const account = readPlayerId(player);
    if (record.sealedRoster && isSealedOn(record.sealedRoster, account))
        return true;
    const group = record.lantern?.get(LanternTrait)?.group ?? null;
    return group !== null && findPlayerGroup(world, account) === group;
}

/** Plays `cue` of the siege holding `record`, from where it comes. */
function playCue(world: World, record: SiegeRecord, cue: WardCue) {
    const post = record.lantern?.get(TransformTrait)?.position;
    if (cue === WardCue.Held || cue === WardCue.Lost) {
        if (isOwnNight(world, record)) playEndCue(cue);
        return;
    }
    if (!post) return;
    playPlacedCue(cue, { x: post.x, y: post.y + flameHeight, z: post.z });
    //  The night's arrival sounds its low boom under the bell.
    if (cue === WardCue.Bell) playArrivalStrike(post);
}

/** The ward night's sounds on this page. Mount it once among the night's
 *  views. */
export function WardNightSounds() {
    const world = useWorld();
    const heard = useMemo(() => new Map<Entity, HeardSiege>(), []);
    const blows = useMemo(() => new Map<Entity, HeardBlow>(), []);
    const start = useMemo(() => createHearingStart(), []);
    //  Each side a home wave opens, from its first creature's lane mouth at
    //  the wall: the wave's call for its first side.
    useEvent(SideOpenedEvent, ({ record: { side, x, y, z } }) =>
        playPlacedCue(side === 0 ? WardCue.Wave : WardCue.Side, {
            x,
            y: y + groundHeight,
            z,
        }),
    );
    useFrame(() => {
        const nowUnix = readUnixSeconds(world);
        const isBaseline = stepHearingStart(
            start,
            world.get(WelcomesTrait)?.count ?? 0,
        );
        //  A welcome replaced the stream: every night and heavy is read
        //  afresh, as a first sight that cues nothing it missed.
        if (isBaseline) {
            heard.clear();
            blows.clear();
        }
        let isWardNight = false;
        for (const [siege] of heard) if (!siege.isAlive()) heard.delete(siege);
        readEach(world, siegeReads, ([record], siege) => {
            if (isPineSiege(siege)) return;
            isWardNight = true;
            let sieged = heard.get(siege);
            if (!sieged) heard.set(siege, (sieged = createHeardSiege()));
            for (const cue of stepHeardSiege(
                sieged,
                record,
                nowUnix,
                isBaseline,
            ))
                playCue(world, record, cue);
        });
        if (!isWardNight) {
            blows.clear();
            return;
        }
        const now = readGameSeconds(world);
        for (const [heavy] of blows) if (!heavy.isAlive()) blows.delete(heavy);
        readEach(
            world,
            siegeCreatures,
            ([record, { kind }, { position }], creature) => {
                if (!isHeavyBodied(kind) || !record.siege) return;
                let blow = blows.get(creature);
                if (!blow) blows.set(creature, (blow = createHeardBlow()));
                if (!stepHeardBlow(blow, record.wardBlowAtSeconds, now)) return;
                const siege = record.siege.get(SiegeTrait);
                const post = siege?.lantern?.get(TransformTrait)?.position;
                if (!post || isPineSiege(record.siege)) return;
                const point = readWardPoint(
                    post,
                    position,
                    readSiegeRadius(record.siege),
                );
                playWardBlow({
                    x: point.x,
                    y: position.y + groundHeight,
                    z: point.z,
                });
            },
        );
    });
    return null;
}
