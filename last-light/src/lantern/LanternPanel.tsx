import { useFrame } from "@react-three/fiber";
import { GroupTrait } from "../group/group";
import {
    engineActions,
    InCanvas,
    InputPrompt,
    InteractPrompt,
    TransformTrait,
    useAction,
    useEvent,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import {
    measureLength,
    readLocalCharacter,
    readLocalPlayer,
    readPlayerId,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { useEffect } from "react";
import { create } from "zustand";
import { LanternTrait, readLanternLights } from "./lantern";
import { lanterns } from "./lanterns.plugin";
import { LanternWindow } from "./LanternWindow";
import {
    lanternOpenReach,
    LanternOpenedEvent,
    mayOpenLantern,
} from "./lanternOpen";
import { useHammer } from "../home/toolStore";
import { isHelperOf, readStartState, readWindowFacts } from "./windowState";

//  What the lantern in reach offers: its prompt, and the window its key
//  opens, `LanternWindow.tsx`.

/** The prompt at a lantern in reach: a home's names what its night waits
 *  on, as its window's start does. */
function readReachLabel(world: World, lantern: Entity | null): string {
    const facts = lantern && readWindowFacts(world, lantern);
    if (!facts) return "The lantern";
    const start = readStartState(facts);
    switch (start.kind) {
        case "fought":
            return "The lantern: the night is fought";
        case "offered":
            return "The lantern: your turn to start";
        case "ready":
            return facts.bill.isRise
                ? `The lantern: ready for level ${facts.group.level + 1}`
                : "The lantern: ready for a repeat";
        case "locked":
        case "waiting":
            return "The lantern";
    }
}

/** The lantern the window shows, or null while it is shut, the lantern in
 *  reach the prompt names, and another group's in reach, whose prompt this
 *  page turns off. */
export const useLanternPanel = create<{
    lantern: Entity | null;
    inReach: Entity | null;
    foreign: Entity | null;
}>(() => ({ lantern: null, inReach: null, foreign: null }));

/** The nearest lantern within `lanternOpenReach`, filtered by whether
 *  the local player may open it. */
function findLanternInReach(world: World, canOpen = true): Entity | null {
    const player = readLocalPlayer(world);
    const feet = readLocalCharacter(world)?.get(TransformTrait)?.position;
    if (!player || !feet) return null;
    const playerId = readPlayerId(player);
    let nearest: Entity | null = null;
    let nearestDistance = lanternOpenReach;
    for (const light of readLanternLights(world)) {
        const record = light.entity.get(LanternTrait);
        const group = record?.group?.get(GroupTrait);
        const mayOpen =
            !!record &&
            (mayOpenLantern(record, playerId) ||
                (!!group && isHelperOf(world, group)));
        if (!record?.group || mayOpen !== canOpen) continue;
        const distance = measureLength(
            feet.x - light.position.x,
            feet.y - light.position.y,
            feet.z - light.position.z,
        );
        if (distance <= nearestDistance) {
            nearest = light.entity;
            nearestDistance = distance;
        }
    }
    return nearest;
}

/** Watches for a lantern in reach each frame, for the prompt. */
function ReachWatch() {
    const world = useWorld();
    useFrame(() => {
        const found = findLanternInReach(world);
        const foreign = findLanternInReach(world, false);
        const held = useLanternPanel.getState();
        if (held.inReach !== found || held.foreign !== foreign)
            useLanternPanel.setState({ inReach: found, foreign });
    });
    return null;
}

const closePanel = () => useLanternPanel.setState({ lantern: null });

/** The prompts on the lanterns in reach: the player's own, which its key
 *  opens, and another home's, shown greyed. Drawn inside the canvas, where
 *  a world prompt stands over its entity. */
export function LanternPrompts() {
    const inReach = useLanternPanel((state) => state.inReach);
    const foreign = useLanternPanel((state) => state.foreign);
    const reachLabel = useWorldRead((read) => readReachLabel(read, inReach));
    //  The hammer's ghost speaks under the aim while it is out. The prompt
    //  stays mounted, turned off, so the engine draws none in its place.
    const isBuilding = useHammer((state) => state.isHolding && state.isAimed);
    return (
        <>
            {inReach && (
                <InteractPrompt
                    entity={inReach}
                    enabled={!isBuilding}
                    //  An open card hides it, as it hides every world prompt.
                    className="ll-competes"
                >
                    <InputPrompt input={engineActions.interact} />
                    {reachLabel}
                </InteractPrompt>
            )}
            {foreign && <InteractPrompt entity={foreign} enabled={false} />}
        </>
    );
}

/** The lantern's window, and its prompt on the interact key that opens
 *  it. */
export function LanternPanel() {
    const world = useWorld();
    //  The selection is this world's: a new world, as a hot update makes,
    //  starts with none, and nothing reads the old world's entity.
    useEffect(
        () => () =>
            useLanternPanel.setState({
                lantern: null,
                inReach: null,
                foreign: null,
            }),
        [world],
    );
    const lantern = useLanternPanel((state) => state.lantern);
    const inReach = useLanternPanel((state) => state.inReach);
    //  The room answers a member's press on the lantern's prompt.
    useEvent(LanternOpenedEvent, ({ entity }) => {
        if (entity) useLanternPanel.setState({ lantern: entity });
    });
    //  Its touch button shows only with a lantern in reach or open.
    useAction(lanterns.actions.open, {
        enabled: inReach !== null || lantern !== null,
        onPress: () =>
            useLanternPanel.setState((state) => ({
                lantern: state.lantern ? null : state.inReach,
            })),
    });
    return (
        <>
            <InCanvas>
                <ReachWatch />
                <LanternPrompts />
            </InCanvas>
            <LanternWindow lantern={lantern} onClose={closePanel} />
        </>
    );
}
