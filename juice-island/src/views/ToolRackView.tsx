import { isFeatureOpen } from "../juice/upgrades";
import { IslandFeature } from "../land/levels";
import { useJuicery } from "./ChainViews";
import { RisingWhenOpen } from "./Rising";
import { useMemo } from "react";
import { HeldItem, useTrait, type Entity } from "@spawnite/engine";
import { HeldToolTrait, IslandTool } from "../workers/helpers";
import { plateau, toolRackZone } from "../land/layout";
import { toolPegAt } from "../workers/tools";
import { addBasket, knifeGeometry, steel, wicker } from "./gear";
import {
    addBox,
    addLathe,
    addPost,
    ropeColour,
    finishGeometry,
    woodColour,
    woodworkMaterial,
    type Builder,
} from "./woodwork";
import { TapSquash } from "./tapSquash";
import { TapKind } from "../controls/tap";

//  The tool rack beside the presses, one mesh in the woodwork's colours:
//  two posts and a bar, the big basket hung from it on a rope, and the
//  prep knife stuck in a chopping block, which the rack always shows,
//  since each player takes a copy. And the knife in the hand of each
//  player who took one.

const rackHeight = 1.4;
const blockHeight = 0.5;

function buildRack() {
    const builder: Builder = { positions: [], colours: [] };
    const [x, z] = toolRackZone.centre;
    for (const side of [-0.85, 0.85])
        addPost(builder, {
            foot: [x + side, plateau, z],
            height: rackHeight,
            radius: 0.05,
        });
    addBox(builder, {
        foot: [x, plateau + rackHeight - 0.08, z],
        size: [1.8, 0.08, 0.08],
        turn: 0,
        colour: woodColour,
    });
    const [basketX, , basketZ] = toolPegAt(IslandTool.BigBasket);
    const basketFoot = plateau + 0.5;
    addBasket(builder, [basketX, basketFoot, basketZ], 1.3);
    const ropeFoot = basketFoot + 0.36 * 1.3;
    addBox(builder, {
        foot: [basketX, ropeFoot, basketZ],
        size: [0.03, plateau + rackHeight - 0.08 - ropeFoot, 0.03],
        turn: 0,
        colour: ropeColour,
    });
    const [knifeX, , knifeZ] = toolPegAt(IslandTool.PrepKnife);
    addLathe(builder, {
        outline: [
            [0.24, 0],
            [0.24, blockHeight],
            [0, blockHeight],
        ],
        segments: 9,
        at: [knifeX, plateau, knifeZ],
        colourAt: (height) =>
            height < blockHeight - 0.02 ? woodColour : wicker,
    });
    //  The blade stands in the block, its handle up, broad side to the
    //  camera south of it.
    const blockTop = plateau + blockHeight;
    addBox(builder, {
        foot: [knifeX, blockTop - 0.05, knifeZ],
        size: [0.1, 0.3, 0.02],
        turn: 0,
        colour: steel,
    });
    addBox(builder, {
        foot: [knifeX, blockTop + 0.25, knifeZ],
        size: [0.045, 0.16, 0.045],
        turn: 0,
        colour: woodColour,
    });
    return finishGeometry(builder);
}

export function ToolRackView() {
    const geometry = useMemo(() => buildRack(), []);
    const [x, z] = toolRackZone.centre;
    //  The rack lends the workers' tools, so it stands from their level.
    return (
        <RisingWhenOpen
            isOpen={isFeatureOpen(useJuicery(), IslandFeature.Workers)}
            foot={[x, plateau, z]}
        >
            <TapSquash kind={TapKind.ToolRack} index={0} foot={[x, plateau, z]}>
                <mesh
                    geometry={geometry}
                    material={woodworkMaterial}
                    castShadow
                    receiveShadow
                />
            </TapSquash>
        </RisingWhenOpen>
    );
}

interface HeldToolProps {
    entity: Entity;
}

/** The prep knife in the right hand of a character that took one; a big
 *  basket shows as the fuller basket in the character's stack. */
export function HeldTool({ entity }: HeldToolProps) {
    const tool = useTrait(entity, HeldToolTrait)?.tool;
    if (tool !== IslandTool.PrepKnife) return null;
    return (
        <HeldItem rotation={[Math.PI / 2, 0, 0]}>
            <mesh
                name="prep-knife"
                geometry={knifeGeometry}
                material={woodworkMaterial}
            />
        </HeldItem>
    );
}
