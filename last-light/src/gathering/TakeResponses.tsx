import {
    useCharacter,
    useEvent,
    useFloatingText,
    useParticles,
    useWorld,
    type FloatingTextHandle,
    type FloatingTextWriter,
} from "@spawnite/engine";
import { readItem } from "@spawnite/engine/inventory";
import { useRef } from "react";
import { CoalSound, playCoalSound } from "../deep/coalSounds";
import { coalPop } from "../effects/coalPop";
import { readItemIcon } from "../items/icons";
import { ItemsTakenEvent, TakeSource } from "./gather";
import { confirmShownGain } from "./ownGain";
import { Material, materialNames } from "./resources";

//  What a page shows and plays as the room puts a take in a bag, from the
//  room's accepted take alone, so a partial take shows what went in and a
//  refused one shows nothing. An ember coal pops with sparks and a scoop's
//  sound on every page that holds it. A stroke's share throws nothing
//  more, since its hit's chips stand for it.
//  The taker's own page shows the amount rising from where it was taken,
//  as Valheim's and Rust's pickups name what went in, a stroke's in green
//  with the material's picture, the gain line. The player's own stroke
//  shows its line at his drawn strike, from the bite, and the room's take
//  confirms it in place (`ownGain.ts`), and a take with no line shown for it
//  draws its own. A stroke lands every 1.2 s and a line rises 0.84 m in
//  that time. A take heard sooner, as after a stalled downlink, starts its
//  line clear of every line still rising. The bag's own line moves to the
//  inventory kit's pickup feedback once it lands.

/** Metres above where it was taken the amount starts. */
const amountRise = 0.5;
/** Seconds the amount shows, and metres a second it rises: estimates,
 *  long enough to read at a glance from the game's camera at 8 m. */
const amountSeconds = 1.4;
const amountSpeed = 0.7;
/** Metres above a swing node's foot a stroke's gain line starts: over
 *  the chop's bite, about a metre up, so it rises clear of the blade. */
const strokeRise = 1.4;
/** The gain line's green, a stroke's pay: provisional, for the play
 *  check. */
const gainColor = "#8fd16a";
/** Metres a line keeps from the one still rising before it: a line's
 *  height at the game's camera at 8 m. */
const lineGap = 0.3;
/** Straight up, the way a coal's pop throws its sparks. */
const up = { x: 0, y: 1, z: 0 };

/** The colour `item` shows in: a material's own, and white for any other. */
function readItemColor(item: string) {
    return item in materialNames
        ? materialNames[item as Material].color
        : "#ffffff";
}

/** The text a take of `count` of `item` shows, such as "+3 Ember", by
 *  the item's own name, as the bag and a tree's prompt name it. */
export function writeTakenText(item: string, count: number) {
    return `+${count} ${readItem(item).displayName ?? item}`;
}

/** The gain line's look, the HUD's number role with a pop as the blade
 *  bites: `.ll-gain` in `styles.css`. */
const gainClass = "ll-gain";

/** Shows a stroke's gain line of `count` of `item` from `at`: the
 *  amount in green after the material's picture, rising and fading. */
export function showStrokeGain(
    floating: FloatingTextWriter,
    {
        at,
        item,
        count,
    }: {
        at: { x: number; y: number; z: number };
        item: string;
        count: number;
    },
): FloatingTextHandle {
    const icon = readItemIcon(item, "");
    return floating.show({
        at,
        text: writeTakenText(item, count),
        color: gainColor,
        seconds: amountSeconds,
        rise: amountSpeed,
        className: gainClass,
        ...(icon !== "" && { iconUrl: icon }),
    });
}

/** Answers every take this page hears. Mount it once in a scene's views,
 *  with a `<FloatingText />` in the scene for the amount. */
export function TakeResponses() {
    const world = useWorld();
    const particles = useParticles();
    const floating = useFloatingText();
    const own = useCharacter();
    //  The own lines still showing: when each started, and the height it
    //  started at in the world.
    const lines = useRef<{ at: number; height: number }[]>([]);
    useEvent(ItemsTakenEvent, ({ entity, record }) => {
        const { item, count, by, source, swingStartAtSeconds, x, y, z } =
            record;
        const at = { x, y, z };
        const isStroke = source === TakeSource.Stroke;
        if (source === TakeSource.Coal) {
            particles.spawn(coalPop, { at, direction: up });
            playCoalSound(CoalSound.Take, at);
        }
        if (!own || by !== own) return;
        //  The line shown at his drawn strike stands for it, now with
        //  the room's count.
        if (
            isStroke &&
            confirmShownGain(world, {
                node: entity,
                swingStartAtSeconds,
                count,
            })
        )
            return;
        const now = performance.now() / 1000;
        const base = isStroke ? strokeRise : amountRise;
        const showing = lines.current.filter(
            (line) => now - line.at < amountSeconds,
        );
        //  The lowest height at the base or over it that keeps clear of
        //  every line still rising.
        let height = y + base;
        for (const other of showing
            .map((line) => line.height + (now - line.at) * amountSpeed)
            .sort((a, b) => a - b))
            if (Math.abs(other - height) < lineGap) height = other + lineGap;
        showing.push({ at: now, height });
        lines.current = showing;
        if (isStroke) {
            showStrokeGain(floating, {
                at: { x, y: height, z },
                item,
                count,
            });
            return;
        }
        floating.show({
            at: { x, y: height, z },
            text: writeTakenText(item, count),
            color: readItemColor(item),
            seconds: amountSeconds,
            rise: amountSpeed,
            //  A size up from the pool's, read at 8 m at night. A refund
            //  stands where the piece stood, often over sunlit grass, so
            //  it takes a dark edge: `.ll-refund` in `styles.css`.
            className:
                source === TakeSource.Refund
                    ? "text-base ll-refund"
                    : "text-base",
        });
    });
    return null;
}
