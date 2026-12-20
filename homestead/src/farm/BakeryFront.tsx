import { useMemo } from "react";
import { KitMesh } from "../kits/diorama-village/kitMesh";
import { createMeshBuilder, type Point } from "../kits/diorama-village/meshes";
import { planks } from "../kits/diorama-village/painters/buildings";
import { bread, canvas } from "../kits/diorama-village/painters/props";

//  The bakery's shopfront: an awning over its windows with loaves on a
//  shelf under each, standing on the house's front wall at `front` metres
//  from its middle.

/** What `ShopAwning` takes: the wall's metres from the house's
 *  middle, and the windows' middles along it. */
export interface BakeryFrontProps {
    front: number;
    windows: readonly number[];
}

const awningStripe = 0.3;
const awningColor = "#7a4a2a";
/** The tint that lifts the kit's bread to a baked gold in the low sun. */
const crustColor = "#ffd27a";

/** A loaf lying along x about `middle`, `length` long. */
function addLoaf(
    builder: ReturnType<typeof createMeshBuilder>,
    middle: Point,
    length: number,
    radius: number,
) {
    const at = (share: number): Point => [
        middle[0] + (share * length) / 2,
        middle[1],
        middle[2],
    ];
    builder.addRings(bread, {
        rings: [
            { center: at(-1), radius: radius * 0.3 },
            { center: at(-0.75), radius: radius * 0.9 },
            { center: at(0), radius },
            { center: at(0.75), radius: radius * 0.9 },
            { center: at(1), radius: radius * 0.3 },
        ],
        sides: 8,
    });
}

/** A brown and cream awning over the front windows, from 3.15 m on the
 *  wall down to 2.75 m, 0.85 m out, with a valance, and a shelf of loaves
 *  under each window. */
export function ShopAwning({ front, windows }: BakeryFrontProps) {
    const parts = useMemo(() => {
        const plain = createMeshBuilder();
        const coloured = createMeshBuilder();
        const loaves = createMeshBuilder();
        const left = Math.min(...windows) - 0.75;
        const right = Math.max(...windows) + 0.75;
        const awning = {
            eave: { y: 2.75, z: front + 0.85 },
            ridge: { y: 3.15, z: front + 0.02 },
        };
        const count = Math.round((right - left) / awningStripe);
        const width = (right - left) / count;
        for (let index = 0; index < count; index += 1) {
            const from = left + width * index;
            const builder = index % 2 === 0 ? coloured : plain;
            builder.addSlope({
                ...awning,
                top: canvas,
                under: canvas,
                span: [from, from + width],
                thickness: 0.04,
            });
            builder.addQuad(canvas, {
                corners: [
                    [from, awning.eave.y - 0.22, awning.eave.z + 0.01],
                    [from + width, awning.eave.y - 0.22, awning.eave.z + 0.01],
                    [from + width, awning.eave.y, awning.eave.z + 0.01],
                    [from, awning.eave.y, awning.eave.z + 0.01],
                ],
                from: [from, 0],
                to: [from + width, 0.22],
            });
        }
        //  The shelf under each sill, and three loaves on it.
        for (const x of windows) {
            plain.addBox(
                planks,
                [x - 0.6, 1.22, front],
                [x + 0.6, 1.3, front + 0.34],
            );
            for (const [dx, length] of [
                [-0.36, 0.34],
                [0, 0.4],
                [0.36, 0.32],
            ] as const)
                addLoaf(loaves, [x + dx, 1.4, front + 0.18], length, 0.1);
        }
        return {
            plain: plain.build(),
            coloured: coloured.build(),
            loaves: loaves.build(),
        };
    }, [front, windows]);
    return (
        <group>
            {parts.plain.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                />
            ))}
            {parts.coloured.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                    tint={awningColor}
                />
            ))}
            {parts.loaves.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                    tint={crustColor}
                />
            ))}
        </group>
    );
}
