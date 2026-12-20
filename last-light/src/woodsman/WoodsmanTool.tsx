import { useThree } from "@react-three/fiber";
import { useLayoutEffect, useRef, useState } from "react";
import { Vector3, type Group } from "three";
import {
    ClipSlot,
    HeldItem,
    ItemInHandTrait,
    type ModelMaterial,
    ModelView,
    readCurrentClip,
    useAfterPose,
    useModel,
    useTrait,
    useWorld,
    type EntityViewProps,
} from "@spawnite/engine";
import { Tool } from "../gathering/tool";
import axeHold from "./axeHold.json";
import pickHold from "./pickHold.json";
import { noteBladeEdge } from "./bladeEdge";
import { useChopWarp } from "./chopWarp";
import {
    isReturnInHand,
    readMountedTool,
    readToolInView,
    type DrawnTool,
    ToolCarryAction,
    ToolCarryTrait,
    type ToolReturn,
} from "./toolCarry";
import { useIsHandInUse } from "./handUse";
import { readShownFinish, type SeenFinish } from "./toolFinish";
import { setMountedTool } from "./toolInHand";
import { readToolMaterial } from "./toolLooks";
import { keeperToolItemHolds } from "./toolPose";
import { toolModels } from "./toolModels";

//  Under the loading screen, so either tool shows on its first equip.
for (const model of Object.values(toolModels)) useModel.preload(model);

/** The point of each tool that bites, in its model's axes: the
 *  hatchet's edge and the pick's point. */
const bitePoints: Record<Tool, Vector3> = {
    [Tool.Axe]: new Vector3().fromArray(axeHold.edge),
    [Tool.Pick]: new Vector3().fromArray(pickHold.point),
};

const noCarry = { tool: null, action: ToolCarryAction.Carry, play: 0 };

//  Written in place each frame a tool bites.
const edge = new Vector3();

/** The keeper's tool: the tool he equipped in his right hand, held
 *  by its fitted hold, from its equip's grab to its unequip's let-go, as
 *  the room's record of it streams to every page. Out of his hand it is
 *  out of sight. The hold mounts only while the page draws the tool in
 *  his hand, so his hand grips nothing before the grab. A page that draws him
 *  behind the room keeps the returning tool through its own drawn
 *  let-go, after the room has cleared the record. Over a stroke his drawn
 *  body turns toward the node (`chopWarp.ts`), and the bite's point is
 *  noted each frame for the chips. The tool wears its tier's finish,
 *  kept through its return after the hotbar names another item. A heal or
 *  the flare taking the hand ends a return's tool at once. */
export function WoodsmanTool({ entity }: EntityViewProps) {
    useChopWarp(entity);
    const followRef = useRef<ToolReturn | null>(null);
    //  The tool the page draws in his hand, mounted with its hold.
    //  ponytail: it mounts a frame after the page first draws it in hand,
    //  the tool out of sight for that frame; a hold the view can open
    //  without a mount lifts it.
    const [drawn, setDrawn] = useState<DrawnTool | null>(null);
    const drawnRef = useRef(drawn);
    drawnRef.current = drawn;
    const carry = useTrait(entity, ToolCarryTrait);
    //  A heal or the flare takes the hand from a returning tool at once.
    const isHandInUse = useIsHandInUse(entity);
    const tool = isHandInUse
        ? null
        : readMountedTool(drawn, carry, followRef.current);
    const mountedRef = useRef(tool);
    mountedRef.current = tool;
    const rightItem = useTrait(entity, ItemInHandTrait)?.right ?? null;
    //  The finish the page last saw the tool wear while he carried it,
    //  held through its return.
    const seenRef = useRef<SeenFinish | null>(null);
    const isReturning =
        drawn !== null && isReturnInHand(drawn, carry, followRef.current);
    const finish =
        tool === null
            ? null
            : readShownFinish({
                  rightItem,
                  shownTool: tool,
                  isReturning,
                  seen: seenRef.current,
              });
    if (tool === null) seenRef.current = null;
    else if (finish !== null && !isReturning)
        seenRef.current = { tool, finish };
    //  The gun's view reads it, so the hand holds one thing.
    useLayoutEffect(() => {
        setMountedTool(entity, tool);
        return () => setMountedTool(entity, null);
    }, [entity, tool]);
    const inHandRef = useRef<Group>(null);
    const world = useWorld();
    const clock = useThree((state) => state.clock);
    useAfterPose(entity, () => {
        const record = entity.get(ToolCarryTrait) ?? noCarry;
        const followed = followRef.current;
        const view = readToolInView(
            record,
            readCurrentClip(entity, { slot: ClipSlot.UpperBody }),
            followed,
        );
        followRef.current = view.follow;
        const shown = view.shown;
        const last = drawnRef.current;
        const { play } = view;
        if (
            (last?.tool ?? null) !== shown ||
            (shown !== null && last?.play !== play)
        )
            setDrawn(shown === null ? null : { tool: shown, play });
        const isDrawn = shown !== null && shown === mountedRef.current;
        const inHand = inHandRef.current;
        if (inHand) inHand.visible = isDrawn;
        if (!isDrawn || !inHand) return;
        inHand.updateWorldMatrix(true, false);
        inHand.localToWorld(edge.copy(bitePoints[shown]));
        noteBladeEdge(world, {
            woodsman: entity,
            point: edge,
            atSeconds: clock.elapsedTime,
        });
    });
    //  A return the page first saw under way draws no tool, for at most
    //  the return's length, rather than a tier the page cannot know.
    if (tool === null || finish === null) return null;
    return (
        <HeldItem {...keeperToolItemHolds[tool]}>
            <group ref={inHandRef} visible={false}>
                <ToolModel
                    model={toolModels[tool]}
                    material={readToolMaterial(finish)}
                />
            </group>
        </HeldItem>
    );
}

/** A tool in its holder's axes, as its file builds it: `ModelView` turns
 *  a model half round to face the way the engine's models face, so a half
 *  turn here cancels it. Instanced, so every keeper's tools of one tier
 *  draw in one draw a model. */
function ToolModel({
    model,
    material,
}: {
    model: string;
    material: ModelMaterial | undefined;
}) {
    return (
        <group rotation-y={Math.PI}>
            <ModelView name={model} material={material} instanced />
        </group>
    );
}
