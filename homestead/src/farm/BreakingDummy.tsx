import { useRef, useState, use } from "react";
import { useFrame } from "@react-three/fiber";
import leafBurst from "@spawnite/assets/particles/leaf-burst.json";
import { monsterTrainingDummy } from "@spawnite/assets/sprites";
import trainingDummyData from "@spawnite/assets/sprites/characters/monster-training-dummy.json";
import {
    capsule,
    Entity,
    Faction,
    readGameSeconds,
    readTrait,
    TargetableTrait,
    TransformTrait,
    useEntity,
    useParticles,
    useWorld,
    Views,
    type EntityProps,
} from "@spawnite/engine";
import { defineSpriteSheet, Sprite } from "@spawnite/engine/2d";
import {
    isFlashShown,
    readFlashColor,
    readFlashSeconds,
} from "../combat/hitFeel";
import { TrainingPostTrait } from "../combat/swordplay";
import { KitStillContext } from "../kits/diorama-village/kitMesh";
import { straw } from "../kits/diorama-village/painters/nature";
import { Splinters } from "../kits/diorama-village/splinters";
import { StruckTrait } from "../kits/diorama-village/struck";
import { BreakingDummyTrait } from "./dummyBreaking";
import {
    dummyClips,
    readDummyClip,
    swellSeconds,
    type DummyDamage,
} from "./dummyClips";
import { CharacterLightContext } from "../views/characterLight";

//  The post alone, whatever still hangs on it, so a cut meets the same
//  body at every stage.
const dummyCollider = {
    shape: capsule({ radius: 0.24, height: 1.5 }),
    offset: [0, 0.75, 0] as const,
};

const dummyTraits = [
    TrainingPostTrait,
    StruckTrait,
    BreakingDummyTrait,
    TargetableTrait({ faction: Faction.Hostile }),
];

const breakingDummySheet = defineSpriteSheet({
    image: monsterTrainingDummy,
    data: trainingDummyData,
    pixelsPerMetre: 59,
    //  Started by the preload of the map that stands it, in app.tsx.
    preload: false,
    clips: dummyClips,
});

/** The glade's training dummy, which the sword takes apart piece by piece.
 *  It never strikes back. */
export function BreakingDummy({ position }: Pick<EntityProps, "position">) {
    return (
        <Entity
            name="BreakingDummy"
            position={position}
            traits={dummyTraits}
            collider={dummyCollider}
            ai={{ is: "a training dummy", actions: ["strike it"] }}
        >
            <Views>
                <BreakingDummySprite />
            </Views>
        </Entity>
    );
}

/** The straw and the sacking the burst throws, and the scraps of each. */
const scrapColours = ["#e0a83a", "#c98f4e"] as const;
const burstScraps = 18;

/** Metres up the post its scraps fly from. */
const scrapHeight = 0.9;

/** The dummy drawn on its damage's clip, its heap bursting into scraps once
 *  it has swollen and leaving its straw round the post. */
function BreakingDummySprite() {
    const entity = useEntity();
    const world = useWorld();
    const effects = useParticles();
    const [shown, setShown] = useState({ clip: "stage-0", hits: 0 });
    const [isStrewn, setIsStrewn] = useState(false);
    const seenRef = useRef<DummyDamage>({ stage: 0, hits: 0, isBroken: false });
    const burstAtRef = useRef<number | null>(null);
    useFrame(() => {
        const struck = readTrait(entity, StruckTrait);
        if (!struck) return;
        const seen = seenRef.current;
        const { stage, hits, isBroken } = struck;
        const clip = readDummyClip(seen, struck);
        if (clip !== null || hits !== seen.hits)
            setShown({ clip: clip ?? shown.clip, hits });
        const now = readGameSeconds(world);
        if (isBroken && !seen.isBroken) {
            //  A save loaded past the lesson opens on the straw, burst already.
            if (hits === 0) setIsStrewn(true);
            else burstAtRef.current = now + swellSeconds;
        }
        seenRef.current = { stage, hits, isBroken };
        if (burstAtRef.current === null || now < burstAtRef.current) return;
        burstAtRef.current = null;
        setIsStrewn(true);
        const at = entity.get(TransformTrait)?.position;
        if (!at) return;
        for (const color of scrapColours)
            effects.spawn(leafBurst, {
                at: { x: at.x, y: at.y + scrapHeight, z: at.z },
                color,
                count: burstScraps,
            });
    });
    return (
        <>
            <Sprite
                sheet={breakingDummySheet}
                clip={shown.clip}
                upright
                lit={use(CharacterLightContext)}
                castShadow
                blobShadow
                flash={
                    isFlashShown(false)
                        ? {
                              color: readFlashColor(false),
                              durationSeconds: readFlashSeconds(false),
                              plays: shown.hits,
                          }
                        : undefined
                }
            />
            {isStrewn && (
                <KitStillContext value={false}>
                    <Splinters
                        texture={straw}
                        seed={25}
                        reach={0.55}
                        count={10}
                        length={[0.2, 0.45]}
                    />
                </KitStillContext>
            )}
        </>
    );
}
