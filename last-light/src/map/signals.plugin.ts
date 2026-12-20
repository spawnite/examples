import {
    addOrSetTrait,
    addTrait,
    createQuery,
    defineCommand,
    definePlugin,
    defineSystem,
    defineTrait,
    findCharacter,
    measureLength,
    oneOf,
    Phase,
    Reach,
    readCommands,
    readPlayerId,
    readPlayers,
    readUnixSeconds,
    setTrait,
    spawn,
    TransformTrait,
    type AuthoritativeStep,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import {
    isGuardedSite,
    landmarkSites,
    readLandmarkSites,
    SiteKind,
    type GuardedSite,
    type LandmarkSite,
} from "../landmarks/sites";

//  Signal for help (Q4, N4-08, M-9): a player at a guarded site marks it on
//  every player's map and compass for 3 minutes, and may signal again 5
//  minutes later. No item, no key and nothing automatic: the map's card
//  for the site carries the action, and the tracker's card repeats it at
//  the site. Monster Hunter's SOS flare calls hunters to a fight the same
//  way (from memory). The mark names the site and its end alone, never
//  who sent it, so nothing about a player reaches another.

/** Seconds a signal's mark shows (N4-08). */
export const signalMarkSeconds = 3 * 60;
/** Seconds before the same player may signal again (N4-08). */
export const signalWaitSeconds = 5 * 60;
/** Metres from a site's middle a player signals it within: a player at
 *  the site. */
export const signalReach = 60;

/** Why the room refused a signal, which its sender's page reads from the
 *  command's result. */
export enum SignalRefusal {
    /** The sender's character stands past the site's reach, or nowhere. */
    NotAtSite = "not-at-site",
    /** The sender's 5 minutes since the last signal have not passed. */
    Waiting = "waiting",
    /** No guarded site of that id stands in the world. */
    UnknownSite = "unknown-site",
}

/** One live signal: its site and the Unix second its mark ends. */
export interface SiteSignal {
    site: string;
    endsAtSeconds: number;
}

/** On a ledger entity with no pose, which every page holds whatever the
 *  distance, as the felled trees' ledger is held: each site's live
 *  signal, one a site, so a page that joins mid-signal shows it. A trait
 *  on the world itself stays on the room. It holds no player. */
export const SiteSignalsTrait = defineTrait("siteSignals", () => ({
    signals: [] as SiteSignal[],
}));

const ledgers = createQuery(SiteSignalsTrait);

/** One player's wait: the stable player id and the Unix second it ends. */
interface SignalWait {
    player: string;
    nextAtSeconds: number;
}

/** On a ledger entity of its own, the room's alone and never saved: each
 *  player's wait by player id, so a leave and a join inside 5 minutes keeps
 *  it. The joining player's own trait is written from it. */
export const SignalWaitsTrait = defineTrait(
    "signalWaits",
    () => ({ waits: [] as SignalWait[] }),
    { reach: Reach.Authority },
);

const waitLedgers = createQuery(SignalWaitsTrait);

/** The live waits the room holds at `nowSeconds`. */
function readLiveWaits(world: World, nowSeconds: number) {
    return (
        world.queryFirst(waitLedgers)?.get(SignalWaitsTrait)?.waits ?? []
    ).filter((wait) => wait.nextAtSeconds > nowSeconds);
}

/** On a player, that player's page alone: the Unix second the player may
 *  signal again, so the card counts the wait down. Never saved; the room's
 *  own ledger below outlives the player's seat. */
export const SignalWaitTrait = defineTrait(
    "signalWait",
    { nextAtSeconds: 0 },
    { reach: Reach.Owner },
);

/** What `signals()` takes. A type, not an interface: a plugin records
 *  its options as JSON. */
export type SignalsOptions = {
    /** The sites a signal may name; the game's own where left out. */
    sites?: readonly LandmarkSite[];
};

/** Whether `site` may be signalled: a guarded one, a fort, a camp, a
 *  working or the heart, where a fight stands. */
export const isSignalSite = (
    site: LandmarkSite,
): site is Exclude<GuardedSite, { kind: SiteKind.PvpCache }> =>
    site.kind !== SiteKind.PvpCache && isGuardedSite(site);

/** Every signal the ledger of `world` holds, ended or not. */
function readHeldSignals(world: World): readonly SiteSignal[] {
    return world.queryFirst(ledgers)?.get(SiteSignalsTrait)?.signals ?? [];
}

/** The live signals of `world` at its Unix second. */
export function readLiveSignals(world: World): readonly SiteSignal[] {
    const now = readUnixSeconds(world);
    return readHeldSignals(world).filter(
        (signal) => signal.endsAtSeconds > now,
    );
}

/** The Unix second `player` may signal again, from the player's own
 *  record; 0 where the player sent none. */
export function readSignalWait(player: PlayerEntity): number {
    return player.get(SignalWaitTrait)?.nextAtSeconds ?? 0;
}

/** The signals: one command a page sends with its site, which the room
 *  answers or refuses with a `SignalRefusal`, the marks every page holds,
 *  and each sender's wait. */
export const signals = definePlugin((options: SignalsOptions = {}) => {
    const sites = options.sites ?? landmarkSites;
    const ids = sites.filter(isSignalSite).map((site) => site.id);
    return {
        name: "signals",
        options: { sites },
        description:
            "Signal for help: a player at a guarded site marks it on every player's map and compass for 3 minutes, and may signal again after 5.",
        commands: {
            signal: defineCommand(
                { site: oneOf(ids as [string, ...string[]]) },
                {
                    refusals: Object.values(SignalRefusal),
                    perSecond: 1,
                    burst: 2,
                },
            ),
        },
        systems: [
            defineSystem({
                name: "signals",
                phase: Phase.Rules,
                description:
                    "Marks each signalled site for every player, refuses a signal from past the site or inside the sender's wait, and takes each ended mark off.",
                answers: ["signal"],
                run: answerSignals,
            }),
        ],
    };
});

/** The signal site of `world` nearest `at`, or null where it holds none. */
export function findNearestSignalSite(
    world: World,
    at: { x: number; z: number },
): GuardedSite | null {
    let nearest: GuardedSite | null = null;
    let nearestMetres = Infinity;
    for (const site of readLandmarkSites(world)) {
        if (!isSignalSite(site)) continue;
        const metres = measureLength(
            at.x - site.middle.x,
            at.z - site.middle.z,
        );
        if (metres >= nearestMetres) continue;
        nearest = site;
        nearestMetres = metres;
    }
    return nearest;
}

/** Writes `live` onto the ledger, standing the ledger where none stands. */
function writeSignals(step: AuthoritativeStep, live: readonly SiteSignal[]) {
    const ledger = step.world.queryFirst(ledgers);
    if (ledger)
        setTrait(step, ledger, SiteSignalsTrait, { signals: [...live] });
    else spawn(step, { traits: [SiteSignalsTrait({ signals: [...live] })] });
}

/** `live` with `site`'s mark standing for 3 minutes from `nowSeconds`,
 *  in place of any it held. */
function markSite(
    live: readonly SiteSignal[],
    site: string,
    nowSeconds: number,
) {
    return [
        ...live.filter((signal) => signal.site !== site),
        { site, endsAtSeconds: nowSeconds + signalMarkSeconds },
    ];
}

/** Marks `site` for every player for 3 minutes, as a signal from a player
 *  of no group the reader knows: the play tools' stand-in for another
 *  group's signal. Starts no player's wait. */
export function raiseSignal(step: AuthoritativeStep, site: string) {
    writeSignals(
        step,
        markSite(readLiveSignals(step.world), site, readUnixSeconds(step)),
    );
}

function answerSignals(step: AuthoritativeStep) {
    const world = step.world;
    const now = readUnixSeconds(step);
    const held = readHeldSignals(world);
    let live: readonly SiteSignal[] = held.filter(
        (signal) => signal.endsAtSeconds > now,
    );
    let isChanged = live.length !== held.length;
    let waits = readLiveWaits(world, now);
    let isWaitChanged = false;
    for (const command of readCommands(step, signals.commands.signal)) {
        const player = command.player;
        const site = readLandmarkSites(world).find(
            (each) => each.id === command.payload.site && isSignalSite(each),
        );
        if (!site) {
            command.refuse(SignalRefusal.UnknownSite);
            continue;
        }
        const at = findCharacter(world, player)?.get(TransformTrait)?.position;
        if (
            !at ||
            measureLength(at.x - site.middle.x, at.z - site.middle.z) >
                signalReach
        ) {
            command.refuse(SignalRefusal.NotAtSite);
            continue;
        }
        const id = readPlayerId(player);
        const kept =
            waits.find((wait) => wait.player === id)?.nextAtSeconds ?? 0;
        if (now < Math.max(readSignalWait(player), kept)) {
            command.refuse(SignalRefusal.Waiting);
            continue;
        }
        const nextAtSeconds = now + signalWaitSeconds;
        addOrSetTrait(step, player, SignalWaitTrait, { nextAtSeconds });
        waits = [
            ...waits.filter((wait) => wait.player !== id),
            { player: id, nextAtSeconds },
        ];
        isWaitChanged = true;
        live = markSite(live, site.id, now);
        isChanged = true;
        command.accept();
    }
    if (isChanged) writeSignals(step, live);
    if (isWaitChanged) writeWaits(step, waits);
    restoreWaits(step, waits);
}

/** Writes `waits` onto the room's wait ledger, standing it where none
 *  stands. */
function writeWaits(step: AuthoritativeStep, waits: readonly SignalWait[]) {
    const ledger = step.world.queryFirst(waitLedgers);
    if (ledger) setTrait(step, ledger, SignalWaitsTrait, { waits: [...waits] });
    else spawn(step, { traits: [SignalWaitsTrait({ waits: [...waits] })] });
}

/** Gives each player in the room whose wait the ledger keeps and whose
 *  seat holds none, a player who left and joined again, the wait back. */
function restoreWaits(step: AuthoritativeStep, waits: readonly SignalWait[]) {
    if (waits.length === 0) return;
    for (const player of readPlayers(step.world)) {
        if (player.has(SignalWaitTrait)) continue;
        const id = readPlayerId(player);
        const wait = waits.find((each) => each.player === id);
        if (wait)
            addTrait(step, player, SignalWaitTrait, {
                nextAtSeconds: wait.nextAtSeconds,
            });
    }
}
