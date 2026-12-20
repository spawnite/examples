import { useFrame } from "@react-three/fiber";
import {
    cylinder,
    defineMapObject,
    useLookWeather,
    useParentEntity,
    useTrait,
    type Entity,
    type MapObjectBuildContext,
    type MapObjectBuildResult,
    type MapObjectPlacement,
    createSeededRandom,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo, useRef } from "react";
import type { Group } from "three";
import { KitMesh, KitStillContext } from "../kitMesh";
import { createMeshBuilder, measureFooting, type Point } from "../meshes";
import {
    door,
    planks,
    sailLattice,
    stoneWall,
    thatch,
    windowPane,
} from "../painters/buildings";
import { trimWood } from "../painters/furniture";
import { DoorSwing, DoorTrait, useHouseDoorCheck } from "../doors";
import { exitPrefix } from "../schedule";
import {
    DoorLeaf,
    addDoorNiche,
    doorwayGlow,
    WallTexture,
    wallTextures,
    type DoorHinge,
} from "./house";

export const windmillFields = z
    .strictObject({
        height: z
            ._default(z.nullable(z.number().check(z.gte(5), z.lte(8))), null)
            .check(
                z.describe(
                    "Metres from the ground to the cap's tip. Null: 6 to 6.6 by its seed.",
                ),
            ),
        upperWall: z
            ._default(z.enum(WallTexture), WallTexture.Plaster)
            .check(z.describe("The wall over its stone foot.")),
        turning: z
            ._default(z.boolean(), true)
            .check(
                z.describe(
                    "Its sails turn with the wind; false holds them, as a mill at rest.",
                ),
            ),
        boarded: z
            ._default(z.boolean(), false)
            .check(
                z.describe(
                    "Planks nailed across its door, as a mill out of use.",
                ),
            ),
        doorName: z
            ._default(z.string(), "")
            .check(
                z.describe(
                    "The kit door, by its defineDoors name, that villagers go in and out of here, so its leaf swings open for them; empty for a door nobody uses.",
                ),
            ),
        doorSwing: z
            ._default(z.enum(DoorSwing), DoorSwing.Inward)
            .check(
                z.describe(
                    "Which way the door's leaf swings open for a villager: inward, away from the step, or outward.",
                ),
            ),
    })
    .check(
        z.refine((fields) => !fields.boarded || !fields.doorName, {
            message:
                "boarded nails the door shut, so no villager goes in by it: leave doorName empty, or the windmill unboarded",
            path: ["doorName"],
        }),
        z.refine((fields) => !fields.doorName.startsWith(exitPrefix), {
            message: `doorName starts with "${exitPrefix}", which names an exit to another scene: give the windmill's door a defineDoors name of its own`,
            path: ["doorName"],
        }),
    );

type WindmillFields = z.output<typeof windmillFields>;

//  Luminati's windmill, read as numbers: an octagonal tower 6 to 6.6 m to
//  its cap's tip, stone below and plaster or timber above, under a conical
//  thatch cap, with a door, lit windows and a hub; four lattice sails 3.7 m
//  long and 0.95 wide on a rotor of their own, turning 0.55 rad/s scaled by
//  0.6 + 0.4 of the weather's wind, its start angle seeded over a quarter
//  turn. Ours puts the stone to 0.36 of the height, the eaves at 0.74, the
//  hub at 0.68 and 0.35 m out from the wall. Unity's and Unreal's starter
//  windmills turn a pivot each frame, as this does.
export const windmillProportions = {
    heights: [6, 6.6],
    sides: 8,
    footRadius: 1.55,
    eaveRadius: 1.2,
    stoneTop: 0.36,
    eave: 0.74,
    overhang: 0.32,
    hub: 0.68,
    hubOut: 0.35,
    sailLength: 3.7,
    sailWidth: 0.95,
    sailStart: 0.55,
    stock: 0.12,
    turnRate: 0.55,
};

/** The rotor's speed in radians a second at the weather's wind factor,
 *  1 in clear weather: one turn in about 11.4 s. */
export const measureRotorTurnRate = (wind: number) =>
    windmillProportions.turnRate * (0.6 + 0.4 * wind);

/** The windmill's sizes from its fields and seed, the same in the build
 *  and the view. */
export function measureWindmill(fields: WindmillFields, seed: number) {
    const random = createSeededRandom(seed);
    const [least, most] = windmillProportions.heights;
    const seeded = least + random() * (most - least);
    const height = fields.height ?? seeded;
    const { footRadius, eaveRadius, eave, hub, hubOut } = windmillProportions;
    const eaveHeight = eave * height;
    const radiusAt = (y: number) =>
        footRadius + (eaveRadius - footRadius) * Math.min(1, y / eaveHeight);
    const hubHeight = hub * height;
    return {
        height,
        eaveHeight,
        radiusAt,
        hub: [0, hubHeight, radiusAt(hubHeight) + hubOut] as Point,
        startRadians: random() * (Math.PI / 2),
    };
}

/** What the windmill's build and view take. */
export type WindmillShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof windmillFields>,
    "fields" | "seed" | "readGroundHeight"
>;

/** What `shapeWindmill` takes. */
export interface ShapeWindmillOptions extends WindmillShapeOptions {
    /** Draws the door's leaf apart, on its hinge, over a dark doorway,
     *  for an entity whose `DoorTrait` swings it, as the house's door.
     *  @defaultValue `false` */
    isHinged?: boolean;
}

const measureWindmillFooting = ({
    readGroundHeight,
}: Pick<WindmillShapeOptions, "readGroundHeight">) =>
    measureFooting({ width: 3.1, depth: 3.1, readGroundHeight });

/** How wide the windmill's door is, and its leaf. */
const doorLeafWidth = 0.9;
/** Metres the stone step in front of the door stands over the ground,
 *  the doorway's floor with it. */
export const windmillStepTop = 0.18;

/** The tower's faces by texture, its windows apart so they glow, and the
 *  rotor's about its own hub, its sails pointing up, right, down and left
 *  before its turn. A face of the octagon looks along +z. */
export function shapeWindmill({
    fields,
    seed,
    readGroundHeight,
    isHinged = false,
}: ShapeWindmillOptions) {
    const { height, eaveHeight, radiusAt, hub } = measureWindmill(fields, seed);
    const {
        sides,
        stoneTop,
        overhang,
        sailLength,
        sailWidth,
        sailStart,
        stock,
    } = windmillProportions;
    const ground = measureWindmillFooting({ readGroundHeight });
    const tower = createMeshBuilder({ ground });
    //  A ring's corners sit at whole eighths from +z; half an eighth on
    //  turns a face, not a corner, to the front.
    const face = Math.PI / sides;
    const stoneHeight = stoneTop * height;
    //  A corner of the octagon whose faces stand `apothem` metres out.
    const cornerAt = (apothem: number, y: number, angle: number): Point => {
        const radius = apothem / Math.cos(face);
        return [Math.sin(angle) * radius, y, Math.cos(angle) * radius];
    };
    const corner = (y: number, angle: number) =>
        cornerAt(radiusAt(y), y, angle);
    const doorTop = ground + 1.75;
    const doorHalf = doorLeafWidth / 2;
    //  The octagon from its corners, each face a quad on its own metres.
    //  A hinged door's front face is cut round its niche: either side of
    //  the doorway, and above it.
    const addWall = (texture: typeof stoneWall, from: number, to: number) => {
        for (let side = 0; side < sides; side += 1) {
            const left = face + ((side - 1) * 2 * Math.PI) / sides;
            const right = left + (2 * Math.PI) / sides;
            const width = 2 * radiusAt(from) * Math.tan(face);
            if (side === 0 && isHinged && from < doorTop) {
                const onFront = (u: number, v: number): Point => [
                    u,
                    v,
                    radiusAt(v),
                ];
                const middle = width / 2;
                tower.addQuad(texture, {
                    corners: [
                        corner(from, left),
                        onFront(-doorHalf, from),
                        onFront(-doorHalf, doorTop),
                        corner(doorTop, left),
                    ],
                    from: [0, from],
                    to: [middle - doorHalf, doorTop],
                });
                tower.addQuad(texture, {
                    corners: [
                        onFront(doorHalf, from),
                        corner(from, right),
                        corner(doorTop, right),
                        onFront(doorHalf, doorTop),
                    ],
                    from: [middle + doorHalf, from],
                    to: [width, doorTop],
                });
                tower.addQuad(texture, {
                    corners: [
                        corner(doorTop, left),
                        corner(doorTop, right),
                        corner(to, right),
                        corner(to, left),
                    ],
                    from: [0, doorTop],
                    to: [width, to],
                });
                continue;
            }
            tower.addQuad(texture, {
                corners: [
                    corner(from, left),
                    corner(from, right),
                    corner(to, right),
                    corner(to, left),
                ],
                from: [side * width, from],
                to: [(side + 1) * width, to],
            });
        }
    };
    addWall(stoneWall, ground - 0.05, stoneHeight);
    addWall(wallTextures[fields.upperWall], stoneHeight, eaveHeight);
    //  The cap: a cone of thatch from past the eaves to its tip, its
    //  corners over the walls', closed underneath.
    const capRadius = radiusAt(eaveHeight) + overhang;
    const capFoot = eaveHeight - 0.15;
    const capWaist = eaveHeight + 0.55 * (height - eaveHeight);
    const slant = Math.hypot(capRadius * 0.5, capWaist - capFoot);
    const tipSlant = Math.hypot(capRadius * 0.5, height - capWaist);
    for (let side = 0; side < sides; side += 1) {
        const left = face + ((side - 1) * 2 * Math.PI) / sides;
        const right = left + (2 * Math.PI) / sides;
        const width = 2 * capRadius * Math.tan(face);
        tower.addQuad(thatch, {
            corners: [
                cornerAt(capRadius, capFoot, left),
                cornerAt(capRadius, capFoot, right),
                cornerAt(capRadius * 0.5, capWaist, right),
                cornerAt(capRadius * 0.5, capWaist, left),
            ],
            from: [side * width, 0],
            to: [(side + 1) * width, slant],
        });
        tower.addTriangle(
            thatch,
            [
                cornerAt(capRadius * 0.5, capWaist, left),
                cornerAt(capRadius * 0.5, capWaist, right),
                [0, height, 0],
            ],
            [
                [side * width, slant],
                [(side + 1) * width, slant],
                [(side + 0.5) * width, slant + tipSlant],
            ],
            [1.05, 1.05, 1.1],
        );
        tower.addTriangle(
            thatch,
            [
                [0, capFoot, 0],
                cornerAt(capRadius, capFoot, right),
                cornerAt(capRadius, capFoot, left),
            ],
            [
                [0, 0],
                [width / 2, capRadius],
                [-width / 2, capRadius],
            ],
            [0.6, 0.6, 0.6],
        );
    }
    //  A quad lying on a face of the tower, `out` metres off it, leaning
    //  in with the wall as it rises.
    const onFace = (
        angle: number,
        [u0, v0, u1, v1]: readonly [number, number, number, number],
        out: number,
    ): readonly [Point, Point, Point, Point] => {
        const [nx, nz] = [Math.sin(angle), Math.cos(angle)];
        const [rx, rz] = [nz, -nx];
        const at = (u: number, v: number): Point => [
            nx * (radiusAt(v) + out) + rx * u,
            v,
            nz * (radiusAt(v) + out) + rz * u,
        ];
        return [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
    };
    //  A hinged door's doorway is a niche, as the house's is, and its leaf
    //  is drawn apart, hinged on its left as the camera sees it, both ways,
    //  as it shows its back open.
    const doorway = onFace(0, [-doorHalf, ground, doorHalf, doorTop], 0.03);
    const opening = createMeshBuilder({ ground });
    if (isHinged)
        addDoorNiche(opening, door, {
            left: -doorHalf,
            right: doorHalf,
            //  A little over the step's top, so the two never fight.
            foot: ground + windmillStepTop + 0.005,
            top: doorTop,
            readFront: radiusAt,
        });
    else
        tower.addQuad(door, {
            corners: doorway,
            from: [0, 0],
            to: [doorLeafWidth, 1.75],
        });
    const leaf = createMeshBuilder();
    let hinge: DoorHinge | null = null;
    if (isHinged) {
        const [x, y, z] = doorway[0];
        //  Shut, the leaf leans in with the doorway behind it, and it
        //  turns about that leaning line, so its hinged edge stays put.
        const lean = doorway[0][2] - doorway[3][2];
        const rise = Math.hypot(1.75, lean);
        //  Turned inward about a leaning line, the free edge drops by up
        //  to the leaf's width times the lean, so the leaf hangs that far
        //  over the step.
        const foot = windmillStepTop + (doorLeafWidth * lean) / rise + 0.01;
        const height = 1.75 - foot;
        const top = (lean * height) / 1.75;
        hinge = {
            at: [x, y + foot, z - (lean * foot) / 1.75 + 0.01],
            side: -1,
            axis: [0, 1.75 / rise, -lean / rise],
        };
        const face: [Point, Point, Point, Point] = [
            [0, 0, 0],
            [doorLeafWidth, 0, 0],
            [doorLeafWidth, height, -top],
            [0, height, -top],
        ];
        const tile = { from: [0, foot], to: [0.9, 1.75] } as const;
        leaf.addQuad(door, { corners: face, ...tile });
        leaf.addQuad(door, {
            corners: [face[1], face[0], face[3], face[2]],
            ...tile,
        });
    }
    //  Three planks across the door, each a little proud of the last.
    if (fields.boarded)
        [0.35, 0.85, 1.35].forEach((sill, index) =>
            tower.addQuad(planks, {
                corners: onFace(
                    0,
                    [-0.58, ground + sill, 0.58, ground + sill + 0.24],
                    0.06 + index * 0.01,
                ),
                from: [0, 0],
                to: [1.16, 0.24],
            }),
        );
    tower.addBox(
        stoneWall,
        [-0.7, ground - 0.05, radiusAt(0) - 0.1],
        [0.7, ground + windmillStepTop, radiusAt(0) + 0.35],
        ["bottom"],
    );
    //  Windows a little over the stone on the front and both sides, and
    //  one high on the back.
    const glass = createMeshBuilder({ ground });
    const windowAt = (angle: number, sill: number) =>
        glass.addQuad(windowPane, {
            corners: onFace(angle, [-0.28, sill, 0.28, sill + 0.62], 0.04),
            from: [0, 0],
            to: [1, 1],
        });
    windowAt(0, stoneHeight + 0.45);
    windowAt(Math.PI / 2, stoneHeight + 0.2);
    windowAt(-Math.PI / 2, stoneHeight - 0.9);
    windowAt(Math.PI, eaveHeight - 1.1);
    //  The axle from the wall to the hub, square and oak.
    tower.addBox(
        trimWood,
        [hub[0] - 0.09, hub[1] - 0.09, hub[2] - 0.6],
        [hub[0] + 0.09, hub[1] + 0.09, hub[2] - 0.12],
    );
    //  The rotor about its own hub: a boss, and four stocks each with its
    //  lattice trailing to one side, as a mill's sails are framed.
    const rotor = createMeshBuilder({ ground: ground - hub[1] });
    rotor.addBox(trimWood, [-0.2, -0.2, -0.12], [0.2, 0.2, 0.18]);
    for (let arm = 0; arm < 4; arm += 1) {
        const angle = (arm * Math.PI) / 2;
        const turn = ([x, y, z]: Point): Point => [
            x * Math.cos(angle) - y * Math.sin(angle),
            x * Math.sin(angle) + y * Math.cos(angle),
            z,
        ];
        rotor.addBox(
            trimWood,
            [-stock / 2, 0.15, -stock / 2],
            [stock / 2, sailLength, stock / 2],
            [],
            turn,
        );
        rotor.addQuad(sailLattice, {
            corners: [
                turn([stock / 2, sailStart, 0.07]),
                turn([stock / 2 + sailWidth, sailStart, 0.07]),
                turn([stock / 2 + sailWidth, sailLength, 0.07]),
                turn([stock / 2, sailLength, 0.07]),
            ],
            from: [0, 0],
            to: [sailWidth, sailLength - sailStart],
        });
    }
    return {
        tower: tower.build(),
        windows: glass.build(),
        opening: opening.build(),
        rotor: rotor.build(),
        leaf: leaf.build(),
        hinge,
        hub,
    };
}

interface RotorProps extends Pick<
    ReturnType<typeof measureWindmill>,
    "hub" | "startRadians"
> {
    parts: ReturnType<typeof shapeWindmill>["rotor"];
    turning: boolean;
}

/** The rotor's turn, from its seeded start, at the weather's wind; held
 *  where `turning` is false. */
function Rotor({ parts, hub, startRadians, turning }: RotorProps) {
    const rotorRef = useRef<Group>(null);
    const weather = useLookWeather();
    useFrame((_, deltaSeconds) => {
        if (!turning || !rotorRef.current) return;
        //  Clockwise as the camera sees it, as a mill's sails turn.
        rotorRef.current.rotation.z -=
            deltaSeconds * measureRotorTurnRate(weather.wind);
    });
    return (
        <KitStillContext value={false}>
            <group ref={rotorRef} position={hub} rotation-z={startRadians}>
                {parts.map(({ texture, geometry }) => (
                    <KitMesh
                        key={texture.name}
                        texture={texture}
                        geometry={geometry}
                        cutout={texture === sailLattice}
                    />
                ))}
            </group>
        </KitStillContext>
    );
}

/** What `Windmill` takes. */
export interface WindmillProps extends WindmillShapeOptions {
    /** Whether its sails turn, in place of `fields.turning`, so a scene
     *  starts and stops them without a new shape.
     *  @defaultValue `fields.turning` */
    turning?: boolean;
    /** The entity whose `DoorTrait` swings its door's leaf, as a map hands
     *  its windmill's view its own.
     *  @defaultValue the nearest enclosing Entity, such as a `Workshop` */
    entity?: Entity;
}

/** The windmill's tower and its rotor, for a scene that draws one
 *  outside a map, such as a mill whose sails turn while it works. Its
 *  door's leaf swings for the villagers who go in and out where its
 *  entity holds a kit door. */
export function Windmill({
    fields,
    seed,
    readGroundHeight,
    turning = fields.turning,
    entity,
}: WindmillProps) {
    const enclosing = useParentEntity();
    const parent = entity ?? enclosing;
    const isHinged = !!useTrait(parent ?? undefined, DoorTrait);
    useHouseDoorCheck(parent);
    const { shape, startRadians } = useMemo(
        () => ({
            shape: shapeWindmill({ fields, seed, readGroundHeight, isHinged }),
            startRadians: measureWindmill(fields, seed).startRadians,
        }),
        //  A new ground read comes with each change of the ground under it.
        [fields, seed, readGroundHeight, isHinged],
    );
    return (
        <group>
            {parent && shape.hinge && (
                <DoorLeaf
                    house={parent}
                    hinge={shape.hinge}
                    swing={fields.doorSwing}
                    leaf={shape.leaf}
                    seeThrough={false}
                />
            )}
            {shape.tower.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                />
            ))}
            {shape.windows.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                    glow={{ color: "#ffb870", night: 1.6 }}
                />
            ))}
            {shape.opening.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                    glow={doorwayGlow}
                />
            ))}
            <Rotor
                parts={shape.rotor}
                hub={shape.hub}
                startRadians={startRadians}
                turning={turning}
            />
        </group>
    );
}

export const windmill = defineMapObject("windmill", {
    category: "buildings",
    icon: { glyph: "✣", color: "#c9a46a" },
    scales: false,
    help: "An octagonal windmill of stone and plaster under a thatch cap, its four lattice sails turning with the wind.",
    fields: windmillFields,
    build: buildWindmill,
    view: Windmill,
});

/** The windmill's collider and bounds, from its fields and seed, for its
 *  map object and a scene that stands one outside a map. */
export function buildWindmill({
    fields,
    seed,
    readGroundHeight,
}: WindmillShapeOptions): MapObjectBuildResult {
    const { height, hub, radiusAt } = measureWindmill(fields, seed);
    const footing = measureWindmillFooting({ readGroundHeight });
    const { footRadius, sailLength, overhang } = windmillProportions;
    const reach = sailLength + 0.4;
    const top = Math.max(height, hub[1] + reach);
    const bottom = Math.min(footing - 0.05, hub[1] - reach);
    const side = Math.max(footRadius + overhang, reach);
    const back = -(radiusAt(0) + overhang);
    //  An outward leaf wide open stands out from its hinge, whose foot is
    //  a few centimetres off the wall at the footing, where the taper
    //  stands farthest out.
    const leafReach =
        fields.doorName && fields.doorSwing === DoorSwing.Outward
            ? radiusAt(footing) + 0.1 + doorLeafWidth
            : 0;
    //  The rotor's face, the door step's or the open leaf's.
    const front = Math.max(hub[2] + 0.3, radiusAt(0) + 0.4, leafReach);
    return {
        ...(fields.doorName && {
            traits: [DoorTrait({ door: fields.doorName })],
        }),
        collider: {
            shape: cylinder({
                radius: footRadius,
                height: height - footing,
            }),
            offset: [0, (height + footing) / 2, 0],
        },
        bounds: {
            size: [side * 2, top - bottom, front - back],
            offset: [0, (top + bottom) / 2, (front + back) / 2],
        },
    };
}
