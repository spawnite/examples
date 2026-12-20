import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
    CameraProjection,
    defaultDepthOfField,
    isMotionReduced,
    type LookPick,
    useQuery,
    useSettings,
    useWorld,
} from "@spawnite/engine";
import { Camera2D } from "@spawnite/engine/2d";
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
import { farmDaylight } from "./farmNight";
import { farmCameraPitch } from "./prompt";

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

function subscribeToUpright(onChange: () => void) {
    //  A room, or a page with no matchMedia such as jsdom's, has no screen.
    if (typeof matchMedia !== "function") return () => undefined;
    const list = matchMedia(uprightQuery);
    list.addEventListener("change", onChange);
    return () => list.removeEventListener("change", onChange);
}

/** Whether a phone's screen is held upright. */
function useIsUprightScreen() {
    return useSyncExternalStore(
        subscribeToUpright,
        () =>
            typeof matchMedia === "function" &&
            matchMedia(uprightQuery).matches,
        () => false,
    );
}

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
    const isUpright = useIsUprightScreen();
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
            fov={28}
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
            aimHeight={1}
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
