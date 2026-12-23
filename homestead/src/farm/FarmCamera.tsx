import { useEffect, useMemo, useRef, useState } from "react";
import {
    CameraProjection,
    defaultDepthOfField,
    isMotionReduced,
    type LookPick,
    useQuery,
    useSettings,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import { Camera2D, Camera2DTrait } from "@spawnite/engine/2d";
import {
    createQuery,
    DownedTrait,
    Faction,
    findEntityUnderRay,
    Not,
    registerClickClaim,
    TargetableTrait,
    type Entity,
} from "@spawnite/engine/core";
import { diorama } from "@spawnite/engine/looks/diorama";
import { MathUtils } from "three";
import { EnemyTrait } from "../combat/enemyGroups";
import { HayknotVariant, hayknotVariants } from "../combat/hayknots";
import { isAnyEnemyAwake } from "./areas";
import { farmDaylight } from "./farmNight";
import { farmCameraPitch, useIsScreen } from "./prompt";

//  The diorama look takes the engine's default depth of field, Luminati's:
//  a near blur 1.5 times the far, and a sharp band 30% of the frame's
//  height. Gildhaven frames its square from further off; the farm's play
//  zoom fills the frame's foot with the meadow before the farmer, which
//  the reads found blurred into one mass. A near blur close to the far's
//  and a band 45% high keep the miniature's blur at the frame's top and
//  edges.
/** The diorama look, its near blur eased for the farm's play zoom, and
 *  its night the farm's. */
export const farmLook: LookPick = {
    base: diorama,
    daylight: farmDaylight,
    depthOfField: {
        ...defaultDepthOfField,
        nearScale: 1.15,
        tiltShift: { strength: 0.42, center: 0.5, height: 0.45, feather: 0.3 },
    },
    //  The diorama's lilac at 0.55 read over the farm's greens as a pale
    //  cut-out of the farmer. A fainter fill lets the trunk or the roof
    //  show through, and a two-pixel line in the HUD's gold keeps the
    //  shape at night.
    characterSilhouette: {
        fillOpacity: 0.15,
        outlineColor: "#f2c75c",
        outlineWidth: 2,
    },
};

//  The HUD's `max-sm:portrait` phone layout: a tablet held upright keeps
//  the wide framing.
const uprightQuery = "(orientation: portrait) and (max-width: 639px)";

//  The default fit spans the reference across the screen's short side:
//  a wide screen's height, an upright one's width. Upright, 239 shows
//  10 m across at the opening zoom, 5 m to each side: the least that
//  keeps a snap pea, which starts its warning 4 m off, and its pod in
//  view. Where no enemy stands, 163 draws the world 1.47 times larger,
//  3.4 m to each side, for the faces, goods and press points.
const fightReferenceHeight = 239;
const calmUprightReferenceHeight = 163;

//  Once, as the last enemy on the farm falls.
const easeSeconds = 1.5;

/** The reference the camera frames: the fight's while an enemy stands
 *  on the map or the screen is wide, the calm one upright where none
 *  does. A frame that shows more comes at once, before an enemy that
 *  comes back can reach the player, and one that shows less eases in.
 *  It never follows the distance to an enemy, so a fight's frame holds
 *  still. */
function useFramedReferenceHeight() {
    const isUpright = useIsScreen(uprightQuery);
    //  As the minimap's marks read them, so the training dummy is none.
    const isEnemyStanding = useQuery(EnemyTrait, Not(DownedTrait)).length > 0;
    const isReduced = useSettings(isMotionReduced);
    const target =
        isUpright && !isEnemyStanding
            ? calmUprightReferenceHeight
            : fightReferenceHeight;
    const [shown, setShown] = useState(target);
    const shownRef = useRef(target);
    useEffect(() => {
        const from = shownRef.current;
        const setShownReferenceHeight = (value: number) => {
            shownRef.current = value;
            setShown(value);
        };
        if (
            target >= from ||
            isReduced ||
            typeof requestAnimationFrame !== "function"
        ) {
            setShownReferenceHeight(target);
            return;
        }
        const start = performance.now();
        let frame = requestAnimationFrame(function ease() {
            const seconds = (performance.now() - start) / 1000;
            const eased = MathUtils.smoothstep(seconds, 0, easeSeconds);
            setShownReferenceHeight(Math.round(from + (target - from) * eased));
            if (eased < 1) frame = requestAnimationFrame(ease);
        });
        return () => cancelAnimationFrame(frame);
    }, [target, isReduced]);
    return Math.max(shown, target);
}

//  The skill row and the combo count stand at the frame's foot, so an
//  enemy south of the farmer, within the 5 to 7 m a hayknot notices from,
//  stood under them. While one is awake the focus stands south of the
//  farmer, far enough that the ground a snap pea notices from shows above
//  them. Cinemachine's Position Composer sets such a shift as a share of
//  the screen, its Screen Position, Unreal's spring arm as a socket
//  offset, and Godot's Camera3D as a `v_offset` in metres. Camera2D's
//  `offset` takes metres, so the shift is measured from the view: a
//  closer zoom or a shorter screen shows fewer metres above the same
//  pixels of HUD, and needs more. The camera's damping eases each change.

/** The lens's field of view and the height above the farmer it aims at,
 *  which the shift's sight lines run through. */
const farmFov = 28;
const farmAimHeight = 1;

/** Pixels the skill row takes at the screen's foot with its margin: a
 *  desktop's 72 px icons, the taller of the mouse's and the touch
 *  screen's rows. */
const skillRowPixels = 100;

/** The combo count's line over the row, its font a share of the height. */
const comboShare = 60 / 1080;

/** Metres south of the farmer kept clear of the HUD: where a snap pea
 *  notices, the nearest an enemy wakes from. */
const clearReach = hayknotVariants[HayknotVariant.SnapPea].noticeReach;

/** What the fight's shift is measured from. */
export interface FightView {
    /** Metres one screen height shows at the focus, square to the lens. */
    viewHeight: number;
    /** The screen's height in CSS pixels, which the HUD is sized in. */
    screenHeight: number;
    /** Degrees the lens looks down from level. */
    pitch: number;
}

/** Metres the frame's focus stands south of the farmer so that the ground
 *  `clearReach` south of them shows above the skill row and the combo
 *  count; 0 where it already does. */
export function measureFightFocusSouth({
    viewHeight,
    screenHeight,
    pitch,
}: FightView) {
    const tanHalf = Math.tan(MathUtils.degToRad(farmFov) / 2);
    const eye = viewHeight / 2 / tanHalf;
    const sin = Math.sin(MathUtils.degToRad(pitch));
    const cos = Math.cos(MathUtils.degToRad(pitch));
    //  The HUD's top edge in the lens's units, from -1 at the foot.
    const edge =
        (2 * (skillRowPixels / screenHeight + comboShare) - 1) * tanHalf;
    //  The ground point `south` metres from the focus, which aims
    //  `farmAimHeight` above it, stands `-south * sin - farmAimHeight * cos` up
    //  the screen and `eye - south * cos + farmAimHeight * sin` deep; the one on
    //  the edge has their ratio equal to `edge`.
    const south =
        (edge * (eye + farmAimHeight * sin) + farmAimHeight * cos) /
        (edge * cos - sin);
    return Math.max(0, clearReach - south);
}

const centred = [0, 0] as const;

/** Where the frame sits off the farmer: on them, or south of them while
 *  an enemy is awake, as the player's bar reads it. Read once a frame and
 *  kept to tenths of a metre, so a pinch makes a new offset only as the
 *  shift moves a tenth. */
function useFightOffset() {
    const world = useWorld();
    const south = useWorldRead(() => {
        if (!isAnyEnemyAwake(world)) return 0;
        const camera = world.queryFirst(Camera2DTrait)?.get(Camera2DTrait);
        if (!camera?.layout) return 0;
        const metres = measureFightFocusSouth({
            viewHeight: camera.layout.frameHeight / camera.pixelsPerMetre,
            //  Read here rather than watched: a resize measures the
            //  layout again, and this read with it.
            screenHeight: window.innerHeight,
            pitch: camera.livePitch,
        });
        return Math.round(metres * 10) / 10;
    });
    return useMemo(
        () => (south === 0 ? centred : ([0, -south] as const)),
        [south],
    );
}

const targets = createQuery(TargetableTrait);
const isStandingFoe = (entity: Entity) =>
    entity.get(TargetableTrait)?.faction === Faction.Hostile &&
    !entity.has(DownedTrait);

/** Leaves a tap or a click on a standing enemy or a training dummy to
 *  the attack and its aim, so it starts no walk. */
function useFoePressClaim() {
    const world = useWorld();
    useEffect(
        () =>
            registerClickClaim(
                world,
                (ray) =>
                    findEntityUnderRay(world, ray, {
                        query: targets,
                        accepts: isStandingFoe,
                    }) !== undefined,
            ),
        [world],
    );
}

//  The diorama's rig, as Larkmoor's square stands it: the diorama look's
//  page records Luminati's numbers.
/** The farm's camera, on every map. */
export function FarmCamera() {
    useFoePressClaim();
    return (
        <Camera2D
            projection={CameraProjection.Perspective}
            fov={farmFov}
            pitch={farmCameraPitch}
            //  Not `zoom`, whose change starts the player's pinch again.
            referenceHeight={useFramedReferenceHeight()}
            minZoom={0.71}
            //  The eye 20 m off, where Luminati's square stands 30, so
            //  the drawn farmer is about 157 px of 1080 and its face
            //  reads; Octopath frames about 115 and Eastward 145, each
            //  a figure of fewer texels. The map's range wins over
            //  these bounds, so it carries the same 0.71 to 2.5.
            zoom={1.5}
            maxZoom={2.5}
            orbit={{}}
            highGround={{ height: 3.2, pitch: 39 }}
            followHeight
            aimHeight={farmAimHeight}
            offset={useFightOffset()}
            dampingSeconds={0.2}
            //  Camera2D's look-ahead (0.26 s here before) shifted the
            //  focus with every turn, so the farmer never sat centred;
            //  off until the easing is polished.
            lookAheadSeconds={0}
            //  The outer forest reaches 34 m past the map's sides and
            //  44 m behind it, and the bounds' second axis runs north.
            //  The widest frame's top reaches far north at this pitch,
            //  so bounds near the map held its middle south and east,
            //  with the farmer at the west end in its top blur.
            bounds={{ min: [-56, -28], max: [56, 56] }}
            //  Stardew Valley's phone port walks to a tapped spot, as
            //  Roblox's ClickToMove does (from memory). A mouse's click
            //  swings instead while the sword is drawn, as SwordClick
            //  claims it.
            clickToWalk
        />
    );
}
