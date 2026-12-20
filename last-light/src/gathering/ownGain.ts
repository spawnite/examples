import {
    TransformTrait,
    type Entity,
    type FloatingTextHandle,
    type World,
} from "@spawnite/engine";
import { countItemSpace } from "@spawnite/engine/inventory";
import { readHarvest } from "./chunks";
import { isStrikeOpen, readStrokeTier } from "./gather";
import { GatherNodeTrait } from "./nodes";
import { nodeGathers, readHitDamage, readStrokePay } from "./resources";
import { readRuleScatter } from "./scatter";
import { readStrokeRoll } from "./yieldDraws";

//  The gain the player's own page shows at his drawn strike, ahead of the
//  room's take, as Fortnite's harvest count rises on the hit: read as the
//  room will judge it, then confirmed by the room's take, which may set
//  its count, or withdrawn where no take comes for it. The bag, the take
//  feed and any sound of a gain stay the room's alone.

/** What a stroke will put in the bag, as the room will read it. */
export interface StrokeGain {
    item: string;
    count: number;
}

/** The gain `character`'s stroke at `node` puts in his bag as the room
 *  lands it now: its share of the node's yield at the tier in hand, up to
 *  the bag's room. Undefined where the room's strike gate, as the page
 *  holds it, refuses the stroke, where the page cannot read the yield as
 *  the room does, or where it puts nothing in the bag, so no line shows. */
export function predictStrokeGain(
    world: World,
    character: Entity,
    node: Entity,
): StrokeGain | undefined {
    if (!isStrikeOpen(world, character, node)) return undefined;
    const record = node.get(GatherNodeTrait);
    const at = node.get(TransformTrait)?.position;
    if (!record || !at) return undefined;
    //  A whole site's yield is the scatter's, which the room and the page
    //  each read, and a struck one's is what its first stroke kept.
    if (!readRuleScatter(world)) return undefined;
    const gather = nodeGathers[record.kind];
    const tier = readStrokeTier(character, gather);
    const after = Math.max(
        record.health - readHitDamage(gather, tier.gatherRate),
        0,
    );
    const total =
        record.keptYield > 0
            ? record.keptYield
            : readHarvest(world, record, at).total;
    const paid = record.keptYield > 0 ? record.paidYield : 0;
    const pay = readStrokePay(
        gather,
        total,
        tier,
        paid,
        after,
        readStrokeRoll(record.siteId, after),
    );
    const count = Math.min(pay, countItemSpace(character, gather.item));
    return count > 0 ? { item: gather.item, count } : undefined;
}

/** A gain line the page shows ahead of the room: what it may do once the
 *  room's take is heard or never comes, and whether the pool still holds
 *  it, which alone says how long the page keeps it in mind. */
export interface ShownLine {
    /** Shows the room's count in place: false where the line no longer
     *  takes a change, fading or gone. */
    setCount: (count: number) => boolean;
    /** Fades it out, over `withdrawSeconds`. */
    withdraw: () => void;
    /** Takes it away at once. */
    remove: () => void;
    /** Whether the pool still draws it, through a fade too. */
    isShowing: () => boolean;
}

/** Seconds a withdrawn line fades over. */
export const withdrawSeconds = 0.1;

/** The line a floating text pool drew for a gain, its count written by
 *  `writeCount`. */
export function readShownLine(
    handle: FloatingTextHandle,
    writeCount: (count: number) => string,
): ShownLine {
    return {
        setCount: (count) => handle.update({ text: writeCount(count) }),
        withdraw: () => handle.dismiss({ fadeSeconds: withdrawSeconds }),
        remove: () => handle.dismiss({ fadeSeconds: 0 }),
        isShowing: () => handle.isShowing(),
    };
}

/** A gain this page showed at the player's own strike, waiting for the
 *  room's take. */
interface ShownGain {
    node: Entity;
    /** The swing's starting game seconds, which the room's take of it
     *  names. One swing at a time is the player's own, so it alone names
     *  the stroke. */
    swingStartAtSeconds: number;
    count: number;
    /** Whether the room's word on the swing, as the page holds it, still
     *  has its strike to land: false once the room landed or refused it,
     *  whose take, if any, comes in the same send. */
    isStrikePending: () => boolean;
    line: ShownLine;
}

/** Frames a line waits for its take past the room's word that its strike
 *  is past: one, so a take that came in the same send is heard whatever
 *  order a frame reads the two in. */
const takeGraceFrames = 1;

/** A shown gain in mind: the frames since the room's word on its strike
 *  came, and whether its line was withdrawn. */
interface BookedGain extends ShownGain {
    passedFrames: number;
    isWithdrawn: boolean;
}

/** Each world's shown gains, oldest first, each kept while the pool still
 *  draws its line and its take has not come. No clock of the page's own
 *  says when a line ends: the pool's frames do. */
const shownGains = new WeakMap<World, BookedGain[]>();

function readShownGains(world: World): BookedGain[] {
    let shown = shownGains.get(world);
    if (!shown) {
        shown = [];
        shownGains.set(world, shown);
    }
    return shown;
}

/** Notes a gain shown at the player's strike on `node`, which waits for
 *  the room's take of its swing. A line no pool drew is not kept, so its
 *  take draws its own. */
export function noteShownGain(world: World, gain: ShownGain) {
    if (!gain.line.isShowing()) return;
    readShownGains(world).push({
        ...gain,
        passedFrames: 0,
        isWithdrawn: false,
    });
}

/** The room's take of a stroke: its swing, what it paid and its node,
 *  which a page that let the node go no longer holds. */
export interface StrokeTake {
    node: Entity | null | undefined;
    swingStartAtSeconds: number;
    count: number;
}

/** What the room's take of a booked stroke does to its line, from what
 *  the line is now: the one decision `confirmShownGain` makes.
 *  - `"confirm"`: it shows and was never withdrawn, so it stands for the
 *    take, with the room's count in place where the counts differ.
 *  - `"replace"`: it still shows but was withdrawn, so it goes at once
 *    and the take draws its own.
 *  - `"draw"`: the pool no longer draws it, so the take draws its own. */
export function readTakeAnswer({
    isShowing,
    isWithdrawn,
}: {
    isShowing: boolean;
    isWithdrawn: boolean;
}): "confirm" | "replace" | "draw" {
    if (!isShowing) return "draw";
    return isWithdrawn ? "replace" : "confirm";
}

/** Takes the room's own take of a stroke: true where the line shown at
 *  its strike stands for it, which then reads the take's count in place,
 *  so the page shows no second line. Otherwise the line is gone or taken
 *  away at once, and false lets the take draw its own, so one line shows
 *  at a time. */
export function confirmShownGain(world: World, take: StrokeTake) {
    const shown = shownGains.get(world);
    const index =
        shown?.findIndex(
            (gain) =>
                gain.swingStartAtSeconds === take.swingStartAtSeconds &&
                (take.node == null || gain.node === take.node),
        ) ?? -1;
    const gain = index >= 0 ? shown?.splice(index, 1)[0] : undefined;
    if (!gain) return false;
    const answer = readTakeAnswer({
        isShowing: gain.line.isShowing(),
        isWithdrawn: gain.isWithdrawn,
    });
    if (answer === "draw") return false;
    if (
        answer === "confirm" &&
        (gain.count === take.count || gain.line.setCount(take.count))
    )
        return true;
    gain.line.remove();
    return false;
}

/** Each frame: forgets every gain whose line the pool no longer draws,
 *  and withdraws each line the room's word has had its strike past for
 *  `takeGraceFrames` with no take of it, as for a swing the room refused
 *  at its strike. */
export function withdrawLapsedGains(world: World) {
    const shown = shownGains.get(world);
    if (!shown?.length) return;
    let kept = 0;
    for (const gain of shown) {
        if (!gain.line.isShowing()) continue;
        if (!gain.isWithdrawn) {
            if (gain.isStrikePending()) gain.passedFrames = 0;
            else if (gain.passedFrames++ >= takeGraceFrames) {
                gain.line.withdraw();
                gain.isWithdrawn = true;
            }
        }
        shown[kept++] = gain;
    }
    shown.length = kept;
}
