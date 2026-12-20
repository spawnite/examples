import { useLayoutEffect, useMemo, useRef } from "react";
import {
    IcosahedronGeometry,
    type InstancedMesh,
    Matrix4,
    Quaternion,
    Vector3,
} from "three";
import type { IsletRock } from "./isletPlaces";

//  The islets' rocks, one instanced batch of faceted domes in the
//  miniatures' rock colour, each sunk a third under the sea so the sea
//  rings it with foam.

/** A rock's height against its radius, and the share of it under the sea. */
const rockSquash = 0.62;
const rockSunk = 0.35;

const matrix = new Matrix4();
const place = new Vector3();
const turn = new Quaternion();
const size = new Vector3();
const up = new Vector3(0, 1, 0);

interface IsletsProps {
    rocks: IsletRock[];
}

export function Islets({ rocks }: IsletsProps) {
    const mesh = useRef<InstancedMesh>(null);
    const geometry = useMemo(() => new IcosahedronGeometry(1, 0), []);
    useLayoutEffect(() => () => geometry.dispose(), [geometry]);
    useLayoutEffect(() => {
        const batch = mesh.current;
        if (!batch) return;
        rocks.forEach((rock, index) => {
            const height = rock.radius * rockSquash;
            place.set(rock.x, height * (1 - 2 * rockSunk), rock.z);
            turn.setFromAxisAngle(up, rock.yawRadians);
            size.set(rock.radius, height, rock.radius * 0.85);
            batch.setMatrixAt(index, matrix.compose(place, turn, size));
        });
        batch.count = rocks.length;
        batch.instanceMatrix.needsUpdate = true;
        batch.computeBoundingSphere();
    }, [rocks]);
    if (rocks.length === 0) return null;
    return (
        <instancedMesh
            //  Its capacity is fixed at its making: a turn of the phone
            //  that lays out more rocks makes a new batch.
            key={rocks.length}
            ref={mesh}
            args={[geometry, undefined, rocks.length]}
            castShadow
            receiveShadow
        >
            <meshStandardMaterial color="#c4a28a" flatShading />
        </instancedMesh>
    );
}
