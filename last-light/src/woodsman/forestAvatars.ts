import {
    CrouchWalkClip,
    PoseState,
    registerAvatar,
    registerClip,
    StrafeClip,
    type VrmBody,
} from "@spawnite/engine";
import {
    downedClip,
    downedSeconds,
    getUpClip,
    getUpSeconds,
} from "../deep/knockout";
import { HealItem, healClips } from "../deep/heals";
import { maxChopGroundOffset, maxWarpSlide } from "../gathering/bite";
import {
    chopClip,
    chopLastClip,
    chopClipSeconds,
    chopStrikeSeconds,
    chopStrokeFileSeconds,
    pickClip,
    pickLastClip,
} from "../gathering/resources";
import { keeperColorParts } from "../outfits/parts";

//  The lantern-keeper: an ochre waxed-canvas coat over a dark base, a small
//  sheepskin collar and a leather harness, so his coat sits just under the
//  sunlit field's value by day and his outline, not his colour, says
//  "person" at night (the look check's value band). A Tripo model rigged by
//  Meshy and turned into a VRM, served from public/assets; his rucksack
//  is a prop on his back (`woodsman/Pack.tsx`), his lantern on its hook. Every clip below is
//  keyed on his own rig, or fitted to it from the library, by the scripts
//  under scripts/woodsman.
export const lanternKeeperAvatar = "lantern-keeper";

//  His crouch walk in five other directions, the pack's own crouch walk
//  that way fitted as the forward one is, each stride set along its travel
//  (`fit-specs.json`), and the forward walk written backward for the back.
//  The crouched gait blends a clip registered under each of these
//  directions, so a side step or a backpedal steps on its own clip rather
//  than the forward walk turned. Forward-left and back-left have none: the engine
//  fills them from the forward, back and left steps, since the pack's own
//  clips that way lifted his right thigh through the revolver he holds low
//  crouched. Each declares the speed at which the engine's feet
//  stage holds its planted feet.
export const keeperCrouchDirections = {
    [CrouchWalkClip.ForwardRight]: [
        "keeper-crouch-walk-forward-right",
        1.111,
        1.75,
    ],
    [CrouchWalkClip.Left]: ["keeper-crouch-walk-left", 1.111, 1.09],
    [CrouchWalkClip.Right]: ["keeper-crouch-walk-right", 1.111, 0.85],
    [CrouchWalkClip.BackRight]: ["keeper-crouch-walk-back-right", 1.111, 1.48],
    [CrouchWalkClip.Back]: ["keeper-crouch-walk-back", 1.111, 1.8],
} as const satisfies Partial<
    Record<CrouchWalkClip, readonly [string, number, number]>
>;

//  Each of his own gaits plays at the speed its planted feet keep: his
//  jog 3.801 m/s, the loop's travel as scripts/motion-fit/fit.py paces it, and
//  his run 6.31, the bought sprint's
//  8.18 cut to 0.772 of its stride by scripts/woodsman/fit.py. His crouch walk,
//  the bought pack's fitted by the same script, plants at 1.8 m/s on
//  average, so it plays at 0.83 of its rate at his crouch's 1.5 m/s.
//  His side jogs, backpedal and aimed walk take the planted speeds
//  packages/assets/scripts/retarget-clips.py reads off his feet, since
//  the engine misreads a side step's crossing feet.
export const keeperClipSpeeds = {
    "crouch-walk": 1.8,
    jog: 3.801,
    run: 6.31,
    walk: 1.98,
    "strafe-left": 2.62,
    "strafe-right": 2.62,
    backpedal: 2.25,
    "walk-strafe-left": 1.4,
    "walk-strafe-right": 1.4,
    "walk-backpedal": 1.05,
    ...Object.fromEntries(
        Object.entries(keeperCrouchDirections).map(([clip, [, , speed]]) => [
            clip,
            speed,
        ]),
    ),
};

// ponytail: The engine cannot compose a pose writer's bound with its
// measured clip reach yet. Drop this sum once a pose writer can declare
// its own bound. Until then, add the chop's maximum diagonal displacement
// and 0.08 m of reaction kicks to the clips' measured 2.98 m.
// Round up to the next centimetre because the clip reading is rounded.
const keeperHitZoneReach =
    Math.ceil(
        (2.98 + Math.hypot(maxWarpSlide, maxChopGroundOffset) + 0.08) * 100,
    ) / 100;

export const keeperAvatarBody = {
    path: "assets/forest/lantern-keeper.vrm",
    scale: 1,
    hitZoneReach: keeperHitZoneReach,
    //  The sun's cascades draw a simplified copy of his mesh, and every pass
    //  another past about 12 m, as other players see him.
    simplified: { sunShadow: true, far: true },
    //  The gaze turn, which his head takes only off the camera's lock.
    //  The lock never lets go in this game, so the aim offset carries his
    //  look at rest (`game.ts`); another player's keeper follows that
    //  player's look either way.
    headTurn: { followLook: true },
    clipSpeeds: keeperClipSpeeds,
    //  His coat's parts an outfit colours (`outfits/parts.ts`).
    colorParts: keeperColorParts,
    //  His coat's skirt swings on eight chains of spring bones
    //  (scripts/woodsman/skirt.py and springs.ts), held off his thighs by
    //  the file's capsules and off his arms by these, the sleeves' and the
    //  fist's radii.
    armColliders: {
        radii: { upperArm: 0.07, lowerArm: 0.06, hand: 0.05 },
        bonePrefix: "Skirt",
    },
} satisfies VrmBody;

registerAvatar(lanternKeeperAvatar, keeperAvatarBody);

//  His idle, 7.5 s, keyed by scripts/woodsman/clips.py over the library's
//  Idle_Loop on his rig, slowed to two breaths and turned square: each
//  breath lifts his shoulders 3 cm, his weight goes onto his left foot and
//  back with the hips 5 cm across, he glances 26 degrees to
//  his left, and his free left forearm comes up through the shift. Arc
//  Raiders' and Hunt's idles keep a standing body alive with a breath, a
//  shift and a glance, not a gesture (from memory). A held pose takes what
//  its parts take of it (`weapons/keeperHolds.ts`). A pose clip plays for
//  every avatar, and he is the game's only one. Its hips stand square at
//  the first key, where his raised poses were keyed over the engine's
//  idle, 13.3 degrees to his right: his chest spends that turn of the
//  spine's cap at rest, so the stance shortens his raised reach to the
//  right (`spawnite model check` prints the figure).
registerClip(PoseState.Idle, "assets/forest/keeper-idle.vrma", {
    stanceYawRadians: -0.0009,
});

//  His hatchet strokes are a take NVIDIA Kimodo generated, fitted to his
//  rig for the diagonal hold of woodsman/fittedHolds.ts, as their catalog
//  rows say. His pick strokes are the bought pack's Mining_Loop, fitted by
//  scripts/woodsman/packStroke.py: the pack's body and the wrist's path,
//  his arm solved inside its joint ranges round one grip on the tool. Each
//  plays on one beat, so the pick's strike mark is the chop's: the edge or
//  point meets the bark or stone at the strike mark, where
//  `woodsman/chopWarp.ts` turns him to meet it (the props page gives the
//  measured contact, and test/woodsman/chopContact.test.ts holds the
//  hatchet's). A stroke another
//  swing may follow plays to the end of the hold on its opening pose,
//  `chopChainSeconds` past its swing, where the chop's file ends. Each
//  length lets the room end a play that names no end of its own.
//  Each last stroke, as the swing that fells a tree or breaks a rock
//  plays it, is the stroke to its hit, then down into the carry, since no
//  swing follows, and plays its file whole, 3 s.
for (const [clip, file, lengthSeconds] of [
    [chopClip, "keeper-chop", chopStrokeFileSeconds],
    [chopLastClip, "keeper-chop-last", chopClipSeconds],
    [pickClip, "keeper-pick", chopClipSeconds],
    [pickLastClip, "keeper-pick-last", chopClipSeconds],
] as const)
    registerClip(clip, `assets/forest/${file}.vrma`, {
        lengthSeconds,
        marks: { strike: chopStrikeSeconds },
    });

//  His jump is the library's UAL1 jump, the engine's own, fitted to his rig
//  by scripts/woodsman/fit.py (`fit-specs.json`): from 0.1 s, so it opens
//  on the push, his feet kept over his stand and its arms pulled in to at
//  most 31 degrees out, inside the pack's sides. The engine picks it as his
//  feet leave the ground and holds its last pose, the legs reaching down,
//  to the touch. The library has no running jump, so his running jump is
//  the same fit under its own file, as the engine serves both from one.
registerClip(PoseState.Jump, "assets/forest/keeper-jump.vrma", {
    lengthSeconds: 1.233,
});
registerClip(PoseState.RunJump, "assets/forest/keeper-run-jump.vrma", {
    lengthSeconds: 1.233,
});
//  His landing is the library's UAL1 landing, fitted the same way: its
//  first 0.9 s played in half a second, where the game holds a landing, as
//  Valheim's and Fortnite's short landings do (from memory). The knees give
//  0.25 m by 0.12 s, half the library's give, the chest folds 0.6 of its
//  lean and the arms come in, and he stands by 0.5 s. It starts at the
//  touch, so it carries no touch mark.
registerClip(PoseState.Land, "assets/forest/keeper-land.vrma", {
    lengthSeconds: 0.5,
});

//  His jog is a take NVIDIA Kimodo generated, fitted to his rig by
//  scripts/motion-fit/fit.py (`specs/jog.json`): two steps in 0.8 s, 148
//  a minute at the jog of `movement/speeds.ts`, against the sprint's 178,
//  with the trunk's lean of his earlier keyed jog. It plays at 0.99 of
//  its pace; the library's jog plants at 5.4 m/s, 0.69 of its pace at
//  3.75. His run is the library's UAL1 sprint fitted to the sprint's
//  6.25 by scripts/woodsman/fit.py (`fit-specs.json`): its stride cut to
//  0.772 at its own cadence, its rise, lift, twist and forward lean brought
//  in, and his keyed run's arms laid over it to clear the pack, so it plays
//  at 0.99 of its pace.
registerClip(PoseState.Jog, "assets/forest/keeper-jog.vrma", {
    lengthSeconds: 0.8,
});
registerClip(PoseState.Run, "assets/forest/keeper-run.vrma", {
    lengthSeconds: 0.667,
});

//  His side jogs and backpedal, and his aimed walk in four directions,
//  keyed by scripts/woodsman/clips.py: at the jog and the aimed walk of
//  `movement/speeds.ts` the side jogs and backpedal play at their own pace,
//  0.8 s a loop, the aimed walk and its side steps at 0.87 to 0.88, and the
//  aimed backpedal at 1. No CC0 set steps sideways or back at these paces with
//  planted feet.
const ownStrafes = {
    [StrafeClip.Left]: ["keeper-strafe-left", 0.8],
    [StrafeClip.Right]: ["keeper-strafe-right", 0.8],
    [StrafeClip.Backpedal]: ["keeper-backpedal", 0.8],
    [StrafeClip.WalkLeft]: ["keeper-walk-strafe-left", 0.733],
    [StrafeClip.WalkRight]: ["keeper-walk-strafe-right", 0.733],
    [StrafeClip.WalkBackpedal]: ["keeper-walk-backpedal", 0.733],
} as const;
registerClip(PoseState.Walk, "assets/forest/keeper-walk.vrma", {
    lengthSeconds: 0.733,
});
for (const [clip, [file, lengthSeconds]] of Object.entries(ownStrafes))
    registerClip(clip, `assets/forest/${file}.vrma`, { lengthSeconds });

//  His crouch, the bought pack's low crouch fitted by
//  scripts/woodsman/fit.py (`fit-specs.json`): the hips 0.32 m under his
//  stand, where his crouched hit zones read them, the spine at 0.6 of the
//  pack's pitch in the idle and 0.5 in the walk with the head lifted, so his
//  head stands at three quarters of his standing height or more, and the
//  elbows bent. The walk plays 1.8 times the pack's rate with 1.3 times its
//  stride, two steps in 1.11 s, planted at 1.8 m a second.
registerClip(PoseState.CrouchWalk, "assets/forest/keeper-crouch-walk.vrma", {
    lengthSeconds: 1.111,
});
registerClip(PoseState.CrouchIdle, "assets/forest/keeper-crouch-idle.vrma", {
    stanceYawRadians: -0.0965,
});

for (const [clip, [file, lengthSeconds]] of Object.entries(
    keeperCrouchDirections,
))
    registerClip(clip, `assets/forest/${file}.vrma`, { lengthSeconds });

//  His knockout, keyed on his own rig by the same script, as his weapon
//  clips are, so the fixed sheet measures the file he plays: the knees give
//  at 0.15 s, he is on them by 0.3 s, pitches forward onto his front by
//  0.95 s and holds there, the face turned to the side, the right arm flung
//  ahead and the left along his side, so a knocked-out player reads as down
//  from every side. `knockoutRespawn` holds it while he is down.
registerClip(downedClip, "assets/forest/keeper-downed.vrma", {
    lengthSeconds: downedSeconds,
});

//  His get-up from where he lay, which a revive plays: the length holds him
//  still to its end.
registerClip(getUpClip, "assets/forest/keeper-get-up.vrma", {
    lengthSeconds: getUpSeconds,
});

//  His heals' clips, the bought packs' wrap and drink (`deep/heals.ts`).
registerClip(
    healClips[HealItem.Bandage].name,
    "assets/forest/keeper-bandage.vrma",
    { lengthSeconds: healClips[HealItem.Bandage].seconds },
);
registerClip(
    healClips[HealItem.Tonic].name,
    "assets/forest/keeper-drink.vrma",
    { lengthSeconds: healClips[HealItem.Tonic].seconds },
);
