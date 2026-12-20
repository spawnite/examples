import { useModel } from "@spawnite/engine";
import {
    useEffect,
    useImperativeHandle,
    useLayoutEffect,
    useMemo,
    type Ref,
} from "react";
import {
    Box3,
    Color,
    Mesh,
    Vector3,
    MeshStandardMaterial,
    type BufferGeometry,
    type ColorRepresentation,
    type Object3D,
} from "three";
import {
    attribute,
    materialEmissive,
    positionGeometry,
    mix,
    objectGroup,
    smoothstep,
    vec3,
    uniform,
    uv,
    vertexColor,
    vertexStage,
} from "three/tsl";
import type { Node } from "three/webgpu";
import models from "../../models.json";
import { isPainted, keepOwnColour, paintCar } from "./carPaint";
import {
    carBody as stockBody,
    CarBody,
    type CarBodyShape,
    readBaseBody,
    readCarBodyShape,
} from "./carBodies";
import { axleRadii, ownTailLamps, ownThroats, paintThroats } from "./carParts";
import {
    castsShadow,
    decalMaterial,
    finishCarMaterials,
    tailLampGlow,
} from "./carFinish";
import {
    defaultNumber,
    markCream,
    holdMarks,
    markLivery,
    setMarks,
    type CarMarks,
} from "./carMarks";
import { mergeByMaterial } from "./carMerge";
import { setCarReflections } from "./carReflection";
import { apexGt } from "../carEffects/carSkins";
import { copySkinNumber } from "./skinNumber";

//  A car's body, drawn at the car's own size with its nose along -z, as
//  the car's frame has it, at the seat its body's shape gives. The file
//  carries its own finish. The rally hatch paints its side's colour by
//  vertex, and the sprung hatch takes it on its one `paint` material.

/** A body's moving parts, by the name the model gives each. */
export interface CarModelParts {
    /** Each wheel's origin is its hub. Spin it about its own x, and steer
     *  a front wheel about its own y, as `turnWheels` does. */
    wheels: {
        frontLeft: Object3D;
        frontRight: Object3D;
        rearLeft: Object3D;
        rearRight: Object3D;
    };
    /** Each wheel's flap, where the body has them: its origin is its
     *  wheel's hub, and `turnWheels` carries it with the wheel's hang and
     *  steer, without the spin. */
    flaps?: {
        frontLeft: Object3D;
        frontRight: Object3D;
        rearLeft: Object3D;
        rearRight: Object3D;
    };
    /** The rear booster's exit, in the tail's centre: its plume leaves
     *  along the car's +z. */
    booster: Object3D;
    /** The lift thruster's exit, under the floor: its plume leaves along
     *  the car's -y. */
    thruster: Object3D;
    /** A skin's side exits, left then right, where its model has them:
     *  each node stands at its tip's mouth, its +z out along the pipe. */
    exhausts?: readonly [Object3D, Object3D];
    /** Predator's own multiplier on the lime cells of its trim palette. */
    heatGain?: { value: number };
    /** Each axle's rolling radius, metres, measured from the tyres. */
    wheelRadii: { front: number; rear: number };
    /** Each axle's arms and coils, where the body has them. */
    suspension?: { front?: CarSuspension; rear?: CarSuspension };
    /** How far a wheel may rise and hang from where the model holds it,
     *  metres: the travel the model is built for. Unlimited where left
     *  out. */
    travel?: { bump: number; droop: number };
    /** This car's own glowing throats at each exit, which `lightThroats`
     *  lights with the thrust: dark at rest. */
    throats: {
        booster: ReturnType<typeof ownThroats>;
        thruster: ReturnType<typeof ownThroats>;
    };
    /** This car's own tail lamps, which `lightTailLamps` brightens by the
     *  braking: at their glow at rest until then. Empty for the rally
     *  hatch, whose lamps are drawn in its glass. */
    tailLamps: MeshStandardMaterial[];
    /** The tail lamps' glow under full braking. */
    tailLampGlow: number;
}

/** One axle's suspension: each wheel's lower arm, turning about z at its
 *  inner pivot, and its coil, hanging along its own -y from its top mount
 *  to its seat on the arm. */
export interface CarSuspension {
    /** Left, then right. */
    springs: readonly Object3D[];
    arms: readonly Object3D[];
    /** Metres out from an arm's pivot to its carrier, which meets the
     *  wheel's spindle, and up to it at rest. */
    carrierReach: number;
    carrierRise: number;
    /** Each coil's length at rest, from its mount down its own axis to its
     *  foot, metres. */
    springLength: number;
}

export interface CarModelProps {
    /** In close inspection the bevels show a wider band of hot metal. */
    isShowroom?: boolean;
    /** Which body to draw. */
    body: CarBody;
    /** Whether the coils draw with the other parts, as `areCoilsMerged`
     *  picks by the quality level, rather than four draws apart. */
    coilsMerged?: boolean;
    /** The body's paint: the side's colour, or a skin's own. */
    bodyColor: ColorRepresentation;
    /** The player's paint, on the trim, the spoiler's top, and on the
     *  decal where `decalColor` is left out. */
    paintColor: ColorRepresentation;
    /** The decal stripe's own colour, where it differs from the paint. */
    decalColor?: ColorRepresentation;
    /** The booster's and the thruster's glowing throats. */
    glowColor?: ColorRepresentation;
    /** The marks' colour, the slash's band and the door number, where the
     *  body's decal sheet flags them: the sheet's cream where left out. */
    markColor?: ColorRepresentation;
    /** The door's number, 0 to 99: 27 where left out. */
    number?: number;
    /** Receives the wheels and the plumes' exits once the model mounts. */
    ref?: Ref<CarModelParts>;
}

/** A standard material whose emissive node three's types leave out. */
type NodeEmissive = MeshStandardMaterial & { emissiveNode?: Node | null };

/** Each Predator mesh's heat, held on the mesh rather than its material,
 *  since a faded draw swaps the material for a masked copy. */
const trimHeats = new WeakMap<Object3D, { value: number }>();
const trimHeat = uniform(1)
    .setGroup(objectGroup)
    .onObjectUpdate(
        ({ object }) => (object && trimHeats.get(object)?.value) ?? 1,
    );

/** One heated trim graph for the match and one for the showroom, shared by
 *  every Predator, so a second Predator builds no program of its own. */
const trimGlows = new Map<boolean, Node>();

/** The body and wheels share one trim draw. Select the lime cells at
 *  the vertices and keep the material's existing emission sample. */
function ownPredatorTrim(source: MeshStandardMaterial, isShowroom: boolean) {
    const material: NodeEmissive = source.clone();
    // The tail core is the only lit part outside the heated cells.
    // Its baked map shares the lights' full inspection strength.
    if (!isShowroom) material.emissiveIntensity = apexGt.tailCore;
    let glow = trimGlows.get(isShowroom);
    if (!glow) {
        glow = makeTrimGlow(isShowroom);
        trimGlows.set(isShowroom, glow);
    }
    material.emissiveNode = glow;
    return { material, gain: { value: 1 } };
}

/** The heated cells' glow at the car's own heat, read at each draw. */
function makeTrimGlow(isShowroom: boolean): Node {
    const palette = uv(1);
    const { minU, maxU, v, core, edge } = apexGt.heatPalette;
    const heated = palette.y
        .equal(v)
        .and(palette.x.greaterThanEqual(minU))
        .and(palette.x.lessThanEqual(maxU));
    // The model marks a filament down each bevel. Interpolate its
    // strength across the face, then narrow the pale ridge, leaving
    // the sides green even at full thrust. The lamps keep their map.
    // Behind the roof cuts, only the wing and collar lips light up.
    // The wheel rims share the edge colour but sit below the wing.
    const rear = positionGeometry.z.greaterThan(0.3);
    const wing = positionGeometry.y.greaterThan(0.18);
    const lip = rear.and(wing.not()).and(palette.x.notEqual(edge));
    // The inner lip uses the model's filament shade, one step darker
    // than the wing's core. Give that narrow ring its own bright edge.
    const ridge = vertexStage(
        smoothstep(
            lip.select(apexGt.heatPalette.filament, core),
            edge,
            palette.x,
        ).oneMinus(),
    );
    const rearLight = rear.and(wing).or(lip);
    const strength = vertexStage(
        trimHeat.add(
            rearLight.select(trimHeat.negate().add(0.9).max(0).mul(0.4), 0),
        ),
    );
    const light = isShowroom ? apexGt.inspection : apexGt.match;
    const heat = mix(
        vec3(...light.bevel.toArray()),
        vec3(...light.ridge.toArray()),
        isShowroom ? ridge.pow2() : ridge.pow2().pow2().pow2(),
    );
    return mix(
        materialEmissive,
        heat.mul(strength),
        vertexStage(heated.select(1, 0)),
    );
}

/** How much of the decal's own colour it emits: enough that the stripe
 *  stays cream on the side away from the floodlights. */
const decalLift = 0.15;

/** Lifts the decal zone, which `_tint`'s blue marks, by its own vertex
 *  colour. The material is the cached file's, shared by every car, so
 *  this runs once. */
function liftDecal(material: NodeEmissive) {
    if (material.emissiveNode) return;
    material.emissiveNode = vertexColor()
        .mul(attribute<"vec3">("_tint", "vec3").z)
        .mul(decalLift);
}

//  Wheel travel and spin differ between cars, but the file's tyre
//  vertices only need measuring once, before the first car moves.
const radii = new WeakMap<Object3D, CarModelParts["wheelRadii"]>();

/** A body in a side's colour and a player's paint. */
export function CarModel({
    body,
    coilsMerged = false,
    isShowroom = false,
    bodyColor,
    paintColor,
    decalColor,
    glowColor,
    markColor = markCream,
    number = defaultNumber,
    ref,
}: CarModelProps) {
    const { scene: stock } = useModel(models[stockBody].path);
    const { scene } = useModel(models[body].path);
    //  Each car's own copy: its nodes turn on their own, the painted meshes
    //  hold geometry of their own, since the paint is per vertex, and the
    //  team paint, the throats and the tail lamps are this car's own
    //  materials, as are Predator's trim and the decal sheet. Each holds a
    //  value of this car's, such as its colour, glow or lamp strength, that
    //  the shared nodes read from it at each draw. The marks and the trim's
    //  heat are held on each mesh. The file's other materials and textures
    //  stay shared.
    const { root, parts, painted, coats, sheets, marks, merged, trim } =
        useMemo(() => {
            const copy = scene.clone(true);
            const doorNumber = copySkinNumber(stock, body);
            if (doorNumber) copy.add(doorNumber);
            const own: BufferGeometry[] = [];
            //  The sprung hatch's team slot, one copy for this car.
            const coat = new Map<MeshStandardMaterial, MeshStandardMaterial>();
            const sheet = new Map<MeshStandardMaterial, MeshStandardMaterial>();
            const marked = new Map<MeshStandardMaterial, CarMarks>();
            let trim: ReturnType<typeof ownPredatorTrim> | undefined;
            copy.traverse((item) => {
                if (!(item instanceof Mesh)) return;
                const material: unknown = item.material;
                item.castShadow = castsShadow(material);
                item.receiveShadow = true;
                if (material instanceof MeshStandardMaterial) {
                    if (material.name === "body") liftDecal(material);
                    if (body === CarBody.ApexGt && material.name === "trim") {
                        trim ??= ownPredatorTrim(material, isShowroom);
                        item.material = trim.material;
                    }
                    if (material.name === "paint") {
                        const mine =
                            coat.get(material) ??
                            keepOwnColour(material.clone());
                        coat.set(material, mine);
                        item.material = mine;
                    }
                    if (material.name === decalMaterial) {
                        let mine = sheet.get(material);
                        if (!mine) {
                            mine = material.clone();
                            const own = markLivery(mine);
                            if (own) marked.set(mine, own);
                            sheet.set(material, mine);
                        }
                        item.material = mine;
                    }
                }
                if (!isPainted(item.geometry)) return;
                item.geometry = item.geometry.clone();
                own.push(item.geometry);
            });
            finishCarMaterials(copy);
            const { frontArms, rearArms, travel, ...shape } =
                readCarBodyShape(body);
            const lampGlow =
                body === CarBody.ApexGt && !isShowroom
                    ? apexGt.brakeLight
                    : (shape.tailLampGlow ?? tailLampGlow);
            //  The lamps become this car's own before their reflections are
            //  set: a copy keeps a material's map but not its gloss override.
            const tailLamps = ownTailLamps(copy, lampGlow);
            setCarReflections(copy, body);
            const node = (name: string) => {
                const found = copy.getObjectByName(name);
                if (!found) throw new Error(`${body}.glb has no ${name}`);
                return found;
            };
            const wheels = {
                frontLeft: node("wheelFrontLeft"),
                frontRight: node("wheelFrontRight"),
                rearLeft: node("wheelRearLeft"),
                rearRight: node("wheelRearRight"),
            };
            const wheelRadii = radii.get(scene) ?? axleRadii(wheels);
            radii.set(scene, wheelRadii);
            //  A flap cannot hang from its wheel, whose node carries the spin.
            const flaps = copy.getObjectByName("flapFrontLeft") && {
                frontLeft: node("flapFrontLeft"),
                frontRight: node("flapFrontRight"),
                rearLeft: node("flapRearLeft"),
                rearRight: node("flapRearRight"),
            };
            const axle = (
                name: "Front" | "Rear",
                arms: CarBodyShape["rearArms"],
            ): CarSuspension | undefined =>
                arms && {
                    springs: [
                        node(`spring${name}Left`),
                        node(`spring${name}Right`),
                    ],
                    arms: [node(`arm${name}Left`), node(`arm${name}Right`)],
                    carrierReach: arms.carrierReach,
                    carrierRise: arms.carrierRise,
                    springLength: measureLength(node(`spring${name}Left`)),
                };
            const built = {
                root: copy,
                painted: own,
                coats: [...coat.values()],
                sheets: [...sheet.values()],
                marks: [...marked.values()],
                parts: {
                    wheels,
                    flaps,
                    booster: node("booster"),
                    thruster: node("thruster"),
                    exhausts: copy.getObjectByName("exhaustLeft")
                        ? ([node("exhaustLeft"), node("exhaustRight")] as const)
                        : undefined,
                    wheelRadii: { ...wheelRadii },
                    travel,
                    suspension: (frontArms ?? rearArms) && {
                        front: axle("Front", frontArms),
                        rear: axle("Rear", rearArms),
                    },
                    throats: {
                        booster: ownThroats(node("booster")),
                        thruster: ownThroats(
                            node("thruster"),
                            readBaseBody(body) === CarBody.RallyBuggy,
                        ),
                    },
                    tailLamps,
                    heatGain: trim?.gain,
                    tailLampGlow: lampGlow,
                } satisfies CarModelParts,
            };
            //  Last, once every part is measured and every material is this
            //  car's: the parts that share a material then draw together. The
            //  coils stay apart unless `coilsMerged`, since their stretch
            //  scales them unevenly.
            const coils = new Set<Object3D>(
                [
                    built.parts.suspension?.front,
                    built.parts.suspension?.rear,
                ].flatMap((axle) => axle?.springs ?? []),
            );
            const merged = mergeByMaterial(
                copy,
                (mesh) =>
                    own.includes(mesh.geometry) ||
                    (!coilsMerged && hangsFrom(mesh, coils)),
                scene,
            );
            //  Each mesh, merged or apart, draws its own sheet's marks and
            //  its own car's heat.
            copy.traverse((item) => {
                if (!(item instanceof Mesh)) return;
                if (trim && item.material === trim.material)
                    trimHeats.set(item, trim.gain);
                const own =
                    item.material instanceof MeshStandardMaterial
                        ? marked.get(item.material)
                        : undefined;
                if (own) holdMarks(item, own);
            });
            return { ...built, merged, trim };
        }, [scene, stock, body, coilsMerged, isShowroom]);
    useImperativeHandle(ref, () => parts, [parts]);
    //  The painted and merged geometry, the throats and the tail lamps are
    //  this car's own; the file's stay cached for the next car.
    useEffect(
        () => () => {
            for (const geometry of painted) geometry.dispose();
            trim?.material.dispose();
            for (const mesh of merged) {
                mesh.geometry.dispose();
                mesh.skeleton.dispose();
            }
            for (const material of [...coats, ...sheets]) material.dispose();
            for (const glow of [
                ...parts.throats.booster,
                ...parts.throats.thruster,
                ...parts.tailLamps,
            ])
                glow.dispose();
        },
        [painted, coats, sheets, merged, parts, trim],
    );

    useLayoutEffect(() => {
        const paint = {
            body: new Color(bodyColor),
            trim: new Color(paintColor),
            decal: new Color(decalColor ?? paintColor),
        };
        for (const geometry of painted) paintCar(geometry, paint);
        for (const coat of coats) coat.color.copy(paint.body);
    }, [painted, coats, bodyColor, paintColor, decalColor]);

    useLayoutEffect(() => {
        paintThroats(parts, glowColor);
    }, [parts, glowColor]);

    useLayoutEffect(() => {
        for (const own of marks) setMarks(own, markColor, number);
    }, [marks, markColor, number]);

    return <primitive object={root} />;
}

/** How far a node's meshes reach down its own -y from its origin, metres: a
 *  coil's length from its top mount down its axis to its foot, whatever
 *  its lean. */
function measureLength(node: Object3D) {
    const turned = node.quaternion.clone();
    node.quaternion.identity();
    node.updateMatrixWorld(true);
    const box = new Box3().setFromObject(node);
    node.quaternion.copy(turned);
    node.updateMatrixWorld(true);
    const origin = new Vector3().setFromMatrixPosition(node.matrixWorld);
    return origin.y - box.min.y;
}

/** Whether a mesh is one of `nodes` or hangs below one. */
function hangsFrom(mesh: Object3D, nodes: ReadonlySet<Object3D>) {
    for (let node: Object3D | null = mesh; node; node = node.parent)
        if (nodes.has(node)) return true;
    return false;
}

/** Starts fetching a body's model ahead of the first car. */
CarModel.preload = (body: CarBody) => useModel.preload(models[body].path);
