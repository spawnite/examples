import {
    readGameSeconds,
    Text,
    useWorld,
    useWorldRead,
    type Position,
    type World,
} from "@spawnite/engine";
import { useRef } from "react";
import {
    dogLines,
    readDogLine,
    showingLines,
    type DogLineName,
} from "./dogLines";
import { readLedStep } from "./guide";
import { isAnyEnemyAwake } from "./areas";
import { Saying } from "../kits/diorama-village";

/** Seconds a line stands, of game time. */
export const dogLineSeconds = 2.8;
/** Metres over the dog's feet its bubble's tail stands. */
const lineHeight = 1;
/** The dog's feet, in the group the dog's view stands at them. */
const dogFoot: Position = [0, 0, 0];
/** Hides the bubble on a touch screen, while an enemy is awake. */
export const fightBubbleClass = "pointer-coarse:hidden";
/** Plain dark letters on the bubble, without the edge text over the world has. */
const ink = "text-[#3a2410] [text-shadow:none]";

//  The dog's view knows the way and where it waits, so it asks for a
//  goal's line again, and the line's view says it.
const askedAgain = new WeakMap<World, number>();

/** Has the dog say the line it stands for now once more. */
export function sayDogLineAgain(world: World) {
    askedAgain.set(world, readGameSeconds(world));
}

/** The line the dog says now: once a step, for its seconds, and again as
 *  the dog asks. The showing's stand as long as their act and come back
 *  with it. */
export function useDogLine() {
    const world = useWorld();
    const said = useRef(new Map<string, number>());
    return useWorldRead(() => {
        const line = readDogLine(world);
        if (line === null || showingLines.includes(line)) return line;
        const now = readGameSeconds(world);
        //  By the step too, since steps share a line, such as each repair.
        const key = `${readLedStep(world)} ${line}`;
        let at = said.current.get(key) ?? now;
        const again = askedAgain.get(world) ?? -Infinity;
        if (again > at) at = again;
        said.current.set(key, at);
        return now - at < dogLineSeconds ? line : null;
    });
}

/** What `DogLine` takes. */
export interface DogLineProps {
    /** The line the dog says now, or null for none. */
    line: DogLineName | null;
}

//  A bubble over a fight on a phone covers the enemy and its tell, so a
//  touch screen hides it while an enemy is awake, as the press plates
//  wait. The desktop keeps its look.
/** The dog's bark in a villager's bubble over it, and what it means,
 *  hidden on a touch screen while an enemy is awake. */
export function DogLine({ line }: DogLineProps) {
    const world = useWorld();
    const isFight = useWorldRead(() => isAnyEnemyAwake(world));
    if (line === null) return null;
    return (
        <Saying
            position={dogFoot}
            height={lineHeight}
            className={isFight ? fightBubbleClass : ""}
            text={
                <>
                    <Text
                        as="span"
                        className={`${ink} mr-1 text-[0.7em] font-normal italic opacity-55`}
                    >
                        woof woof
                    </Text>
                    <Text
                        as="span"
                        className={`${ink} text-[1em] font-bold`}
                    >{`(${dogLines[line]})`}</Text>
                </>
            }
        />
    );
}
