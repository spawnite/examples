import {
    type AnimationClip,
    AnimationMixer,
    type Object3D,
    Vector3,
} from "three";

/** Frames a second a gait is traced at. */
const traceRate = 60;

/** Metres a second `clip`'s planted feet sweep back at on `scene`, in the
 *  model's own space: a line's slope through each ankle's travel along the
 *  front over its one stance, the frames round its lowest where its toe
 *  stands within 5 cm of that lowest, both feet's mean. The stance is read
 *  across the loop's seam, and the loop's last frame, which repeats its
 *  first, counts once. */
export function measureSweep(scene: Object3D, clip: AnimationClip) {
    const named = new Map<string, Object3D>();
    scene.traverse((each) => named.set(each.name, each));
    const mixer = new AnimationMixer(scene);
    mixer.clipAction(clip).play();
    const bones = ["LeftFoot", "LeftToeBase", "RightFoot", "RightToeBase"];
    const rows: Vector3[][] = [];
    for (let i = 0; i <= Math.round(clip.duration * traceRate); i++) {
        mixer.setTime(i / traceRate);
        scene.updateMatrixWorld(true);
        rows.push(
            bones.map((bone) =>
                named.get(bone)!.getWorldPosition(new Vector3()),
            ),
        );
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(scene);
    const count = rows.length - 1;
    const wrap = (i: number) => ((i % count) + count) % count;
    const sweeps = [0, 2].map((foot) => {
        const toes = rows.map((row) => row[foot + 1].y);
        const lowest = Math.min(...toes);
        const at = toes.indexOf(lowest);
        const isDown = (i: number) => toes[wrap(i)] < lowest + 0.05;
        let first = at;
        let last = at;
        while (isDown(first - 1) && at - first < count) first--;
        while (isDown(last + 1) && last - first < count) last++;
        const planted = Array.from({ length: last - first + 1 }, (_, k) => {
            const i = first + k;
            return [i / traceRate, rows[wrap(i)][foot].z] as const;
        });
        const meanT = planted.reduce((a, [t]) => a + t, 0) / planted.length;
        const meanZ = planted.reduce((a, [, z]) => a + z, 0) / planted.length;
        //  The model's file faces +z, so a planted foot sweeps toward -z.
        return (
            -planted.reduce((a, [t, z]) => a + (t - meanT) * (z - meanZ), 0) /
            planted.reduce((a, [t]) => a + (t - meanT) ** 2, 0)
        );
    });
    return (sweeps[0] + sweeps[1]) / 2;
}
