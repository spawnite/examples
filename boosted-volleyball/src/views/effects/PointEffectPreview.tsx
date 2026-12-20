import { useEffect, useMemo, useRef } from "react";
import type { Vector3Like } from "three";
import { Side } from "../../rules/sides";
import { playPointPreviewCue, preloadPointCues } from "../../sound/courtSounds";
import { tuningDefaults } from "../../tuning/defaults";
import { pointEffectViews } from "./PointEffects";
import {
    PointEffectName,
    pointEffects,
    readPointEffectName,
} from "./pointEffectDefinitions";
import type { PointPlay } from "./pointPlay";

//  A point effect played on demand, outside a match: a shop's or a
//  garage's preview of an effect by its product key. It reads no match, no
//  score and no scorer, and never hides a ball.

export interface PointEffectPreviewProps {
    /** The effect's product key, as a point's event carries it: empty for
     *  the stock sand fan, and the sand fan for a key no effect is filed
     *  under. */
    effectKey: string;
    /** The side whose colour tints it. */
    side: Side;
    /** Where the ball's centre stands as it plays, in the world's metres: on
     *  the sand, its height is the ball's radius. The particles and the
     *  sound take it as a place in the world, so mount the preview where its
     *  parent stands at the world's origin, such as the scene's root. */
    position: Vector3Like;
    /** Plays the effect once each time it changes. At 0 it plays nothing,
     *  and an effect that is not playing costs nothing a frame. */
    playCount: number;
    /** A silent inspection on entry and between manual plays. */
    canReplay?: () => boolean;
    /** Hold this age of the bloom between plays, silently. */
    idleAge?: number;
    /** The ball's radius the effect is sized to, metres.
     *  @defaultValue the tuning's `ballRadius` */
    ballRadius?: number;
    /** Whether it sounds the effect.
     *  @defaultValue `true` */
    isSounded?: boolean;
}

//  The cues load as the shop or garage loads, so a first play sounds.
preloadPointCues();

/** Plays the point effect `effectKey` names at `position` for `side`, once
 *  each time `playCount` changes. Its particles play through the scene's
 *  `Particles`, which must hold the court's effects, as `Effects` mounts
 *  them; without one it draws its meshes alone. */
export function PointEffectPreview({
    effectKey,
    side,
    position,
    playCount,
    canReplay,
    idleAge,
    ballRadius = tuningDefaults.ballRadius,
    isSounded = true,
}: PointEffectPreviewProps) {
    const name = readPointEffectName(effectKey);
    const play = useMemo(() => createPreviewPlay(), []);
    const playedCountRef = useRef(0);
    useEffect(() => {
        if (idleAge === undefined && playCount === playedCountRef.current)
            return;
        const isNew = playCount !== playedCountRef.current;
        //  Kept at 0 too, so the next count after a reset plays.
        playedCountRef.current = playCount;
        const { point } = play;
        point.side = side;
        point.x = position.x;
        point.y = position.y;
        point.z = position.z;
        point.ballRadius = ballRadius;
        play.name = name;
        if (!isNew || playCount === 0) return;
        play.serial += 1;
        if (isSounded) playPointPreviewCue(pointEffects[name].sound, point);
    }, [playCount, play, name, side, position, ballRadius, isSounded, idleAge]);
    useEffect(() => {
        if (!canReplay) return;
        const repeat = () => {
            if (canReplay()) play.serial += 1;
        };
        // A press already started its own play and sounded the cue.
        // Give it a full cycle before the next automatic play.
        if (playCount === 0) repeat();
        const timer = setInterval(repeat, 5000);
        return () => clearInterval(timer);
    }, [canReplay, play, playCount]);
    const View = pointEffectViews[name];
    return <View key={name} play={play} idleAge={idleAge} />;
}

/** A preview's play before its first: each play writes its own values. */
function createPreviewPlay(): PointPlay {
    return {
        serial: 0,
        name: PointEffectName.SandFan,
        point: {
            side: Side.Orange,
            x: 0,
            y: 0,
            z: 0,
            speed: 0,
            ballRadius: tuningDefaults.ballRadius,
            pauseSeconds: tuningDefaults.betweenPointsSeconds,
        },
        //  Taken already: a preview has no ball to hide.
        hide: { atSeconds: -Infinity, isTaken: true },
        isStopped: false,
    };
}
