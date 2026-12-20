import type { ReactNode } from "react";
import { type BufferGeometry, Color } from "three";
import { useJuicery } from "./ChainViews";
import { cupolas, readPressSpeedTier, readPressTierTop } from "./pressHut";
import { useGrowIn } from "./Rising";
import {
    addPost,
    addQuad,
    addThatch,
    type Builder,
    finishGeometry,
    type Point,
    woodworkMaterial,
} from "./woodwork";

//  What a press hut wears for the speed upgrades the island bought, read
//  from the tycoon camera's overview, where the press is a few dozen
//  pixels and its lever and flywheel hide under the thatch. Idle tycoons
//  and Township grow a building's outline as it levels, and a Roblox
//  tycoon stacks the bought part on the building, so each speed upgrade
//  adds to the hut's roofline.

const gold = new Color("#e8b04a");

export interface PressTierProps {
    /** The hut's ridge, where the tiers stand. */
    foot: Point;
    /** What stands on the top tier, or on the ridge with none, such as
     *  the pennant pole: it grows in with the tier under it. */
    children?: ReactNode;
}

/** The cupola's posts' corners as shares of its eave, and their radius. */
const cupolaPostShare: [x: number, z: number] = [0.62, 0.5];
const cupolaPostRadius = 0.08;

const builtCupolas = new Map<string, BufferGeometry>();

/** Cupola `index` on the ridge at the origin, standing on the roof below
 *  it, its ridge capped in gold for the premium glass. */
function buildCupola(index: number, isCapped: boolean) {
    const key = `${index}:${isCapped}`;
    const cached = builtCupolas.get(key);
    if (cached) return cached;
    const builder: Builder = { positions: [], colours: [] };
    const { scaled, below, eave, ridge } = cupolas[index];
    const [halfX, halfZ] = scaled[scaled.length - 1].bottom;
    for (const [signX, signZ] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
    ])
        addPost(builder, {
            foot: [
                signX * halfX * cupolaPostShare[0],
                below - postSink,
                signZ * halfZ * cupolaPostShare[1],
            ],
            height: eave - below + postSink,
            radius: cupolaPostRadius,
        });
    addThatch(builder, { at: [0, eave, 0], skirts: scaled });
    if (isCapped) {
        const capX = scaled[0].top[0];
        const capY = ridge + capLift;
        addQuad(builder, {
            corners: [
                [-capX, capY, -capHalfWidth],
                [-capX, capY, capHalfWidth],
                [capX, capY, capHalfWidth],
                [capX, capY, -capHalfWidth],
            ],
            colour: gold,
        });
    }
    const geometry = finishGeometry(builder);
    builtCupolas.set(key, geometry);
    return geometry;
}

/** How far a cupola's posts sink into the roof below, and the gold cap's
 *  lift over the top ridge and its half width. */
const postSink = 0.45;
const capLift = 0.12;
const capHalfWidth = 0.1;

/** A press hut's speed tiers on its ridge: a cupola a tier, the top one
 *  growing out of the roof below as the page watches it bought. */
export function PressTiers({ foot, children }: PressTierProps) {
    const juicery = useJuicery();
    const tier = readPressSpeedTier(juicery);
    const isPremium = juicery?.premiumBottles ?? false;
    //  None before the island's record arrives, which grows nothing. The
    //  premium cap changes no tier, so it grows nothing either.
    const grown = useGrowIn(juicery && String(tier));
    const ornament = (
        <group position-y={readPressTierTop(juicery)}>{children}</group>
    );
    if (tier === 0) return <group position={foot}>{ornament}</group>;
    //  Only the top cupola grows, from the ridge it stands on: the ones
    //  under it stand.
    const top = tier - 1;
    const { below } = cupolas[top];
    return (
        <group position={foot}>
            {Array.from({ length: top }, (_, index) => (
                <CupolaMesh key={index} geometry={buildCupola(index, false)} />
            ))}
            <group ref={grown} position-y={below}>
                <group position-y={-below}>
                    <CupolaMesh geometry={buildCupola(top, isPremium)} />
                    {ornament}
                </group>
            </group>
        </group>
    );
}

interface CupolaMeshProps {
    geometry: BufferGeometry;
}

function CupolaMesh({ geometry }: CupolaMeshProps) {
    return (
        <mesh
            geometry={geometry}
            material={woodworkMaterial}
            castShadow
            receiveShadow
        />
    );
}
