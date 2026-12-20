import { PlantedTree } from "../kits/diorama-village";
import { OvergrownPatch } from "./OvergrownPatch";
import { patchPrices } from "./plot";
import {
    farmPressPromptClass,
    readFarmPromptHeight,
    kitPressReach,
} from "./prompt";
import { woodlotPosition, woodlotSpots, woodlotTree } from "./woodlot";
import { readPromptImage } from "./countLooks";
import { homesteadTreeLook } from "./gathering";

/** The woodlot: a locked plot at the woods' edge whose purchase opens a
 *  grove of spots in rows, each a tree planted from a seed. */
export function Woodlot() {
    return (
        <OvergrownPatch
            name="woodlot"
            position={woodlotPosition}
            price={patchPrices.woodlot}
            gateEast
        >
            {woodlotSpots.map(({ x, z, seed }) => (
                <PlantedTree
                    key={`${x},${z}`}
                    position={[x, 0, z]}
                    rules={woodlotTree}
                    seed={seed}
                    promptClassName={farmPressPromptClass}
                    promptHeight={readFarmPromptHeight(kitPressReach)}
                    promptImage={readPromptImage(woodlotTree.gives.item)}
                    {...homesteadTreeLook}
                />
            ))}
        </OvergrownPatch>
    );
}
