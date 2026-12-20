import {
    readSecondsSince,
    type SystemStep,
    type TraitRecord,
    type UpperBodyClipTrait,
} from "@spawnite/engine/core";

/** A clip slot's record: the same fields on every slot. */
export type ClipRecord = TraitRecord<typeof UpperBodyClipTrait>;

/** Seconds into `record`'s clip on `step`'s tick, from its play's start
 *  and speed, so a play read late, such as after a knockout the reader
 *  skipped, reads where it stands rather than the marks of one tick. */
export function readPlaySeconds(step: SystemStep, record: ClipRecord) {
    return (
        record.start + readSecondsSince(step, record.atSeconds) * record.speed
    );
}
