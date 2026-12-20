import { useLayoutEffect, useMemo, useRef } from "react";
import { Vector3, type Group } from "three";
import {
    Hand,
    HeldItem,
    HoldPlacement,
    ItemInHandTrait,
    ModelView,
    registerGlowSprite,
    useAfterPose,
    useModel,
    useTrait,
    useWorld,
    type EntityViewProps,
} from "@spawnite/engine";
import { noQuickShown, QuickShownTrait } from "../quickUse/quickHand";
import { useShownWeapon } from "../weapons/shownWeapon";
import { useHealClip } from "./handUse";
import { flareHead, heldPropHolds, heldPropModels } from "./heldPropHolds";
import { flareGlint, litFlareMaterial } from "./heldPropLooks";
import { HeldProp, readHeldProp } from "./heldProps";
import { useIsToolInRightHand } from "./toolInHand";

//  Under the loading screen, so each prop shows the first time it is held.
for (const model of new Set(Object.values(heldPropModels)))
    useModel.preload(model);

/** What the keeper holds in his right hand besides a gun or a tool, on
 *  every page: the hammer while the hotbar holds it, the bandage's roll
 *  and the tonic's bottle through their uses' clips, and the night's flare
 *  from its take, lit for its throw, each by its fitted hold, the arm
 *  left to the clip that plays. A heal or the flare takes the hand at
 *  once, ending a gun's stow or a tool's return; the hammer waits for
 *  either to leave it, and a gun drawn again takes it from any prop. */
export function KeeperHeldProps({ entity }: EntityViewProps) {
    const rightItem = useTrait(entity, ItemInHandTrait)?.right ?? null;
    const quickShown = useTrait(entity, QuickShownTrait) ?? noQuickShown;
    const isToolInHand = useIsToolInRightHand(entity);
    const shownGun = useShownWeapon(entity).gun;
    const healClip = useHealClip(entity);
    const prop = readHeldProp({
        rightItem,
        upperClip: healClip,
        quickShown,
        isGunShown: shownGun !== null,
        isToolInHand,
    });
    if (prop === null) return null;
    const model = heldPropModels[prop];
    return (
        <HeldItem
            //  A new item comes to hand with its own grip and sway; the
            //  flare struck stays the same item.
            key={model}
            {...heldPropHolds[prop]}
            placement={HoldPlacement.Hand}
            hand={Hand.Right}
            aim={false}
        >
            <group rotation-y={Math.PI}>
                {/*  At its file's origin, where its hold was fitted. */}
                <ModelView
                    name={model}
                    pivot="origin"
                    material={
                        prop === HeldProp.LitFlare
                            ? litFlareMaterial
                            : undefined
                    }
                    instanced
                />
                {prop === HeldProp.LitFlare && <FlareGlint entity={entity} />}
            </group>
        </HeldItem>
    );
}

/** The lit flare's far glint: the engine's glow sprite at its head,
 *  moved there after each pose. */
function FlareGlint({ entity }: EntityViewProps) {
    const world = useWorld();
    const headRef = useRef<Group>(null);
    const glint = useMemo(
        () => ({ ...flareGlint, position: new Vector3() }),
        [],
    );
    useLayoutEffect(() => registerGlowSprite(world, glint), [world, glint]);
    useAfterPose(entity, () => {
        const head = headRef.current;
        if (!head) return;
        head.updateWorldMatrix(true, false);
        head.getWorldPosition(glint.position);
    });
    return <group ref={headRef} position={[...flareHead]} />;
}
