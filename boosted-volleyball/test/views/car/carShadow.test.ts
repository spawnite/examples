// @vitest-environment node
import {
    Euler,
    Group,
    Mesh,
    PerspectiveCamera,
    Quaternion,
    Vector3,
} from "three";
import { describe, expect, it } from "vitest";
import { readArenaNumbers } from "../../../src/arena/dimensions";
import {
    buildArenaSurface,
    buildOpenSurface,
} from "../../../src/arena/surface";
import { lobbyLight } from "../../../src/views/light/lobbyLight";
import { carSize } from "../../../src/car/car";
import { tuningDefaults } from "../../../src/tuning/defaults";
import {
    carContactSize,
    carShadowAirHeight,
    carShadowDarkness,
    carShadowFadeHeight,
    carShadowFarScale,
    carShadowGeometry,
    carShadowOpacity,
    carShadowScale,
    carShadowSize,
    createCarShadowMaterial,
    growCarShadowForEye,
    placeCarShadow,
    readAirCue,
    readDrawnHeight,
    readCarContactOpacity,
    readPixelsAtOneMetre,
    readShadowVertexScale,
    writeShadowLimits,
} from "../../../src/views/car/carShadow";
import { readDrawnUniforms, readNodeSlots } from "../programKeys";

describe("the flat sand under the shadow", () => {
    const court = readArenaNumbers(tuningDefaults);
    const end = court.length / 2;
    const side = court.width / 2;

    it.each([0, 0.5, 8])("stops at the foot of a %i m cut", (cornerCut) => {
        const surface = buildArenaSurface({
            ...court,
            curveRadius: 2.56,
            cornerCut,
        });
        const limits = new Vector3();
        writeShadowLimits(limits, surface);
        expect(limits.x).toBeCloseTo(end - surface.radius);
        expect(limits.y).toBeCloseTo(side - surface.radius);
        expect(limits.z).toBeCloseTo(
            Math.min(
                end + side - 2 * surface.radius,
                end + side - cornerCut - surface.radius * Math.SQRT2,
            ),
        );
    });

    it("clips a square court too and clears the limits on open ground", () => {
        const limits = new Vector3();
        const flat = buildArenaSurface({
            ...court,
            curveRadius: 0,
            cornerCut: 0,
        });
        writeShadowLimits(limits, flat);
        expect(limits.toArray()).toEqual([end, side, end + side]);
        writeShadowLimits(
            limits,
            buildOpenSurface(court, {
                floorAt: () => 0,
                floorTop: 0,
                boxes: [],
            }),
        );
        expect(limits.toArray()).toEqual([0, 0, 0]);
    });
});

/** The blob's parts round a mesh, as a car's view holds them, with plain
 *  values in place of the material's uniforms. */
function rigShadow(shadow: Mesh, parent: Group) {
    return {
        shadow,
        parent,
        material: { opacity: 0 },
        contact: { value: 0 },
        blobScale: { value: 1 },
        castAxis: { value: new Vector3() },
    };
}

//  The chase camera's lens on a 1080-pixel-tall view.
const pixelsAtOneMetre = readPixelsAtOneMetre(
    new PerspectiveCamera(59, 16 / 9),
    1080,
);

it("lays the shadow flat on the floor, facing up, a little past the car's footprint", () => {
    const geometry = carShadowGeometry();
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    if (!box) throw new Error("the shadow has no bounds");
    expect(box.min.y).toBe(0);
    expect(box.max.y).toBe(0);
    expect(box.max.x).toBeCloseTo(carShadowSize.halfWidth);
    expect(box.max.z).toBeCloseTo(carShadowSize.halfLength);
    expect(carShadowSize.halfWidth).toBeGreaterThan(0.45);
    expect(carShadowSize.halfWidth).toBeLessThan(0.7);
    expect(carShadowSize.halfLength).toBeGreaterThan(0.625);
    expect(carShadowSize.halfLength).toBeLessThan(0.9);
    const normal = geometry.getAttribute("normal");
    const up = new Vector3();
    for (let index = 0; index < normal.count; index++)
        expect(up.fromBufferAttribute(normal, index).y).toBeCloseTo(1);
});

it("is darkest in the middle and fades to nothing at the rim", () => {
    const geometry = carShadowGeometry();
    const position = geometry.getAttribute("position");
    const colour = geometry.getAttribute("color");
    expect(colour.itemSize).toBe(4);
    for (let index = 0; index < position.count; index++) {
        const reach = Math.hypot(
            position.getX(index) / carShadowSize.halfWidth,
            position.getZ(index) / carShadowSize.halfLength,
        );
        if (reach < 1e-6) expect(colour.getW(index)).toBe(1);
        if (reach > 0.999) expect(colour.getW(index)).toBe(0);
    }
});

it.each([0, Math.PI / 2, -2.7])(
    "casts inland at heading %f until the tyres lift",
    (yaw) => {
        const parent = new Group();
        const shadow = new Mesh(carShadowGeometry());
        parent.add(shadow);
        const rig = rigShadow(shadow, parent);
        const attitude = new Quaternion().setFromAxisAngle(
            new Vector3(0, 1, 0),
            yaw,
        );
        parent.quaternion.copy(attitude);
        const place = (height: number) =>
            placeCarShadow(rig, {
                attitude,
                height,
                isAirCue: true,
                floorY: 0,
            });
        place(0);
        const [x, , z] = lobbyLight.sun.direction;
        const sun = new Vector3(x, 0, z).normalize();
        const cast = rig.castAxis.value
            .clone()
            .applyQuaternion(shadow.getWorldQuaternion(new Quaternion()));
        expect(cast.dot(sun)).toBeCloseTo(-1);
        expect(rig.contact.value).toBeGreaterThan(0);
        place(0.16);
        expect(rig.contact.value).toBe(0);
        expect(rig.material.opacity).toBeGreaterThan(0);
    },
);

it("draws both body patches within the original index budget", () => {
    const geometry = carShadowGeometry();
    const colors = geometry.getAttribute("color");
    const drawn = geometry.index?.array ?? [];
    expect(drawn.length).toBeLessThanOrEqual(160 * 3);
    expect(new Set(Array.from(drawn, (i) => colors.getY(i)))).toEqual(
        new Set([0, 1]),
    );
});

it("lays a dark contact patch under each tyre, marked apart from the blob", () => {
    //  The buggy's four tyres, x across and z along, from its middle.
    const wheels = [
        { x: -0.39, z: -0.6 },
        { x: 0.39, z: -0.6 },
        { x: -0.39, z: 0.25 },
        { x: 0.39, z: 0.25 },
    ];
    const geometry = carShadowGeometry(wheels);
    const position = geometry.getAttribute("position");
    const colour = geometry.getAttribute("color");
    //  The vertices the triangles draw, so a ring left in the lists but out
    //  of the mesh counts for nothing.
    const drawn = new Set(geometry.index?.array ?? []);
    for (const wheel of wheels) {
        let middle = 0;
        let rim = 0;
        for (const index of drawn) {
            if (colour.getX(index) !== 1) continue;
            const reach = Math.hypot(
                (position.getX(index) - wheel.x) / carContactSize.halfWidth,
                (position.getZ(index) - wheel.z) / carContactSize.halfLength,
            );
            if (reach < 1e-6) middle = colour.getW(index);
            if (Math.abs(reach - 1) < 1e-6) {
                expect(colour.getW(index)).toBe(0);
                rim++;
            }
        }
        expect(middle).toBe(1);
        //  A whole ring at the patch's full size, clear at its edge.
        expect(rim).toBe(32);
    }
    //  The blob's own vertices carry no mark, so its fade stays its own.
    const blob = carShadowGeometry();
    const blobColour = blob.getAttribute("color");
    for (let index = 0; index < blobColour.count; index++)
        expect(blobColour.getX(index)).toBe(0);
    expect(geometry.index?.count).toBeGreaterThan(blob.index?.count ?? 0);
});

it("draws each patch from its own marked vertices, facing up, beside the unmarked blob", () => {
    const wheels = [
        { x: -0.39, z: -0.6 },
        { x: 0.39, z: -0.6 },
        { x: -0.39, z: 0.25 },
        { x: 0.39, z: 0.25 },
    ];
    const geometry = carShadowGeometry(wheels);
    const position = geometry.getAttribute("position");
    const colour = geometry.getAttribute("color");
    const index = geometry.index?.array ?? [];
    const corner = (at: number) =>
        new Vector3().fromBufferAttribute(position, index[at]);
    //  The nearest tyre to a vertex, or -1 for the blob's.
    const owner = (vertex: number) => {
        if (colour.getX(vertex) === 0) return -1;
        let best = 0;
        wheels.forEach((wheel, at) => {
            const far = (other: { x: number; z: number }) =>
                Math.hypot(
                    position.getX(vertex) - other.x,
                    position.getZ(vertex) - other.z,
                );
            if (far(wheel) < far(wheels[best])) best = at;
        });
        return best;
    };
    const triangles = new Map<number, number>();
    for (let at = 0; at < index.length; at += 3) {
        const owners = [0, 1, 2].map((corner) => owner(index[at + corner]));
        //  A triangle never joins the blob to a patch or two patches.
        expect(new Set(owners).size).toBe(1);
        triangles.set(owners[0], (triangles.get(owners[0]) ?? 0) + 1);
        const a = corner(at);
        const up = new Vector3()
            .subVectors(corner(at + 1), a)
            .cross(new Vector3().subVectors(corner(at + 2), a));
        expect(up.y).toBeGreaterThan(0);
    }
    //  The blob as it was, and every patch whole: its middle's fan and its
    //  ring out to the clear rim.
    expect(triangles.get(-1)).toBe((carShadowGeometry().index?.count ?? 0) / 3);
    for (const at of wheels.keys()) expect(triangles.get(at)).toBe(96);
});

it("lifts the contact patches off the sand as soon as the tyres leave it", () => {
    expect(readCarContactOpacity(0)).toBeGreaterThan(0.8);
    expect(readCarContactOpacity(-0.05)).toBeCloseTo(readCarContactOpacity(0));
    expect(readCarContactOpacity(0.05)).toBeLessThan(readCarContactOpacity(0));
    //  A car a quarter of a metre up has no patches, but keeps its blob.
    expect(readCarContactOpacity(0.25)).toBe(0);
    expect(carShadowOpacity(0.25, false)).toBeGreaterThan(0.5);
});

it("fades as the car rises and is gone high in the air", () => {
    for (const isAirCue of [false, true]) {
        expect(carShadowOpacity(0, isAirCue)).toBeCloseTo(carShadowDarkness);
        expect(carShadowOpacity(1, isAirCue)).toBeLessThan(
            carShadowOpacity(0.2, isAirCue),
        );
        expect(carShadowOpacity(10, isAirCue)).toBe(0);
        expect(carShadowOpacity(-0.1, isAirCue)).toBeCloseTo(carShadowDarkness);
    }
});

it("keeps a cue that reads under an airborne car while the cue is on", () => {
    expect(carShadowOpacity(carShadowFadeHeight, false)).toBe(0);
    expect(carShadowOpacity(5, true)).toBeGreaterThan(0.4);
    expect(carShadowOpacity(5, false)).toBe(0);
    expect(carShadowOpacity(carShadowAirHeight, true)).toBe(0);
    //  Never lighter than the contact shadow, and falling all the way up.
    let last = carShadowOpacity(0, true);
    for (let height = 0.1; height <= carShadowAirHeight; height += 0.1) {
        const now = carShadowOpacity(height, true);
        expect(now).toBeGreaterThanOrEqual(carShadowOpacity(height, false));
        expect(now).toBeLessThan(last);
        last = now;
    }
});

it("shrinks as the car rises, and never grows", () => {
    expect(carShadowScale(0)).toBe(1);
    expect(carShadowScale(-0.1)).toBe(1);
    expect(carShadowScale(1)).toBeLessThan(carShadowScale(0.2));
    expect(carShadowScale(1)).toBeGreaterThan(0);
    expect(carShadowScale(10)).toBeGreaterThan(0);
    expect(carShadowScale(10)).toBeLessThanOrEqual(carShadowScale(1));
});

it("keeps most of its size high in the air, so the mark reads as the car's", () => {
    expect(carShadowScale(carShadowFadeHeight)).toBeCloseTo(0.85);
    expect(carShadowScale(5)).toBeCloseTo(0.85);
});

describe.each([
    ["level", 0, 0],
    ["pitched nose up", Math.PI / 2, 0],
    ["rolled on its side", 0, Math.PI / 2],
    ["upside down", 0, Math.PI],
    ["mid backflip", -2.2, 0.3],
])("a car %s in the air", (_name, pitch, roll) => {
    //  The car's group carries its whole attitude, as the sprung car's
    //  entity does, turned 30 degrees from the nose's -z.
    const yaw = Math.PI / 6;
    const attitude = new Quaternion().setFromEuler(
        new Euler(pitch, yaw, roll, "YXZ"),
    );
    const parent = new Group();
    parent.position.set(2, 0.9, -3);
    parent.quaternion.copy(attitude);
    const shadow = new Mesh(carShadowGeometry());
    parent.add(shadow);
    const rig = rigShadow(shadow, parent);
    placeCarShadow(rig, {
        attitude,
        height: 0.6,
        isAirCue: true,
        floorY: 0.012,
    });
    shadow.updateWorldMatrix(true, false);

    it("lays its blob on the floor under the car", () => {
        const centre = shadow.getWorldPosition(new Vector3());
        expect(centre.x).toBeCloseTo(2);
        expect(centre.y).toBeCloseTo(0.012);
        expect(centre.z).toBeCloseTo(-3);
    });

    it("keeps the blob flat, facing up, turned by the heading alone", () => {
        const turn = shadow.getWorldQuaternion(new Quaternion());
        const up = new Vector3(0, 1, 0).applyQuaternion(turn);
        expect(up.y).toBeCloseTo(1);
        const along = new Vector3(0, 0, -1).applyQuaternion(turn);
        expect(Math.abs(along.y)).toBeLessThan(1e-6);
        //  The long axis lies along the car's heading or its reverse.
        const heading = Math.atan2(-along.x, -along.z);
        const off = Math.abs(Math.sin(heading - yaw));
        expect(off).toBeLessThan(1e-6);
    });

    it("keeps the same height cue through a turn in the air", () => {
        expect(shadow.scale.x).toBe(1);
        expect(rig.blobScale.value).toBeCloseTo(carShadowScale(0.6));
        expect(rig.material.opacity).toBeCloseTo(carShadowOpacity(0.6, true));
        expect(rig.contact.value).toBe(readCarContactOpacity(0.6));
        expect(shadow.visible).toBe(true);
    });
});

it.each([
    [0.85, 1],
    [0.7, 0.5],
    [0.55, 0],
])(
    "fades the shadow and the tyre marks together with up at %f",
    (up, share) => {
        const parent = new Group();
        const shadow = new Mesh(carShadowGeometry());
        parent.add(shadow);
        const rig = rigShadow(shadow, parent);
        placeCarShadow(rig, {
            attitude: new Quaternion().setFromEuler(
                new Euler(Math.acos(up), 1.4, 0, "YXZ"),
            ),
            height: 0,
            isAirCue: true,
            floorY: 0.012,
        });
        expect(rig.material.opacity).toBeCloseTo(carShadowDarkness * share);
        expect(rig.contact.value).toBeCloseTo(readCarContactOpacity(0) * share);
    },
);

it("releases the tilt fade as the tyres leave the sand", () => {
    const parent = new Group();
    const shadow = new Mesh(carShadowGeometry());
    parent.add(shadow);
    const rig = rigShadow(shadow, parent);
    const attitude = new Quaternion().setFromEuler(
        new Euler(Math.PI / 2, 0, 0),
    );
    for (const [height, share] of [
        [0, 0],
        [0.075, 0.5],
        [0.15, 1],
    ]) {
        placeCarShadow(rig, { attitude, height, isAirCue: true, floorY: 0 });
        expect(rig.material.opacity).toBeCloseTo(
            carShadowOpacity(height, true) * share,
        );
        expect(rig.contact.value).toBe(0);
    }
});

it("shows the vertical patch until it fades, with or without the air cue", () => {
    const parent = new Group();
    const shadow = new Mesh(carShadowGeometry());
    parent.add(shadow);
    const rig = rigShadow(shadow, parent);
    const place = {
        attitude: new Quaternion(),
        height: 0,
        isAirCue: false,
        floorY: 0,
    };
    placeCarShadow(rig, place);
    expect(shadow.visible).toBe(true);
    placeCarShadow(rig, {
        ...place,
        height: 10,
    });
    expect(shadow.visible).toBe(false);
    placeCarShadow(rig, {
        ...place,
        height: 4,
    });
    expect(shadow.visible).toBe(false);
    placeCarShadow(rig, {
        ...place,
        isAirCue: true,
        height: 4,
    });
    expect(shadow.visible).toBe(true);
});

it("reads the pixels a metre spans one metre from a perspective camera", () => {
    const tall = 1080 / (2 * Math.tan((59 / 2) * (Math.PI / 180)));
    expect(pixelsAtOneMetre).toBeCloseTo(tall);
    //  Read from the projection, so a zoomed lens counts.
    const zoomed = new PerspectiveCamera(59, 16 / 9);
    zoomed.zoom = 0.5;
    zoomed.updateProjectionMatrix();
    expect(readPixelsAtOneMetre(zoomed, 1080)).toBeCloseTo(tall / 2);
    //  With no perspective lens, no floor: the blob keeps its size.
    expect(readPixelsAtOneMetre(new Group() as never, 1080)).toBe(0);
    expect(carShadowFarScale(0, 1)).toBe(1);
});

//  The half extent across the screen of an ellipse with these half sizes,
//  for a screen axis whose share along the length is `along`.
function across(halfWidth: number, halfLength: number, along: number) {
    const side = Math.sqrt(1 - along * along);
    return Math.hypot(halfLength * along, halfWidth * side);
}

//  Pixels the blob's half-dark ring stands past the car's footprint across
//  the screen, for a car seen with its length at `along` of the screen's
//  horizontal.
function pixelsPast(pixelsPerMetre: number, along: number) {
    const scale = carShadowFarScale(pixelsPerMetre, along);
    const ring = across(
        carShadowSize.halfWidth * 0.8,
        carShadowSize.halfLength * 0.8,
        along,
    );
    const foot = across(carSize[0] / 2, carSize[2] / 2, along);
    return (scale * ring - foot) * pixelsPerMetre;
}

const headings = [
    ["side on", 1],
    ["three quarters", Math.SQRT1_2],
    ["end on", 0],
] as const;

describe.each(headings)("a far car seen %s", (_name, along) => {
    it("keeps the blob's size near the eye", () => {
        expect(carShadowFarScale(pixelsAtOneMetre / 5, along)).toBe(1);
    });

    it("stands the half-dark ring at least 3 px past the footprint across the screen", () => {
        let last = 1;
        for (const distance of [10, 20, 40, 60, 90]) {
            const pixelsPerMetre = pixelsAtOneMetre / distance;
            const scale = carShadowFarScale(pixelsPerMetre, along);
            expect(scale).toBeGreaterThanOrEqual(last);
            last = scale;
            expect(pixelsPast(pixelsPerMetre, along)).toBeGreaterThanOrEqual(
                3 - 1e-9,
            );
        }
        expect(last).toBeGreaterThan(1.2);
    });

    it.each([
        [40, 720],
        [75, 720],
        [40, 1440],
        [75, 1440],
    ])("holds through a %d degree lens on a %d px view", (fov, height) => {
        const lens = readPixelsAtOneMetre(
            new PerspectiveCamera(fov, 16 / 9),
            height,
        );
        for (const distance of [15, 45, 90])
            expect(pixelsPast(lens / distance, along)).toBeGreaterThanOrEqual(
                3 - 1e-9,
            );
    });
});

it("grows an end-on car's blob more than a side-on one's", () => {
    //  The blob stands less past the car across its width than along its
    //  length, so a car facing the eye needs more growth to show it.
    const pixelsPerMetre = pixelsAtOneMetre / 60;
    expect(carShadowFarScale(pixelsPerMetre, 0)).toBeGreaterThan(
        carShadowFarScale(pixelsPerMetre, 1) + 0.05,
    );
});

describe("growing the blob for the camera that draws it", () => {
    //  A car on the floor, its nose turned `yaw` from -z, its blob laid and
    //  its matrices current, as the renderer holds them at the draw.
    function layBlob(car: Vector3, yaw: number) {
        const parent = new Group();
        parent.position.copy(car);
        const shadow = new Mesh(carShadowGeometry());
        parent.add(shadow);
        parent.updateMatrixWorld(true);
        const rig = rigShadow(shadow, parent);
        const size = placeCarShadow(rig, {
            attitude: new Quaternion().setFromAxisAngle(
                new Vector3(0, 1, 0),
                yaw,
            ),
            height: 0,
            isAirCue: true,
            floorY: 0,
        });
        parent.updateMatrixWorld(true);
        return { rig, size };
    }

    function lens(eye: Vector3, target: Vector3, fov = 59) {
        const camera = new PerspectiveCamera(fov, 16 / 9);
        camera.position.copy(eye);
        camera.lookAt(target);
        camera.updateMatrixWorld();
        return camera;
    }

    function growFor(car: Vector3, yaw: number, eye: Vector3, target: Vector3) {
        const { rig, size } = layBlob(car, yaw);
        growCarShadowForEye(rig, {
            size,
            camera: lens(eye, target),
            viewHeight: 1080,
        });
        return rig.blobScale.value;
    }

    it("keeps the blob's size for a near eye at any heading", () => {
        for (const yaw of [0, 0.7, Math.PI / 2, 2.5])
            expect(
                growFor(
                    new Vector3(0, 0.6, 0),
                    yaw,
                    new Vector3(0, 2, 5),
                    new Vector3(0, 0, 0),
                ),
            ).toBeCloseTo(1);
    });

    it("sizes an end-on far car across its width, and a side-on one along its length", () => {
        //  The car's nose points down -z at no yaw, so an eye 60 m along z
        //  looking down -z sees it end on.
        const eye = new Vector3(0, 0.6, 60);
        const distance = eye.distanceTo(new Vector3(0, 0, 0));
        const pixelsPerMetre = pixelsAtOneMetre / distance;
        const endOn = growFor(new Vector3(0, 0.6, 0), 0, eye, new Vector3());
        expect(endOn).toBeCloseTo(carShadowFarScale(pixelsPerMetre, 0), 3);
        const sideOn = growFor(
            new Vector3(0, 0.6, 0),
            Math.PI / 2,
            eye,
            new Vector3(),
        );
        expect(sideOn).toBeCloseTo(carShadowFarScale(pixelsPerMetre, 1), 3);
    });

    it("reads the same for a car and camera moved together", () => {
        const here = growFor(
            new Vector3(0, 0.6, 0),
            0.4,
            new Vector3(10, 1.4, 40),
            new Vector3(0, 0, 0),
        );
        const there = growFor(
            new Vector3(-30, 0.6, 12),
            0.4,
            new Vector3(-20, 1.4, 52),
            new Vector3(-30, 0, 12),
        );
        expect(there).toBeCloseTo(here, 6);
        expect(here).toBeGreaterThan(1);
    });

    it("keeps each contact patch under its tyre as the blob grows for a far eye", () => {
        const wheels = [
            { x: -0.39, z: -0.6 },
            { x: 0.39, z: -0.6 },
            { x: -0.39, z: 0.25 },
            { x: 0.39, z: 0.25 },
        ];
        const up = new Vector3(0, 1, 0);
        for (const yaw of [0, Math.PI / 2])
            for (const eye of [
                new Vector3(3, 2, 3),
                new Vector3(3, 0.6, 58),
                new Vector3(63, 0.6, -2),
            ]) {
                const parent = new Group();
                parent.position.set(3, 0.6, -2);
                const shadow = new Mesh(carShadowGeometry(wheels));
                parent.add(shadow);
                parent.updateMatrixWorld(true);
                const rig = rigShadow(shadow, parent);
                const size = placeCarShadow(rig, {
                    attitude: new Quaternion().setFromAxisAngle(up, yaw),
                    height: 0,
                    isAirCue: true,
                    floorY: 0,
                });
                parent.updateMatrixWorld(true);
                growCarShadowForEye(rig, {
                    size,
                    camera: lens(eye, new Vector3(3, 0, -2)),
                    viewHeight: 1080,
                });
                if (eye.y < 1) expect(rig.blobScale.value).toBeGreaterThan(1.1);
                const position = shadow.geometry.getAttribute("position");
                const colour = shadow.geometry.getAttribute("color");
                const patch = readShadowVertexScale(1, rig.blobScale.value);
                for (const wheel of wheels) {
                    let found = 0;
                    for (let at = 0; at < position.count; at++) {
                        if (colour.getX(at) !== 1 || colour.getW(at) !== 1)
                            continue;
                        const local = new Vector3().fromBufferAttribute(
                            position,
                            at,
                        );
                        if (
                            Math.hypot(local.x - wheel.x, local.z - wheel.z) >
                            1e-6
                        )
                            continue;
                        found++;
                        const drawn = local
                            .multiply(new Vector3(patch, 1, patch))
                            .applyMatrix4(shadow.matrixWorld);
                        const tyre = new Vector3(wheel.x, 0, wheel.z)
                            .applyAxisAngle(up, yaw)
                            .add(new Vector3(3, 0, -2));
                        expect(drawn.distanceTo(tyre)).toBeLessThan(1e-6);
                    }
                    expect(found).toBe(1);
                }
            }
    });

    it("follows a camera that snaps from end on to side on, from its laid size", () => {
        const { rig, size } = layBlob(new Vector3(0, 0.6, 0), 0);
        const pixelsPerMetre = pixelsAtOneMetre / 60;
        growCarShadowForEye(rig, {
            size,
            camera: lens(new Vector3(0, 0, 60), new Vector3()),
            viewHeight: 1080,
        });
        expect(rig.blobScale.value).toBeCloseTo(
            carShadowFarScale(pixelsPerMetre, 0),
            3,
        );
        //  The next draw, from beside the car: the growth is the side-on
        //  one, from the laid size, not stacked on the last.
        growCarShadowForEye(rig, {
            size,
            camera: lens(new Vector3(60, 0, 0), new Vector3()),
            viewHeight: 1080,
        });
        expect(rig.blobScale.value).toBeCloseTo(
            carShadowFarScale(pixelsPerMetre, 1),
            3,
        );
    });

    it("takes the end-on growth from a camera whose right has no part on the floor", () => {
        const camera = lens(new Vector3(60, 0, 0), new Vector3());
        camera.rotateZ(Math.PI / 2);
        camera.updateMatrixWorld();
        const { rig, size } = layBlob(new Vector3(0, 0.6, 0), 0);
        growCarShadowForEye(rig, { size, camera, viewHeight: 1080 });
        expect(rig.blobScale.value).toBeCloseTo(
            carShadowFarScale(pixelsAtOneMetre / 60, 0),
            3,
        );
    });

    it("stands the half-dark ring about 3 px past the footprint on the screen", () => {
        //  Projected through a 1920 by 1080 chase lens tipped 3 degrees
        //  down, an eye 1.4 m over the sand, for cars ahead and off to
        //  the side at many headings: the nearer side of the ring stands
        //  past the footprint on both sides by at least 2.5 px, and about
        //  3 px or more on the whole.
        const geometry = carShadowGeometry();
        const position = geometry.getAttribute("position");
        const eye = new Vector3(0, 1.4, 0);
        const margins: number[] = [];
        for (const ahead of [18, 30, 45, 60, 80])
            for (const aside of [0, 0.3, 0.6])
                for (const yaw of [0, 0.5, 1.05, 1.6, 2.4]) {
                    const camera = new PerspectiveCamera(59, 1920 / 1080);
                    camera.position.copy(eye);
                    camera.rotation.set(-(3 * Math.PI) / 180, 0, 0, "YXZ");
                    camera.updateMatrixWorld();
                    const car = new Vector3(aside * ahead, 0.6, -ahead);
                    const { rig, size } = layBlob(car, yaw);
                    growCarShadowForEye(rig, {
                        size,
                        camera,
                        viewHeight: 1080,
                    });
                    const blob = readShadowVertexScale(0, rig.blobScale.value);
                    const toPixel = (point: Vector3) =>
                        ((point.project(camera).x + 1) / 2) * 1920;
                    const ring: number[] = [];
                    for (let index = 1 + 32; index < 1 + 64; index++)
                        ring.push(
                            toPixel(
                                new Vector3()
                                    .fromBufferAttribute(position, index)
                                    .multiply(new Vector3(blob, 1, blob))
                                    .applyMatrix4(rig.shadow.matrixWorld),
                            ),
                        );
                    const foot: number[] = [];
                    for (let step = 0; step < 64; step++) {
                        const angle = (step / 64) * Math.PI * 2;
                        foot.push(
                            toPixel(
                                new Vector3(
                                    Math.cos(angle) * (carSize[0] / 2),
                                    0,
                                    Math.sin(angle) * (carSize[2] / 2),
                                )
                                    .applyAxisAngle(new Vector3(0, 1, 0), yaw)
                                    .add(new Vector3(car.x, 0, car.z)),
                            ),
                        );
                    }
                    margins.push(
                        Math.min(
                            Math.min(...foot) - Math.min(...ring),
                            Math.max(...ring) - Math.max(...foot),
                        ),
                    );
                }
        expect(Math.min(...margins)).toBeGreaterThanOrEqual(2.5);
        const sorted = [...margins].sort((a, b) => a - b);
        expect(sorted[Math.floor(sorted.length / 2)]).toBeGreaterThanOrEqual(3);
    });
});

describe("reading the view the blob draws into", () => {
    //  A renderer drawing into `target`, or into the canvas when it is
    //  null, whose viewport is `canvasHeight` CSS pixels tall.
    const drawing = (
        target: { viewport: { w: number } } | null,
        canvasHeight = 450,
        mip = 0,
        output: { viewport: { w: number } } | null = null,
    ) => ({
        getRenderTarget: () => target,
        getOutputRenderTarget: () => output,
        getViewport: (into: { w: number }) =>
            Object.assign(into, { w: canvasHeight }),
        getPixelRatio: () => 2,
        getActiveMipmapLevel: () => mip,
    });

    it("reads a bound target's viewport, not its whole height", () => {
        expect(readDrawnHeight(drawing({ viewport: { w: 512 } }))).toBe(512);
        //  A 512 px target drawn through a viewport 192 px high.
        expect(readDrawnHeight(drawing({ viewport: { w: 192 } }))).toBe(192);
    });

    it("reads the canvas's viewport in drawn pixels with no target", () => {
        expect(readDrawnHeight(drawing(null))).toBe(900);
        //  A sub-viewport of the canvas.
        expect(readDrawnHeight(drawing(null, 200.6))).toBe(401);
    });

    it("reads the output target's viewport when nothing else is bound", () => {
        expect(
            readDrawnHeight(drawing(null, 450, 0, { viewport: { w: 192 } })),
        ).toBe(192);
        //  A bound target comes before the output target.
        expect(
            readDrawnHeight(
                drawing({ viewport: { w: 512 } }, 450, 0, {
                    viewport: { w: 192 },
                }),
            ),
        ).toBe(512);
    });

    it("halves the height for each mip level below the top", () => {
        expect(readDrawnHeight(drawing({ viewport: { w: 512 } }, 450, 1))).toBe(
            256,
        );
        expect(readDrawnHeight(drawing(null, 450, 2))).toBe(225);
    });
});

describe("the airborne cue's switch", () => {
    it("reads a record with no key as the default, on", () => {
        expect(readAirCue({})).toBe(true);
    });

    it("reads the key when the record has it", () => {
        expect(readAirCue({ courtAirShadow: 0 })).toBe(false);
        expect(readAirCue({ courtAirShadow: 1 })).toBe(true);
    });
});

it("keys every car's blob as one program, each drawn with its own contact, size, cast and sand", () => {
    const left = createCarShadowMaterial();
    const right = createCarShadowMaterial();
    expect(readNodeSlots(right.material)).toEqual(readNodeSlots(left.material));
    const court = readArenaNumbers(tuningDefaults);
    left.setSurface(
        buildArenaSurface({ ...court, curveRadius: 0, cornerCut: 0 }),
    );
    right.setSurface();
    left.contact.value = 0.25;
    left.blobScale.value = 1.5;
    left.castAxis.value.set(1, 0, 0);
    right.contact.value = 0.75;
    right.blobScale.value = 0.5;
    right.castAxis.value.set(0, 0, 1);
    const drawn = ({ material }: typeof left) => {
        const blob = new Mesh(undefined, material);
        return [
            ...readDrawnUniforms(material.positionNode, blob),
            ...readDrawnUniforms(material.opacityNode, blob),
        ];
    };
    //  The size and cast, then the contact and the sand's limits: a square
    //  court's ends, sides and their sum, and none on open ground.
    const [end, side] = [court.length / 2, court.width / 2];
    expect(drawn(left)).toEqual([
        1.5,
        [1, 0, 0],
        0.25,
        [end, side, end + side],
    ]);
    expect(drawn(right)).toEqual([0.5, [0, 0, 1], 0.75, [0, 0, 0]]);
});
