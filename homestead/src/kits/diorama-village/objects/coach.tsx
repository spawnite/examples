import {
    box,
    definePixelTexture,
    TextureVariation,
    type ColliderOptions,
    type PixelTexture,
} from "@spawnite/engine";
import { useMemo } from "react";
import { BufferGeometry, Color, Float32BufferAttribute } from "three";
import { KitMesh } from "../kitMesh";
import { createMeshBuilder, type MeshBuilder, type Point } from "../meshes";
import { door, planks } from "../painters/buildings";
import {
    hullBlue,
    hullGreen,
    hullRed,
    ironwork,
    trimWood,
} from "../painters/furniture";
import { palette } from "../palette";
import { addRod } from "./boat";
import { Lantern } from "./lantern";

//  Stardew Valley parks a bus at its desert road and Animal Crossing a
//  seaplane at its dock: a vehicle standing at the way out says where it
//  goes. Ours is a closed coach on four spoked wheels, its horse at the
//  front, its driver's bench before the body, and its door open on the
//  side the camera sees with a lamp lit inside, as the picked concept
//  stands it.

/** The paint on a coach's boards. */
export enum CoachPaint {
    Red = "red",
    Blue = "blue",
    Green = "green",
}

/** A coach's variant: the paint on its boards. */
export interface CoachLook {
    paint: CoachPaint;
}

/** The coach's sizes in metres, about its middle on the ground: x along
 *  it, its front toward -x, where the horse stands, and z across it, its
 *  door on the +z side. */
export const coachProportions = {
    /** The body's back and front ends along x. */
    body: { back: 1.85, front: -0.7 },
    width: 1.44,
    floor: 0.72,
    wallTop: 2.3,
    /** The roof's rise over the walls' tops, and how far it reaches past
     *  them on every side. */
    roof: { rise: 0.3, over: 0.14 },
    wheel: {
        back: { x: 1.32, radius: 0.55 },
        front: { x: -0.3, radius: 0.48 },
        width: 0.08,
        /** Metres out from the body's side a wheel's middle stands. */
        out: 0.1,
        spokes: 8,
    },
    /** The doorway in the +z wall between the wheels: its ends along x
     *  and the height its arch springs from. */
    doorway: { front: 0.2, back: 0.75, spring: 1.72 },
    /** The open door's swing out from the wall, in radians. */
    doorSwing: 0.9,
    /** The driver's bench before the body: its seat's front edge, top
     *  and the board the driver's feet rest on. */
    bench: { front: -1.22, seat: 1.32, foot: 1.0, footFront: -1.58 },
    /** The shafts out to the horse's collar. */
    shaft: { reach: -3.55, apart: 0.62, rise: 1.0, radius: 0.035 },
    /** Where the lamp hangs inside, behind the doorway. */
    lantern: [0.47, 1.62, 0.3] as [x: number, y: number, z: number],
};

const { body, width, floor, wallTop, roof, wheel, doorway, bench, shaft } =
    coachProportions;

/** Where the driver sits: the seat's middle, on its top. */
export const coachSeat: Point = [(bench.front + body.front) / 2, bench.seat, 0];

/** Where the horse stands between the shafts, on the ground. */
export const coachHorse: Point = [-2.85, 0, 0];

/** Metres either side of its middle the horse reaches along the coach,
 *  from its nose to its tail. */
const horseReach = 1.15;

const { cream } = palette.ramps;

/** The roof's oiled canvas: the props' canvas a step darker, so it reads
 *  cream over the boards under a noon sun, with a seam every half metre. */
const coachRoof = definePixelTexture({
    name: "coach-roof",
    width: 16,
    height: 16,
    normalScale: 0.5,
    variation: TextureVariation.None,
    paint: ({ size: [width, height], color, height: bump }) => {
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const fold = x % 8;
                const tone = fold === 0 ? 0 : (x + y) % 3 === 0 ? 2 : 1;
                color.setPixel(x, y, cream[tone]);
                bump.setPixel(x, y, fold === 0 ? 0 : 0.8);
            }
    },
});

const paints: Record<CoachPaint, PixelTexture> = {
    [CoachPaint.Red]: hullRed,
    [CoachPaint.Blue]: hullBlue,
    [CoachPaint.Green]: hullGreen,
};

/** A flat face seen from both sides: a door's leaf, a wheel's rim. */
function addPanel(
    builder: MeshBuilder,
    texture: PixelTexture,
    corners: readonly [Point, Point, Point, Point],
    to: readonly [number, number],
) {
    const [a, b, c, d] = corners;
    builder.addQuad(texture, { corners: [a, b, c, d], from: [0, 0], to });
    builder.addQuad(texture, { corners: [b, a, d, c], from: [0, 0], to });
}

/** A spoked wheel of `radius` at `x` along each side, its axis across:
 *  its tread, its rim's face, its hub and its spokes. */
function addWheel(builder: MeshBuilder, x: number, radius: number) {
    const sides = 16;
    const rim = radius * 0.84;
    for (const across of [-1, 1]) {
        const z = across * (width / 2 + wheel.out);
        builder.addRings(trimWood, {
            rings: [
                { center: [x, radius, z - wheel.width / 2], radius },
                { center: [x, radius, z + wheel.width / 2], radius },
            ],
            sides,
        });
        const face = z + (across * wheel.width) / 2;
        const at = (side: number, length: number): Point => {
            const angle = (side / sides) * Math.PI * 2;
            return [
                x + Math.cos(angle) * length,
                radius + Math.sin(angle) * length,
                face,
            ];
        };
        for (let side = 0; side < sides; side += 1)
            addPanel(
                builder,
                trimWood,
                [
                    at(side, rim),
                    at(side, radius),
                    at(side + 1, radius),
                    at(side + 1, rim),
                ],
                [radius - rim, 0.2],
            );
        builder.addDisc(trimWood, {
            center: [x, radius, face + across * 0.03],
            normal: [0, 0, across],
            radius: radius * 0.18,
            sides: 8,
        });
        for (let spoke = 0; spoke < wheel.spokes; spoke += 1) {
            const angle = (spoke / wheel.spokes) * Math.PI * 2;
            addRod(
                builder,
                trimWood,
                [x, radius, face],
                [
                    x + Math.cos(angle) * rim,
                    radius + Math.sin(angle) * rim,
                    face,
                ],
                0.025,
            );
        }
    }
}

/** The low curved roof: a half ellipse of quads across the body from one
 *  eave to the other, from the front to the back, reaching past the walls
 *  all round, closed at each end down to the walls' tops. */
function addRoof(builder: MeshBuilder) {
    const segments = 8;
    const back = body.back + roof.over;
    const front = body.front - roof.over;
    const half = width / 2 + roof.over;
    const at = (index: number, x: number): Point => {
        const angle = (index / segments) * Math.PI;
        return [
            x,
            wallTop + Math.sin(angle) * roof.rise,
            Math.cos(angle) * half,
        ];
    };
    const arc = (Math.PI * half) / segments;
    for (let index = 0; index < segments; index += 1) {
        builder.addQuad(coachRoof, {
            corners: [
                at(index, front),
                at(index, back),
                at(index + 1, back),
                at(index + 1, front),
            ],
            from: [0, index * arc],
            to: [back - front, (index + 1) * arc],
        });
        for (const [x, turn] of [
            [back, 1],
            [front, -1],
        ] as const) {
            const middle: Point = [x, wallTop, 0];
            const one = at(index, x);
            const other = at(index + 1, x);
            const oneUv: [number, number] = [half + one[2], one[1] - wallTop];
            const otherUv: [number, number] = [
                half + other[2],
                other[1] - wallTop,
            ];
            //  Wound to face out of its end: +x at the back, -x at the front.
            builder.addTriangle(
                coachRoof,
                turn > 0 ? [middle, other, one] : [middle, one, other],
                turn > 0
                    ? [[half, 0], otherUv, oneUv]
                    : [[half, 0], oneUv, otherUv],
                [0.85, 0.85, 0.85],
            );
        }
    }
}

/** The +z wall round its arched doorway, the room the doorway shows, the
 *  open door and the step below it. */
function addDoorway(builder: MeshBuilder, boards: PixelTexture) {
    const half = width / 2;
    const wall = 0.05;
    const arch = (doorway.back - doorway.front) / 2;
    const middle = doorway.front + arch;
    //  The wall either side of the doorway.
    for (const [from, to] of [
        [body.front, doorway.front],
        [doorway.back, body.back],
    ])
        builder.addBox(
            boards,
            [from, floor, half - wall],
            [to, wallTop, half],
            ["back", "bottom"],
        );
    //  Over the arch, a strip from each step of its curve up to the walls'
    //  tops.
    const steps = 8;
    const archAt = (index: number): Point => {
        const angle = Math.PI - (index / steps) * Math.PI;
        return [
            middle + Math.cos(angle) * arch,
            doorway.spring + Math.sin(angle) * arch,
            half,
        ];
    };
    for (let index = 0; index < steps; index += 1) {
        const one = archAt(index);
        const other = archAt(index + 1);
        builder.addQuad(boards, {
            corners: [
                one,
                other,
                [other[0], wallTop, half],
                [one[0], wallTop, half],
            ],
            from: [one[0], one[1]],
            to: [other[0], wallTop],
        });
    }
    //  The room inside: its far wall, its floor and its ends, in bare
    //  planks.
    const inside = half - wall;
    builder.addQuad(planks, {
        corners: [
            [body.front, floor, -inside],
            [body.back, floor, -inside],
            [body.back, wallTop, -inside],
            [body.front, wallTop, -inside],
        ],
        from: [body.front, floor],
        to: [body.back, wallTop],
    });
    builder.addQuad(planks, {
        corners: [
            [body.front, floor + 0.01, inside],
            [body.back, floor + 0.01, inside],
            [body.back, floor + 0.01, -inside],
            [body.front, floor + 0.01, -inside],
        ],
        from: [body.front, -inside],
        to: [body.back, inside],
        shade: 0.8,
    });
    for (const x of [body.front + wall, body.back - wall])
        addPanel(
            builder,
            planks,
            [
                [x, floor, -inside],
                [x, floor, inside],
                [x, wallTop, inside],
                [x, wallTop, -inside],
            ],
            [inside * 2, wallTop - floor],
        );
    //  The door, hung at the doorway's back edge and swung out.
    const leaf = doorway.back - doorway.front;
    const top = doorway.spring + arch * 0.7;
    const swungX = doorway.back + Math.cos(coachProportions.doorSwing) * leaf;
    const swungZ = half + Math.sin(coachProportions.doorSwing) * leaf;
    addPanel(
        builder,
        door,
        [
            [doorway.back, floor + 0.02, half + 0.02],
            [swungX, floor + 0.02, swungZ],
            [swungX, top, swungZ],
            [doorway.back, top, half + 0.02],
        ],
        [leaf, top - floor],
    );
    //  The step below the doorway, on two iron brackets.
    const stepTop = floor * 0.5;
    builder.addBox(
        trimWood,
        [doorway.front + 0.02, stepTop - 0.06, half + 0.02],
        [doorway.back - 0.02, stepTop, half + 0.32],
    );
    for (const x of [doorway.front + 0.06, doorway.back - 0.1])
        builder.addBox(
            ironwork,
            [x, stepTop, half + 0.02],
            [x + 0.04, floor, half + 0.06],
        );
}

/** The coach's faces by texture, standing on flat ground: its body with
 *  its doorway, its roof, its four wheels, its bench and its shafts. The
 *  lamp is `Coach`'s own. */
export function shapeCoach(look: CoachLook) {
    const builder = createMeshBuilder({ ground: 0 });
    const boards = paints[look.paint];
    const half = width / 2;
    //  The body but its +z wall, which `addDoorway` lays round the door.
    builder.addBox(
        boards,
        [body.front, floor, -half],
        [body.back, wallTop, half],
        ["front"],
    );
    addDoorway(builder, boards);
    //  Bare timber round the floor's edge, under the eaves and at the
    //  corners.
    for (const y of [floor - 0.06, wallTop - 0.06])
        builder.addBox(
            trimWood,
            [body.front - 0.03, y, -half - 0.03],
            [body.back + 0.03, y + 0.08, half + 0.03],
            ["bottom"],
        );
    for (const x of [body.front - 0.04, body.back - 0.04])
        for (const z of [-half - 0.04, half - 0.04])
            builder.addBox(
                trimWood,
                [x, floor, z],
                [x + 0.08, wallTop, z + 0.08],
                ["bottom", "top"],
            );
    addRoof(builder);
    addWheel(builder, wheel.back.x, wheel.back.radius);
    addWheel(builder, wheel.front.x, wheel.front.radius);
    for (const { x, radius } of [wheel.back, wheel.front])
        addRod(
            builder,
            trimWood,
            [x, radius, -half - wheel.out],
            [x, radius, half + wheel.out],
            0.03,
        );
    //  The bench: its seat against the body, its sides, the footboard
    //  sloping down before it and the board under its front.
    builder.addBox(
        trimWood,
        [bench.front, bench.seat - 0.08, -half + 0.08],
        [body.front, bench.seat, half - 0.08],
    );
    for (const z of [-half + 0.08, half - 0.14])
        builder.addBox(
            trimWood,
            [bench.front, bench.seat, z],
            [body.front, bench.seat + 0.22, z + 0.06],
        );
    builder.addBox(
        boards,
        [bench.footFront, floor, -half + 0.08],
        [body.front, bench.foot, half - 0.08],
        ["bottom"],
    );
    builder.addBox(
        trimWood,
        [bench.front - 0.02, bench.foot, -half + 0.08],
        [bench.front + 0.04, bench.seat - 0.08, half - 0.08],
    );
    for (const across of [-1, 1])
        addRod(
            builder,
            trimWood,
            [bench.footFront, floor, (across * shaft.apart) / 2],
            [shaft.reach, shaft.rise, (across * shaft.apart) / 2],
            shaft.radius,
        );
    //  The lamp's iron rod down from the roof.
    const [lanternX, lanternY, lanternZ] = coachProportions.lantern;
    builder.addBox(
        ironwork,
        [lanternX - 0.02, lanternY + 0.24, lanternZ - 0.02],
        [lanternX + 0.02, wallTop, lanternZ + 0.02],
    );
    return builder.build();
}

/** The ground the coach covers about its origin, x and z: its body,
 *  wheels and bench, the open door and its step, and its shafts and its
 *  horse before it. */
export function measureCoachFootprint() {
    const north = -(width / 2 + wheel.out + wheel.width);
    const south =
        width / 2 +
        Math.sin(coachProportions.doorSwing) * (doorway.back - doorway.front);
    const back = body.back + roof.over;
    const front = coachHorse[0] - horseReach;
    return {
        center: [(back + front) / 2, (south + north) / 2] as const,
        size: [back - front, south - north] as const,
    };
}

/** The coach's collider over its footprint, so nobody walks through the
 *  horse. */
export function buildCoach(): ColliderOptions[] {
    const { center, size } = measureCoachFootprint();
    const height = wallTop + roof.rise;
    return [
        {
            shape: box({ size: [size[0], height, size[1]] }),
            offset: [center[0], height / 2, center[1]],
        },
    ];
}

/** What `Coach` takes. */
export interface CoachProps {
    look: CoachLook;
}

//  The lamppost's warm pool, a little shorter, as one lamp in a coach.
const lanternLight = {
    color: "#ffb46b",
    intensity: 18,
    distance: 8,
    flicker: 0.2,
    priority: 2,
};

//  The room the open door shows, lit amber by its lamp by day and by
//  night as the concept lights it: unlit faces, so no sun or shadow dims
//  them, darker toward the floor, with a bench along the far wall.
const roomTones = {
    top: new Color("#d98a3c"),
    floor: new Color("#5e3016"),
    benchTop: new Color("#a8612a"),
    benchFront: new Color("#4a2410"),
};
const roomBench = { height: 0.42, depth: 0.32 };

/** The lit room's faces with a colour at each corner: the far wall from
 *  amber under the roof down to the floor's dark, the floor, and the
 *  bench's top and front. */
function shapeRoom() {
    const inside = width / 2 - 0.06;
    const left = doorway.front - 0.2;
    const right = doorway.back + 0.2;
    const seat = floor + roomBench.height;
    const front = -inside + roomBench.depth;
    const positions: number[] = [];
    const colors: number[] = [];
    const addFace = (corners: readonly Point[], tones: readonly Color[]) => {
        for (const index of [0, 1, 2, 0, 2, 3]) {
            positions.push(...corners[index]);
            colors.push(tones[index].r, tones[index].g, tones[index].b);
        }
    };
    const { top, floor: dark, benchTop, benchFront } = roomTones;
    const middle = top.clone().lerp(dark, 0.55);
    addFace(
        [
            [left, seat, -inside],
            [right, seat, -inside],
            [right, wallTop, -inside],
            [left, wallTop, -inside],
        ],
        [middle, middle, top, top],
    );
    addFace(
        [
            [left, floor + 0.02, inside],
            [right, floor + 0.02, inside],
            [right, floor + 0.02, -inside],
            [left, floor + 0.02, -inside],
        ],
        [dark, dark, dark, dark],
    );
    addFace(
        [
            [left, seat, front],
            [right, seat, front],
            [right, seat, -inside],
            [left, seat, -inside],
        ],
        [benchTop, benchTop, benchTop, benchTop],
    );
    addFace(
        [
            [left, floor, front],
            [right, floor, front],
            [right, seat, front],
            [left, seat, front],
        ],
        [benchFront, benchFront, benchFront, benchFront],
    );
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
    return geometry;
}

/** A closed coach, `look` its paint, its door open on its lit room, with
 *  its lamp lit at dusk. The horse and the driver are the game's to stand
 *  at `coachHorse` and sit at `coachSeat`. */
export function Coach({ look }: CoachProps) {
    const parts = useMemo(() => shapeCoach(look), [look]);
    const room = useMemo(() => shapeRoom(), []);
    return (
        <group>
            {parts.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                />
            ))}
            <mesh geometry={room}>
                <meshBasicMaterial vertexColors />
            </mesh>
            <Lantern
                position={coachProportions.lantern}
                swingSeed={7}
                light={lanternLight}
            />
        </group>
    );
}
