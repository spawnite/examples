import { readDrawnPose, type DrawnPose, type World } from "@spawnite/engine";
import { createQuery, readEach } from "@spawnite/engine/core";
import { Quaternion, Vector3 } from "three";
import { CarTrait } from "../../car/car";

const cars = createQuery(CarTrait);
const pose: DrawnPose = { position: new Vector3(), rotation: new Quaternion() };
const subjectPool = Array.from({ length: 17 }, () => new Vector3());
const subjects: Vector3[] = [];

/** A composed shot's subjects: every car the page draws, and the shot's
 *  target. The list is reused, so a listener reads it before the next
 *  frame. */
export function readShotSubjects(world: World, target: Readonly<Vector3>) {
    subjects.length = 0;
    readEach(world, cars, (_, entity) => {
        const subject = subjectPool[subjects.length];
        if (subject && subjects.length < subjectPool.length - 1)
            if (readDrawnPose(world, entity, pose))
                subjects.push(subject.copy(pose.position));
    });
    subjects.push(subjectPool[subjects.length].copy(target));
    return subjects;
}
