import { Html } from "@react-three/drei";
import {
    Button,
    ButtonVariant,
    Text,
    usePlayer,
    useWorldRead,
} from "@spawnite/engine";
import type { Entity, World } from "@spawnite/engine/core";
import { findSeated } from "../hud/crew";
import { isSameTarget, Placing, useHud } from "../hud/hudStore";
import { IslandPicture } from "../hud/IslandPicture";
import { plateau, sockets } from "../land/layout";
import {
    isRingShownTo,
    listHiddenSockets,
    plantMarkHeight,
    TapKind,
    type TapTarget,
} from "../controls/tap";
import { cropTrees } from "./orchardTrees";

//  A mark over each empty socket whose ring a grown tree a row in front
//  hides, with the tree it would grow, so the socket is the easiest thing
//  on screen to tap rather than a sliver of dashes, as Hay Day and
//  Township float a bubble over what waits on the player. A press selects
//  the socket, whose bubble buys its tree.

function readHiddenSockets(world: World, self: Entity | undefined) {
    const isRingShown = isRingShownTo(world, findSeated(world, self));
    return listHiddenSockets(world, { isRingShown });
}

export function PlantMarks() {
    const self = usePlayer();
    const hidden = useWorldRead((world) => readHiddenSockets(world, self));
    const selection = useHud((state) => state.selection);
    //  While a palm is placed, a press belongs to the build tool, as the
    //  canvas tap's guard in `TapTargets.tsx` keeps it.
    const isPlacing = useHud((state) => state.placing !== Placing.None);
    if (isPlacing) return null;
    return hidden
        .map((socket): TapTarget => ({ kind: TapKind.Socket, index: socket }))
        .filter((target) => !isSameTarget(selection, target))
        .map((target) => <PlantMark key={target.index} target={target} />);
}

/** The pin's stacking range: above a growing tree's countdown and the
 *  island's other passive marks, so a nearer one never takes the pin's tap,
 *  and below a tap bubble, on drei's default range. */
export const plantMarkLayers: [number, number] = [20, 11];

interface PlantMarkProps {
    target: TapTarget;
}

function PlantMark({ target }: PlantMarkProps) {
    const { spot, fruit } = sockets[target.index];
    const tree = cropTrees[fruit];
    return (
        <Html
            position={[spot[0], plateau + plantMarkHeight, spot[1]]}
            zIndexRange={plantMarkLayers}
        >
            <Text as="div" className="island-bob island-plant-anchor">
                <Button
                    variant={ButtonVariant.Plain}
                    label={`Plant a ${fruit} tree`}
                    onPress={() => {
                        const { answerTap, select } = useHud.getState();
                        answerTap(target);
                        select({ ...target });
                    }}
                    className="island-find island-plant-mark island-pop"
                >
                    <IslandPicture
                        picture={tree}
                        label=""
                        className="size-[1.9em]"
                    />
                    <Text as="span" className="island-plant-plus">
                        +
                    </Text>
                </Button>
            </Text>
        </Html>
    );
}
