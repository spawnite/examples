import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo } from "react";
import {
    AddEquation,
    Color,
    CustomBlending,
    DstColorFactor,
    InstancedMesh,
    Matrix4,
    MeshBasicMaterial,
    OneFactor,
    Quaternion,
    Vector3,
} from "three";
import {
    registerGlowSprite,
    InstancedModel,
    setExposureWeight,
    useWorld,
    Views,
    type InstancePlacement,
} from "@spawnite/engine";
//  The hand lantern's model, registered with the lantern's paint.
import "../models";
import { createGroundGlow, groundGlowSquare } from "../effects/groundGlow";
import { LanternCores } from "../lantern/LanternCore";
import { readFortGlow } from "./fortGlow";
import { useFrameSieges } from "../night/frameSieges";
import { readKneelDip } from "./kneelDip";
import { setFortLampShare } from "./fortMaterial";
import {
    pineFortDimensions,
    pineFortSides,
    pineFortTowerFrom,
    readFortPoint,
} from "./fortLayout";

//  The fort's lanterns: one off each road post of every gatehouse, so a
//  gate reads lit from the road, three along each wall run's road face, one in
//  each inner bay of the gallery along the walk, two off the crib's yard face and one at the stair's foot,
//  one under each gatehouse's yard eave and one under each outer eave of
//  every tower, so the ring reads lit from the road, the yard and the walk
//  at night. They give no light: each draws a glow round its glass, a warm
//  pool on the floor under it and a far glint, every kind in a draw or two, so
//  they cost the frame no light and no shadow. A second live light
//  would exceed the siege budget.

const {
    lanterns: hangs,
    walk,
    tower,
    wallDistance,
    window: opening,
} = pineFortDimensions;

/** The hand lantern's height under its bail and its glass's centre, from
 *  its manifest's bounds and `lampAt`, at scale 1. */
const lanternDrop = 0.42;
const glassUnderBail = 0.278;
const bailDrop = 0.15;

/** Each kind's glow round its glass and its pool's metres across. A gate's
 *  and a tower's read from the road, so they are the larger. */
const glowOf = {
    gate: { size: 1.3, intensity: 3.4, pool: 3.6 },
    wall: { size: 1.3, intensity: 3.4, pool: 3.6 },
    walk: { size: 1.2, intensity: 3.2, pool: 3.2 },
    gatehouse: { size: 1.2, intensity: 3.2, pool: 3.2 },
    tower: { size: 1.4, intensity: 3.4, pool: 2.8 },
    corner: { size: 1.4, intensity: 3.4, pool: 3.6 },
    yard: { size: 1.2, intensity: 3.2, pool: 3.6 },
    stair: { size: 1.2, intensity: 3.2, pool: 3.6 },
} as const;
type LanternKind = keyof typeof glowOf;
/** The kinds that hang inside the walls. */
const innerKinds = new Set<LanternKind>(["gatehouse", "yard", "stair"]);
/** A gate lantern's wash on the road post and the wall behind it, a
 *  pool's glow stood upright on their face: metres across, and inward of
 *  the wall's line, just off the post's face. A yard lantern's lies on the
 *  crib's yard face, and a corner lantern's on the tower's outer face. */
const washSize = 3.2;
const washInward = -0.42;
const yardWashInward = walk.inset + walk.depth + 0.24;
/** A wall lantern's wash on the palisade's road face, just off its logs. */
const wallWashInward = -(pineFortDimensions.log + 0.06);
const coreTint = new Color("#ffb060");
/** The pool's warm amber at its middle, and how many times over it lifts
 *  the surface under its middle. */
const poolColor = "#ffa23e";
const poolTint = new Color(poolColor);
const poolGain = 20;
/** The glow added over the lift, a share of the pool's colour. */
const poolGlow = 0.3;
const glintColor = "#ffa040";
const glintSize = 0.5;
const glintIntensity = 2.6;
/** The one wall lantern of a run with a far glint: its middle one. */
const wallGlint = hangs.wall.across[Math.floor(hangs.wall.across.length / 2)];
/** The tower's middle, across the wall, from its walk's start. */
const towerMiddle = pineFortTowerFrom + tower.size / 2;

/** Where each lantern hangs, its glass's centre and its floor, on the
 *  gateway's ground `readHeight` reads. */
export function layFortLanterns(
    readHeight: (point: { x: number; z: number }) => number,
) {
    return pineFortSides.flatMap((side) => {
        const ground = readHeight(side.gateway);
        const deck = ground + walk.height;
        const spots: {
            kind: LanternKind;
            across: number;
            inward: number;
            hook: number;
            scale: number;
            floor?: number;
        }[] = [
            ...[-1, 1].map((sign) => ({
                kind: "gate" as const,
                across: sign * hangs.gate.across,
                inward: -hangs.gate.out,
                hook: hangs.gate.hook,
                scale: hangs.gate.scale,
            })),
            //  Off the logs of each run's road face, between the gate and
            //  the tower, at every other post line of the gallery.
            ...[-1, 1].flatMap((sign) =>
                hangs.wall.across.map((across) => ({
                    kind: "wall" as const,
                    across: sign * across,
                    inward: -hangs.wall.out,
                    hook: hangs.wall.hook,
                    scale: hangs.wall.scale,
                })),
            ),
            //  One in each inner bay of the gallery, off its middle
            //  rafter: the gatehouse's and the tower's light the end bays.
            ...[-1, 1].flatMap((sign) =>
                hangs.walk.bays.map((across) => ({
                    kind: "walk" as const,
                    across: sign * across,
                    inward: hangs.walk.inward,
                    hook: hangs.walk.hook,
                    scale: hangs.walk.scale,
                    floor: deck,
                })),
            ),
            {
                kind: "gatehouse",
                across: 0,
                inward: hangs.gatehouse.inward,
                hook: hangs.gatehouse.hook,
                scale: hangs.gatehouse.scale,
                floor: deck,
            },
            //  Off the crib's yard face along the run with no stair, and
            //  off a post at the stair's foot.
            ...hangs.yard.across.map((across) => ({
                kind: "yard" as const,
                across,
                inward: hangs.yard.inward,
                hook: hangs.yard.hook,
                scale: hangs.yard.scale,
            })),
            {
                kind: "stair",
                across: hangs.stair.across,
                inward: hangs.stair.inward,
                hook: hangs.stair.hook,
                scale: hangs.stair.scale,
            },
            //  In the tower's passage under its room, off a bracket on the
            //  outer wall of this side's run and of the next side's, which
            //  the tower turns onto.
            {
                kind: "tower",
                across: towerMiddle,
                inward: hangs.tower.inward,
                hook: hangs.tower.hook,
                scale: hangs.tower.scale,
                floor: deck,
            },
            {
                kind: "tower",
                across: wallDistance - hangs.tower.inward,
                inward: wallDistance - towerMiddle,
                hook: hangs.tower.hook,
                scale: hangs.tower.scale,
                floor: deck,
            },
            //  Off the tower's outer faces toward the road, on this side's
            //  wall and the next side's, so the wall reads lit from the road.
            {
                kind: "corner",
                across: towerMiddle,
                inward: -(tower.outset + hangs.corner.out),
                hook: hangs.corner.hook,
                scale: hangs.corner.scale,
            },
            {
                kind: "corner",
                across: wallDistance + tower.outset + hangs.corner.out,
                inward: wallDistance - towerMiddle,
                hook: hangs.corner.hook,
                scale: hangs.corner.scale,
            },
        ];
        return spots.map(({ kind, across, inward, hook, scale, floor }) => {
            const { x, z } = readFortPoint(side, { across, inward });
            const top = ground + hook;
            const wash =
                kind === "gate" || kind === "wall"
                    ? {
                          ...readFortPoint(side, {
                              across,
                              inward:
                                  kind === "gate" ? washInward : wallWashInward,
                          }),
                          yawRadians: side.yawRadians,
                      }
                    : kind === "yard"
                      ? {
                            ...readFortPoint(side, {
                                across,
                                inward: yardWashInward,
                            }),
                            yawRadians: side.yawRadians + Math.PI,
                        }
                      : kind === "corner"
                        ? readCornerWash(side, across)
                        : undefined;
            return {
                kind,
                wash,
                x,
                z,
                scale,
                bottom: top - lanternDrop * scale,
                bail: top - bailDrop * scale,
                glass: top - glassUnderBail * scale,
                floor: floor ?? readHeight({ x, z }),
                glints:
                    kind === "wall"
                        ? Math.abs(across) === wallGlint
                        : !innerKinds.has(kind),
                yawRadians: side.yawRadians,
            };
        });
    });
}

/** A corner lantern's wash on the tower's outer face behind it: on this
 *  side's face where it hangs over the tower's middle, else on the face
 *  the tower turns onto the next side's wall. */
function readCornerWash(side: (typeof pineFortSides)[number], across: number) {
    const face = tower.outset + 0.04;
    return across === towerMiddle
        ? {
              ...readFortPoint(side, { across, inward: -face }),
              yawRadians: side.yawRadians,
          }
        : {
              ...readFortPoint(side, {
                  across: wallDistance + face,
                  inward: wallDistance - towerMiddle,
              }),
              yawRadians: side.yawRadians + Math.PI / 2,
          };
}

type FortLantern = ReturnType<typeof layFortLanterns>[number];

/** The lanterns that keep a far glint: those seen from the roads, but a
 *  wall run's outer two. The yard's, the stair's and the gatehouse's hang
 *  inside the walls and keep none, so the glints, each a value written
 *  every frame, number no more than before the bays' and the walls'
 *  lanterns. */
export function readFortGlints(lanterns: readonly FortLantern[]) {
    return lanterns.filter(({ glints }) => glints);
}

/** Each tower room's windows: two on each outer face, `window` in the
 *  dimensions' `window`, as the kit cuts them, each pane's middle set back
 *  in the wall and the way it faces. */
export function layFortWindows(
    readHeight: (point: { x: number; z: number }) => number,
) {
    //  Set back in the wall's thickness, 0.06 m in from its room face,
    //  where models/pine_fort_kit.py's mullions stand before it.
    const face = tower.outset - 2 * pineFortDimensions.log + 0.06;
    const { sill, head, apart } = opening;
    return pineFortSides.flatMap((side) => {
        const y = readHeight(side.gateway) + walk.height + (sill + head) / 2;
        return [-1, 1].flatMap((sign) => {
            const along = towerMiddle + sign * apart;
            return [
                {
                    ...readFortPoint(side, { across: along, inward: -face }),
                    yawRadians: side.yawRadians,
                },
                //  The face the tower turns onto the next side's wall.
                {
                    ...readFortPoint(side, {
                        across: wallDistance + face,
                        inward: wallDistance - along,
                    }),
                    yawRadians: side.yawRadians + Math.PI / 2,
                },
            ].map((pane) => ({ ...pane, y }));
        });
    });
}

type FortWindow = ReturnType<typeof layFortWindows>[number];

const lit = new Color();

/** A pane by day, the room's shade behind warm glass, and its amber at
 *  night, held through the night's exposure: under 1 in green and blue,
 *  so it stays amber and does not clip to cream. */
const paneByDay = new Color("#3a2618");
const paneColor = new Color("#ff9238");
const paneIntensity = 1.15;
const paneGlintSize = 1.1;

/** The tower rooms' windows, one draw: a pane in each opening, warm
 *  glass over the room's shade by day and lit amber from the dusk on, as
 *  the lantern inside would light it, held through the night's exposure,
 *  and a far glint each. */
function WindowPanes({
    windows,
    readShare,
}: {
    windows: readonly FortWindow[];
    readShare: () => number;
}) {
    const mesh = useMemo(() => {
        const material = new MeshBasicMaterial({
            name: "fort-window-pane",
            color: paneByDay.clone(),
            fog: false,
        });
        setExposureWeight(material, 0);
        const made = new InstancedMesh(
            groundGlowSquare,
            material,
            windows.length,
        );
        made.name = "fort-window-panes";
        made.castShadow = false;
        made.raycast = () => undefined;
        windows.forEach(({ x, y, z, yawRadians }, index) => {
            pooled.compose(
                poolAt.set(x, y, z),
                upright.setFromAxisAngle(yAxis, yawRadians),
                poolSize.set(2 * opening.half, opening.head - opening.sill, 1),
            );
            made.setMatrixAt(index, pooled);
        });
        made.computeBoundingSphere();
        return made;
    }, [windows]);
    useEffect(
        () => () => {
            mesh.material.dispose();
            mesh.dispose();
        },
        [mesh],
    );
    useFrame(() => {
        const share = readShare();
        mesh.material.color
            .copy(paneByDay)
            .lerp(lit.copy(paneColor).multiplyScalar(paneIntensity), share);
    });
    return (
        <>
            {/* eslint-disable-next-line react/no-unknown-property */}
            <primitive object={mesh} />
            <FortGlints
                points={windows}
                size={paneGlintSize}
                readShare={readShare}
            />
        </>
    );
}

/** A far glint at each of `points`, lit by the lamps' share, so none
 *  shows by day where the sprite's size keeps it drawn. */
function FortGlints({
    points,
    size,
    readShare,
}: {
    points: readonly { x: number; y: number; z: number }[];
    size: number;
    readShare: () => number;
}) {
    const world = useWorld();
    const glints = useMemo(
        () =>
            points.map(({ x, y, z }) => ({
                position: new Vector3(x, y, z),
                color: glintColor,
                intensity: 0,
                size,
                minPixels: 3,
            })),
        [points, size],
    );
    useLayoutEffect(() => {
        const disposers = glints.map((glint) =>
            registerGlowSprite(world, glint),
        );
        return () => disposers.forEach((dispose) => dispose());
    }, [world, glints]);
    useFrame(() => {
        const intensity = glintIntensity * readShare();
        for (const glint of glints) glint.intensity = intensity;
    });
    return null;
}

/** The lamps' share of the light at the fort this frame, 0 by full day
 *  and 1 by night, read at the first gate lantern, since the fort stands
 *  in one clock's reach, and dipped as the Warden kneels. */
function useLampShare(at: FortLantern | undefined) {
    const world = useWorld();
    const sieges = useFrameSieges();
    return () =>
        at ? sieges.readLampShareAt(at.x, at.z) * readKneelDip(world) : 0;
}

const pooled = new Matrix4();
const flat = new Quaternion().setFromAxisAngle(
    new Vector3(1, 0, 0),
    -Math.PI / 2,
);
const yAxis = new Vector3(0, 1, 0);
const upright = new Quaternion();
const poolSize = new Vector3();
const poolAt = new Vector3();
/** Metres the pool lies over its floor, clear of the boards' grain. */
const poolLift = 0.03;

/** The warm pools under the lanterns, laid flat on their floors, and the
 *  gate lanterns' washes on the wall: a lift of the surface and a faint
 *  glow over it, two draws for all of them. */
function LanternPools({
    lanterns,
    readShare,
}: {
    lanterns: readonly FortLantern[];
    readShare: () => number;
}) {
    const meshes = useMemo(() => {
        //  The surface under it multiplied up, so the boards' grain and the
        //  ground's colour show through as lit: what lies behind times one
        //  plus the pool's colour.
        const lift = createGroundGlow("fort-lantern-pool", poolColor);

        lift.blending = CustomBlending;
        lift.blendEquation = AddEquation;
        lift.blendSrc = DstColorFactor;
        lift.blendDst = OneFactor;
        //  A faint glow added after it, so a face the moon leaves black
        //  still shows the pool.
        const glow = createGroundGlow("fort-lantern-pool-glow", poolColor);

        setExposureWeight(glow, 0);
        const washes = lanterns.filter(({ wash }) => wash);
        const count = lanterns.length + washes.length;
        const lifted = new InstancedMesh(groundGlowSquare, lift, count);
        lanterns.forEach(({ kind, x, z, floor }, index) => {
            const across = glowOf[kind].pool;
            pooled.compose(
                poolAt.set(x, floor + poolLift, z),
                flat,
                poolSize.set(across, across, 1),
            );
            lifted.setMatrixAt(index, pooled);
        });
        //  Each wash stood on its wall's face, turned away from it.
        washes.forEach(({ wash, glass }, index) => {
            pooled.compose(
                poolAt.set(wash!.x, glass - 0.3, wash!.z),
                upright.setFromAxisAngle(yAxis, wash!.yawRadians),
                poolSize.set(washSize, washSize, 1),
            );
            lifted.setMatrixAt(lanterns.length + index, pooled);
        });
        const glowing = new InstancedMesh(groundGlowSquare, glow, count);
        glowing.instanceMatrix = lifted.instanceMatrix;
        glowing.renderOrder = 1;
        for (const made of [lifted, glowing]) {
            made.name = made.material.name;
            made.castShadow = false;
            made.receiveShadow = false;
            made.raycast = () => undefined;
            made.computeBoundingSphere();
        }
        return [lifted, glowing];
    }, [lanterns]);
    useEffect(
        () => () => {
            for (const mesh of meshes) mesh.material.dispose();
            meshes[0].dispose();
        },
        [meshes],
    );
    //  Both by the lamps' share, the lift by its square: a sunlit board
    //  multiplied up reads as a stripe of paint, so the pools come in
    //  through the golden hour, none by day.
    useFrame(() => {
        const share = readShare();
        const [lifted, glowing] = meshes;
        lifted.visible = glowing.visible = share > 0;
        lifted.material.color
            .copy(poolTint)
            .multiplyScalar(poolGain * share * share);
        glowing.material.color.copy(poolTint).multiplyScalar(poolGlow * share);
    });
    return (
        <>
            {meshes.map((mesh) => (
                // eslint-disable-next-line react/no-unknown-property
                <primitive key={mesh.name} object={mesh} />
            ))}
        </>
    );
}

/** Every lantern's glow, pool and glint. */
export function LanternGlows({
    lanterns,
    windows,
}: {
    lanterns: readonly FortLantern[];
    windows: readonly FortWindow[];
}) {
    const readShare = useLampShare(lanterns[0]);
    const readShown = () => readShare() > 0;
    const world = useWorld();
    //  The cores fade in with the lamps' share and dip as the Warden kneels.
    const readDip = () => readFortGlow(readShare()) * readKneelDip(world);
    useFrame(() => setFortLampShare(readShare()));
    const cores = useMemo(
        () =>
            lanterns.map(({ kind, x, glass, z }) => ({
                position: [x, glass, z] as const,
                size: glowOf[kind].size,
                intensity: glowOf[kind].intensity,
            })),
        [lanterns],
    );
    const glints = useMemo(
        () =>
            readFortGlints(lanterns).map(({ x, glass, z }) => ({
                x,
                y: glass,
                z,
            })),
        [lanterns],
    );
    return (
        <>
            <LanternCores
                cores={cores}
                tint={coreTint}
                readShown={readShown}
                readStrength={readDip}
            />
            <LanternPools lanterns={lanterns} readShare={readShare} />
            <WindowPanes windows={windows} readShare={readShare} />
            <FortGlints
                points={glints}
                size={glintSize}
                readShare={readShare}
            />
        </>
    );
}

/** The fort's lanterns and its tower rooms' lit windows, with no collider:
 *  each lantern hangs over a player's head, out of every route. */
export function FortLanterns({
    lanterns,
    windows,
}: {
    lanterns: readonly FortLantern[];
    windows: readonly FortWindow[];
}) {
    const instances = useMemo(
        () => ({
            lanterns: lanterns.map<InstancePlacement>(
                ({ x, bottom, z, yawRadians, scale }) => ({
                    position: [x, bottom, z],
                    yawRadians,
                    scale,
                }),
            ),
            bails: lanterns.map<InstancePlacement>(
                ({ x, bail, z, yawRadians, scale }) => ({
                    position: [x, bail, z],
                    yawRadians,
                    scale,
                }),
            ),
        }),
        [lanterns],
    );
    return (
        <>
            <InstancedModel
                model="hand-lantern"
                instances={instances.lanterns}
                collider={false}
            />
            <InstancedModel
                model="hand-lantern-bail"
                instances={instances.bails}
                collider={false}
            />
            <Views>
                <LanternGlows lanterns={lanterns} windows={windows} />
            </Views>
        </>
    );
}
