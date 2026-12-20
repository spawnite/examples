import { useFrame } from "@react-three/fiber";
import {
    defineBehaviour,
    Entity,
    Interact,
    InteractPrompt,
    readTrait,
    RunContext,
    TransformTrait,
    useBehaviour,
    useCharacter,
    useEntity,
    useEvent,
    usePixelTexture,
    usePlayer,
    useTrait,
    Views,
    WalletTrait,
    type Position,
} from "@spawnite/engine";
import { countItemSpace, InventoryTrait } from "@spawnite/engine/inventory";
import { useRef, useState } from "react";
import { DoubleSide, type Mesh } from "three";
import {
    FieldAct,
    launchPickup,
    launchPickups,
    measureFieldAct,
    releasePickup,
} from "../kits/diorama-village";
import { farm } from "./farm.plugin";
import { coinName, farmPickups } from "./Pickups";
import { farmPressPromptClass, readFarmPromptHeight } from "./prompt";
import { PricedPrompt, readPricedWord } from "./PricedPrompt";
import {
    SeedBinTrait,
    SeedBoughtEvent,
    seedHoldSeconds,
    treeSeedPrice,
} from "./woodlot";
import { FarmItem } from "./items";
import { TradeCard } from "./TradeCard";

export const SeedBinBehaviour = defineBehaviour({
    name: "seedBin",
    trait: SeedBinTrait,
    plugin: farm().name,
    runsOn: RunContext.Server,
    source: "src/farm/SeedBin.tsx",
    description:
        "The stall's bin of tree seeds: a press there buys one for its price in coins.",
});

/** Metres the seed's card stands over the bin's foot, and across. */
const seedCard = { height: 1.35, size: 0.7 };

/** The seed's card over the bin, turned to the camera and lit, as the
 *  plot's marker shows its crop's. */
function SeedCard() {
    const { map } = usePixelTexture(farmPickups[FarmItem.TreeSeed].texture);
    const cardRef = useRef<Mesh>(null);
    useFrame(({ camera }) =>
        cardRef.current?.quaternion.copy(camera.quaternion),
    );
    return (
        <mesh
            ref={cardRef}
            position={[0, seedCard.height, 0]}
            scale={seedCard.size}
        >
            <planeGeometry />
            <meshLambertMaterial
                map={map}
                alphaTest={0.5}
                side={DoubleSide}
                emissive="#ffe7a0"
                emissiveIntensity={0.35}
                emissiveMap={map}
            />
        </mesh>
    );
}

/** Seconds from a press to the farmer's hand at the bin, and the seconds
 *  the seed then shows in the hand before the bag takes it. */
const seedBeats = {
    handSeconds: measureFieldAct(FieldAct.HandOver).contactSeconds,
    heldSeconds: seedHoldSeconds,
};

/** The seed in the hand: its flight into the farmer, which waits out the
 *  hold and keys the card. The step sells no second seed while one is
 *  held. */
interface HeldSeed {
    flight: number;
}

function SeedBinPart({ position }: SeedBinProps) {
    useBehaviour(SeedBinBehaviour, {});
    const character = useCharacter();
    const coins = useTrait(usePlayer(), WalletTrait)?.coins ?? 0;
    //  The bag, subscribed so the prompt follows it, says what the bin
    //  refuses a press for, as the step does.
    const isBagged = useTrait(character, InventoryTrait) !== undefined;
    const isRoom =
        !character ||
        !isBagged ||
        countItemSpace(character, FarmItem.TreeSeed) > 0;
    const [held, setHeld] = useState<HeldSeed | null>(null);
    const [x, y, z] = position;
    useEvent(
        SeedBoughtEvent,
        ({ record: { by, coins: paid } }) => {
            const at =
                character && readTrait(character, TransformTrait)?.position;
            if (by !== character || !at) return;
            //  The coins fly into the bin as the hand reaches in, and the
            //  seed shows in the hand a second before it flies into the
            //  bag, wherever the farmer has walked.
            launchPickups(farmPickups[coinName], {
                total: paid,
                most: 6,
                from: [at.x, at.y + 0.9, at.z],
                to: [x, y + 1, z],
                stepSeconds: 0.05,
            });
            //  The flight is launched now, so the bag counts the seed
            //  as on its way, and held until the card hides and lets it go
            //  from the hand.
            const flight = launchPickup(farmPickups[FarmItem.TreeSeed], {
                from: [at.x, at.y, at.z],
                held: true,
            });
            setHeld({ flight });
        },
        { entity: useEntity() },
    );
    return (
        <>
            <Interact
                prompt={
                    isRoom
                        ? readPricedWord(
                              "Buy a tree seed",
                              coins,
                              treeSeedPrice,
                          )
                        : "Tree seed · Bag full"
                }
                radius={1.2}
            />
            {isRoom ? (
                <PricedPrompt
                    word="Buy a tree seed"
                    price={treeSeedPrice}
                    promptHeight={readFarmPromptHeight(1.2)}
                />
            ) : (
                <InteractPrompt
                    className={farmPressPromptClass}
                    promptHeight={readFarmPromptHeight(1.2)}
                />
            )}
            <Views>
                <SeedCard />
                {held && character && (
                    <TradeCard
                        key={held.flight}
                        item={FarmItem.TreeSeed}
                        at={character}
                        showSeconds={seedBeats.handSeconds}
                        hideSeconds={
                            seedBeats.handSeconds + seedBeats.heldSeconds
                        }
                        size={0.3}
                        onHidden={(from) => releasePickup(held.flight, from)}
                    />
                )}
            </Views>
        </>
    );
}

/** What `SeedBin` takes. */
export interface SeedBinProps {
    /** Its foot, by the stall's crates. */
    position: Position;
}

/** The stall's crates of tree seeds, the seed's card over them: a press
 *  buys one, so a player with no tree is never stuck. */
export function SeedBin({ position }: SeedBinProps) {
    return (
        <Entity name="seed bin" position={position}>
            <SeedBinPart position={position} />
        </Entity>
    );
}
