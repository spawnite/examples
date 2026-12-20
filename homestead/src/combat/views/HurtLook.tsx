import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Vector3, type Group } from "three";
import { rockCrack } from "@spawnite/assets/sounds";
import {
    playSound,
    TransformTrait,
    useInspect,
    useParticles,
    type Entity,
} from "@spawnite/engine";
import {
    CharacterSprite,
    type CharacterSpriteProps,
} from "@spawnite/engine/2d";
import effectWoodChips from "../particles/wood-chips.json";
import { particles } from "../kits/diorama-village";
import { readHurtStage, type HurtStage } from "../hurtLooks";

/** A monster's body drawn as `CharacterSprite` draws it, with `stages`,
 *  its hurt looks from the first, each over it. */
export interface HurtLookProps extends CharacterSpriteProps {
    entity: Entity;
    stages: readonly HurtStage[];
}

/** Metres above the feet the break's chips fly from. */
const breakHeight = 0.8;
const breakAt = new Vector3();
const breakWay = new Vector3(0, 1, 0);

/** A monster's body that shows its hurt look as its health falls: each
 *  stage's sheet plays over the body in step with it, and only the
 *  deepest stage reached is shown. A blow that takes it past a stage
 *  throws chips of its stone and a flash from the break, with a crack. */
//  Every copy plays every frame, so the one a blow reveals is already on
//  the body's frame. Hidden copies cost one quad each in the batch.
export function HurtLook({ stages, ...body }: HurtLookProps) {
    const { entity } = body;
    const effects = useParticles();
    const groupsRef = useRef<(Group | null)[]>([]);
    const shownRef = useRef(-1);
    useInspect(
        "hurt",
        () => ({
            stage: shownRef.current,
            sheet: (stages[shownRef.current - 1]?.sheet ?? body.sheet).name,
        }),
        entity,
    );
    useFrame(() => {
        const stage = readHurtStage(entity, stages);
        const groups = groupsRef.current;
        for (let index = 0; index <= stages.length; index += 1) {
            const group = groups[index];
            if (group) group.visible = index === stage;
        }
        const shown = shownRef.current;
        shownRef.current = stage;
        //  None on the first frame drawn, or on the way back up.
        if (shown < 0 || stage <= shown) return;
        const at = entity.get(TransformTrait)?.position;
        if (!at) return;
        breakAt.set(at.x, at.y + breakHeight, at.z);
        playSound(rockCrack, { pitch: [1.15, 1.3], volume: 0.7 });
        effects.spawn(particles.meleePuff, {
            at: breakAt,
            count: 14,
            color: "#ffb04a",
        });
        effects.spawn(effectWoodChips, {
            at: breakAt,
            direction: breakWay,
            color: stages[stage - 1].chips,
            count: 22,
            scale: 1.3,
        });
    });
    return (
        <>
            <group
                ref={(group) => {
                    groupsRef.current[0] = group;
                }}
            >
                <CharacterSprite {...body} />
            </group>
            {stages.map((stage, index) => (
                <group
                    key={stage.sheet.name}
                    visible={false}
                    ref={(group) => {
                        groupsRef.current[index + 1] = group;
                    }}
                >
                    <CharacterSprite
                        {...body}
                        sheet={stage.sheet}
                        blobShadow={false}
                    />
                </group>
            ))}
        </>
    );
}
