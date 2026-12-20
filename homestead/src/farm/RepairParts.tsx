import {
    Interact,
    InteractPrompt,
    useCharacter,
    useEntity,
    useTrait,
    useWallet,
    useWorld,
} from "@spawnite/engine";
import { findWalletHolder } from "@spawnite/engine/core";
import { InventoryTrait } from "@spawnite/engine/inventory";
import { useMemo } from "react";
import {
    BuildStageTrait,
    buildHouse,
    findWorkshopShortfall,
    House,
    houseFields,
    readStageCost,
} from "../kits/diorama-village";
import type { HouseShape } from "./houses";
import { farmPressPromptClass, readFarmPromptHeight } from "./prompt";
import { readStageWords, StageFace } from "./PricedPrompt";

//  A house repaired in stages, a villager's or the player's own: boarded
//  until repaired, its next stage's cost on its press's prompt, and a
//  stage raised at each press that pays one.

const flatGround = () => 0;

/** How a repaired house stands: boarded, open and dark, or lived in. */
export enum HouseState {
    Boarded = "boarded",
    Repaired = "repaired",
    Lived = "lived",
}

/** What the house parts take: the house's shape. */
export interface RepairPartProps {
    shape: HouseShape;
}

/** What `HouseLook` takes: the house's shape and how it stands. */
export interface HouseLookProps extends RepairPartProps {
    state: HouseState;
}

/** The house as it stands: its window lit and its chimney smoking once
 *  lived in, as the cottage's. */
export function HouseLook({ shape, state }: HouseLookProps) {
    const { width, depth, wall, roof, stories, seed } = shape;
    const fields = useMemo(
        () =>
            houseFields.parse({
                width,
                depth,
                wall,
                roof,
                stories,
                lantern: state === HouseState.Lived,
                flowerBoxes: state !== HouseState.Boarded,
                boarded: state === HouseState.Boarded,
            }),
        [width, depth, wall, roof, stories, state],
    );
    const isLived = state === HouseState.Lived;
    return (
        <House
            fields={fields}
            seed={seed}
            readGroundHeight={flatGround}
            smoke={isLived}
            lit={isLived}
            seeThrough
        />
    );
}

/** The house's walls, for its collider. */
export function useHouseWalls(shape: HouseShape) {
    return useMemo(
        () =>
            buildHouse({
                fields: houseFields.parse({
                    width: shape.width,
                    depth: shape.depth,
                    stories: shape.stories,
                    wall: shape.wall,
                    roof: shape.roof,
                }),
                seed: shape.seed,
                readGroundHeight: flatGround,
            }).collider,
        [shape],
    );
}

/** What `RepairPrompt` takes: what the build costs, in how many stages,
 *  and how deep it stands, from which its press reaches, and the word on
 *  its prompt, and where its plate stands. */
export interface RepairPromptProps {
    shape: Pick<HouseShape, "cost" | "buildStages" | "depth">;
    /** @defaultValue "Repair" */
    word?: string;
    /** Metres over the press point the plate's foot stands.
     *  @defaultValue `readFarmPromptHeight`'s */
    promptHeight?: number;
}

/** The press that pays a staged build's next stage, a house's repair or
 *  the quay's site, while it is unfinished. */
export function RepairPrompt({
    shape,
    word = "Repair",
    promptHeight,
}: RepairPromptProps) {
    const world = useWorld();
    const entity = useEntity();
    const character = useCharacter();
    //  Read for their rerender: the wallet and the bag the shortfall
    //  below reads.
    useWallet();
    useTrait(character, InventoryTrait);
    const stage = useTrait(entity, BuildStageTrait)?.stage ?? 0;
    if (stage >= shape.buildStages) return null;
    const share = readStageCost(shape, stage);
    const shortfall = character
        ? findWorkshopShortfall({
              character,
              holder: findWalletHolder(world, character),
              cost: share,
          })
        : null;
    const reach = shape.depth / 2 + 1.6;
    return (
        <>
            <Interact
                prompt={readStageWords(word, {
                    build: { stage, buildStages: shape.buildStages },
                    share,
                    shortfall,
                })}
                radius={reach}
            />
            <InteractPrompt
                className={farmPressPromptClass}
                promptHeight={promptHeight ?? readFarmPromptHeight(reach)}
            >
                <StageFace word={word} site={entity} />
            </InteractPrompt>
        </>
    );
}
