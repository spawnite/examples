import {
    defineBehaviour,
    Entity,
    RunContext,
    useBehaviour,
    useEntity,
    useTrait,
    type ColliderDeclaration,
    type EntityProps,
    type Position,
} from "@spawnite/engine";
import { behaviours } from "@spawnite/engine/behaviours";
import {
    createQuery,
    defineEvent,
    definePlugin,
    defineSystem,
    defineTrait,
    emitEvent,
    Phase,
    readEach,
    setTrait,
    type AuthoritativeStep,
    type Entity as EntityHandle,
    type World,
} from "@spawnite/engine/core";
import {
    createContext,
    use,
    useEffect,
    useRef,
    useState,
    type ReactNode,
} from "react";
import { DoorTrait } from "./doors";
import type { Door } from "./schedule";

//  A home that stands empty until its resident moves in, once the game's
//  rule says so, as Animal Crossing's plots wait for the next villager
//  and Fantasy Life i's island houses fill as the island grows. The home
//  holds whether anyone lives there; the rule, such as a reputation mark,
//  is the game's.

/** Whether anyone lives in a home. */
export const ResidenceTrait = defineTrait("residence", { occupied: false });

/** A resident moved into the home this event names. */
export const ResidentMovedInEvent = defineEvent("residentMovedIn");

/** What `residences` takes. */
export interface ResidencesOptions {
    /** Whether `home`'s resident moves in now, read each step while it
     *  stands empty, such as once the player's reputation reaches a mark.
     *  @defaultValue no resident moves in */
    canMoveIn?: (world: World, home: EntityHandle) => boolean;
}

const homes = createQuery(ResidenceTrait);
const neverMovesIn = () => false;

/** Moves the resident into each empty home its rule lets in, once. */
function moveIn(
    step: AuthoritativeStep,
    canMoveIn: NonNullable<ResidencesOptions["canMoveIn"]>,
) {
    readEach(step.world, homes, ([home], entity) => {
        if (home.occupied || !canMoveIn(step.world, entity)) return;
        setTrait(step, entity, ResidenceTrait, { occupied: true });
        emitEvent(step, ResidentMovedInEvent, { entity });
    });
}

/** Homes that stand empty until the game's rule moves each one's
 *  resident in, once and for good. */
export const residences = definePlugin(
    ({ canMoveIn = neverMovesIn }: ResidencesOptions = {}) => ({
        name: "residences",
        description:
            "Homes that stand empty until the game's rule, such as a reputation mark, moves their resident in, once.",
        //  The rule is the game's code, so the dump shows only that one
        //  is set.
        options: { hasRule: canMoveIn !== neverMovesIn },
        requires: [behaviours],
        systems: [
            defineSystem({
                name: "moveResidentsIn",
                phase: Phase.Rules,
                description:
                    "Moves the resident into each empty home whose rule now lets them in.",
                run: (step) => moveIn(step, canMoveIn),
            }),
        ],
    }),
);

export const ResidenceBehaviour = defineBehaviour({
    name: "residence",
    trait: ResidenceTrait,
    plugin: residences().name,
    runsOn: RunContext.Server,
    description:
        "A home that stands empty until its resident moves in, once the game's rule lets them.",
});

/** Whether the home whose look this is has its resident, from inside
 *  its `Residence`; undefined until its trait arrives. */
export const useIsOccupied = () =>
    useTrait(useEntity(), ResidenceTrait)?.occupied;

//  Undefined for a resident the map mounted with its home already lived
//  in, as a save brings it back.
const MovingInContext = createContext<Door | undefined>(undefined);

/** The door of the home its resident moves into now, while the page
 *  watches, or undefined where the home stood lived in as it mounted: a
 *  scheduled `Villager` mounts behind it and comes out by it. */
export const useMovingInDoor = () => use(MovingInContext);

/** What `Residence` takes. */
export interface ResidenceProps {
    /** A name its entity carries, such as `"cottage"`. */
    name: string;
    /** Its door's step, on the ground: the entity's place, which a save
     *  goes by. */
    position: Position;
    /** Its walls, about `position`. */
    collider?: ColliderDeclaration;
    /** Its look, about `position`, which reads `useIsOccupied`. */
    children?: ReactNode;
    /** Mounted once someone lives there, beside it rather than in it,
     *  such as the resident's `Npc`. */
    resident?: ReactNode;
    /** The game's own traits the home's entity spawns with, such as a
     *  repair it waits on, as `Entity`'s `traits` takes them. */
    traits?: EntityProps["traits"];
    /** The kit door, from `defineDoors`, its villagers go in and out of,
     *  whose leaf its look's `House` swings. */
    door?: Door;
}

interface ResidencePartProps extends Pick<ResidenceProps, "children"> {
    /** Hands the home's entity up, for its resident. */
    onEntity: (entity: EntityHandle) => void;
}

function ResidencePart({ children, onEntity }: ResidencePartProps) {
    const isAccepted = useBehaviour(ResidenceBehaviour, {});
    const entity = useEntity();
    useEffect(() => onEntity(entity), [entity, onEntity]);
    return isAccepted ? children : null;
}

/** A home: its entity, its walls and its look, and once occupied its
 *  resident. A scene that places one lists `residences({ canMoveIn })`
 *  among its plugins. */
export function Residence({
    name,
    position,
    collider,
    traits = [],
    door,
    children,
    resident,
}: ResidenceProps) {
    const [entity, setEntity] = useState<EntityHandle | null>(null);
    const isOccupied = useTrait(entity ?? undefined, ResidenceTrait)?.occupied;
    //  Read as the cottage's look reads its puff: a home first seen empty
    //  and now lived in is one its resident moved into here.
    const firstRef = useRef<boolean | null>(null);
    if (isOccupied !== undefined && firstRef.current === null)
        firstRef.current = isOccupied;
    const movingInDoor = firstRef.current === false ? door : undefined;
    return (
        <>
            <Entity
                name={name}
                position={position}
                {...(collider && { collider })}
                traits={
                    door ? [...traits, DoorTrait({ door: door.name })] : traits
                }
            >
                <ResidencePart onEntity={setEntity}>{children}</ResidencePart>
            </Entity>
            {isOccupied && (
                <MovingInContext value={movingInDoor}>
                    {resident}
                </MovingInContext>
            )}
        </>
    );
}
