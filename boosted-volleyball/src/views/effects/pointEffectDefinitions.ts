import { pointPearlBloom, pointSandFan } from "@spawnite/assets/sounds";
import type { ProductKeyInSlot } from "@spawnite/engine/core";
import type { pointEffectSlot } from "../../products";
import type { Side } from "../../rules/sides";
import { bloomTiming } from "./pearlBloom";

//  What a scored point plays where the ball came down: an effect named by
//  its definition, as a car-soccer game's goal explosion is an item a
//  player equips. A definition holds what the point's host plays for any
//  effect, its seconds, its sound and when it takes the ball; its look is
//  the view `PointEffects.tsx` files under the same name. A second effect
//  is a second name, a second definition and a second view.

/** An effect a point can play. */
export enum PointEffectName {
    /** The default: a wide fan of sand and grains thrown net high over a
     *  narrow flare, on a ripple that runs out across the sand, in the
     *  scoring side's colour. */
    SandFan = "sand-fan",
    /** The first sold one: the ball turns into a glowing pearl over a ring
     *  in the scoring side's colour, shell petals open round it to about
     *  the net's height, and it bursts as they fold out. */
    PearlBloom = "pearl-bloom",
}

/** A point as its effect plays it. */
export interface PlayedPoint {
    /** The side that won the point, whose colour tints the effect. */
    side: Side;
    /** Where the ball's centre stood as the point was called, metres. */
    x: number;
    y: number;
    z: number;
    /** The ball's speed as the point was called, metres a second. */
    speed: number;
    /** The scoring ball's radius, metres: how far its centre stands over
     *  the sand when it rests there. */
    ballRadius: number;
    /** The seconds it paces itself by, from `readPointEffectSeconds`. */
    pauseSeconds: number;
}

/** A point a page heard, against the match the page holds. */
export interface HeardPoint {
    /** The game seconds of the room's step that scored it, from its
     *  event's tick. */
    atSeconds: number;
    /** The game seconds of the point the match shows, or null outside
     *  one. */
    shownAtSeconds: number | null;
}

/** A playing effect as its view draws a frame of it. */
export interface PlayingPoint {
    /** Seconds the effect has drawn since it started, on its view's
     *  frames. */
    age: number;
    /** The game seconds of the point's step: the key its hide goes by. */
    atSeconds: number;
    /** The page's game seconds on this frame. */
    nowSeconds: number;
}

/** Whether a heard point is the one the match shows. A page that caught up
 *  past it, to the next serve or through a later point, plays nothing for
 *  it. */
export function isHeardPointShown(heard: Readonly<HeardPoint>) {
    return heard.shownAtSeconds === heard.atSeconds;
}

/** Seconds after its point from which `effect` takes the ball, decided on
 *  a frame of its view: null until its drawn age reaches `ballHideSeconds`,
 *  or where it leaves the ball in view, and from this frame on once it
 *  does. The effect's own age decides, not the page's game clock, which
 *  leads the room's and can step several ticks in one drawn frame, so the
 *  ball goes on the frame the flash covers it. */
export function readBallHideAfterSeconds(
    playing: Readonly<PlayingPoint>,
    effect: Readonly<PointEffectDefinition>,
) {
    return effect.ballHideSeconds === null ||
        playing.age < effect.ballHideSeconds
        ? null
        : playing.nowSeconds - playing.atSeconds;
}

/** What every point effect declares beside its look. */
export interface PointEffectDefinition {
    name: PointEffectName;
    /** Seconds from the point to its last drawn frame, at the default
     *  pause between points. */
    seconds: number;
    /** Seconds after the point the ball hides until the next serve, or
     *  null where the ball stays in view. */
    ballHideSeconds: number | null;
    /** The file it sounds and its volume, 1 the file as recorded. */
    sound: { url: string; volume: number };
}

/** Every point effect, by its name. */
export const pointEffects: Readonly<
    Record<PointEffectName, PointEffectDefinition>
> = {
    [PointEffectName.SandFan]: {
        name: PointEffectName.SandFan,
        seconds: 1.1,
        //  Inside the core's flash, so the ball bursts into the fan.
        ballHideSeconds: 0.05,
        sound: { url: pointSandFan, volume: 1 },
    },
    [PointEffectName.PearlBloom]: {
        name: PointEffectName.PearlBloom,
        seconds: bloomTiming.seconds,
        //  The pearl stands in the ball's place from the first frame, at
        //  least the ball's size, so the ball goes as it appears.
        ballHideSeconds: 0,
        sound: { url: pointPearlBloom, volume: 1 },
    },
};

/** The effect each shop product plays, by the product's key. The command
 *  uses the effect name. The product key stays fixed after publication. */
const effectByKey: Record<
    ProductKeyInSlot<typeof pointEffectSlot>,
    PointEffectName
> = {
    pearlBloom: PointEffectName.PearlBloom,
};
export const pointEffectProducts: ReadonlyMap<string, PointEffectName> =
    new Map(Object.entries(effectByKey));

/** The effect a point plays for the product key the room snapshotted on
 *  the point's event: that product's effect, or the sand fan for the stock
 *  effect's empty key, no key, or a key `products` does not hold, such as
 *  one a newer build sells. */
export function readPointEffectName(
    productKey: string | null | undefined,
    products: ReadonlyMap<string, PointEffectName> = pointEffectProducts,
) {
    return (
        (productKey ? products.get(productKey) : undefined) ??
        PointEffectName.SandFan
    );
}
