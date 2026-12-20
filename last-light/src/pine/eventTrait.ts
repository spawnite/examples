import {
    defineEvent,
    defineTrait,
    EventReplication,
    Reach,
    type Entity,
} from "@spawnite/engine/core";

//  What makes a siege the Pine's event, and the end it emits: a leaf the
//  siege's own code reads, so the siege and `src/pine/event.ts` share one
//  answer to "is this the Pine's" without importing each other.

/** How a Pine's event ended, or why its bell rests. */
export enum PineEnd {
    /** The last wave was held while the flame was lit, and the Warden
     *  fell with it. */
    Held = "held",
    /** The flame emptied or the deadline passed. */
    Lost = "lost",
    /** Nobody stood in the plaza as the first wave opened (M-7). */
    CalledOff = "called-off",
    /** A room restart met it running, which settles as a loss (M-41). */
    Restart = "restart",
    /** A world's first record: its bell rests through its first minutes. */
    NewWorld = "new-world",
}

/** On a siege the Pine's bell called: the event's own clock, which every
 *  page reads for the gather's countdown and the deadline. Game seconds,
 *  as the siege's own stage times are. */
export const PineEventTrait = defineTrait(
    "pineEvent",
    {
        /** Game seconds the first wave opened at, where its 30 s windows of
         *  activity count from; -1 while the world gathers. */
        firstWaveAtSeconds: -1,
        /** Game seconds the event is lost at, 15 min from the first wave; -1
         *  while the world gathers. */
        deadlineAtSeconds: -1,
        /** The stage's release limit. In play, this is the event deadline. */
        spawnEndsAtSeconds: -1,
        /** A heavy's health this wave, read as the wave opens. */
        heavyHealth: 0,
        /** The Warden's arrival, shown as a ring while it channels. */
        bossArrivesAtSeconds: -1,
        /** The first road the rest of a wave's spawns come down: 0, or the
         *  roads open before a recount added more, so a new road takes the
         *  rest (K-4). */
        firstRoad: 0,
        /** The timed waves cleared. */
        wavesDone: 0,
        /** How it ended; empty while it runs. */
        end: "",
        /** Game seconds it ended at, from which its dark draws back over a
         *  dawn; -1 while it runs. */
        endedAtSeconds: -1,
    },
    {
        types: {
            bossArrivesAtSeconds: "float64",
        },
    },
);

/** On the Pine's siege, the room's alone: the game second the boss
 *  arrived at, as the third wave fell, -1 before; a late joiner first
 *  counted after it takes the half cache at most (N3-22). */
export const PineArrivalTrait = defineTrait(
    "pineArrival",
    { bossAtSeconds: -1 },
    { reach: Reach.Authority, types: { bossAtSeconds: "float64" } },
);

/** On the Pine's siege, the room's alone: what the first wave fixes from
 *  the players counted then, so a recount or the room's load never moves
 *  it. Each stage's opening, and a stream common's health, 0 for the
 *  tier's own. */
export const PineOpeningTrait = defineTrait(
    "pineOpening",
    { opening: 2, streamHealth: 0 },
    { reach: Reach.Authority },
);

/** An ending fight's corpses still need their killing blows credited. */
export const PineReapPendingTrait = defineTrait(
    "pineReapPending",
    {},
    { reach: Reach.Authority },
);

/** Which job the Warden's health stands as the meter of: none, stopping
 *  the strike it winds up, or bringing it to its knee in the last round's
 *  gap. */
export enum WardenMeter {
    None = "none",
    Strike = "strike",
    Kneel = "kneel",
}

/** The Warden's plan on the event's siege, the room's own: whether it is
 *  still to come out, its strike's clock, and the meter it stands. */
export const PineBossPlanTrait = defineTrait(
    "pineBossPlan",
    {
        /** Whether the Warden is still to come out. */
        isDue: false,
        /** Game seconds its next strike on the tree lands at, in a gap the
         *  next wave's first; -1 while it kneels or before it comes out.
         *  No page reads it. */
        biteAtSeconds: -1,
        /** The share of an ember its strikes owe past the whole ones
         *  scattered, `readStrikeEmbers`. */
        emberCarry: 0,
        /** The meter its health stands as now. */
        meter: WardenMeter.None,
    },
    { reach: Reach.Authority },
);

/** On the Pine's Warden, which rises once the third wave falls: its kneel,
 *  which every page reads for its clip, its light and its bar. Game
 *  seconds, as the event's own are. */
export const PineBossTrait = defineTrait("pineBoss", {
    /** Game seconds its longest kneel ends at, `pineKneel.seconds` after
     *  it began; -1 while it stands. The room ends it sooner, as the wave
     *  it kneels through is held. */
    kneelEndsAtSeconds: -1,
    /** The kneels it has begun. */
    kneels: 0,
});

/** On the Warden while it returns to the tree or strikes it. It steers
 *  its chase on the room, and its actual blow uses the creature's tell. */
export const PineBossAtTreeTrait = defineTrait(
    "pineBossAtTree",
    {},
    { reach: Reach.Authority },
);

/** On the Warden, the room's alone: the defender it hunts and the game
 *  second the hunt began, which `pineBossHold` bounds. */
export const PineBossHuntTrait = defineTrait(
    "pineBossHunt",
    { target: null as Entity | null, sinceSeconds: 0 },
    {
        reach: Reach.Authority,
        entities: ["target"],
        types: { sinceSeconds: "float64" },
    },
);

/** On the Warden, the room's alone: the defender it faces between its
 *  strikes and the game second it picked them, `src/pine/between.ts`. */
export const PineBossFaceTrait = defineTrait(
    "pineBossFace",
    {
        target: null as Entity | null,
        /** The defender it last roared at, and the one before, in the gap
         *  before the strike due at `gapDueAtSeconds`. */
        roared: null as Entity | null,
        roaredBefore: null as Entity | null,
        /** Whether it roared at one defender twice in that gap. */
        hasRepeated: false,
        gapDueAtSeconds: -1,
        /** The hidden ones its picks checked since it last saw one, which
         *  its next pick leaves out. */
        checked: (): Entity[] => [],
        pickedAtSeconds: -1,
        /** The yaw its turn under way starts from and ends at. */
        fromYaw: 0,
        toYaw: 0,
    },
    {
        reach: Reach.Authority,
        entities: ["target", "roared", "roaredBefore", "checked"],
        types: {
            gapDueAtSeconds: "float64",
            pickedAtSeconds: "float64",
            fromYaw: "float64",
            toYaw: "float64",
        },
    },
);

/** On a defender the Warden gave up, the room's alone: the game second it
 *  may hunt them again from. */
export const PineBossRestTrait = defineTrait(
    "pineBossRest",
    { untilSeconds: 0 },
    { reach: Reach.Authority, types: { untilSeconds: "float64" } },
);

/** On the Pine's boss: its turn in place, which every page plays as its
 *  turn clips and the room's zones follow, the room turning its body over
 *  the same seconds. `quarters` counts quarter turns, left positive; each
 *  takes one turn clip whole. */
export const PineBossTurnTrait = defineTrait(
    "pineBossTurn",
    { atSeconds: -1, quarters: 0 },
    { types: { atSeconds: "float64" } },
);

/** Whether `boss` kneels now. */
export const isBossKneeling = (boss: Entity) =>
    (boss.get(PineBossTrait)?.kneelEndsAtSeconds ?? -1) >= 0;

/** On the plaza's entity a scene places (`src/pine/PinePlaza.tsx`): the
 *  room runs the Pine's event only where one stands, so a meadow or a menu
 *  never stands a post. */
export const PinePlazaTrait = defineTrait("pinePlaza");

/** Whether `siege` is the Pine's event. On the room or a page. */
export const isPineSiege = (siege: Entity) => siege.has(PineEventTrait);

/** To a player whose first hit on this event was refused at its edge. */
export const PineJoinHintEvent = defineEvent("pineJoinHint");

/** A Pine's event ended: how, the timed waves it cleared, the players
 *  counted at its end, and each player's windows of activity, one bit a
 *  window, which the pay reads (`src/pine/settle.ts`). Emitted on the
 *  event's siege, or on the post for a restart's settle. It stays on the
 *  room, since no page reads it and every page reads the end on
 *  `PineEventTrait`. */
export const PineEndedEvent = defineEvent(
    "pineEnded",
    () => ({
        end: PineEnd.Lost as PineEnd,
        wavesDone: 0,
        counted: [] as string[],
        windows: {} as Record<string, number>,
    }),
    { replication: EventReplication.AuthorityOnly },
);
