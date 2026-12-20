import { type RefObject, useState } from "react";
import { MathUtils } from "three";
import { useEvent } from "@spawnite/engine";
import { TreePlantedEvent, TreeShakenEvent } from "../juice/stations";
import { TapKind } from "../controls/tap";
import { readTapSquash, useIsSquashShown, useTapCount } from "./tapSquash";

/** Where a planted tree stands in its life: young until its first
 *  harvest grows, then bearing while it holds fruit and bare after a pick. */
export enum TreeStage {
    Young = "young",
    Bearing = "bearing",
    Bare = "bare",
}

/** A moment a page marks on one tree. */
export enum TreeMoment {
    /** The sapling rising from the soil. */
    Planted = "planted",
    /** The crown's bounce as the young tree first bears. */
    FirstFruit = "first-fruit",
    /** The squash that answers a tap on the tree. */
    Tapped = "tapped",
}

/** One play of a moment, and a key for each play. */
export interface TreeMomentPlay {
    kind: TreeMoment;
    key: number;
}

/** The moment socket `socket`'s tree plays on this page: its planting, as
 *  the room plants it, its first fruit, as its stage turns from young
 *  to bearing, and a tap's answer. `stage` is null for a socket that holds no tree, as one
 *  does before its record reaches the page, so a record that arrives
 *  bearing marks nothing. A planting heard before `isPastOpening` holds is
 *  the burst a join streams, and plays nothing. */
export function useTreeMoment(
    socket: number,
    stage: TreeStage | null,
    isPastOpening: RefObject<boolean>,
) {
    const [moment, setMoment] = useState<TreeMomentPlay | null>(null);
    const [plays, setPlays] = useState(0);
    const play = (kind: TreeMoment) => {
        setMoment({ kind, key: plays + 1 });
        setPlays(plays + 1);
    };
    useEvent(TreePlantedEvent, ({ record }) => {
        if (record.socket === socket && isPastOpening.current)
            play(TreeMoment.Planted);
    });
    //  A pick's shake takes the tree over, and the moment it cut short
    //  stays over. A tree is shaken only once it bears, so after a shake
    //  no first fruit is left to mark, even one on the shake's own frame.
    const [wasShaken, setShaken] = useState(false);
    useEvent(TreeShakenEvent, ({ record }) => {
        if (record.socket !== socket) return;
        setMoment(null);
        setShaken(true);
    });
    const taps = useTapCount(TapKind.Socket, socket);
    const isSquashShown = useIsSquashShown();
    const [tapsBefore, setTapsBefore] = useState(taps);
    if (taps !== tapsBefore) {
        setTapsBefore(taps);
        //  A planting or a first fruit already answers the eye; a tap on
        //  a tree mid-squash squashes it again.
        if (
            isSquashShown &&
            (moment === null || moment.kind === TreeMoment.Tapped)
        )
            play(TreeMoment.Tapped);
    }
    const [before, setBefore] = useState(stage);
    if (stage !== before) {
        setBefore(stage);
        //  A young tree's first harvest is its only turn from young to
        //  bearing: a picked tree is bare, never young again.
        if (
            before === TreeStage.Young &&
            stage === TreeStage.Bearing &&
            !wasShaken
        )
            play(TreeMoment.FirstFruit);
    }
    return { moment, endMoment: () => setMoment(null) };
}

/** Seconds the sapling takes to rise from the soil, then to settle. */
const riseSeconds = 0.5;
const settleSeconds = 0.3;
/** Seconds the crown bounces as the tree first bears. */
const bounceSeconds = 0.6;
/** The share the sapling stretches by as it rises, and squashes by as it
 *  lands. */
const stretch = 0.18;
const squash = 0.14;
/** The share a crown squashes by at the first fruit's bounce, and its
 *  bounces a second. */
const bounce = 0.1;
const bouncesPerSecond = 3.5;

/** A tree's width and height against its own at `seconds` into
 *  `moment`, or null once it is over. */
export interface PopScaleResult {
    width: number;
    height: number;
}

/** The squash and stretch of `moment` at `seconds`: the sapling grows
 *  out of the soil tall and thin, overshoots, lands squat and settles,
 *  a crown that first bears bounces twice, and a tapped tree squashes
 *  once. Null once it is over. */
export function readTreePopScale(
    moment: TreeMoment,
    seconds: number,
): PopScaleResult | null {
    if (moment === TreeMoment.Tapped) return readTapSquash(seconds);
    if (moment === TreeMoment.FirstFruit) {
        if (seconds >= bounceSeconds) return null;
        const wave =
            Math.sin(seconds * bouncesPerSecond * 2 * Math.PI) *
            bounce *
            (1 - seconds / bounceSeconds);
        return { width: 1 + wave / 2, height: 1 - wave };
    }
    if (seconds < riseSeconds) {
        const share = seconds / riseSeconds;
        const grow = growWithOvershoot(share);
        const pull = Math.sin(share * Math.PI) * stretch;
        return { width: grow * (1 - pull / 2), height: grow * (1 + pull) };
    }
    const settle = (seconds - riseSeconds) / settleSeconds;
    if (settle >= 1) return null;
    const wave = Math.sin(settle * 2 * Math.PI) * squash * (1 - settle);
    return { width: 1 + wave / 2, height: 1 - wave };
}

/** Grows 0 to past 1 and back: a smoothstep up to `overshoot` over the
 *  first `peakShare` of the rise, then down to 1, so the rise reads over
 *  its whole half second rather than in its first frames. */
function growWithOvershoot(share: number) {
    if (share < peakShare)
        return (1 + overshoot) * MathUtils.smoothstep(share / peakShare, 0, 1);
    return (
        1 +
        overshoot *
            (1 -
                MathUtils.smoothstep(
                    (share - peakShare) / (1 - peakShare),
                    0,
                    1,
                ))
    );
}

/** The share of the rise at which the sapling peaks, and how far past its
 *  size it peaks. */
const peakShare = 0.75;
const overshoot = 0.12;
