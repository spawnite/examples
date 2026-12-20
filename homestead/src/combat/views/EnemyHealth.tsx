import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import { type Camera, type Group, Vector3, type Vector3Like } from "three";
import {
    Anchor,
    Bar,
    HealthTrait,
    Panel,
    PanelVariant,
    readTrait,
    useEntity,
    useWorldRead,
} from "@spawnite/engine";
import { HayknotTrait, HayknotVariant, type HayknotState } from "../hayknots";

/** Where an enemy's bar stands, in metres over its feet just over its
 *  head, and the track's size: shorter than the player's own bar, so two
 *  enemies side by side never overlap, and a long one for the boss. */
interface EnemyBarPlace {
    height: number;
    track: string;
    /** Screen pixels the bar's centre stands over the top of the enemy's
     *  tallest frame at every zoom, where `height` is that top's metres
     *  up its sprite, which takes the camera's turn. */
    clearPixels?: number;
    /** Classes over the pane's own, such as room to the screen's edge. */
    paneClass?: string;
}

const smallTrack = "h-1.5 w-14";

/** Each enemy's bar. The training dummy takes no health and shows none. */
const barPlaces: Record<
    Exclude<HayknotVariant, HayknotVariant.Dummy>,
    EnemyBarPlace
> = {
    [HayknotVariant.SnapPea]: { height: 1.1, track: smallTrack },
    //  The tips of its pod opened to snap, 77 px at 59 / 1.15 px a metre.
    //  Half the bar and its outline over them.
    [HayknotVariant.PurpleSnapPea]: {
        height: 1.5,
        track: smallTrack,
        clearPixels: 7,
    },
    [HayknotVariant.Scarecrow]: { height: 2.0, track: smallTrack },
    [HayknotVariant.LongRail]: { height: 2.1, track: smallTrack },
    //  An upright phone, 393 px wide, takes a shorter track, and the pane
    //  keeps 8 px of air past the outline wherever the screen's edge stops
    //  it.
    [HayknotVariant.ScarecrowBoss]: {
        height: 3.3,
        track: "h-2 w-40 max-sm:portrait:w-28",
        paneClass: "px-2.5",
    },
};

/** An enemy's pane: its bar's 2 px outline, which draws past the bar's
 *  box, so the bars the layout keeps apart keep apart by their outlines. */
export const enemyPaneClass = "p-0.5";

/** A red no colour of the player's own bar or a combo level shares. */
const enemyColor = "#e0483a";

/** Screen pixels between the view's top edge and the bar's centre: half
 *  the boss's bar and its outline, and a little air. */
const topMargin = 12;

const eye = new Vector3();
const right = new Vector3();
const ray = new Vector3();
const normal = new Vector3();
const base = new Vector3();
const point = new Vector3();

/** What `readRowHeight` takes: the vertical line through `at`, and a
 *  screen row, from -1 at the view's bottom to 1 at its top. */
export interface RowOptions {
    at: Readonly<Vector3Like>;
    row: number;
}

const rowAt: RowOptions = { at: base, row: 0 };

/** The height on the vertical line through `at` that the camera draws on
 *  `row`, or infinity for a line behind the camera. */
export function readRowHeight(camera: Camera, { at, row }: RowOptions): number {
    camera.getWorldPosition(eye);
    camera.getWorldDirection(ray);
    const depth = (at.x - eye.x) * ray.x + (at.z - eye.z) * ray.z;
    if (depth <= 0) return Number.POSITIVE_INFINITY;
    //  The points drawn on one screen row lie on a plane through the eye
    //  that holds the camera's right and the ray through that row.
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    ray.set(0, row, 0.5).unproject(camera).sub(eye);
    normal.crossVectors(right, ray);
    if (Math.abs(normal.y) < 1e-6) return Number.POSITIVE_INFINITY;
    return (
        eye.y -
        (normal.x * (at.x - eye.x) + normal.z * (at.z - eye.z)) / normal.y
    );
}

/** What `EnemyHealth` takes: the metres the enemy's frame now draws it
 *  off the ground, which lift its bar with it, such as the boss's hop. */
interface EnemyHealthProps {
    readLift?: (knot: HayknotState) => number;
}

//  Hades and Diablo IV draw a bar over each foe once the fight reaches it.
//  An enemy that stands untouched shows none, so the farm keeps its look.
/** The health an enemy has left over its head, from the moment it notices
 *  the player or takes a hit until it falls. The engine takes a felled
 *  enemy's entity away, and the bar with it. */
export function EnemyHealth({ readLift }: EnemyHealthProps) {
    const entity = useEntity();
    const place = useRef<Group>(null);
    const lifted = useRef(0);
    const clearPixels = useRef(0);
    const placed = useRef(Number.NaN);
    const shown = useWorldRead(() => {
        const health = readTrait(entity, HealthTrait);
        const knot = readTrait(entity, HayknotTrait);
        if (!health || !knot || knot.variant === HayknotVariant.Dummy)
            return null;
        const isEngaged = health.current < health.maximum || knot.isNoticing;
        return isEngaged
            ? {
                  value: health.current,
                  maximum: health.maximum,
                  variant: knot.variant,
                  lift: readLift?.(knot) ?? 0,
              }
            : null;
    });
    //  A close camera, such as a phone's held sideways at the nearest zoom,
    //  would draw the boss's bar over the top of the view: it comes down
    //  only as far as keeps it in, over the hat if it must. A bar that
    //  clears a frame's top by pixels does so at every zoom.
    useFrame(({ camera, size }) => {
        const group = place.current;
        if (!group?.parent) return;
        group.parent.getWorldPosition(base);
        rowAt.row = 1 - (2 * topMargin) / size.height;
        const top = readRowHeight(camera, rowAt) - base.y;
        let wanted = lifted.current;
        if (clearPixels.current > 0) {
            point
                .setFromMatrixColumn(camera.matrixWorld, 1)
                .multiplyScalar(wanted)
                .add(base)
                .project(camera);
            rowAt.row = point.y + (2 * clearPixels.current) / size.height;
            const cleared = readRowHeight(camera, rowAt) - base.y;
            if (Number.isFinite(cleared)) wanted = cleared;
        }
        placed.current = Math.min(wanted, top);
        group.position.y = placed.current;
    });
    if (!shown) return null;
    const {
        height,
        track,
        clearPixels: pixels = 0,
        paneClass = "",
    } = barPlaces[shown.variant];
    lifted.current = height + shown.lift;
    clearPixels.current = pixels;
    return (
        <group
            ref={place}
            position={[
                0,
                Number.isNaN(placed.current) ? lifted.current : placed.current,
                0,
            ]}
        >
            {/*  The boss stands by the screen's edge on an upright phone. */}
            <Panel
                anchor={Anchor.At}
                variant={PanelVariant.Bare}
                keepOnScreen
                keepApart
                className={`${enemyPaneClass} ${paneClass}`}
            >
                <Bar
                    label="Enemy health"
                    value={shown.value}
                    maximum={shown.maximum}
                    color={enemyColor}
                    classNames={{
                        track: `${track} rounded-none bg-[#1b120a]/80 outline-2 outline-[#1b120a]`,
                        fill: "rounded-none",
                    }}
                />
            </Panel>
        </group>
    );
}
