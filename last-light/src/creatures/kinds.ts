import { Vector3 } from "three";
import type { AshenEyePoint } from "./ashenGlow";
import { ShadeKind } from "../night/shades";
import { runner } from "../night/table";
import {
    guardianScale,
    heavyScale,
    throwerScale,
    wardenScale,
} from "./kindScales";

//  Each creature's baked file: its file, the script that builds it,
//  its clips and the points its herd carries on its skin. The herd, the
//  baker and the materials are one for every kind; each kind draws its
//  own instanced meshes, one a pass.

/** What the Ashen does: the shade's clips, so it behaves as the shade
 *  does, and the clips the stills compare its gait and its strike among. */
export enum AshenClip {
    Idle = "idle",
    Gallop = "gallop",
    Stalk = "stalk",
    Lunge = "lunge",
    Notice = "notice",
    HitLeft = "hit-left",
    HitRight = "hit-right",
    Death = "death",
    Jog = "jog",
    Walk = "walk",
    Scratch = "scratch",
    Spawn = "spawn",
    Drain = "drain",
    Knockback = "knockback",
    /** The channel's wind-up: from the idle into the drain's held pose. */
    DrainRise = "drain-rise",
}

/** What the watcher does: it sways, turns its head to a player it
 *  watches, held at the frame of the angle, flinches at a shot and folds
 *  back into the dark. */
export enum WatcherClip {
    Idle = "idle",
    Turn = "turn",
    Flinch = "flinch",
    Fold = "fold",
}

/** What the thrower does on the common's rig: the common's gait, notice,
 *  flinches and death, its throw, and its channel's rise and held pose. */
export enum ThrowerClip {
    Idle = "idle",
    Gallop = "gallop",
    Stalk = "stalk",
    Walk = "walk",
    Notice = "notice",
    Throw = "throw",
    Channel = "channel",
    ChannelRise = "channel-rise",
    HitLeft = "hit-left",
    HitRight = "hit-right",
    Death = "death",
}

/** What the heavy does on the common's rig: it walks or runs by its speed,
 *  strikes its two-fisted blow, flinches and dies. */
export enum HeavyClip {
    Idle = "idle",
    Walk = "walk",
    Gallop = "gallop",
    Notice = "notice",
    Blow = "blow",
    HitLeft = "hit-left",
    HitRight = "hit-right",
    Death = "death",
}

/** What the warden does on the common's rig: every clip the heavy plays,
 *  its kneel, a fall into a held pose, its turns in place, which step its
 *  feet round a quarter turn as the room turns its body, its roar, and its
 *  throw of a brand. */
export enum WardenClip {
    Idle = "idle",
    Walk = "walk",
    Gallop = "gallop",
    Notice = "notice",
    Blow = "blow",
    HitLeft = "hit-left",
    HitRight = "hit-right",
    Death = "death",
    Kneel = "kneel",
    TurnLeft = "turn-left",
    TurnRight = "turn-right",
    Roar = "roar",
    Throw = "throw",
}

/** What the runner does on the common's rig: the common's gait, notice,
 *  blow, flinches and death, and its swell at the lantern, crouched over
 *  its chest, which its rise eases into. */
export enum RunnerClip {
    Idle = "idle",
    Gallop = "gallop",
    Stalk = "stalk",
    Notice = "notice",
    Lunge = "lunge",
    HitLeft = "hit-left",
    HitRight = "hit-right",
    Death = "death",
    Swell = "swell",
    /** The swell's wind-up: from the idle into its crouch. */
    SwellRise = "swell-rise",
}

/** Seconds a herd mounted ahead of its kind's first creature draws its
 *  empty draws, so the engine builds their shaders between the frames, and
 *  the seconds between two kinds' warm-ups. A draw asks for its pipeline
 *  once its shader graph lands, so the graphs have to land inside it.
 *  The last took 0.7 s at the median on an RTX 3070 Ti at Medium. With the
 *  main thread slowed 2 times it took at most 2.9 s as the count runs,
 *  which takes at most 0.1 s from a play frame. */
export const herdWarmSeconds = 4;

/** The runner's herd: a common to the room's rules that wears its own
 *  model, which its own herd draws (`ashenRunnerFile`). */
export const runnerKind = "runner";

/** The herds a baked file draws: one for every kind, and the runner's. */
export type BakedKind = ShadeKind | typeof runnerKind;

/** One kind's file and what its herd reads from it. */
export interface CreatureFile<Clip extends string = string> {
    /** What its creatures are to the room's rules. */
    kind: ShadeKind;
    /** Its path under the game's public folder. */
    file: string;
    /** The script that builds it, which every error names. */
    script: string;
    /** The meshes' names' prefix, such as `Shade` for `ShadeCore`. */
    prefix: string;
    clips: readonly Clip[];
    /** The clips that loop; every other one holds its last frame. */
    looped: readonly Clip[];
    /** Where the eyes stand at rest, in metres in its own space, its front
     *  along -z. */
    eyesAtRest: Vector3;
    /** Metres round the eyes the tell's red lights its head: about its
     *  head's own size. */
    headReach: number;
    /** Whether its core paints the spark's three apertures; a watcher has
     *  stolen nothing and carries none. */
    hasSpark: boolean;
    /** Where each of its sparks shows at rest, in its own space, for a kind
     *  whose light is no three apertures, such as the Ashen's face: the
     *  halo stands on the one facing the eye most. The
     *  apertures its vertex colour paints where none are given. */
    sparksAtRest?: readonly Vector3[];
    /** Where its throwing hand's palm stands at rest, in its own space, for
     *  a kind whose hand holds something a player sees: the brand it
     *  charges. */
    palmAtRest?: Vector3;
    /** Where its trail streams from at rest, in its own space, for a kind
     *  that trails fire as it runs: the runner's upper back. */
    trailAtRest?: Vector3;
    /** Metres it stands, for the death's and the smoke's erosion from its
     *  feet. */
    height: number;
    /** Light per pixel of its eyes, the share of a soft halo round each,
     *  and their least size on the screen, as a share of its height and in
     *  buffer pixels, where its file gives its own: the kind's shared
     *  light, no halo and `eyesCard`'s floor where none is given. */
    eyesLight?: number;
    eyesHalo?: number;
    eyesFloor?: { share: number; pixels: number };
    /** Whether it draws its eyes' and its spark's card: true where none
     *  is given. */
    hasEyes?: boolean;
    /** Whether a tell aimed at the page's own player draws its eyes over
     *  that player's body: its `hasEyes` where none is given. */
    hasTellOver?: boolean;
    /** Metres across its eyes' pair, for its eyes' card: `eyesCard`'s
     *  where none is given (`shadeMaterials.ts`). */
    eyesMetres?: number;
    /** Where its chest's glow stands at rest, in its own space, for a kind
     *  whose crack's light the herd lifts off the body on a card of its
     *  own (`ashenGlow.ts`); none where its light stays on the body. */
    glowAtRest?: Vector3;
    /** Its eyes' sockets in the bind space, the body facing +z, each a
     *  point its glow draws an eye at, set back inside the socket so the
     *  brow cuts it (`ashenGlow.ts`); none for a kind whose eyes ride its
     *  eyes' card. */
    eyeSockets?: readonly (readonly [number, number, number])[];
    /** The scale its body is drawn at about its feet, as its zones and its
     *  capsule are struck at it: 1 where none is given. */
    drawScale?: number;
    /** Whether its file carries smoke cards to draw: true where none is
     *  given. */
    hasSmoke?: boolean;
    /** Whether its body is the Ashen's burnt skin over a colour map, whose
     *  ember cracks give off the tell's red (`ashenMaterials.ts`). */
    hasAshenSkin?: boolean;
    /** Its skin's colour map, a file beside its model under the game's
     *  public folder, for a body whose file carries no image. */
    skin?: string;
    /** The metres a second its gallop and its stalk are keyed for, for a
     *  kind whose motion paces its clips on its strides: none for the
     *  watcher, which glides. */
    gaitSpeeds?: { gallop: number; stalk: number };
    /** Its swell, for a kind that gathers its fire before it bursts: the
     *  seconds the swell takes to full heat, the night's fuse, and how
     *  much of its size the chest's glow grows by at full heat, past the
     *  share the tell grows it by. */
    swell?: { seconds: number; grow: number };
    /** The voices it says where they are not its kind's: the runner's. */
    voices?: typeof runnerKind;
    /** Whether it calls as it first shows on a page, so a player hears
     *  it before seeing it. */
    isCalledOnArrival?: boolean;
    /** How many times the common's light its body's glows burn at, near
     *  and at range, where its file burns brighter than the common's: 1
     *  and 1 where none is given. */
    glowLight?: { near: number; far: number };
    /** The hue its glows burn in place of the ember's orange, linear, as
     *  a share of each glow's red light, for a kind that burns another
     *  colour: the ember's own where none is given. */
    glowHue?: readonly [number, number, number];
    /** The ash its glows cool to as its spark dulls from its `full` share
     *  of its rest to its `light` share, such as the warden's kneel: a
     *  grey's tint at the fire's own light, so a dying coal greys and never
     *  reddens. Above `full`, as a wound's flicker dips, it keeps its fire.
     *  None where none is given. */
    coal?: {
        tint: readonly [number, number, number];
        light: number;
        full: number;
    };
    /** Its eyes' points where they differ from the common's: the metres
     *  each stands tall, its light at rest as a share of its full, such as
     *  the warden's, which burn as embers at rest at its size, and how much
     *  brighter a far eye burns out to the middle distance, and how many
     *  times the common's light it burns at every distance. */
    eyePoint?: AshenEyePoint;
    /** Its glow card's size and light, as times the common's, for a kind
     *  whose ember outgrows the common's split, such as the warden's bed
     *  at its size: 1 and 1 where none is given. */
    card?: { size: number; light: number };
    /** Its chest crack's map, a file beside its model, for a body whose
     *  colour map paints the concept's branching crack, such as the
     *  common's generated body: the paint redrawn bolder over the chest
     *  (`scripts/creatures/crack.py`), and the body's other painted
     *  embers lit as its fire (`ashenMaterials.ts`). None where the crack
     *  is drawn from `ashenGlow.crack`'s segments. */
    crack?: string;
}

/** The speeds the common's planted feet sweep back at in the run and the
 *  zombie run, as `test/creatures/ashen.test.ts` measures them: the
 *  kind's 3.2 m a second plays the stalk near its pace, and a home night's
 *  2.5 at 0.81 of it. */
const ashenGaitSpeeds = { gallop: 7, stalk: 3.1 };

/** The thrower's and the heavy's eyes, 9 mm at a third of their light
 *  at rest. */
const firstBodyEyes = { metres: 0.009, rest: 0.3 };

/** The points of the first common body (`avatars/ashen-common.vrm`),
 *  which the thrower and the runner are built on, and its map, which they
 *  share. */
const firstBody = {
    eyesAtRest: new Vector3(0, 1.62, -0.09),
    //  The spark's point on the face, which its records carry, at the head's
    //  weak spot (`src/weapons/cores.ts`).
    sparksAtRest: [new Vector3(0, 1.62, -0.12)],
    height: 1.79,
    //  Each 6 mm in front of its socket's floor and 2 cm behind the brow's
    //  front on the near body, `test/creatures/ashen.test.ts` measures.
    eyeSockets: [
        [-0.032, 1.641, 0.117],
        [0.032, 1.641, 0.117],
    ],
    skin: "assets/creatures/ashen-skin.webp",
    eyePoint: firstBodyEyes,
    crack: undefined,
} satisfies Partial<CreatureFile>;

/** The common Ashen: a burnt keeper in a long burnt coat with a split,
 *  glowing skull, a body of its own on the people rig, with the library's
 *  clips (`scripts/creatures/ashen.py`). Its eyes are measured on its
 *  painted eyes, its height is the script's `HEIGHT` line. */
export const ashenFile: CreatureFile<AshenClip> = {
    kind: ShadeKind.Shade,
    file: "assets/creatures/ashen.glb",
    script: "scripts/creatures/ashen.py",
    prefix: "Ashen",
    clips: Object.values(AshenClip),
    looped: [
        AshenClip.Idle,
        AshenClip.Gallop,
        AshenClip.Stalk,
        AshenClip.Jog,
        AshenClip.Walk,
        AshenClip.Drain,
    ],
    eyesAtRest: new Vector3(0, 1.673, -0.08),
    headReach: 0.18,
    hasSpark: true,
    //  The spark's point on the face, which its records carry, at the head's
    //  weak spot (`src/weapons/cores.ts`).
    sparksAtRest: [new Vector3(0, 1.673, -0.085)],
    height: 1.78,
    //  No eyes' card: the body lights its sockets (`ashenGlow.ts`). The
    //  tell still draws its eyes over the attacked player's own body, two
    //  points the sockets' width apart.
    hasEyes: false,
    hasTellOver: true,
    eyesMetres: 0.07,
    //  The crack's heart, `ashenGlow.crack.heart.at` in the bind space,
    //  turned to face -z.
    glowAtRest: new Vector3(-0.013, 1.372, -0.1),
    //  On its painted eyes, each 5 mm in front of its socket's floor,
    //  `test/creatures/ashen.test.ts` measures.
    eyeSockets: [
        [-0.025, 1.672, 0.086],
        [0.025, 1.672, 0.086],
    ],
    hasSmoke: false,
    hasAshenSkin: true,
    skin: "assets/creatures/ashen-common-skin.webp",
    crack: "assets/creatures/ashen-common-crack.png",
    gaitSpeeds: ashenGaitSpeeds,
};

/** The runner: the common's body thinned and leaning into its sprint,
 *  burning green where the commons burn orange, on the people rig
 *  (`scripts/creatures/ashen.py --kind runner`). The room spawns it as a
 *  common wearing its own model. Its points are the script's `EYES`
 *  line. Its gait speeds are required, since its model's gaits are
 *  calibrated from them. */
export const ashenRunnerFile: CreatureFile<RunnerClip> &
    Required<Pick<CreatureFile<RunnerClip>, "gaitSpeeds">> = {
    ...ashenFile,
    ...firstBody,
    file: "assets/creatures/ashen-runner.glb",
    clips: Object.values(RunnerClip),
    looped: [
        RunnerClip.Idle,
        RunnerClip.Gallop,
        RunnerClip.Stalk,
        RunnerClip.Swell,
    ],
    eyesAtRest: new Vector3(0.003, 1.619, -0.086),
    //  Keep two embers clear of the lowered brow on the way in.
    eyePoint: { metres: 0.018, rest: 0.75, far: 1.5, pullFrom: [2, 4] },
    //  The speeds its planted feet sweep back at, as
    //  `test/creatures/ashenKinds.test.ts` measures them.
    gaitSpeeds: { gallop: 7, stalk: 5 },
    //  A green that keeps the ember's red light in its green, so it
    //  burns about twice the orange's luminance, and its blue near none
    //  for the Deep's night grade, which spares only near-pure colour.
    glowHue: [0.3, 1, 0.02],
    //  Brighter than a common's at every distance, and most at range,
    //  where the first board lost it among the commons at 30 m.
    glowLight: { near: 2.6, far: 4.5 },
    card: { size: 1.2, light: 1.45 },
    //  Between its shoulder blades, its back being +z: the concept's fire
    //  streams off its shoulders and back.
    trailAtRest: new Vector3(0, 1.42, 0.16),
    voices: runnerKind,
    isCalledOnArrival: true,
    //  The fuse adds this much growth on top of the tell's.
    swell: { seconds: runner.fuseSeconds, grow: 1.5 },
};

/** The thrower: the common's body, leaner and hunched lower, with a sack
 *  at its hip, on the people rig (`scripts/creatures/ashen.py --kind
 *  thrower`), drawn a head taller. Its points are the script's `EYES` and
 *  `PALM` lines. */
export const ashenThrowerFile: CreatureFile<ThrowerClip> = {
    ...ashenFile,
    ...firstBody,
    kind: ShadeKind.Caster,
    file: "assets/creatures/ashen-thrower.glb",
    clips: Object.values(ThrowerClip),
    looped: [
        ThrowerClip.Idle,
        ThrowerClip.Gallop,
        ThrowerClip.Stalk,
        ThrowerClip.Walk,
        ThrowerClip.Channel,
    ],
    //  The throwing hand's palm, in the rest pose's open arms, which the
    //  brand charges in.
    palmAtRest: new Vector3(0.78, 1.457, -0.003),
    drawScale: throwerScale,
    //  The common's gait speeds at its draw scale, as
    //  `test/creatures/ashenKinds.test.ts` measures them.
    gaitSpeeds: {
        gallop: ashenGaitSpeeds.gallop * throwerScale,
        stalk: ashenGaitSpeeds.stalk * throwerScale,
    },
};

/** The heavy's planted feet's speeds at its own size, in its fitted zombie
 *  run and walk (`scripts/creatures/fit-specs.json`) on its own body: its
 *  2.4 m a second plays the run near its pace, and the Pine's boss, drawn
 *  larger, walks at it. */
const heavyGaitSpeeds = { gallop: 2.8, stalk: 1.2 };

/** The same clips' speeds on the common's body in the heavy's posture at
 *  the heavy's size, which the warden's body keeps. */
const commonRigGaitSpeeds = { gallop: 2.9, stalk: 1.3 };

/** The heavy: a body of its own, burnt logs bound in iron over the
 *  Ashen's skin, on the common's rig, drawn at `heavyScale`
 *  (`scripts/creatures/ashen.py --kind heavy`). */
export const ashenHeavyFile: CreatureFile<HeavyClip> = {
    ...ashenFile,
    kind: ShadeKind.Breaker,
    file: "assets/creatures/ashen-heavy.glb",
    clips: Object.values(HeavyClip),
    looped: [HeavyClip.Idle, HeavyClip.Walk, HeavyClip.Gallop],
    drawScale: heavyScale,
    //  Its own body's points, measured on its painted eyes and chest
    //  embers (`ashen.py --kind heavy`'s body): its face stands high and
    //  forward of the head bone, as a gorilla's.
    eyesAtRest: new Vector3(0, 1.715, -0.19),
    sparksAtRest: [new Vector3(0, 1.705, -0.2)],
    height: 1.83,
    glowAtRest: new Vector3(0, 1.314, -0.19),
    eyeSockets: [
        [-0.03, 1.715, 0.195],
        [0.03, 1.715, 0.195],
    ],
    //  Its own body's map: logs bound in iron over the burnt skin.
    skin: "assets/creatures/ashen-heavy-skin.webp",
    eyePoint: firstBodyEyes,
    crack: undefined,
    //  The speeds its planted feet sweep back at at its size, as
    //  `test/creatures/ashenKinds.test.ts` measures them.
    gaitSpeeds: heavyGaitSpeeds,
};

/** A guardian: the heavy's file drawn at the guardian's scale over the
 *  heavy's, its feet's speeds scaled with it. */
export const ashenGuardianFile: CreatureFile<HeavyClip> = {
    ...ashenHeavyFile,
    kind: ShadeKind.Guardian,
    drawScale: heavyScale * guardianScale,
    gaitSpeeds: {
        gallop: heavyGaitSpeeds.gallop * guardianScale,
        stalk: heavyGaitSpeeds.stalk * guardianScale,
    },
};

/** The warden, the Pine's boss and the Heart's guardian: the common's body
 *  clad in bark bound to its bones, with a hollow in its chest holding an
 *  ember bed, a long pale skull and antlers, drawn at the warden's scale
 *  over the heavy's (`scripts/creatures/ashen.py --kind warden`). Its
 *  points are the script's `SOCKETS` and `GLOW` lines. */
export const ashenWardenFile: CreatureFile<WardenClip> = {
    ...ashenFile,
    kind: ShadeKind.Warden,
    file: "assets/creatures/ashen-warden.glb",
    clips: Object.values(WardenClip),
    looped: [WardenClip.Idle, WardenClip.Walk, WardenClip.Gallop],
    //  Between the skull's sockets, the script's `SOCKETS`.
    eyesAtRest: new Vector3(0, 1.64, -0.135),
    //  The long skull round its sockets.
    headReach: 0.22,
    sparksAtRest: [new Vector3(0, 1.64, -0.139)],
    //  The antlers' tips.
    height: 1.9,
    //  The ember bed's middle, in the hollow of its chest: the script's
    //  `GLOW`.
    glowAtRest: new Vector3(0, 1.14, -0.015),
    //  Set behind the socket paint. The far glow can reach the snout's edge.
    eyeSockets: [
        [-0.05, 1.64, 0.117],
        [0.05, 1.64, 0.117],
    ],
    //  Its own body's map, grey-brown wood, rather than the common's char.
    skin: "assets/creatures/ashen-warden-skin.webp",
    crack: undefined,
    //  Its ember bed burns brighter than a common's crack at every
    //  distance, most at range, so its chest reads by day against the
    //  fort's dark wall (est., for the play check).
    glowLight: { near: 2, far: 6 },
    //  Its kneel dulls its spark to 0.12, `kneelEmbers` in
    //  `src/pine/bossGlow.ts`: its embers cool from orange to a warm ash
    //  as they dull, red being the slam's warning.
    //  Full from half its spark, under the low of a wound's flicker.
    coal: { tint: [1.15, 0.95, 0.78], light: 0.12, full: 0.5 },
    //  Start pulling the lights clear of the cheeks up close and keep
    //  them clear of the brow across the yard.
    eyePoint: {
        metres: 0.13,
        rest: 1,
        far: 2,
        light: 4.8,
        pull: 0.16,
        pullFrom: [0, 4],
        pullTo: [40, 48],
        //  A white-hot middle in a deep orange edge: the common's yellow
        //  middle read as yellow-green against the night at its size.
        colours: { core: [1, 0.55, 0.2], edge: [0.9, 0.16, 0.01] },
        //  Through the kneel each keeps 7% of its light, under a common's
        //  eye at rest even with the far light, so the kneel reads spent.
        coal: 0.07,
        //  Stop growing before the two lights fill the bridge of the nose.
        hold: [14, 26],
    },
    //  Its ember bed's light off the hollow, about as wide as the bed at
    //  its size and hotter than a common's split (est., for the play
    //  check).
    card: { size: 2.2, light: 1.5 },
    drawScale: heavyScale * wardenScale,
    gaitSpeeds: {
        gallop: commonRigGaitSpeeds.gallop * wardenScale,
        stalk: commonRigGaitSpeeds.stalk * wardenScale,
    },
};

export const watcherFile: CreatureFile<WatcherClip> = {
    kind: ShadeKind.Watcher,
    file: "assets/creatures/watcher.glb",
    script: "scripts/creatures/watcher.py",
    prefix: "Watcher",
    clips: Object.values(WatcherClip),
    looped: [WatcherClip.Idle],
    //  In the hood's hollow, under its brow: the script's `EYES`.
    eyesAtRest: new Vector3(0, 2.18, -0.21),
    //  It strikes no blow and hunts no player, so it never burns.
    headReach: 0.3,
    hasSpark: false,
    height: 2.5,
};

/** Each kind's file. */
export const creatureFiles: Readonly<Record<BakedKind, CreatureFile>> = {
    [runnerKind]: ashenRunnerFile,
    [ShadeKind.Shade]: ashenFile,
    [ShadeKind.Watcher]: watcherFile,
    [ShadeKind.Caster]: ashenThrowerFile,
    [ShadeKind.Breaker]: ashenHeavyFile,
    [ShadeKind.Guardian]: ashenGuardianFile,
    [ShadeKind.Warden]: ashenWardenFile,
};
