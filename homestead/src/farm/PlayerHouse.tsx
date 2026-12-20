import {
    CoverClearing,
    defineBehaviour,
    Entity,
    RunContext,
    useBehaviour,
    useEntity,
    useTrait,
    useWorldRead,
    Views,
    type Entity as EntityHandle,
} from "@spawnite/engine";
import { useEffect, useState } from "react";
import { BuildStageTrait } from "../kits/diorama-village";
import { farm } from "./farm.plugin";
import {
    homeDoorPosition,
    homeRules,
    HomeSignTrait,
    HomeTrait,
    isHomeWhole,
} from "./home";
import {
    HouseLook,
    HouseState,
    RepairPrompt,
    useHouseWalls,
} from "./RepairParts";
import { PriceSign } from "./PriceSign";
import { SleepDoor } from "./SleepDoor";

export const HomeBehaviour = defineBehaviour({
    name: "home",
    trait: HomeTrait,
    plugin: farm().name,
    runsOn: RunContext.Server,
    source: "src/farm/PlayerHouse.tsx",
    description:
        "The player's own house on the village: bought at its sign, repaired in stages, and once whole a door that sleeps the night for nothing.",
});

/** The house as it stands: boarded until whole, then lived in, the
 *  player's. */
function HomeLook() {
    const entity = useEntity();
    const isWhole = useWorldRead(() => isHomeWhole(entity));
    return (
        <HouseLook
            shape={homeRules}
            state={isWhole ? HouseState.Lived : HouseState.Boarded}
        />
    );
}

/** What `HomeState` takes: a hand for its entity, for its sign. */
interface HomeStateProps {
    onEntity: (entity: EntityHandle) => void;
}

/** The house's state, and once bought its repair's press and cost. */
function HomeState({ onEntity }: HomeStateProps) {
    const isAccepted = useBehaviour(HomeBehaviour, {});
    const entity = useEntity();
    useEffect(() => onEntity(entity), [entity, onEntity]);
    const isBought = useTrait(entity, HomeTrait)?.isBought ?? false;
    if (!isAccepted) return null;
    return (
        <>
            {isBought && <RepairPrompt shape={homeRules} />}
            <Views>
                <HomeLook />
            </Views>
        </>
    );
}

/** The sign before the house, its price on its board, gone once the
 *  house is bought. */
function HomeSign({ home }: { home: EntityHandle }) {
    const isBought = useTrait(home, HomeTrait)?.isBought ?? false;
    if (isBought) return null;
    return (
        <Entity
            name="home sign"
            position={homeRules.sign}
            traits={[HomeSignTrait({ home })]}
        >
            <PriceSign
                word="Buy"
                price={homeRules.price}
                seed={homeRules.signSeed}
                yawRadians={homeRules.signYawRadians}
            />
        </Entity>
    );
}

/** The house's door to sleep at, free, once the house stands whole. */
function HomeDoor({ home }: { home: EntityHandle }) {
    //  Read for its rerender: the stage the wholeness below reads.
    useTrait(home, BuildStageTrait);
    const isBought = useTrait(home, HomeTrait)?.isBought ?? false;
    if (!isBought || !isHomeWhole(home)) return null;
    return <SleepDoor name="home door" position={homeDoorPosition} />;
}

/** The village's last boarded house, the player's to buy at its sign
 *  for its price and repair in stages for coins, wood and stone; whole,
 *  its door sleeps the night for nothing. No villager moves into it. */
export function PlayerHouse() {
    const [home, setHome] = useState<EntityHandle | null>(null);
    const walls = useHouseWalls(homeRules);
    return (
        <>
            <CoverClearing
                center={[homeDoorPosition[0], homeDoorPosition[2] + 0.9]}
                radius={2.4}
            />
            <Entity
                name="home"
                position={homeRules.position}
                collider={walls}
                traits={[
                    BuildStageTrait({
                        cost: homeRules.cost,
                        buildStages: homeRules.buildStages,
                    }),
                ]}
            >
                <HomeState onEntity={setHome} />
            </Entity>
            {home && <HomeSign home={home} />}
            {home && <HomeDoor home={home} />}
        </>
    );
}
