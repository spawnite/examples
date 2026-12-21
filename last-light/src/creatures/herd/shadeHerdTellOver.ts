import {
    castShape,
    CharacterCapsuleTrait,
    createDrawnHitZones,
    createQuery,
    defaultCharacterCapsule,
    HitZonesTrait,
    isLocallyControlled,
    measureShotDistance,
    ModelTrait,
    overlapShape,
    readDrawnHitZones,
    readDrawnPose,
    sphere,
    TransformTrait,
    type useWorld,
    type CastShapeOptions,
    type OverlapShapeOptions,
    type DrawnPose,
    type HitZone,
    type ShotTest,
    type SphereShape,
    type Entity,
    type World,
} from "@spawnite/engine";
import { type Camera, Quaternion, Ray, Vector3 } from "three";
import { ShadeTrait } from "../../night/shades";
import { biteStandOff, strikeSlack } from "../../night/claw";
import { CastingTrait } from "@spawnite/engine/abilities";
import { drawnShades } from "../anchors";
import type { CreatureFile } from "../kinds";
import { eyesCard, measureEyesWide, readEyesSize } from "../shadeMaterials";
import { isAshenModelled } from "../ashenDraw";
import type { Drawn } from "./shadeHerdDrawn";
import { readShove } from "./shadeHerdKnock";

/** Metres from its target within which a tell draws over the target's
 *  body: strike reach and a stride. */
export const tellOverReach = Math.max(3, biteStandOff + strikeSlack + 0.6);

/** The page's own player's character `drawn` winds up on, within
 *  `tellOverReach`; null for a tell aimed at anyone else. */
export function findTellTarget(drawn: Drawn): Entity | null {
    const target = drawn.entity.isAlive()
        ? drawn.entity.get(CastingTrait)?.target
        : null;
    if (!target || !isLocallyControlled(target)) return null;
    const feet = target.get(TransformTrait)?.position;
    return feet && feet.distanceTo(drawn.feet) <= tellOverReach ? target : null;
}

/** The camera the herd draws for, the rows of its drawing buffer, and the
 *  frame's clock. */
export interface View {
    camera: Camera;
    rows: number;
    elapsedSeconds: number;
}

//  The camera's sweep to one of a creature's eyes, written in place: the
//  creature itself and its target, the player, are never cover.
const passedBodies: Entity[] = [];
const eyesSweep: CastShapeOptions = {
    shape: sphere({ radius: 0.01 }),
    from: new Vector3(),
    direction: new Vector3(),
    maxDistance: 0,
    ignore: passedBodies,
};
const eyesOverlap: OverlapShapeOptions = {
    shape: eyesSweep.shape,
    position: new Vector3(),
    ignore: passedBodies,
};
/** The spheres the sweep takes, by their radius in whole centimetres, so
 *  a tell's swell builds no new shape each frame. */
const sweepSpheres = new Map<number, SphereShape>();
//  A character's body and its zones as the sweep's sphere grows them,
//  and its pose where the page draws it, written in place.
const grownZones: HitZone[] = [];
const grownBody = { radius: 0, height: 0 };
const drawnPose: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};
const bodyTest: ShotTest = {
    ray: new Ray(),
    range: 0,
    feet: drawnPose.position,
    body: grownBody,
    zones: grownZones,
    facing: drawnPose.rotation,
};
const zoned = createQuery(HitZonesTrait);
//  The creatures that wear their model, which hold no `HitZonesTrait`: the
//  engine judges them on their bones, which `readDrawnHitZones` reads.
const worn = createQuery(ShadeTrait, ModelTrait);
const wornZones = createDrawnHitZones();
/** Metres a worn body's limbs reach past its movement capsule, for the
 *  cheap test before its zones are read: the thrower's spread arms, about
 *  0.9 m from its middle at its draw scale, past its 0.4 m capsule. */
const wornReach = 0.7;
//  A sweep against a body's zones in world metres, written in place.
const worldZones: HitZone[] = [];
const worldTest: ShotTest = {
    ray: bodyTest.ray,
    range: 0,
    feet: new Vector3(),
    body: { radius: 0, height: 0 },
    zones: worldZones,
    zonesOnly: true,
};
/** Whether the camera's left eye and its right eye pass, 1 or 0. */
const eyesPassed: [number, number] = [0, 0];
const cardMiddle = new Vector3();
const cardRight = new Vector3();
const cardForward = new Vector3();
const cardEye = new Vector3();

/** Which of `drawn`'s eyes at `eyes` the over-draw may draw over
 *  `target`, the page's own player's body: the camera's left eye and its
 *  right, 1 or 0, written in place, or null where neither may. An eye
 *  passes where a sphere as wide as the eye, swept from the camera to it,
 *  meets nothing but that body: no wall, trunk or ground, and no other
 *  character's body or hit zone where the page draws it. The sweep holds
 *  the whole cone the camera sees the eye through, so it gives up an eye
 *  a little early near an edge rather than draw it over cover. */
export function findEyesPassed(
    world: ReturnType<typeof useWorld>,
    drawn: Drawn,
    target: Entity,
    view: View,
    eyes: Vector3,
    heat: number,
    spec: CreatureFile,
) {
    const { camera, rows } = view;
    const eye = camera.position;
    camera.matrixWorld.extractBasis(cardRight, cardMiddle, cardForward);
    cardRight.normalize();
    //  Metres before the camera, along its view.
    const depth = cardEye.subVectors(eye, eyes).dot(cardForward.normalize());
    const half =
        measureEyesWide(
            depth,
            camera.projectionMatrix.elements[5],
            rows,
            heat,
            readEyesSize(spec),
        ) / 2;
    //  The card stands a few centimetres toward the camera, as the shader
    //  pulls it.
    const pull = Math.min(0.05, depth * 0.5);
    cardMiddle.lerpVectors(eyes, eye, depth > 0 ? pull / depth : 0);
    const reach = Math.ceil(eyesCard.reach * half * 100);
    let shape = sweepSpheres.get(reach);
    if (!shape) {
        shape = sphere({ radius: reach / 100 });
        sweepSpheres.set(reach, shape);
    }
    eyesSweep.shape = shape;
    passedBodies.length = 0;
    passedBodies.push(target, drawn.entity);
    for (const [side, sign] of [
        [0, -1],
        [1, 1],
    ] as const) {
        cardEye
            .copy(cardMiddle)
            .addScaledVector(cardRight, sign * eyesCard.middle * half);
        eyesPassed[side] = isEyeInView(world, view, cardEye, reach / 100)
            ? 1
            : 0;
    }
    return eyesPassed[0] + eyesPassed[1] > 0 ? eyesPassed : null;
}

/** Whether the sweep of `radius` from the view's camera to `point`
 *  meets nothing but the bodies it passes: cover, a character's capsule,
 *  or a character's hit zone as the page draws it, each grown by the
 *  sweep's radius. */
function isEyeInView(
    world: ReturnType<typeof useWorld>,
    { camera, elapsedSeconds }: View,
    point: Vector3,
    radius: number,
) {
    const eye = camera.position;
    const { ray } = bodyTest;
    ray.origin.copy(eye);
    eyesOverlap.position = eye;
    const range = ray.direction.subVectors(point, eye).length();
    if (range === 0) return true;
    ray.direction.divideScalar(range);
    eyesSweep.from = ray.origin;
    eyesSweep.direction = ray.direction;
    eyesSweep.maxDistance = range;
    //  A sweep that starts in a collider leaves it unmet, as a move out
    //  of a wall should, so the start is read on its own first.
    eyesOverlap.shape = eyesSweep.shape;
    if (
        overlapShape(world, eyesOverlap).length > 0 ||
        castShape(world, eyesSweep)
    )
        return false;
    //  A character's parts past its capsule, such as a watcher's hood,
    //  stand in its hit zones, which no collider holds; its body counts
    //  again where the page draws it, which a stagger moves off its
    //  collider.
    bodyTest.range = range;
    for (const entity of world.query(zoned)) {
        if (passedBodies.includes(entity)) continue;
        const zones = entity.get(HitZonesTrait);
        if (!zones?.length) continue;
        if (!readDrawnPose(world, entity, drawnPose)) continue;
        //  A creature where its herd draws it, its stagger included.
        //  A herd that has not drawn this frame yet draws its stagger's
        //  clock as it stands.
        const shown = drawnShades.get(entity);
        if (shown) {
            if (shown.shovedAtSeconds !== elapsedSeconds) readShove(shown, 0);
            drawnPose.position.x += shown.shoveX;
            drawnPose.position.z += shown.shoveZ;
        }
        const body =
            entity.get(CharacterCapsuleTrait) ?? defaultCharacterCapsule;
        grownBody.radius = body.radius + radius;
        grownBody.height = body.height + radius * 2;
        grownZones.length = 0;
        for (const zone of zones)
            grownZones.push({ ...zone, radius: zone.radius + radius });
        if (measureShotDistance(bodyTest) < Infinity) return false;
    }
    return !isWornInView(world, radius);
}

/** Whether a creature wearing its model stands in the sweep `bodyTest`
 *  holds, its zones grown by `radius`, where the page draws it: first its
 *  capsule grown by its limbs' reach, which costs little, then its zones,
 *  which a read from its records costs tens of microseconds. */
function isWornInView(world: World, radius: number) {
    for (const entity of world.query(worn)) {
        if (passedBodies.includes(entity) || !isAshenModelled(entity)) continue;
        if (!readDrawnPose(world, entity, drawnPose)) continue;
        const body =
            entity.get(CharacterCapsuleTrait) ?? defaultCharacterCapsule;
        grownBody.radius = body.radius + radius + wornReach;
        grownBody.height = body.height + (radius + wornReach) * 2;
        grownZones.length = 0;
        if (measureShotDistance(bodyTest) === Infinity) continue;
        const drawn = readDrawnHitZones(world, entity, wornZones);
        if (!drawn) continue;
        worldTest.range = bodyTest.range;
        worldZones.length = 0;
        for (const zone of drawn.zones)
            worldZones.push({
                name: zone.name,
                multiplier: zone.multiplier,
                at: zone.start,
                to: zone.end,
                radius: zone.radius + radius,
            });
        if (measureShotDistance(worldTest) < Infinity) return true;
    }
    return false;
}
