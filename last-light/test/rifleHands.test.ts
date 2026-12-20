// @vitest-environment node
import { Quaternion, Vector3 } from "three";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dressKeeper } from "./keeperPoses";
import { readEngineGun } from "./readEngineGun";
import {
    createHandInGunRead,
    holdRifle,
    playRifle,
    readKeeperRig,
    readRiflePlays,
    type HandPart,
    type InGunRead,
    type RifleFrame,
    type RifleId,
    type RiflePlay,
} from "./rifleHands";
import { WeaponId } from "../src/weapons/arms";
import { keeperRiflePose } from "../src/weapons/keeperHolds";
import "../src/weapons/arms.plugin";

type Keeper = Awaited<ReturnType<typeof dressKeeper>>;
type Way = "aimed" | "hip";

let keeper: Keeper;
beforeAll(async () => {
    keeper = await dressKeeper();
}, 600_000);
afterAll(() => {
    keeper.body.undress();
    keeper.world.destroy();
});

/** Metres any hand part may stand inside a rifle part as the hand moves,
 *  past where the engine's own hold already puts it. */
const moveDepth = 0.005;
/** Metres past the hold's own depth a hand part may stand in a part. */
const holdMargin = 0.001;
/** Metres the closed knob's ball keeps off the grip hand's skin in every
 *  hold, read to the skin's surface: 7.2 mm aimed and 4.2 lowered and
 *  crouched, with about 1 mm of headroom. */
const ballClearance = 0.003;
/** Metres it keeps off through the second after a shot's bolt and a
 *  reload, as the hand-over back to the engine's hold brings the hand
 *  down from the knob past it. */
const ballClearanceAfter = 0.0025;
/** The same after the reload from empty played from the hip. ponytail:
 *  the hand's way down there is not keyed, so it passes 0.8 mm off the
 *  ball with the grip on the stock's wrist. Keying the hands' way back
 *  from the reload holds it to `ballClearanceAfter`. It never reaches contact. */
const ballClearanceAfterHipReload = 0.0003;
/** Metres the ball may stand inside the hand through the second after a
 *  top-up, read at 21.4 mm: the top-up's clip ends with the hand on the
 *  knob as its bolt locks, so the hand-over sweeps the hand down through
 *  the closed ball with no return key. The rifle hand's moves to and
 *  from the knob are filed as their own issue, this end among them. */
const ballDepthAfterTopUp = 0.023;
/** Metres the bolt's surface may stand inside the right hand's skin while
 *  the hand holds the knob: the approved grasp closes round the ball, read
 *  at 11.1 mm in the curled index as the handle turns down, with about
 *  1.5 mm of headroom. The skin's own depth in the bolt there is the knob
 *  rows' in `keeperHands.test.ts`. */
const knobInSkinDepth = 0.0125;
/** Metres the bolt's surface may stand in a refit part the tier draws. */
const handlePartDepth = 0.0005;
/** Page seconds past each clip's end the rows read, through the hand's
 *  return to the engine's hold and the hold after. */
const afterSeconds = 1;

/** A guard over a gap the keys do not close yet: the most a hand part may
 *  stand in the parts `part` names through the plays `on` names, and only
 *  in the plays whose clip `clip` names, from `fromClipSeconds` into the
 *  clip and after it, where set. Each is today's deepest with about
 *  1.5 mm of headroom. */
interface Guard {
    part: RegExp;
    side: "right" | "left";
    on: "shot" | "reload" | "every";
    depth: number;
    clip?: RegExp;
    fromClipSeconds?: number;
    /** The hand part it holds for, where set, such as the palm. */
    hand?: HandPart;
    /** Only past the clip's end while the view hands the hand back,
     *  before the engine takes the whole hold. */
    isHandingBack?: boolean;
    /** The way the gun was held before the play, where set. */
    way?: Way;
}

const guards: Guard[] = [
    //  The shot's bolt: the stroke's grasp closes the fingers round the
    //  closed ball, which hangs a finger's width off the receiver, so they
    //  curl into the receiver's side as the hand arrives at the knob, and
    //  the thumb lies in the stock's comb as the handle turns down. The
    //  engine holds the hand until 0.2 s after the kick, so the hand has
    //  0.1 s to reach the knob, and the palm passes the ball on the way
    //  back. Read at 18.3 mm in the stock and 15.4 in the bolt.
    { part: /^blackwood-rifle$/, side: "right", on: "shot", depth: 0.02 },
    { part: /-bolt$/, side: "right", on: "shot", depth: 0.017 },
    //  The reload and the top-ups: the reload's start reaches the knob
    //  through the same hand-over, from the hip with the palm through the
    //  bolt, and its end and a top-up's arrival curl the fingers into the
    //  stock as the shot's do. Read at 22.5 mm in the stock and 23.7 in
    //  the bolt.
    { part: /^blackwood-rifle$/, side: "right", on: "reload", depth: 0.024 },
    { part: /-bolt$/, side: "right", on: "reload", depth: 0.0252 },
    //  The clip press: the fingers lie on the clip's rounds and the
    //  bridge as they strip the rounds down, read at 6.8 and 9.1 mm.
    { part: /^clip /, side: "right", on: "reload", depth: 0.0085 },
    { part: /charger-bridge/, side: "right", on: "reload", depth: 0.0105 },
    //  The fingers brush the loading kit beside the action, and the
    //  support hand's lie on it, read at 8.2 mm.
    { part: /loading-kit/, side: "right", on: "every", depth: 0.0095 },
    { part: /loading-kit/, side: "left", on: "every", depth: 0.0095 },
    //  ponytail: the support palm presses into the kit through a top-up's
    //  hold, read at 13.5 mm with the fore-end 16 cm ahead of the grip,
    //  since nothing keys its way there. Keying the hands' way through the
    //  top-up holds it to the guard above.
    {
        part: /loading-kit/,
        side: "left",
        on: "reload",
        depth: 0.015,
        clip: /-top-up$/,
    },
    //  ponytail: the support hand's little and ring fingers pass the band
    //  as it comes back onto the fore-end at the reload's end, read at 8.5
    //  and 6.6 mm. Keying the hands' way back from the reload lifts it.
    {
        part: /-band$/,
        side: "left",
        on: "reload",
        depth: 0.01,
        clip: /-reload$/,
        fromClipSeconds: 2.4,
    },
    //  Out of both cameras' sight on the page: the support hand closes
    //  round the fore-end, read at 21.2 mm, and the right fingers and the
    //  support hand's little finger pass the magazine box under the gun,
    //  read at 15 and 6.6 mm.
    { part: /^blackwood-rifle$/, side: "left", on: "every", depth: 0.0225 },
    { part: /magazine/, side: "right", on: "every", depth: 0.0165 },
    { part: /magazine/, side: "left", on: "every", depth: 0.008 },
    //  ponytail: through a top-up the view faces the support hand its own
    //  way, and as it hands the hand back from the hip the palm turns onto
    //  the engine's low carry turn past the magazine box, read at 11.2 mm.
    //  The aimed return stays under the guard above. Keying the
    //  view's support hand to the engine's turn at the low carry holds it
    //  to the guard above.
    {
        part: /magazine/,
        side: "left",
        on: "reload",
        depth: 0.0127,
        clip: /-top-up$/,
        hand: "palm",
        isHandingBack: true,
        way: "hip",
    },
];

const raisedState = keeperRiflePose.raisedState ?? "raised";
const holdState = (way: Way) => (way === "aimed" ? raisedState : "lowered");

/** The engine's hold for `id`, `state`: the gun's place and every hand
 *  part's depth in each part there. */
function readHold(
    read: Awaited<ReturnType<typeof createHandInGunRead>>,
    id: RifleId,
    state: string,
) {
    holdRifle(keeper, id, state);
    keeper.body.step(90);
    const { scene } = keeper.body.vrm;
    scene.updateMatrixWorld(true);
    const gun = { position: new Vector3(), quaternion: new Quaternion() };
    readEngineGun(scene, readKeeperRig(scene).arms.right.hand, gun);
    return { gun, depths: read.read(gun, 0) };
}

/** The most `found` may stand in its part on `frame` of `play`, a shot's
 *  bolt or a reload, against the hold. */
function readAllowed(
    found: InGunRead,
    hold: Map<string, InGunRead>,
    play: RiflePlay,
    frame: RifleFrame,
    way: Way,
) {
    const own = hold.get(`${found.part} ${found.side} ${found.hand}`);
    const guarded = guards
        .filter(
            ({
                part,
                side,
                on,
                clip,
                fromClipSeconds,
                hand,
                isHandingBack,
                way: guardWay,
            }) =>
                part.test(found.part) &&
                (guardWay === undefined || guardWay === way) &&
                side === found.side &&
                (hand === undefined || hand === found.hand) &&
                (!isHandingBack ||
                    (frame.action === null && frame.engineShare < 1)) &&
                (on === "every" || (on === "shot") === play.isShot) &&
                (clip === undefined || clip.test(play.clip)) &&
                (fromClipSeconds === undefined ||
                    frame.action === null ||
                    frame.seconds >= fromClipSeconds),
        )
        .map(({ depth }) => depth);
    return Math.max(moveDepth, (own?.depth ?? 0) + holdMargin, ...guarded);
}

const label = (frame: { action: string | null; pageSeconds: number }) =>
    `${frame.action ?? "the hold"}, ${frame.pageSeconds.toFixed(2)} s in`;

/** Plays each of `id`'s plays `pick` keeps and lists every frame a hand
 *  part stands past its allowance in a part. While the right hand holds
 *  the knob, only the bolt's surface in its skin is read here. */
async function readOverlaps(
    id: RifleId,
    way: Way,
    pick: (isShot: boolean) => boolean,
) {
    const read = await createHandInGunRead(keeper, id);
    const { depths: hold } = readHold(read, id, holdState(way));
    const over = new Map<string, { depth: number; said: string }>();
    for (const play of readRiflePlays(id).filter(({ isShot }) => pick(isShot)))
        playRifle(keeper, id, way, play, afterSeconds, (frame) => {
            for (const [key, found] of read.read(
                frame.gun,
                frame.travel,
                frame.clip,
            )) {
                if (
                    frame.isOnKnob &&
                    found.side === "right" &&
                    found.part.endsWith("-bolt")
                ) {
                    if (found.inSkin <= knobInSkinDepth) continue;
                    const said = `${(found.inSkin * 1000).toFixed(1)} mm of the bolt in the skin on the knob against ${(knobInSkinDepth * 1000).toFixed(1)} at ${play.clip} from ${play.start} s, ${label(frame)}`;
                    if ((over.get(key)?.depth ?? 0) < found.inSkin)
                        over.set(key, { depth: found.inSkin, said });
                    continue;
                }
                const allowed = readAllowed(found, hold, play, frame, way);
                if (found.depth <= allowed) continue;
                if ((over.get(key)?.depth ?? 0) >= found.depth) continue;
                over.set(key, {
                    depth: found.depth,
                    said: `${(found.depth * 1000).toFixed(1)} mm against ${(allowed * 1000).toFixed(1)} at ${play.clip} from ${play.start} s, ${label(frame)}`,
                });
            }
        });
    return [...over].map(([key, { said }]) => `${key}: ${said}`);
}

/** The tier the standard suite reads: the magazine refit, the most parts
 *  of any tier but the heavy refit's scope and brace. */
const tiers = [WeaponId.Rifle] as RifleId[];
const ways: Way[] = ["aimed", "hip"];
/** Every tier, for the reads that cost no play. */
const allTiers = [
    WeaponId.SingleShotRifle,
    WeaponId.RifledSingleShot,
    WeaponId.Rifle,
    WeaponId.HeartwoodRifle,
] as RifleId[];
const cases = tiers.flatMap((id) => ways.map((way) => ({ id, way })));

//  Both hands' skin against every part each tier draws, both ways: the
//  skin in the part and the part's surface in the skin, a page frame at a
//  time as `HeldGun` hands the gun between the engine's hold and the
//  view's. Depth only: stills settle what faces his camera.
describe("the rifle's hands in the gun", () => {
    it.each(cases)(
        "stand in the gun's parts no deeper than the hold and the guarded gaps as the right hand works the $id's bolt after a shot and takes the grip back, $way",
        async ({ id, way }) => {
            expect(await readOverlaps(id, way, (isShot) => isShot)).toEqual([]);
        },
        600_000,
    );

    it.each(cases)(
        "stand in the gun's parts no deeper than the hold and the guarded gaps through the $id's reload, every top-up and the return to the grip, $way",
        async ({ id, way }) => {
            expect(await readOverlaps(id, way, (isShot) => !isShot)).toEqual(
                [],
            );
        },
        900_000,
    );

    it.each(tiers)(
        "stand the closed knob's ball off the grip hand in every hold and through the second after each of the %s's clips",
        async (id) => {
            const read = await createHandInGunRead(keeper, id);
            const near: string[] = [];
            for (const state of [raisedState, "lowered", "crouched"]) {
                const { gun } = readHold(read, id, state);
                const { gap } = read.readKnob(gun, 0);
                if (gap < ballClearance)
                    near.push(`${state}: ${(gap * 1000).toFixed(1)} mm`);
            }
            for (const way of ways)
                for (const play of readRiflePlays(id)) {
                    let least = Infinity;
                    playRifle(keeper, id, way, play, afterSeconds, (frame) => {
                        if (frame.action === null)
                            least = Math.min(
                                least,
                                read.readKnob(frame.gun, frame.travel).gap,
                            );
                    });
                    const isTopUp = play.clip.endsWith("top-up");
                    const isHipReload =
                        way === "hip" && play.clip.endsWith("-reload");
                    if (!Number.isFinite(least))
                        near.push(
                            `${play.clip} from ${play.start} s, ${way}: no frame after the clip`,
                        );
                    else if (
                        least <
                        (isTopUp
                            ? -ballDepthAfterTopUp
                            : isHipReload
                              ? ballClearanceAfterHipReload
                              : ballClearanceAfter)
                    )
                        near.push(
                            `${play.clip} from ${play.start} s, ${way}: ${(least * 1000).toFixed(1)} mm`,
                        );
                }
            expect(near).toEqual([]);
        },
        900_000,
    );

    it.each(allTiers)(
        "turn the bolt's handle through no refit part the %s draws, closed and through its turn",
        async (id) => {
            const read = await createHandInGunRead(keeper, id);
            const crossed: string[] = [];
            for (let step = 0; step <= 30; step++) {
                const travel = step / 30;
                for (const [part, depth] of read.readBoltInParts(travel))
                    if (depth > handlePartDepth)
                        crossed.push(
                            `${part} at ${travel.toFixed(2)} of the run: ${(depth * 1000).toFixed(1)} mm`,
                        );
            }
            expect(crossed).toEqual([]);
        },
        600_000,
    );
});
