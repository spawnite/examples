import {
    InstancedModel,
    ModelView,
    NpcTrait,
    readField,
    RefTrait,
    useQuery,
    useTrait,
    type Entity,
    type InstancePlacement,
} from "@spawnite/engine";
import { useFrame } from "@react-three/fiber";
import { useRef, type RefObject } from "react";
import { Group, type Object3D, Vector3 } from "three";
import models from "../models.json";
import { carrying, floorReach, type Crate } from "../scenes/Islanders";
import {
    advanceLift,
    createLiftState,
    FloorSpot,
    readCratePopScale,
} from "./liftHandOff";
import { readHeapedFruitLevels } from "./FruitCrates";
import { bottleCrateScale } from "./SailingBoat";

//  The crate each islander carries, held between its hands in the
//  routines `carrying` names, heaped with oranges when it is full, or the
//  boat's crate of bottles at the deck's scale. It
//  follows the drawn wrists, so it rides a lift down and up, and
//  `advanceLift` says when it passes to the floor and back.

const crateScale = 0.45;
/** Half the crate's height, so the hands hold it at its middle. */
const crateMiddle = (models.crate.bounds.max[1] * crateScale) / 2;
/** Half the crate of bottles' box, below its bottles' tops. */
const bottlesMiddle = (models.crate.bounds.max[1] * bottleCrateScale) / 2;
/** The oranges heaped on its lid, in the crate's own metres, each the
 *  dock crates' size and at their levels of detail. */
const heap: InstancePlacement[] = [
    [-0.25, 0.47, -0.2],
    [0.25, 0.47, -0.2],
    [-0.25, 0.47, 0.2],
    [0.25, 0.47, 0.2],
    [0, 0.67, 0],
].map(([x, y, z], index) => ({
    position: [x, y, z],
    yawRadians: index * 1.3,
    scale: 3.3,
}));

const scratchScale = new Vector3();
const scratchRight = new Vector3();
const scratchForward = new Vector3();

export function HeldCrates() {
    const islanders = useQuery(NpcTrait).filter(
        (entity) => (readField(entity, NpcTrait, "name") ?? "") in carrying,
    );
    return islanders.map((entity) => (
        <HeldCrate key={entity.id()} entity={entity} />
    ));
}

interface HeldCrateProps {
    entity: Entity;
}

function HeldCrate({ entity }: HeldCrateProps) {
    const body = useTrait(entity, RefTrait)?.object ?? null;
    const groupRef = useRef<Group>(null);
    const fruitRef = useRef<Group>(null);
    const bottlesRef = useRef<Group>(null);
    const floorRef = useRef<Group>(null);
    const floorFruitRef = useRef<Group>(null);
    const floorBottlesRef = useRef<Group>(null);
    const crates = carrying[readField(entity, NpcTrait, "name") ?? ""];
    const liftRef = useRef(createLiftState());
    //  Shown and hidden here rather than mounted, so a step of a routine
    //  renders nothing.
    useFrame((_, deltaSeconds) => {
        const crate = groupRef.current;
        const floor = floorRef.current;
        if (!crate || !floor || !body) return;
        const routine = readField(entity, NpcTrait, "routine") ?? "";
        const entered = readField(entity, NpcTrait, "entered") ?? -1;
        const lift = liftRef.current;
        const { held, placed } = advanceLift(lift, {
            key: `${routine}#${entered}`,
            lift: crates?.[routine] ?? [null, null],
            deltaSeconds,
        });
        placeHeld({ crate, body, held });
        showKind(fruitRef.current, bottlesRef.current, held);
        if (placed === FloorSpot.Hands) {
            //  Under the hands, which stand at the lift's lowest point.
            placeHeld({ crate: floor, body, held: lift.floor });
            floor.position.y = readFeetHeight(body);
        } else if (placed === FloorSpot.Front) {
            body.updateWorldMatrix(true, false);
            body.matrixWorld.decompose(
                floor.position,
                floor.quaternion,
                scratchScale,
            );
            floor.position.add(
                scratchForward
                    .set(0, 0, floorReach)
                    .applyQuaternion(floor.quaternion),
            );
        }
        floor.visible = lift.floor !== null;
        showKind(floorFruitRef.current, floorBottlesRef.current, lift.floor);
        floor.scale.setScalar(readCratePopScale(lift.floorSeconds));
    });
    return (
        <>
            <group ref={groupRef} visible={false}>
                <CrateModel fruitRef={fruitRef} bottlesRef={bottlesRef} />
            </group>
            <group ref={floorRef} visible={false}>
                <CrateModel
                    fruitRef={floorFruitRef}
                    bottlesRef={floorBottlesRef}
                />
            </group>
        </>
    );
}

/** The height of the floor `body` stands on: its origin, at its feet. */
function readFeetHeight(body: Object3D) {
    body.updateWorldMatrix(true, false);
    return scratchRight.setFromMatrixPosition(body.matrixWorld).y;
}

interface PlaceHeldOptions {
    crate: Group;
    body: Object3D;
    held: Crate;
}

/** Stands `crate` between the drawn wrists, turned as the body, and hides
 *  it where the hands hold none. */
function placeHeld({ crate, body, held }: PlaceHeldOptions) {
    crate.visible = held !== null;
    if (!crate.visible) return;
    const left = body.getObjectByName("WristL");
    const right = body.getObjectByName("WristR");
    body.updateWorldMatrix(true, false);
    body.matrixWorld.decompose(crate.position, crate.quaternion, scratchScale);
    if (!left || !right) return;
    left.updateWorldMatrix(true, false);
    right.updateWorldMatrix(true, false);
    crate.position
        .setFromMatrixPosition(left.matrixWorld)
        .add(scratchRight.setFromMatrixPosition(right.matrixWorld))
        .multiplyScalar(0.5);
    crate.position.y -= held === "bottles" ? bottlesMiddle : crateMiddle;
}

/** Shows the crate `kind` names: the plain crate, heaped with oranges
 *  when full, or the crate of bottles. */
function showKind(fruit: Group | null, bottles: Group | null, kind: Crate) {
    if (!fruit?.parent || !bottles) return;
    fruit.parent.visible = kind !== "bottles";
    fruit.visible = kind === "full";
    bottles.visible = kind === "bottles";
}

interface CrateModelProps {
    fruitRef: RefObject<Group | null>;
    bottlesRef: RefObject<Group | null>;
}

/** A crate at its carried scale, its heap of oranges shown when full, and
 *  the crate of bottles beside it, one shown at a time. */
function CrateModel({ fruitRef, bottlesRef }: CrateModelProps) {
    return (
        <>
            <group scale={crateScale}>
                <ModelView name="crate" />
                <group ref={fruitRef}>
                    <InstancedModel
                        {...readHeapedFruitLevels("orange")}
                        instances={heap}
                        static={false}
                    />
                </group>
            </group>
            <group ref={bottlesRef} scale={bottleCrateScale} visible={false}>
                <ModelView name="crate-bottles" />
            </group>
        </>
    );
}
