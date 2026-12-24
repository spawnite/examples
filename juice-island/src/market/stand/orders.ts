import {
    BufferAttribute,
    BufferGeometry,
    CanvasTexture,
    Mesh,
    MeshBasicMaterial,
    MathUtils,
    Vector2,
    Vector3,
    LinearFilter,
    SRGBColorSpace,
    type Camera,
    type Texture,
} from "three";
import { plateau } from "../../land/layout";
import { marketSpots } from "../layout";
import {
    leftControls,
    noInsets,
    type MarketScreen,
    type ScreenMark,
} from "../screen";
import { MarketProduct } from "../market";
import { drawLime, drawBottle, drawOrange, drawPop } from "./pictures";
import { products } from "../products";
import type { readOrder } from "./service";

const tile = 160;
// Each product fills one row, from one missing to four.
const columns = 4;
const smileTile = products.length * columns;
const rows = Math.ceil((smileTile + 1) / columns);
const cream = "#fff9df";
const ink = "#4a271b";
const radius = 57;
const pictures: Record<
    MarketProduct,
    (context: CanvasRenderingContext2D) => void
> = {
    [MarketProduct.Orange]: drawOrange,
    [MarketProduct.Lime]: drawLime,
    [MarketProduct.Bottle]: drawBottle,
    [MarketProduct.Pop]: drawPop,
};

function createPictures() {
    const canvas = document.createElement("canvas");
    canvas.width = tile * columns;
    canvas.height = tile * rows;
    const context = canvas.getContext("2d");
    if (!context)
        throw new Error("A canvas is required to draw shopper orders");
    for (let index = 0; index <= smileTile; index++) {
        context.save();
        context.translate(
            ((index % columns) + 0.5) * tile,
            (Math.floor(index / columns) + 0.43) * tile,
        );
        context.lineWidth = 5;
        context.lineJoin = "round";
        context.fillStyle = cream;
        context.strokeStyle = ink;
        context.beginPath();
        context.moveTo(-12, radius - 1);
        context.arc(0, 0, radius, Math.PI / 2 + 0.2, Math.PI * 2.5 - 0.2);
        context.lineTo(0, 78);
        context.closePath();
        context.fill();
        context.stroke();
        if (index === smileTile) {
            context.fillStyle = ink;
            context.lineCap = "round";
            context.lineWidth = 8;
            for (const x of [-18, 18]) {
                context.beginPath();
                context.arc(x, -8, 7, Math.PI, 2 * Math.PI);
                context.stroke();
            }
            context.beginPath();
            context.arc(0, 6, 24, 0.18, Math.PI - 0.18);
            context.stroke();
        } else {
            context.fillStyle = ink;
            context.textAlign = "center";
            context.font = "900 59px sans-serif";
            context.fillText(String((index % columns) + 1), 25, 20);
            context.translate(-52, -33);
            context.scale(0.64, 0.64);
            pictures[products[Math.floor(index / columns)]](context);
        }
        context.restore();
    }
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = LinearFilter;
    texture.generateMipmaps = false;
    return texture;
}

type Order = NonNullable<ReturnType<typeof readOrder>>;
interface MarkOptions {
    x: number;
    y: number;
    z: number;
    order: Order | null;
    size: number;
}

/** Two requests this many metres apart still draw at 86% of their size. */
const roomy = 1.5;

export function createOrders(texture: Texture = createPictures()) {
    const geometry = new BufferGeometry();
    // One request for each product, and a smile.
    const limit = products.length + 1;
    const pending: (MarkOptions | undefined)[] = [];
    const positions = new BufferAttribute(new Float32Array(limit * 12), 3);
    const uv = new BufferAttribute(new Float32Array(limit * 8), 2);
    geometry.setAttribute("position", positions);
    geometry.setAttribute("uv", uv);
    geometry.setIndex(
        Array.from({ length: limit }, (_, index) =>
            [0, 1, 2, 0, 2, 3].map((corner) => index * 4 + corner),
        ).flat(),
    );
    const material = new MeshBasicMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        toneMapped: false,
    });
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 15;
    const placed = new Float32Array(limit * 2);
    const point = new Vector3();
    const requests: ScreenMark[] = [];
    const spots = Array.from({ length: limit }, () => new Vector3());
    const shown: boolean[] = [];
    const covered: boolean[] = [];
    const step = new Vector2();
    let count = 0;
    let camera: Camera;
    function draw(
        { order, size }: MarkOptions,
        at: Vector3,
        view?: MarketScreen,
    ) {
        const { x, y, z } = at;
        const frame = !order
            ? smileTile
            : products.indexOf(order.product) * columns + order.missing - 1;
        const basis = camera.matrixWorld.elements;
        const side = basis[0] * x + basis[1] * y + basis[2] * z;
        const height = basis[4] * x + basis[5] * y + basis[6] * z;
        for (let index = 0; index < count; index++) {
            const dx = placed[index * 2] - side;
            const dy = placed[index * 2 + 1] - height;
            const distance = Math.sqrt(dx * dx + dy * dy);
            size = Math.min(
                size,
                1.83 * MathUtils.smoothstep(distance, 0.91, 1.68),
            );
        }
        if (size < 0.1) return;
        if (order && view) {
            // Reserve the fitted quad, including its pointer, at the size drawn.
            point.copy(at).project(camera);
            const width =
                (size * camera.projectionMatrix.elements[0] * view.width) / 2;
            requests.push({
                x: ((1 + point.x) * view.width) / 2,
                y: ((1 - point.y) * view.height) / 2,
                width,
                height: width,
            });
        }
        placed[count * 2] = side;
        placed[count * 2 + 1] = height;
        for (let corner = 0; corner < 4; corner++) {
            const right = corner === 1 || corner === 2 ? 1 : 0;
            const top = corner > 1 ? 1 : 0;
            const dx = (right - 0.5) * size;
            const dy = (top - 0.5) * size;
            positions.setXYZ(
                count * 4 + corner,
                x + dx * basis[0] + dy * basis[4],
                y + dx * basis[1] + dy * basis[5],
                z + dx * basis[2] + dy * basis[6],
            );
            uv.setXY(
                count * 4 + corner,
                ((frame % columns) + right) / columns,
                1 - (Math.floor(frame / columns) + 1 - top) / rows,
            );
        }
        count++;
    }
    /** How far down a request has to go to keep its size beside the ones
     * already placed. */
    function findDrop(at: Vector3, own: number) {
        const basis = camera.matrixWorld.elements;
        let drop = 0;
        for (let index = 0; index < products.length; index++) {
            if (index === own || !shown[index] || covered[index]) continue;
            point.subVectors(at, spots[index]);
            const side =
                basis[0] * point.x + basis[1] * point.y + basis[2] * point.z;
            const height =
                basis[4] * point.x + basis[5] * point.y + basis[6] * point.z;
            const room = roomy * roomy - side * side;
            if (room > height * height)
                drop = Math.max(drop, height + Math.sqrt(room));
        }
        return drop;
    }

    /** Moves each request out from behind the upgrade button. */
    function stepOut(view: MarketScreen) {
        for (let index = 0; index < products.length; index++) {
            const mark = pending[index];
            covered[index] =
                !!mark &&
                shown[index] &&
                findStep(camera, spots[index], { size: mark.size, view }, step);
        }
        up.setFromMatrixColumn(camera.matrixWorld, 1);
        for (let index = 0; index < products.length; index++) {
            const mark = pending[index];
            if (!mark || !covered[index]) continue;
            const spot = spots[index];
            findStep(camera, spot, { size: mark.size, view }, step);
            // Take the short way. A sideways screen goes to the right, where
            // it leaves room for the price on its mat.
            if (step.x < step.y || view.width > view.height) {
                spot.x += step.x;
                spot.addScaledVector(up, -findDrop(spot, index));
            } else spot.addScaledVector(up, -step.y);
            covered[index] = false;
        }
    }

    return {
        mesh,
        requests,
        add(view: Camera, mark: MarkOptions) {
            camera = view;
            const { order } = mark;
            pending[order ? products.indexOf(order.product) : products.length] =
                mark;
        },
        finish(view?: MarketScreen) {
            requests.length = 0;
            for (let index = 0; index < limit; index++) {
                const mark = pending[index];
                shown[index] =
                    !!mark &&
                    fitOrder(camera, {
                        point: spots[index].copy(mark),
                        size: mark.size,
                        smile: !mark.order,
                        view,
                    });
            }
            if (view?.hasUpgrade && shown.includes(true)) stepOut(view);
            for (let index = 0; index < limit; index++) {
                const mark = pending[index];
                if (mark && shown[index]) draw(mark, spots[index], view);
            }
            pending.length = 0;
            geometry.setDrawRange(0, count * 6);
            mesh.visible = count > 0;
            if (count) {
                positions.needsUpdate = true;
                uv.needsUpdate = true;
            }
            count = 0;
        },
        dispose() {
            texture.dispose();
            geometry.dispose();
            material.dispose();
        },
    };
}

interface FitOptions {
    point: Vector3;
    size: number;
    smile: boolean;
    view?: MarketScreen;
}

const screen = new Vector3();
const up = new Vector3();
const roof = new Vector3(
    marketSpots.till[0],
    plateau + 3.74,
    marketSpots.till[1] - 1.8,
);

// Keep a departing smile clear of the canopy and the next request.
export function fitOrder(
    camera: Camera,
    { point, size, smile, view }: FitOptions,
) {
    let height = screen.copy(point).project(camera).y;
    // The market lens faces north. Follow the customer's feet to the
    // edge, keeping the whole speech bubble inside until they leave.
    if (Math.abs(screen.x) > 1) return false;
    const acrossScale = camera.projectionMatrix.elements[0];
    const portrait = acrossScale > camera.projectionMatrix.elements[5];
    const insets = view?.insets ?? noInsets;
    const ceiling = view
        ? 1 - (2 * (insets.top + (portrait ? 116 : 0))) / view.height
        : 1;
    const top = portrait ? Math.min(0.68, ceiling) : ceiling;
    const centre = point.x - screen.x / acrossScale;
    const reach = 1 / acrossScale - size * 0.5;
    const pixel = view ? 2 / (acrossScale * view.width) : 0;
    up.setFromMatrixColumn(camera.matrixWorld, 1);
    const scale = screen.copy(point).add(up).project(camera).y - height;
    if (!smile && height + size * 0.44 * scale > top) return false;
    if (smile) {
        const across = Math.abs(point.x - roof.x);
        const lift =
            Math.max(0, up.dot(roof) - up.dot(point) + size * 0.52) *
            (1 - MathUtils.smoothstep(across, 1.85, 3.45));
        point.addScaledVector(up, lift);
        height += lift * scale;
        const edge = (height - top) / scale + size * 0.44;
        const tuck = MathUtils.smoothstep(edge, -0.14, 0.23);
        if (across < 2.38)
            point.x = MathUtils.lerp(point.x, roof.x - 2.38, tuck);
        if (edge > -0.1) point.addScaledVector(up, -edge - 0.1);
    }
    point.x = MathUtils.clamp(
        point.x,
        centre - reach + pixel * (insets.left + 6),
        centre + reach - pixel * (insets.right + 6),
    );
    return true;
}

interface StepOptions {
    size: number;
    view: MarketScreen;
}

/** How far to move a request, right or down, to clear the upgrade button.
 * It returns false where the request already does. */
function findStep(
    camera: Camera,
    point: Vector3,
    { size, view }: StepOptions,
    out: Vector2,
) {
    const insets = view.insets ?? noInsets;
    const pixel = 2 / (camera.projectionMatrix.elements[0] * view.width);
    const reach = size / (2 * pixel) + 4;
    screen.copy(point).project(camera);
    const left = ((1 + screen.x) * view.width) / 2;
    const top = ((1 - screen.y) * view.height) / 2;
    const right = insets.left + leftControls.width + reach - left;
    const down = insets.top + leftControls.height + reach - top;
    out.set(right, down).multiplyScalar(pixel);
    return right > 0 && down > 0;
}
