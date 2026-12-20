import {
    defineBehaviour,
    Entity,
    Interact,
    InteractPrompt,
    preloadSound,
    RunContext,
    useBehaviour,
    useEntity,
    usePlayer,
    useTrait,
    useWorld,
    Views,
    WalletTrait,
    type Position,
} from "@spawnite/engine";
import { useEffect } from "react";
import doorCreak from "../assets/farmhouse-door.mp3?url";
import { SleepPhase, SleepTrait, useOneShots } from "../kits/diorama-village";
import { farm } from "./farm.plugin";
import { goalPictures } from "./goalPictures";
import { PricedPrompt, readPricedWord } from "./PricedPrompt";
import { farmPressPromptClass, readFarmPromptHeight } from "./prompt";
import { SleepDoorTrait, SleptAtTrait } from "./sleep";

export const SleepDoorBehaviour = defineBehaviour({
    name: "sleepDoor",
    trait: SleepDoorTrait,
    plugin: farm().name,
    runsOn: RunContext.Server,
    source: "src/farm/SleepDoor.tsx",
    description:
        "A door to sleep at, the farmhouse's or the inn's: from the evening, a press there pays its price, if any, and sleeps the night through to the morning.",
});

/** What a door's press takes: the coins a night there costs, and the way
 *  its front faces. */
type DoorPressProps = Required<Pick<SleepDoorProps, "price" | "facingRadians">>;

/** Metres from the door a press reaches. */
const doorReach = 1.6;

/** A priced door's press and prompt: the price, with the coins held
 *  over it while the wallet is short. */
function PricedDoorPress({ price }: Pick<DoorPressProps, "price">) {
    const coins = useTrait(usePlayer(), WalletTrait)?.coins ?? 0;
    return (
        <>
            <Interact
                prompt={readPricedWord("Sleep", coins, price)}
                radius={doorReach}
            />
            <PricedPrompt
                word="Sleep"
                price={price}
                promptHeight={readFarmPromptHeight(doorReach)}
            />
        </>
    );
}

function DoorPress({ price, facingRadians }: DoorPressProps) {
    useBehaviour(SleepDoorBehaviour, { price, facingRadians });
    const isBedtime = useTrait(useEntity(), SleepDoorTrait)?.isBedtime;
    //  The prompt leaves with the press, not over the dark.
    const isAwake =
        useTrait(useWorld(), SleepTrait)?.phase === SleepPhase.Awake;
    if (!isBedtime || !isAwake) return null;
    if (price > 0) return <PricedDoorPress price={price} />;
    return (
        <>
            <Interact prompt="Sleep" radius={doorReach} />
            <InteractPrompt
                className={farmPressPromptClass}
                image={goalPictures.bed}
                promptHeight={readFarmPromptHeight(doorReach)}
            />
        </>
    );
}

preloadSound(doorCreak, { placed: true });

/** The door's creak as the farmer goes in to sleep, from the door they
 *  sleep at alone. */
function DoorSound() {
    const world = useWorld();
    const phase = useTrait(world, SleepTrait)?.phase;
    const isSleptAt = useTrait(world, SleptAtTrait)?.door === useEntity();
    const [play, sounds] = useOneShots();
    useEffect(() => {
        if (phase === SleepPhase.FallingAsleep && isSleptAt) play(doorCreak);
    }, [phase, isSleptAt, play]);
    return sounds;
}

/** What `SleepDoor` takes: the door's name, its foot, the coins a night
 *  there costs, none by default, and the way its front faces, south
 *  toward the camera by default. */
export interface SleepDoorProps {
    name: string;
    position: Position;
    price?: number;
    facingRadians?: number;
}

/** A door to sleep at, which offers a sleep from the evening on for its
 *  price and says nothing by day: the farmhouse's, free, or the inn's. */
export function SleepDoor({
    name,
    position,
    price = 0,
    facingRadians = 0,
}: SleepDoorProps) {
    return (
        <Entity name={name} position={position}>
            <DoorPress price={price} facingRadians={facingRadians} />
            <Views>
                <DoorSound />
            </Views>
        </Entity>
    );
}
