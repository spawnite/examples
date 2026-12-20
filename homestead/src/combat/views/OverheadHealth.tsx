import { useFrame } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import {
    Anchor,
    Bar,
    DownedTrait,
    HealthTrait,
    isMotionReduced,
    Panel,
    PanelVariant,
    useCharacter,
    useHas,
    useSettings,
    useTrait,
    useWorld,
    useWorldRead,
    type CharacterViewProps,
} from "@spawnite/engine";
import { isAnyEnemyAwake } from "../../farm/areas";

/** Metres over the adventurer's feet its health bar's middle stands: just
 *  over its hair, under the column of the blows it takes. */
export const healthBarHeight = 1.95;

/** Seconds the bar stays after the player's health changes, as from a hit
 *  or a meal, with no enemy awake. */
export const healthShownSeconds = 3;

//  The layout keeps panes apart by their boxes, and an outline draws past
//  its box, so the pane takes the outline and some air as padding: an
//  enemy's bar moved off this one then stands clear of it, not on it.
/** The own bar's pane: its 2 px outline and 2 px of air. */
export const ownPaneClass = "p-1";

/** The player's own bar: a green that no combo level's colour shares. */
const ownColor = "#5fd36b";

/** Whether `value` changed within the last `healthShownSeconds`. */
function useIsChangedLately(value: number) {
    const [isChangedLately, setIsChangedLately] = useState(false);
    const seenRef = useRef(value);
    const secondsLeftRef = useRef(0);
    useEffect(() => {
        if (seenRef.current === value) return;
        seenRef.current = value;
        secondsLeftRef.current = healthShownSeconds;
        setIsChangedLately(true);
    }, [value]);
    useFrame((_, deltaSeconds) => {
        if (secondsLeftRef.current <= 0) return;
        secondsLeftRef.current -= deltaSeconds;
        if (secondsLeftRef.current <= 0) setIsChangedLately(false);
    });
    return isChangedLately;
}

//  Hades and Diablo IV keep the player's health in a HUD corner, and Hades
//  draws a bar over each foe. The maintainer asked for the player's own
//  over the head, alone, as a MOBA hero's: the engine's Bar, so a blow
//  squashes it and flashes the piece lost as the corner bar did, at a
//  fixed pixel size, square in the kit's pixel look with a dark outline
//  that reads over grass, stone and the night. Diablo IV and Hades show
//  theirs only round a fight; the farm's bar follows them.
/** The player's own health over the adventurer's head, following it
 *  through a jump, a swing and a knockback, while an enemy is awake and
 *  for a few seconds after a change. None over any other character, and
 *  none while the player's is down. */
export function OverheadHealth({ entity }: Pick<CharacterViewProps, "entity">) {
    const isOwn = useCharacter() === entity;
    const health = useTrait(entity, HealthTrait);
    //  Down, the character waits to come back with full health, under the
    //  fall's own screen.
    const isDown = useHas(entity, DownedTrait);
    if (!isOwn || !health || isDown) return null;
    return <OwnHealth value={health.current} maximum={health.maximum} />;
}

/** What `OwnHealth` takes: the player's health now and at full. */
interface OwnHealthProps {
    value: number;
    maximum: number;
}

/** The player's bar, faded in round a fight and out after it. */
function OwnHealth({ value, maximum }: OwnHealthProps) {
    const world = useWorld();
    const isAwake = useWorldRead(() => isAnyEnemyAwake(world));
    const isShown = useIsChangedLately(value) || isAwake;
    const isStill = useSettings(isMotionReduced);
    return (
        <group position={[0, healthBarHeight, 0]}>
            {/*  Shown, it keeps the enemies' bars off it. */}
            <Panel
                anchor={Anchor.At}
                variant={PanelVariant.Bare}
                keepLabelsOff={isShown}
                className={ownPaneClass}
            >
                <Bar
                    label="Health"
                    value={value}
                    maximum={maximum}
                    color={ownColor}
                    classNames={{
                        track: `block h-2.5 w-20 rounded-none bg-[#1b120a]/80 outline-2 outline-[#1b120a] ${isShown ? "opacity-100" : "opacity-0"} ${isStill ? "" : "transition-opacity duration-300"}`,
                        fill: "rounded-none",
                    }}
                />
            </Panel>
        </group>
    );
}
