import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { type BufferGeometry, Color, type Group } from "three";
import { fruits } from "../juice/recipes";
import { isUpgradeOwned, type Juicery } from "../juice/upgrades";
import { type Fruit, PlotCrop } from "../land/layout";
import { useJuicery } from "./ChainViews";
import {
    addLathe,
    addPost,
    addTriangle,
    type Builder,
    finishGeometry,
    type Point,
    woodColour,
    woodworkMaterial,
} from "./woodwork";

//  A pole on each press hut's ridge that flies a pennant for each fruit
//  whose labels the island bought, and wears a gold finial once it bought
//  the premium bottles, so the tycoon camera's overview, where a bottle is
//  a few pixels, shows what the Juicery sold. Hay Day and Township show an
//  upgrade by changing a building's outline from their high cameras, and a
//  Roblox tycoon raises a flag over a bought upgrade.

/** What a press's pole flies. */
export interface PressPennants {
    fruits: Fruit[];
    isPremium: boolean;
}

/** What the island's purchases fly on every press's pole, or undefined
 *  when it bought no label and no premium glass, and no pole stands. */
export function readPressPennants(
    juicery: Juicery | undefined,
): PressPennants | undefined {
    if (!juicery) return undefined;
    const labelled = (Object.keys(fruits) as Fruit[]).filter((fruit) =>
        isUpgradeOwned(juicery, fruits[fruit].labels),
    );
    if (labelled.length === 0 && !juicery.premiumBottles) return undefined;
    return { fruits: labelled, isPremium: juicery.premiumBottles };
}

/** Each fruit's pennant in its labelled bottle's juice, a shade lighter
 *  than the bottle so cloth in the sun reads at the overview. */
const pennantColours: Record<Fruit, Color> = {
    [PlotCrop.Lime]: new Color("#a6e23a"),
    [PlotCrop.Orange]: new Color("#ff8a1c"),
    [PlotCrop.Mango]: new Color("#ffc63a"),
};
/** The pennant's parchment edge, the labels' paper, which keeps a lime
 *  pennant from melting into the grass under the high camera; the share of
 *  the cloth the label's colour fills, and how far it stands off it. */
const parchment = new Color("#f6efd9");
const labelShare = 0.68;
const clothLift = 0.01;
/** The premium bottle's gold, its cap and foil, as the press's brass. */
const gold = new Color("#e8b04a");

/** The pole's metres over its foot and its radius; each pennant's length
 *  out from the pole, its height at the hoist, and the gap under it. Sized
 *  so a pennant spans a few pixels more than a bottle's whole stack at the
 *  overview's 50 m. */
const poleHeight = 3.2;
const poleRadius = 0.07;
const pennantLength = 2;
const pennantHeight = 0.9;
const pennantGap = 0.15;
/** The finial's turned outline on the pole's top: a knob of wood, or of
 *  gold once the island bought the premium glass. */
const finialOutline: [radius: number, height: number][] = [
    [0, 0],
    [0.1, 0.04],
    [0.13, 0.13],
    [0.1, 0.22],
    [0, 0.26],
];

/** The pole and its pennants from the pole's foot, the pennants out
 *  along +x so they face the tycoon camera, which looks north. */
function buildPennants({ fruits: flown, isPremium }: PressPennants) {
    const builder: Builder = { positions: [], colours: [] };
    addPost(builder, {
        foot: [0, 0, 0],
        height: poleHeight,
        radius: poleRadius,
    });
    addLathe(builder, {
        outline: finialOutline,
        segments: 8,
        at: [0, poleHeight, 0],
        colourAt: () => (isPremium ? gold : woodColour),
    });
    flown.forEach((fruit, index) => {
        const top = poleHeight - 0.1 - index * (pennantHeight + pennantGap);
        const cloth: [Point, Point, Point] = [
            [0, top, 0],
            [0, top - pennantHeight, 0],
            [pennantLength, top - pennantHeight / 2, 0],
        ];
        addTriangle(builder, { corners: cloth, colour: parchment });
        //  The label's colour inside the parchment edge, a hair off the
        //  cloth either side so both faces show it.
        const middle = cloth.map(
            (_, axis) => (cloth[0][axis] + cloth[1][axis] + cloth[2][axis]) / 3,
        );
        for (const side of [-clothLift, clothLift]) {
            const inset = cloth.map(
                (corner) =>
                    corner.map(
                        (value, axis) =>
                            middle[axis] +
                            (value - middle[axis]) * labelShare +
                            (axis === 2 ? side : 0),
                    ) as Point,
            ) as [Point, Point, Point];
            addTriangle(builder, {
                corners: inset,
                colour: pennantColours[fruit],
            });
        }
    });
    return finishGeometry(builder);
}

/** Each pole's geometry by what it flies, built at its first draw. */
const builtPennants = new Map<string, BufferGeometry>();

function readPennantGeometry(pennants: PressPennants) {
    const key = `${pennants.fruits.join(",")}:${pennants.isPremium}`;
    let geometry = builtPennants.get(key);
    if (!geometry) {
        geometry = buildPennants(pennants);
        builtPennants.set(key, geometry);
    }
    return geometry;
}

/** Radians the pennants swing about the pole each way, and the swings a
 *  second, as cloth in the trade wind. */
const swayRadians = 0.25;
const swayPerSecond = 0.35;

interface PressPennantsProps {
    /** The pole's foot on the hut's ridge. */
    foot: Point;
    /** Offsets each press's sway, so the poles do not swing as one. */
    phase: number;
}

/** A press hut's pole, flying what the island's purchases fly. */
export function PressPennantsView({ foot, phase }: PressPennantsProps) {
    const pennants = readPressPennants(useJuicery());
    const group = useRef<Group>(null);
    useFrame(({ clock }) => {
        if (!group.current) return;
        group.current.rotation.y =
            Math.sin(
                (clock.elapsedTime * swayPerSecond + phase) * Math.PI * 2,
            ) * swayRadians;
    });
    if (!pennants) return null;
    return (
        <group ref={group} position={foot}>
            <mesh
                geometry={readPennantGeometry(pennants)}
                material={woodworkMaterial}
                castShadow
            />
        </group>
    );
}
