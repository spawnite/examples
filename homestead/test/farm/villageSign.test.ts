// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Position } from "@spawnite/engine";
import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import {
    travelArchProportions,
    villageSignShape,
} from "../../src/kits/diorama-village";
import { FarmMap, roads } from "../../src/farm/maps";
import { farmCameraPitch } from "../../src/farm/prompt";
import { listTravelArches } from "../../src/farm/TravelArches";
import { villageSignPosition } from "../../src/farm/VillageCheer";

//  FarmCamera's lens and aim. At the opening zoom its reference spans
//  10 m across a screen's short side, 6.8 m on an upright phone with no
//  enemy standing, and its zoom range reaches 0.6 to 2.11 times as far.
const fov = 28;
const aimHeight = 1;
const halfFov = Math.tan(MathUtils.degToRad(fov / 2));
const pinches = [0.6, 1, 1.5 / 0.71];

/** A screen the farm is played on, and the metres its short side spans
 *  at the opening zoom. */
interface Frame {
    name: string;
    aspect: number;
    across: number;
}

const frames: Frame[] = [
    { name: "a wide screen", aspect: 16 / 9, across: 10 },
    { name: "an upright phone in a fight", aspect: 390 / 844, across: 10 },
    { name: "an upright phone at peace", aspect: 390 / 844, across: 6.8 },
];

/** The eye's metres from its aim at the opening zoom on `frame`. */
const readEyeMetres = ({ aspect, across }: Frame) =>
    across / 2 / (halfFov * Math.min(aspect, 1));

/** The farm's camera on `frame`, `metres` off, aimed at the farmer
 *  standing at `at`. */
function aimCamera(frame: Frame, metres: number, at: Position) {
    const pitch = MathUtils.degToRad(farmCameraPitch);
    const camera = new PerspectiveCamera(fov, frame.aspect, 0.1, 200);
    const [x, y, z] = at;
    const aim = new Vector3(x, y + aimHeight, z);
    camera.position
        .set(0, Math.sin(pitch), Math.cos(pitch))
        .multiplyScalar(metres)
        .add(aim);
    camera.lookAt(aim);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    return camera;
}

/** The box on the screen `points` fill, from -1 to 1 across and up. */
function projectBounds(camera: PerspectiveCamera, points: Position[]) {
    const shown = points.map(([x, y, z]) =>
        new Vector3(x, y, z).project(camera),
    );
    const xs = shown.map(({ x }) => x);
    const ys = shown.map(({ y }) => y);
    return {
        left: Math.min(...xs),
        right: Math.max(...xs),
        bottom: Math.min(...ys),
        top: Math.max(...ys),
    };
}

/** The roof's eaves, ridge and gable signs of an arch standing at
 *  `middle`, turned `yawRadians` about up. */
function readRoofPoints(middle: Position, yawRadians: number) {
    const { eaves, ridge, roofDepth, sign } = travelArchProportions;
    const local: Position[] = [];
    for (const z of [-roofDepth, roofDepth])
        local.push(
            [-eaves.x, eaves.y, z],
            [eaves.x, eaves.y, z],
            [0, ridge, z],
        );
    for (const z of [-sign.out, sign.out])
        for (const x of [-sign.radius, sign.radius])
            for (const y of [sign.y - sign.radius, sign.y + sign.radius])
                local.push([x, y, z]);
    const [mx, my, mz] = middle;
    const cos = Math.cos(yawRadians);
    const sin = Math.sin(yawRadians);
    return local.map(([x, y, z]): Position => [
        mx + x * cos + z * sin,
        my + y,
        mz - x * sin + z * cos,
    ]);
}

const [signX, signY, signZ] = villageSignPosition;
const { width, board } = villageSignShape;
const boardPoints = [-width / 2, width / 2].flatMap((x): Position[] =>
    [board.bottom, board.top].map((y) => [signX + x, signY + y, signZ]),
);

const road = roads.find(
    ({ from, to }) => from === FarmMap.Farm && to === FarmMap.Village,
);

describe("the farm's village sign", () => {
    it("shows its board under no arch's roof from the road in, at every zoom", () => {
        if (!road) throw new Error("The farm has no road to the village.");
        const arches = listTravelArches(FarmMap.Farm);
        expect(arches.length).toBeGreaterThan(0);
        //  The farmer walks in from under the arch to the road's arrival.
        const [fromX, , fromZ] = road.position;
        const [toX, toY, toZ] = road.end.position;
        for (let step = 0; step <= 8; step += 1) {
            const share = step / 8;
            const at: Position = [
                fromX + (toX - fromX) * share,
                toY,
                fromZ + (toZ - fromZ) * share,
            ];
            for (const frame of frames)
                for (const pinch of pinches) {
                    const camera = aimCamera(
                        frame,
                        readEyeMetres(frame) * pinch,
                        at,
                    );
                    const sign = projectBounds(camera, boardPoints);
                    for (const { to, placement } of arches) {
                        const roof = projectBounds(
                            camera,
                            readRoofPoints(
                                placement.middle,
                                placement.yawRadians,
                            ),
                        );
                        const overlaps =
                            sign.left < roof.right &&
                            roof.left < sign.right &&
                            sign.bottom < roof.top &&
                            roof.bottom < sign.top;
                        expect(
                            overlaps,
                            `the arch to the ${to}, on ${frame.name} at ${pinch}x, ${share * 100}% along the road`,
                        ).toBe(false);
                    }
                }
        }
    });

    it("stands whole in the frame as the farmer arrives, on every screen", () => {
        if (!road) throw new Error("The farm has no road to the village.");
        for (const frame of frames) {
            const camera = aimCamera(
                frame,
                readEyeMetres(frame),
                road.end.position,
            );
            const sign = projectBounds(camera, boardPoints);
            expect(sign.left, frame.name).toBeGreaterThan(-1);
            expect(sign.right, frame.name).toBeLessThan(1);
            expect(sign.bottom, frame.name).toBeGreaterThan(-1);
            expect(sign.top, frame.name).toBeLessThan(1);
        }
    });
});
