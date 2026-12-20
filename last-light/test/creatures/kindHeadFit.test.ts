// @vitest-environment node
import { beforeAll, expect, it } from "vitest";
import { ashenHeavyFile, HeavyClip } from "../../src/creatures/kinds";
import { ShadeKind } from "../../src/night/shades";
import {
    KindPose,
    readKindBlowPose,
    readKindBlowSeconds,
    readKindHeadZone,
    type RiggedKind,
} from "../../src/weapons/cores";
import {
    HeadView,
    listMomentRows,
    listRows,
    type LoadedHead,
    loadHead,
    measureFit,
    measureSilhouette,
    momentCover,
    poseCover,
} from "./headCoverage";

//  The heavy's head zones in each pose and each moment of its blow against
//  the head it draws through the clips the herd plays there. The common's
//  and the thrower's heads ride their head bones instead
//  (`test/creatures/ashenHitRead.test.tsx`, `throwerHitRead.test.tsx`).

const heads = new Map<RiggedKind, LoadedHead>();

beforeAll(async () => {
    heads.set(ShadeKind.Breaker, await loadHead(ashenHeavyFile));
}, 120_000);

function readHead(kind: RiggedKind) {
    const head = heads.get(kind);
    if (!head) throw new Error(`The ${kind}'s model did not load.`);
    return head;
}

/** Whether `kind`'s zone holds `cover` of its drawn head over `rows`, and
 *  stands off it at most `reach` centimetres from the front and the side. */
function expectFit(
    kind: RiggedKind,
    zone: ReturnType<typeof readKindHeadZone>,
    rows: number[],
    reach: number,
    name: string,
    cover = poseCover,
) {
    const head = readHead(kind);
    expect(measureFit(head, zone, rows).covered, name).toBeGreaterThan(cover);
    for (const view of [HeadView.Front, HeadView.Side])
        expect(
            measureSilhouette(head, zone, rows, view).reach * 100,
            `${name} ${view}`,
        ).toBeLessThan(reach);
}

/** Each pose, the clips the herd plays in it, and the most centimetres
 *  its zone stands off the drawn head, as fitted: past 5 cm where the
 *  head travels through the pose. */
const poses: readonly (readonly [RiggedKind, KindPose, string[], number])[] = [
    [ShadeKind.Breaker, KindPose.Standing, [HeavyClip.Idle], 7.5],
    [ShadeKind.Breaker, KindPose.Walking, [HeavyClip.Walk], 12.5],
    [ShadeKind.Breaker, KindPose.Running, [HeavyClip.Gallop], 37],
    //  A flinch throws the head 0.3 m to either side.
    [
        ShadeKind.Breaker,
        KindPose.Upright,
        [HeavyClip.HitLeft, HeavyClip.HitRight],
        88,
    ],
];

it.each(poses)(
    "holds 0.94 of the %s's drawn head in its %s zone through %s, standing off it at most %s cm",
    (kind, pose, clips, reach) => {
        const head = readHead(kind);
        const rows = clips.flatMap((clip) => listRows(head, clip));
        expectFit(kind, readKindHeadZone(kind, pose), rows, reach, pose);
    },
    30_000,
);

/** Square metres of `zone`'s outline off the drawn head over `rows`, from
 *  `view`, the mean over the rows: where a shot scores the head's damage
 *  through empty space, which the farthest stand-off alone does not show. */
function measureOffArea(
    head: LoadedHead,
    zone: ReturnType<typeof readKindHeadZone>,
    rows: number[],
    view: HeadView,
) {
    const { offShare } = measureSilhouette(head, zone, rows, view);
    const to = zone.to ?? zone.at;
    const length =
        view === HeadView.Front
            ? Math.hypot(to.x - zone.at.x, to.y - zone.at.y)
            : Math.hypot(to.z - zone.at.z, to.y - zone.at.y);
    return (
        offShare *
        (2 * zone.radius * length + Math.PI * zone.radius * zone.radius)
    );
}

//  A flinch's one zone spans both sides the head is thrown to, so it stands
//  off the head on the side away from the flinch: its outline off the head
//  stays near the base's, 0.45 m² from the front and 0.16 m² from the side.
it("keeps the heavy's flinch zone's outline off its head near the base's", () => {
    const head = readHead(ShadeKind.Breaker);
    const rows = [HeavyClip.HitLeft, HeavyClip.HitRight].flatMap((clip) =>
        listRows(head, clip),
    );
    const zone = readKindHeadZone(ShadeKind.Breaker, KindPose.Upright);
    expect(measureOffArea(head, zone, rows, HeadView.Front)).toBeLessThan(0.6);
    expect(measureOffArea(head, zone, rows, HeadView.Side)).toBeLessThan(0.3);
}, 60_000);

/** The most centimetres each moment of each blow stands off the drawn
 *  head: the head sweeps through most of them. */
const blowReach: Readonly<Record<RiggedKind, readonly number[]>> = {
    //  Its ninth to thirteenth moments last one room step each, whose
    //  travel is their floor: the head crosses about 1 m between the
    //  blow's 16th and 17th frames. Its face stands forward of its head
    //  bone, so the sweep carries it farther than the common's would.
    [ShadeKind.Breaker]: [
        15.5, 17, 15, 15, 15, 15, 15, 15, 93, 42, 33, 45.5, 28.5, 15, 15,
    ],
    [ShadeKind.Guardian]: [],
    [ShadeKind.Warden]: [],
};

it.each([[ShadeKind.Breaker, HeavyClip.Blow]] as const)(
    "holds 0.92 of the %s's drawn head in each moment of its %s",
    (kind, clip) => {
        const head = readHead(kind);
        const seconds = readKindBlowSeconds(kind);
        const moments = new Set<number>();
        for (let at = 0; at < seconds; at += 0.001) {
            const moment = readKindBlowPose(kind, at);
            if (moment !== null) moments.add(moment);
        }
        expect(moments.size).toBe(blowReach[kind].length);
        for (const moment of moments)
            expectFit(
                kind,
                readKindHeadZone(kind, moment),
                listMomentRows(
                    head,
                    clip,
                    (at) => readKindBlowPose(kind, at),
                    moment,
                ),
                blowReach[kind][moment],
                `moment ${moment}`,
                momentCover,
            );
    },
    60_000,
);

it.each([[ShadeKind.Breaker, HeavyClip.Notice, 15]] as const)(
    "holds 0.94 of the %s's drawn head in its noticing zone through the room's 0.4 s hold of its %s, standing off it at most %s cm",
    (kind, clip, reach) => {
        const head = readHead(kind);
        //  The hold's frames and the one at its end the shader blends to.
        const rows = listRows(head, clip, (at) => at <= 0.4 + 1e-6);
        expectFit(
            kind,
            readKindHeadZone(kind, KindPose.Noticing),
            rows,
            reach,
            KindPose.Noticing,
        );
    },
    30_000,
);
