import {
    IcosahedronGeometry,
    Mesh,
    MeshBasicMaterial,
    MeshStandardMaterial,
    PlaneGeometry,
} from "three";

//  The kiln's mouth: its throat and its bed of coals, which a kiln's own
//  view draws beside its rows. Named, so the sweep's warm keys each apart
//  from other unnamed materials of the same type.

/** The kiln's mouth, as `models/home_kit.py`'s `kiln_mouth` and throat
 *  set it: its half width, its sill's top and its lintel's foot, and the
 *  throat's front face, in metres on the piece's +z. */
export const kilnMouth = {
    half: 0.44,
    low: 0.24,
    high: 0.68,
    throat: 0.455,
} as const;

/** The throat's char, a black that no light lifts, so the mouth reads as
 *  a hole into the kiln by day. */
export const throatChar = new MeshBasicMaterial({ color: "#0c0806" });
throatChar.name = "kiln throat";
export const throatPlane = new PlaneGeometry(
    kilnMouth.half * 2,
    kilnMouth.high - kilnMouth.low,
);

/** A coal's shape, and the bed's coals: their place on the sill and their
 *  size, in metres. */
export const coalShape = new IcosahedronGeometry(1, 0);
export const coalBed: readonly (readonly [number, number, number, number])[] = [
    [-0.26, 0.02, 0.48, 0.055],
    [-0.13, 0.03, 0.53, 0.065],
    [0.0, 0.025, 0.47, 0.06],
    [0.12, 0.03, 0.52, 0.07],
    [0.25, 0.02, 0.49, 0.05],
    [-0.05, 0.06, 0.5, 0.05],
    [0.18, 0.055, 0.47, 0.045],
];
/** Dead coals, and coals alight: dark grey idle, and a hot orange that
 *  blooms while the queue burns. */
export const deadCoal = new MeshStandardMaterial({
    color: "#1d1714",
    roughness: 1,
});
deadCoal.name = "kiln coal";
export const liveCoal = new MeshStandardMaterial({
    color: "#2a120a",
    emissive: "#ff5a18",
    emissiveIntensity: 2.2,
    roughness: 1,
});
liveCoal.name = "kiln coal alight";

/** One mesh of each throat and coal material, as the sweep's warm lists
 *  them, so their twins build under the loading screen: a kiln's view
 *  mounts its mouth only once the kiln stands. */
export function createKilnMouthParts(): Mesh[] {
    return [
        new Mesh(throatPlane, throatChar),
        new Mesh(coalShape, deadCoal),
        new Mesh(coalShape, liveCoal),
    ];
}
