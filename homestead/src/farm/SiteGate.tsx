import { box, Entity, Views, type Position } from "@spawnite/engine";
import { useMemo, type ComponentProps, type ReactNode } from "react";
import {
    BuildStageTrait,
    fenceFields,
    shapeFence,
    type WorkshopCost,
} from "../kits/diorama-village";
import { KitMesh } from "../kits/diorama-village/kitMesh";
import { RepairPrompt } from "./RepairParts";

//  A district shut behind a gate the player pays to take down in stages,
//  as the harbour's quay and its hill are: the fence across the way in,
//  its press with what its next stage takes, and nothing in the way once
//  the last stage lands.

const flatGround = () => 0;

/** The site's press reaches this deep each side of the gate. */
const pressDepth = 1.8;

/** A site's cost and the presses that raise it. */
export interface SiteRules {
    cost: WorkshopCost;
    buildStages: number;
}

/** The fence across the way in: its length along its x axis, centred on
 *  the site, and the kit fence's fields and seed it is drawn from. */
export interface GateFence {
    length: number;
    fields: ReturnType<typeof fenceFields.parse>;
    seed: number;
}

/** The gate's posts and rails. */
function GateLook({ fence }: { fence: GateFence }) {
    const parts = useMemo(
        () =>
            shapeFence({
                fields: fence.fields,
                seed: fence.seed,
                placement: { length: fence.length, rise: 0 },
                readGroundHeight: flatGround,
            }),
        [fence],
    );
    return (
        <group position={[-fence.length / 2, 0, 0]}>
            {parts.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                />
            ))}
        </group>
    );
}

/** What `SiteGate` takes: the site's and its gate's names, the words
 *  its press is named by, such as "Build the quay", its place,
 *  its rules, its fence, the traits that say which site it is, whether it stands built,
 *  read by the caller from the site's own state, where its plate stands
 *  where the default would cover the character, and anything else the
 *  site's entity holds. */
export interface SiteGateProps {
    name: string;
    gateName: string;
    word: string;
    position: Position;
    rules: SiteRules;
    fence: GateFence;
    traits: NonNullable<ComponentProps<typeof Entity>["traits"]>;
    isBuilt: boolean;
    promptHeight?: number;
    children?: ReactNode;
}

/** A site at its gate: the gate shut across the way with its press and
 *  cost until the last stage, and nothing in the way after. */
export function SiteGate({
    name,
    gateName,
    word,
    position,
    rules,
    fence,
    traits,
    isBuilt,
    promptHeight,
    children,
}: SiteGateProps) {
    const shape = useMemo(() => ({ ...rules, depth: pressDepth }), [rules]);
    return (
        <>
            <Entity
                name={name}
                position={position}
                traits={[
                    ...traits,
                    BuildStageTrait({
                        cost: rules.cost,
                        buildStages: rules.buildStages,
                    }),
                ]}
            >
                {!isBuilt && (
                    <>
                        <RepairPrompt
                            shape={shape}
                            word={word}
                            promptHeight={promptHeight}
                        />
                        <Views>
                            <GateLook fence={fence} />
                        </Views>
                    </>
                )}
                {children}
            </Entity>
            {!isBuilt && (
                <Entity
                    name={gateName}
                    position={position}
                    collider={{
                        shape: box({ size: [fence.length, 1.4, 0.3] }),
                        offset: [0, 0.7, 0],
                    }}
                />
            )}
        </>
    );
}
