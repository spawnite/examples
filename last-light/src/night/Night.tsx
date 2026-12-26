import {
    HomeFadePieces,
    HomeFadeViews,
    WarmFadeTwins,
} from "../home/HomeFadeViews";
import { OwedPayNotice } from "../board/OwedPay";
import {
    createQuery,
    Entity,
    readEach,
    readLocalCharacter,
    TransformTrait,
    useLoading,
    useInspect,
    useLoadingHold,
    useModel,
    useQuery,
    useWorld,
    Views,
    type World,
} from "@spawnite/engine";
import { useFrame } from "@react-three/fiber";
import {
    lazy,
    Suspense,
    use,
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
} from "react";
import { ShadeKind, ShadeTrait } from "./shades";
import { creatureFiles, type BakedKind } from "../creatures/kinds";
import { readBakedKind } from "../creatures/ashenDraw";
import { DeepDarkTrait, pine } from "./dark";
import {
    describeColdHerd,
    markHerdStage,
    readHerdWarm,
} from "../creatures/herdWarm";
import { NightCarryTrait, type CarriedLightOptions } from "./light";
import { NightRefusalLine } from "./NightRefusalLine";
import { HelperReadout } from "./HelperReadout";
import { nightPrefab, readBellClock } from "./night.plugin";
import { loadWardenParts } from "../weapons/wardenZones";
import { listGuardSlots } from "../landmarks/guards";
import { readGuardianKind } from "../landmarks/guardian";
import {
    isGuardedSite,
    isGuardianSite,
    readLandmarkSites,
    type LandmarkSite,
} from "../landmarks/sites";
import { interestRadius } from "../room";
import { DayTrack } from "../hud/DayTrack";
import { NightCard } from "../hud/NightCard";
import { ChatField } from "../hud/ChatField";
import { EmberDrops } from "./EmberDrops";
import { RunnerBursts } from "../creatures/RunnerBursts";
import { WardNightSounds } from "../sound/WardNightSounds";
import { ArrivalSounds } from "../sound/arrivalSounds";
import { BellOfferSound } from "../sound/BellOfferSound";
import { NightSky, SiegeViews } from "./NightViews";
import { FirstDuskViews } from "./FirstDuskViews";

//  The night in a scene: its entity, which the room's systems run the
//  night for and which holds the day still held round the Pine as a
//  gameplay light, and what each page draws of it. The scene hands its
//  Landscape `lightMask={createNightMask()}`, which the engine draws from
//  the night's gameplay lights.

export interface NightProps {
    /** The light every character carries, a gameplay light every player
     *  sees and the night's rules read. Left out, none. */
    carried?: CarriedLightOptions;
    /** The scene draws the Deep and the dark rim, which every page in the
     *  room reads. */
    deep?: boolean;
}

/** The night: the cycle, the pour and the shades at every lantern's edge,
 *  and what a page draws of them. */
export function Night({ carried, deep = false }: NightProps) {
    //  Before the scene's first step, since a siege or the Heart can stand a
    //  warden.
    use(loadWardenParts());
    return (
        <>
            {/*  At the Pine, where the day's circle stands. */}
            <Entity
                prefab={nightPrefab}
                position={[pine.x, 0, pine.z]}
                traits={[
                    ...(carried ? [NightCarryTrait(carried)] : []),
                    ...(deep ? [DeepDarkTrait] : []),
                ]}
            />
            <Views>
                <NightSky />
                <ShadeHerds />
                <RunnerBursts />
                <SiegeViews />
                <EmberDrops />
                <WardNightSounds />
                <ArrivalSounds />
                <BellOfferSound />
                <FirstDuskViews />
                <HomeFadePieces />
                <HomeFadeViews />
                <WarmFadeTwins />
                <DayTrack />
                <NightCard />
                <OwedPayNotice />
                <ChatField />
                <NightRefusalLine />
                <HelperReadout />
            </Views>
        </>
    );
}

/** The herds' renderer code, loaded together on first use. */
const ShadeHerd = lazy(async () => ({
    default: (await import("../creatures/herds")).ShadeHerd,
}));

/** The kinds a herd draws, each from its baked file. */
const bakedKinds = Object.keys(creatureFiles) as BakedKind[];

/** The herds that warm under the loading screen. The common appears near
 *  spawn and in the first siege. The watcher is used by debug scenes. */
export const coverKinds: readonly BakedKind[] = [
    ShadeKind.Shade,
    ShadeKind.Watcher,
];

/** Seconds of wall clock the loading screen waits on the first kinds'
 *  first drawn frames, from when every first herd has mounted, for a herd
 *  that mounted and never draws one. Counted from the mount, so a slow
 *  download never spends it. A kind still cold then warms after the lift,
 *  at the cost of one 50 to 160 ms frame. */
export const coverWarmLimitSeconds = 10;

/** Seconds from the hold's start the screen waits for every first herd to
 *  mount, for a herd that never does. A model still in flight holds the
 *  screen by its own load besides.
 *  ponytail: counted from the hold's start, not the models' arrival, which
 *  this view cannot read, so a download past it lets the warm-up's hold go
 *  early. An engine limit or a read of the file's arrival would remove that dependency. */
export const coverMountLimitSeconds = 60;

/** Which bound let the first kinds' hold go. */
export enum CoverWarmBound {
    /** Mounted, but not warmed within `coverWarmLimitSeconds`. */
    WarmUp = "warm-up",
    /** Not every herd mounted within `coverMountLimitSeconds`. */
    Mount = "mount",
}

/** A trip of a bound: which, and the first kinds still cold. */
export interface CoverWarmCut {
    bound: CoverWarmBound;
    kinds: readonly BakedKind[];
}

/** Each trip of a bound on this page. */
const coverWarmCuts: CoverWarmCut[] = [];

/** Each time a bound let the first kinds' hold go, for a play test to
 *  read. */
export const readCoverWarmCuts = (): readonly CoverWarmCut[] => coverWarmCuts;

/** Every other kind, in the order they warm in play. */
const laterKinds = bakedKinds.filter((kind) => !coverKinds.includes(kind));

/** Seconds the bell's window stands open before the later kinds warm: the
 *  dusk's gathering, when no siege has started and the frame is quiet. */
export const laterWarmBellSeconds = 30;

/** Seconds between looks once a fight has put a later kind's warm-up off. */
const fightRetrySeconds = 2;

/** Every kind's herd: from its kind's first creature, the first minutes'
 *  kinds from the load, warmed under the loading screen, which waits on
 *  them, and the others one kind at a time as the player nears a site that
 *  fields one, or once the bell's window has stood open
 *  `laterWarmBellSeconds`, so the first creature of a kind
 *  draws in a herd that stands, its bake and programs built in quiet
 *  frames. Each later kind costs 50 to 160 ms frames as it warms, so none
 *  warms in the first minutes after the lift, and warming them all under
 *  the screen lifted it 2.6 to 2.9 s later. A kind whose creature
 *  comes first mounts at once, and a herd draws nothing until its kind's
 *  first creature.
 *  ponytail: the engine builds a `WarmCopies` mounted after the screen in
 *  one frame and tells no game when a part is built, so a herd warms
 *  through its own first draws over a fixed `herdWarmSeconds`. Pacing the
 *  warm copies, and a word when a part is built, would lift it. */
export function ShadeHerds() {
    const world = useWorld();
    const isReady = useLoading((state) => state.ready);
    const kinds = useQuery(ShadeTrait).map(readBakedKind);
    //  The first minutes' kinds warmed, the kinds any creature has needed,
    //  the later kinds whose warm-ups have started, the kinds whose code and
    //  file have loaded, the kind loading, the kind whose warm-up runs, and
    //  the times a warm-up waited out a fight.
    const [coverWarmed, setCoverWarmed] = useState<readonly BakedKind[]>([]);
    const [needed, setNeeded] = useState<readonly BakedKind[]>([]);
    const [started, setStarted] = useState<readonly BakedKind[]>([]);
    const [loaded, setLoaded] = useState<readonly BakedKind[]>([]);
    const [loading, setLoading] = useState<BakedKind | null>(null);
    const [warming, setWarming] = useState<BakedKind | null>(null);
    const [waits, setWaits] = useState(0);
    const [coverMounted, setCoverMounted] = useState<readonly BakedKind[]>([]);
    const cold = coverKinds.filter((kind) => !coverWarmed.includes(kind));
    const isCoverCut = useCoverWarmCut(
        cold,
        coverKinds.every((kind) => coverMounted.includes(kind)),
    );
    useLoadingHold(
        "the first creatures' warm-up",
        cold.length > 0 && !isCoverCut,
    );
    useInspect("the first creatures' warm-up", () => ({
        cold,
        why: cold.map(describeColdHerd),
        herds: coverKinds.map((kind) => ({ kind, ...readHerdWarm(kind) })),
        cuts: coverWarmCuts,
    }));
    const isBellDue = useBellOpenFor(laterWarmBellSeconds);
    const approached = useKindsApproached();
    const fresh = bakedKinds.filter(
        (kind) => kinds.includes(kind) && !needed.includes(kind),
    );
    if (fresh.length > 0) setNeeded([...needed, ...fresh]);
    //  The next later kind due, one whose site the player nears or any once
    //  the bell's window has stood open, once the last has drawn its
    //  warm-up whole, in an idle moment and never in a fight: its code and
    //  file load first,
    //  then it mounts and bakes, the fight read again after the load. No
    //  two kinds bake or build in one frame, and none in a frame the player
    //  fights in. A kind a creature already mounted is passed over.
    const next = laterKinds.find(
        (kind) =>
            !started.includes(kind) && (isBellDue || approached.includes(kind)),
    );
    const isNextStanding = next !== undefined && needed.includes(next);
    const isNextLoaded = next !== undefined && loaded.includes(next);
    useEffect(() => {
        if (!isReady || loading || warming || next === undefined) return;
        if (isNextStanding) {
            setStarted((kinds) => [...kinds, next]);
            return;
        }
        return whenIdle(
            () => {
                if (isInFight(world)) setWaits((count) => count + 1);
                else if (!isNextLoaded) setLoading(next);
                else {
                    setWarming(next);
                    setStarted((kinds) => [...kinds, next]);
                }
            },
            waits > 0 ? fightRetrySeconds * 1000 : 0,
        );
    }, [
        isReady,
        loading,
        warming,
        next,
        isNextStanding,
        isNextLoaded,
        waits,
        world,
    ]);
    return (
        <>
            {loading && (
                <Suspense fallback={null}>
                    <HerdFile
                        kind={loading}
                        onLoaded={() => {
                            setLoaded((kinds) =>
                                kinds.includes(loading)
                                    ? kinds
                                    : [...kinds, loading],
                            );
                            setLoading(null);
                        }}
                    />
                </Suspense>
            )}
            {bakedKinds.map(
                (kind) =>
                    (coverKinds.includes(kind) ||
                        started.includes(kind) ||
                        needed.includes(kind)) && (
                        <Suspense
                            key={kind}
                            fallback={<HerdLoading kind={kind} />}
                        >
                            <ShadeHerd
                                kind={kind}
                                onMounted={() =>
                                    setCoverMounted((mounted) =>
                                        coverKinds.includes(kind) &&
                                        !mounted.includes(kind)
                                            ? [...mounted, kind]
                                            : mounted,
                                    )
                                }
                                onFirstDrawn={() =>
                                    setCoverWarmed((warmed) =>
                                        coverKinds.includes(kind) &&
                                        !warmed.includes(kind)
                                            ? [...warmed, kind]
                                            : warmed,
                                    )
                                }
                                onWarmed={() => {
                                    setCoverWarmed((warmed) =>
                                        coverKinds.includes(kind) &&
                                        !warmed.includes(kind)
                                            ? [...warmed, kind]
                                            : warmed,
                                    );
                                    setWarming((current) =>
                                        current === kind ? null : current,
                                    );
                                }}
                            />
                        </Suspense>
                    ),
            )}
        </>
    );
}

/** Notes a herd waiting on its model, as its Suspense shows nothing. */
function HerdLoading({ kind }: { kind: BakedKind }) {
    useEffect(() => markHerdStage(kind, "loading"), [kind]);
    return null;
}

/** Whether a bound has let the first kinds' hold go, latched once one
 *  has: `coverMountLimitSeconds` from the hold's start while a herd has
 *  not mounted, then, in its place, `coverWarmLimitSeconds` from when
 *  every one has. On
 *  timers, not frames, so a page that draws no frame still lets go; a trip
 *  counts the bound and the cold kinds, and a development page warns of
 *  them once. */
function useCoverWarmCut(cold: readonly BakedKind[], isAllMounted: boolean) {
    const [isCut, setCut] = useState(false);
    const latest = useRef(cold);
    useLayoutEffect(() => {
        latest.current = cold;
    });
    const isWaiting = cold.length > 0 && !isCut;
    const cut = useCallback((bound: CoverWarmBound, seconds: number) => {
        const kinds = latest.current;
        coverWarmCuts.push({ bound, kinds });
        if (import.meta.env.DEV)
            console.warn(
                `The first creatures' ${bound} bound of ${seconds} s let go of the loading screen: ${kinds.map(describeColdHerd).join("; ")}. They warm once they draw.`,
            );
        setCut(true);
    }, []);
    useEffect(() => {
        if (!isWaiting || isAllMounted) return;
        const timer = setTimeout(
            () => cut(CoverWarmBound.Mount, coverMountLimitSeconds),
            coverMountLimitSeconds * 1000,
        );
        return () => clearTimeout(timer);
    }, [isWaiting, isAllMounted, cut]);
    useEffect(() => {
        if (!isWaiting || !isAllMounted) return;
        const timer = setTimeout(
            () => cut(CoverWarmBound.WarmUp, coverWarmLimitSeconds),
            coverWarmLimitSeconds * 1000,
        );
        return () => clearTimeout(timer);
    }, [isWaiting, isAllMounted, cut]);
    return isCut;
}

/** Whether the bell's window has stood open `seconds` on the night's own
 *  clock since this page first saw it open, latched once it has: the
 *  seconds the window has left, read each frame, so slow frames, a frame
 *  that spans its opening and a window that closes and opens again
 *  between two frames each count only the window's own time. */
function useBellOpenFor(seconds: number) {
    const world = useWorld();
    const [isDue, setDue] = useState(false);
    //  The seconds the window had left when this page first saw it open.
    const firstLeft = useRef<number | null>(null);
    useFrame(() => {
        if (isDue) return;
        const clock = readBellClock(world);
        if (!clock?.isBellOpen) {
            firstLeft.current = null;
            return;
        }
        const left = clock.bellSecondsLeft;
        //  More left than at first sight: a new window.
        if (firstLeft.current === null || left > firstLeft.current)
            firstLeft.current = left;
        if (firstLeft.current - left >= seconds) setDue(true);
    });
    return isDue;
}

/** Metres from a guarded site's clearing within which its kinds warm:
 *  past the room's interest radius, where its guards first draw, by a
 *  walk of a few seconds, so a kind's warm-up lands before its first
 *  guard shows. An estimate. */
const siteWarmReach = interestRadius + 60;

/** Seconds between two reads of the sites near the player. */
const siteReadSeconds = 0.5;

/** The kinds the guarded sites the page's own character has come within
 *  `siteWarmReach` of field, in the order first met, kept once met. */
function useKindsApproached() {
    const world = useWorld();
    const [met, setMet] = useState<readonly BakedKind[]>([]);
    const sinceRead = useRef(siteReadSeconds);
    useFrame((_, delta) => {
        sinceRead.current += delta;
        if (sinceRead.current < siteReadSeconds) return;
        sinceRead.current = 0;
        const at = readLocalCharacter(world)?.get(TransformTrait)?.position;
        if (!at) return;
        const near = listSiteKindsNear(
            readLandmarkSites(world),
            at,
            siteWarmReach,
        );
        if (near.some((kind) => !met.includes(kind)))
            setMet([...met, ...near.filter((kind) => !met.includes(kind))]);
    });
    return met;
}

/** The kinds `sites`' guarded sites within `reach` metres of `at`'s
 *  clearings field: their guards' and, at a fort or the heart, the
 *  guardian. */
export function listSiteKindsNear(
    sites: readonly LandmarkSite[],
    at: { x: number; z: number },
    reach: number,
): BakedKind[] {
    const kinds: BakedKind[] = [];
    const meet = (kind: BakedKind) => {
        if (!kinds.includes(kind)) kinds.push(kind);
    };
    for (const site of sites) {
        if (!isGuardedSite(site)) continue;
        const away =
            Math.hypot(at.x - site.middle.x, at.z - site.middle.z) -
            site.clearing.radius;
        if (away > reach) continue;
        for (const { kind } of listGuardSlots(site)) meet(kind);
        if (isGuardianSite(site)) meet(readGuardianKind(site));
    }
    return kinds;
}

/** The herds' code, asked for once. */
let herdsCode: Promise<unknown> | undefined;

//  On a page, the first kinds' code and models load with its first
//  assets rather than when the night first renders, so their herds bake
//  and warm under the screen sooner. A failed chunk throws where
//  a herd waits on it, as before.
if (typeof document !== "undefined") {
    herdsCode = import("../creatures/herds");
    herdsCode.catch(() => undefined);
    //  The warden's parts too, beside the map, so `<Night>` seldom waits.
    loadWardenParts().catch(() => undefined);
    useModel.preload(coverKinds.map((kind) => creatureFiles[kind].file));
}

/** Loads `kind`'s herd code and file, then says so: suspends until both
 *  are in, and draws nothing. */
function HerdFile({
    kind,
    onLoaded,
}: {
    kind: BakedKind;
    onLoaded: () => void;
}) {
    use((herdsCode ??= import("../creatures/herds")));
    useModel(creatureFiles[kind].file);
    useEffect(() => onLoaded(), [onLoaded]);
    return null;
}

/** Metres from the player's character within which a creature makes a
 *  fight a warm-up waits out: past a shade's chase, an estimate. */
const fightReach = 30;

const creatures = createQuery(ShadeTrait, TransformTrait);

/** Whether a creature stands within `fightReach` of the page's own
 *  character, read only as a warm-up comes due. */
function isInFight(world: World) {
    const at = readLocalCharacter(world)?.get(TransformTrait)?.position;
    if (!at) return false;
    let isNear = false;
    readEach(world, creatures, ([, transform]) => {
        const { x, z } = transform.position;
        if (Math.hypot(x - at.x, z - at.z) < fightReach) isNear = true;
    });
    return isNear;
}

/** Calls `run` in the page's first idle moment `afterMilliseconds` from
 *  now, or `afterMilliseconds` on, where the browser has no idle callback,
 *  as in a test. */
function whenIdle(run: () => void, afterMilliseconds: number) {
    let idle: number | undefined;
    const timer = setTimeout(() => {
        if (typeof requestIdleCallback === "function")
            idle = requestIdleCallback(run, { timeout: 1000 });
        else run();
    }, afterMilliseconds);
    return () => {
        clearTimeout(timer);
        if (idle !== undefined) cancelIdleCallback(idle);
    };
}
