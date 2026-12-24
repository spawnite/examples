import { measureLength } from "@spawnite/engine/core";
import {
    MathUtils,
    Vector2,
    Vector3,
    Plane,
    Raycaster,
    type Camera,
} from "three";
import { plateau } from "../../land/layout";
import {
    buyRadius,
    marketSpots,
    paymentMargin,
    type MarketSpot,
} from "../layout";

export function readFrameHeight(aspect: number) {
    return aspect < 1
        ? Math.max(16.8, 9.6 / aspect)
        : Math.max(11.4, 27.8 / aspect);
}

interface FollowOptions {
    x: number;
    z: number;
    deltaSeconds: number;
    isMoving: boolean;
    offer?: MarketSpot;
    aspect?: number;
    /** Leave it out while the shore isn't for sale yet. The view pans only
     * from a shore that was on offer to one that is open. */
    isShoreOpen?: boolean;
}

interface Reach {
    west: number;
    east: number;
}

const homeReach = {
    portrait: { west: -19, east: -9.2 },
    landscape: { west: -14.4, east: -14 },
};
// On a sideways phone the Friends and upgrade buttons occupy the
// left edge. Keep the whole freezer to their right from the case.
const openLandscape: Reach = { west: -19.5, east: 1 };

/** How far the view's middle travels. An upright screen stops with the
 * freezer or the last tray and the body beside it inside the frame. */
function readReach(aspect: number, isShoreOpen?: boolean): Reach {
    const portrait = aspect < 1;
    if (!isShoreOpen)
        return portrait ? homeReach.portrait : homeReach.landscape;
    if (!portrait) return openLandscape;
    const half = (readFrameHeight(aspect) * aspect) / 2;
    return { west: -27.55 + half, east: 13.6 - half };
}

/** The place an upright view leans toward. It is the till on the home side,
 * and the middle of the new aisle once the player walks over. */
function readLean(x: number, isShoreOpen?: boolean) {
    const till = -12.7;
    if (!isShoreOpen) return till;
    // At the freezer, leave room for the outer wall and the two counts.
    if (x < -20)
        return MathUtils.lerp(-22.9, till, MathUtils.smoothstep(x, -23, -20));
    return MathUtils.lerp(till, 4, MathUtils.smoothstep(x, -9, 1));
}

const halfLifeSeconds = 0.12;
const glanceSeconds = 0.6;

// The view follows the wave out, rests on the finished coast, then comes
// back to the player.
const panOutSeconds = 1.7;
const panBackSeconds = 1;
export const panSeconds = panOutSeconds + 0.8 + panBackSeconds;

function readPan(seconds: number) {
    return Math.min(
        MathUtils.smootherstep(seconds, 0, panOutSeconds),
        1 -
            MathUtils.smootherstep(
                seconds,
                panSeconds - panBackSeconds,
                panSeconds,
            ),
    );
}

/** Camera2D takes screen right and up, so south is negative here.
 * Keep a glance separate from following to avoid moving the dead zone. */
export function createFraming() {
    const centre = new Vector2(-14.2, 0);
    const focus = centre.clone();
    const glance = new Vector2();
    let previousPortrait: boolean | undefined;
    let previous: MarketSpot | undefined;
    let elapsed = glanceSeconds;
    let wasShoreOpen: boolean | undefined;
    let panning = panSeconds;
    let pan = 0;
    return {
        focus,
        follow({
            x,
            z,
            deltaSeconds,
            isMoving,
            offer,
            aspect = 1,
            isShoreOpen,
        }: FollowOptions) {
            const portrait = aspect < 1;
            const turned =
                previousPortrait !== undefined && previousPortrait !== portrait;
            previousPortrait = portrait;
            const { west, east: farEast } = readReach(aspect, isShoreOpen);
            const ease = turned
                ? 1
                : MathUtils.damp(
                      0,
                      1,
                      Math.LN2 / halfLifeSeconds,
                      deltaSeconds,
                  );
            // Look across the aisle from the grove. At the lime display
            // players can see the shopper walk the whole way to the till.
            const east = portrait
                ? MathUtils.clamp(readLean(x, isShoreOpen), x - 1.9, x + 2.5)
                : MathUtils.clamp(centre.x, x - 1.5, x + 1.5);
            // An upright view leans to the pier, off the empty south beach.
            const top = portrait ? 2.6 : 1;
            const north = portrait
                ? 2.2 - 0.23 * z
                : MathUtils.clamp(centre.y, -z - 1, -z + 1);
            centre.x +=
                (MathUtils.clamp(east, west, farEast) - centre.x) * ease;
            centre.y += (MathUtils.clamp(north, -1, top) - centre.y) * ease;
            if (previous && offer && previous !== offer) {
                elapsed = 0;
                glance
                    .set(offer[0], -offer[1])
                    .sub(centre)
                    .clampLength(0, portrait ? 0.36 : 1);
            }
            previous = offer;
            elapsed =
                isMoving || turned
                    ? glanceSeconds
                    : Math.min(glanceSeconds, elapsed + deltaSeconds);
            focus.copy(centre);
            if (elapsed < glanceSeconds) {
                focus.addScaledVector(
                    glance,
                    MathUtils.smoothstep(
                        1 - Math.abs((2 * elapsed) / glanceSeconds - 1),
                        0,
                        1,
                    ),
                );
                focus.x = MathUtils.clamp(focus.x, west, farEast);
                focus.y = MathUtils.clamp(focus.y, -1, top);
            }
            // Only a player standing by the price watches the coast rise.
            // A friend at work across the market keeps their own view.
            if (wasShoreOpen === false && isShoreOpen && !isMoving) {
                const [shoreX, shoreZ] = marketSpots.shore;
                if (
                    measureLength(x - shoreX, z - shoreZ) <=
                    buyRadius + paymentMargin
                )
                    panning = 0;
            }
            wasShoreOpen = isShoreOpen;
            if (isMoving || turned) panning = panSeconds;
            if (panning < panSeconds) {
                panning = Math.min(panSeconds, panning + deltaSeconds);
                pan = ((portrait ? 6 : -1) - centre.x) * readPan(panning);
            } else pan -= pan * ease;
            focus.x += pan;
        },
    };
}

interface StepOptions {
    camera: Camera;
    rect: Pick<DOMRect, "left" | "top" | "width" | "height">;
    pointer: Pick<PointerEvent, "clientX" | "clientY">;
    feet: Pick<Vector3, "x" | "z">;
}

const ground = new Plane(new Vector3(0, 1, 0), -plateau);
export function readGroundStep({ camera, rect, pointer, feet }: StepOptions) {
    const aim = new Vector2(
        (2 * (pointer.clientX - rect.left)) / rect.width - 1,
        1 - (2 * (pointer.clientY - rect.top)) / rect.height,
    );
    const ray = new Raycaster();
    ray.setFromCamera(aim, camera);
    const point = ray.ray.intersectPlane(ground, new Vector3());
    return point ? aim.set(point.x - feet.x, feet.z - point.z) : aim.set(0, 0);
}
