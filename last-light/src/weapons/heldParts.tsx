import { ModelView, type ModelMaterial } from "@spawnite/engine";
import {
    BoxGeometry,
    CylinderGeometry,
    type Group,
    MeshStandardMaterial,
} from "three";
import models from "../models.json";

//  The pieces the weapons in a keeper's hands are drawn from, shared by
//  each weapon's own file: their materials, a box, a model stood on its
//  file's origin, and the parts
//  a gun's action moves.

export const materials = {
    //  A round's case and its jacketed bullet, as the rifle's rounds show
    //  in the hand through a reload.
    brass: new MeshStandardMaterial({
        color: "#c79a45",
        roughness: 0.35,
        metalness: 0.55,
    }),
    jacket: new MeshStandardMaterial({
        color: "#a8a39a",
        roughness: 0.35,
        metalness: 0.6,
    }),
};

export const geometries = {
    box: new BoxGeometry(1, 1, 1),
};

/** A box of `size` at `at`. */
export function Block({
    size,
    at,
    material,
    turn,
}: {
    size: [number, number, number];
    at: [number, number, number];
    material: MeshStandardMaterial;
    turn?: [number, number, number];
}) {
    return (
        <mesh
            geometry={geometries.box}
            material={material}
            scale={size}
            position={at}
            rotation={turn}
            castShadow
        />
    );
}

/** The model `name` with its file's origin on the group's: the engine
 *  stands a model on its lowest point, and this lowers it back. */
export function HeldModel({
    name,
    material,
    instanced = false,
}: {
    name: keyof typeof models;
    /** What the model wears in place of its registered material. */
    material?: ModelMaterial;
    /** Whether it draws in the page's one instanced draw a mesh, with
     *  every other player's copy of the same mesh and material. */
    instanced?: boolean;
}) {
    return (
        <group position={[0, models[name].bounds.min[1], 0]}>
            {instanced ? (
                <ModelView name={name} material={material} instanced />
            ) : (
                <ModelView name={name} material={material} />
            )}
        </group>
    );
}

/** A round's measures in metres: its case's length and radius, and its
 *  bullet's length. */
export interface RoundMeasure {
    case: number;
    radius: number;
    bullet: number;
}

/** A round's case and bullet along its own z, the bullet ahead at -z and
 *  the case's middle at the origin, in brass and jacket. */
export function createRoundGeometries(round: RoundMeasure) {
    return {
        case: new CylinderGeometry(
            round.radius,
            round.radius,
            round.case,
            10,
        ).rotateX(Math.PI / 2),
        bullet: new CylinderGeometry(
            0.0018,
            round.radius * 0.68,
            round.bullet,
            10,
        ).rotateX(-Math.PI / 2),
    };
}

/** One round from `geometries`, as `createRoundGeometries` makes them. */
export function Round({
    round,
    geometries,
}: {
    round: RoundMeasure;
    geometries: ReturnType<typeof createRoundGeometries>;
}) {
    return (
        <>
            <mesh geometry={geometries.case} material={materials.brass} />
            <mesh
                geometry={geometries.bullet}
                material={materials.jacket}
                position={[0, 0, -(round.case + round.bullet) / 2]}
            />
        </>
    );
}

/** The parts each gun's action moves, as the drawn gun keeps them. */
export interface GunParts {
    /** The revolver's barrel and cylinder, on the hinge. */
    hinge: Group | null;
    /** The revolver's hammer, on its pin. */
    hammer: Group | null;
    /** The rifle's bolt. */
    bolt: Group | null;
    /** The rifle's rounds in the right hand through a reload, at the hand's
     *  point on the gun. */
    clip: Group | null;
    /** The revolver's round in the left hand through a reload, at the
     *  hand's pinch. */
    round: Group | null;
}
