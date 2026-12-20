import { Suspense } from "react";
import { ModelView, WarmCopies } from "@spawnite/engine";
import { PackModel } from "./Pack";
import { readSceneSetting } from "../scenes/sceneTime";
import { Tool } from "../gathering/tool";
import { ToolFinish } from "./toolFinish";
import { readToolMaterial } from "./toolLooks";
import { toolModels } from "./toolModels";

/** A hidden copy of each tool in each finish, as the hand draws it, and
 *  of each piece the pack draws, so the loading screen loads them and
 *  builds the instanced draws they draw through: a keeper's first stroke,
 *  and the timber his first wood hangs on his pack, then build nothing in
 *  the frame. The page's `?warmFell=off` leaves them out, for the row that
 *  prices them. */
export function WarmCarriedModels() {
    if (readSceneSetting("warmFell", "WARM_FELL")?.value === "off") return null;
    return (
        <WarmCopies>
            {/* Its own boundary, so the gear draws while these load. */}
            <Suspense fallback={null}>
                {Object.values(Tool).flatMap((tool) =>
                    Object.values(ToolFinish).map((finish) => (
                        <ModelView
                            key={`${tool}-${finish}`}
                            name={toolModels[tool]}
                            material={readToolMaterial(finish)}
                            instanced
                        />
                    )),
                )}
                {/* The rucksack too: its batch built in the first fell's frame
                all the same, as the timber joined the pack. */}
                {Object.values(PackModel).map((name) => (
                    <ModelView key={name} name={name} instanced />
                ))}
            </Suspense>
        </WarmCopies>
    );
}
