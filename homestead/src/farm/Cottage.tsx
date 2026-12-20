import meleePuff from "@spawnite/assets/particles/melee-puff.json";
import { upgrade } from "@spawnite/assets/sounds";
import {
    CoverClearing,
    useEntity,
    useParticles,
    useWorld,
    useWorldRead,
    Views,
    type Position,
} from "@spawnite/engine";
import { TransformTrait } from "@spawnite/engine/core";
import { Suspense, useEffect, useRef } from "react";
import {
    buildHouse,
    GoalPieces,
    House,
    houseFields,
    RequestBoardTrait,
    Residence,
    RoofTexture,
    useIsOccupied,
    useOneShots,
} from "../kits/diorama-village";
import { cottageShape } from "../maps/farmPlaces";
import { farmDoors, jobDays } from "./days";
import { readCount } from "./countLooks";
import { handName, jobRules } from "./farmJob";
import { VillagerJob } from "./jobs";
import { JobVillager } from "./JobVillager";
import { isNeighbourGhostShown } from "./moments";
import { handSeed, NeighbourFigure } from "./NeighbourFigure";
import { reputationName } from "./Pickups";
import { farmPromptClass } from "./prompt";
import { ThingTag } from "./ThingTag";

//  Animal Crossing shows the next villager's plot with a sign naming who
//  comes, and on the day they move in the house stands there with its
//  lights on; Fantasy Life i builds a vacant house first and an islander
//  is assigned to it. Ours stands built and shuttered from the start, so
//  the player sees where someone will live. Its shutters open as the
//  reputation nears the mark, and the day it reaches the mark the door
//  opens in a puff of dust, the window lights, the chimney smokes and the
//  villager stands at the door.

const cottageSeed = 57;
const cottageFields = {
    empty: houseFields.parse({
        ...cottageShape,
        roof: RoofTexture.Thatch,
        flowerBoxes: false,
        boarded: true,
    }),
    //  Shuttered no more as the board's reputation nears the mark, dark
    //  and smokeless until someone moves in.
    opening: houseFields.parse({
        ...cottageShape,
        roof: RoofTexture.Thatch,
        flowerBoxes: false,
    }),
    lived: houseFields.parse({
        ...cottageShape,
        roof: RoofTexture.Thatch,
        lantern: true,
    }),
};
const flatGround = () => 0;
const cottageWalls = buildHouse({
    fields: cottageFields.empty,
    seed: cottageSeed,
    readGroundHeight: flatGround,
}).collider;

/** Metres across the dust the shutters open in. */
const openPuffSize = 2.2;
const puffRadius = meleePuff.object.ps.shape.radius;

/** Whether the look shows the cottage lived in: at once where it stood
 *  occupied as it mounted, as a save brings it back, and with a puff and
 *  a sound where the page saw the resident move in. */
function useLivedLook() {
    const occupied = useIsOccupied();
    const firstRef = useRef<boolean | null>(null);
    if (occupied !== undefined && firstRef.current === null)
        firstRef.current = occupied;
    const isMovedInHere = occupied === true && firstRef.current === false;
    const entity = useEntity();
    const particles = useParticles();
    const [play, sounds] = useOneShots();
    useEffect(() => {
        if (!isMovedInHere) return;
        play(upgrade);
        const at = entity.get(TransformTrait)?.position;
        if (at)
            particles.spawn(meleePuff, {
                at: { x: at.x, y: at.y + 0.6, z: at.z + 1.7 },
                color: "#c9b38a",
                count: 36,
                scale: openPuffSize / puffRadius,
            });
    }, [isMovedInHere, entity, particles, play]);
    return { isLived: occupied === true, sounds };
}

/** The share of the mark from which the cottage's shutters stand open. */
const openingShare = 0.5;

function CottageLook() {
    const { isLived, sounds } = useLivedLook();
    const world = useWorld();
    const isNear = useWorldRead(() => {
        for (const board of world.query(RequestBoardTrait))
            return (
                (board.get(RequestBoardTrait)?.reputation ?? 0) >=
                jobRules.reputationMark * openingShare
            );
        return false;
    });
    return (
        <>
            <House
                fields={
                    isLived
                        ? cottageFields.lived
                        : isNear
                          ? cottageFields.opening
                          : cottageFields.empty
                }
                seed={cottageSeed}
                readGroundHeight={flatGround}
                smoke={isLived}
                lit={isLived}
            />
            {sounds}
        </>
    );
}

/** What `Cottage` takes. */
export interface CottageProps {
    /** The cottage's middle, on the ground. */
    position: Position;
}

/** The cottage: shuttered and dark until the reputation mark, then lived
 *  in, with Hazel at its door, who wanders near it and takes the
 *  standing job. */
export function Cottage({ position }: CottageProps) {
    const [x, y, z] = position;
    const door: Position = [
        x + cottageShape.doorOffset,
        y,
        z + cottageShape.depth / 2 + 0.9,
    ];
    return (
        <>
            <CoverClearing center={[door[0], door[2]]} {...cottageYard} />
            <Residence
                name="cottage"
                position={position}
                collider={cottageWalls}
                door={farmDoors.cottage}
                resident={
                    <JobVillager
                        name={handName}
                        job={VillagerJob.Farm}
                        door={door}
                        seed={handSeed}
                        wander={handWanderRadius}
                        schedule={jobDays[VillagerJob.Farm]}
                    />
                }
            >
                <Views>
                    <CottageLook />
                    <NeighbourGhost
                        door={[
                            cottageShape.doorOffset,
                            0,
                            cottageShape.depth / 2 + 0.9,
                        ]}
                    />
                </Views>
            </Residence>
        </>
    );
}

/** How far Hazel wanders from her door. */
export const handWanderRadius = 1.4;

/** The ground trodden bare round the cottage's door: bare out past where
 *  Hazel wanders, and thinning to the meadow by where a farmer stands
 *  beside her, so the meadow hides neither to the knees at the handshake, as
 *  the mill's carry is trodden bare. */
export const cottageYard = { radius: 2.8, falloff: 0.35 } as const;

/** Metres over the door's step the reputation's tag stands. */
const ghostTagHeight = 2.4;

//  The mill's site shows its ghost and what it still takes; the cottage
//  shows who comes and the reputation that brings her, as Animal
//  Crossing's plot sign names the villager on the way.
/** Hazel at the shuttered door as a solid silhouette, with the reputation
 *  over her filling toward the mark, from the board's reveal until she
 *  moves in. */
function NeighbourGhost({ door }: { door: Position }) {
    const world = useWorld();
    const isShown = useWorldRead(() => isNeighbourGhostShown(world));
    const reputation = useWorldRead(() => {
        for (const board of world.query(RequestBoardTrait))
            return board.get(RequestBoardTrait)?.reputation ?? 0;
        return 0;
    });
    if (!isShown) return null;
    return (
        <group position={door}>
            <Suspense fallback={null}>
                <NeighbourFigure />
            </Suspense>
            <ThingTag
                position={[0, ghostTagHeight, 0]}
                className={farmPromptClass}
            >
                <GoalPieces
                    chain={[
                        [
                            {
                                ...readCount(reputationName),
                                have: reputation,
                                need: jobRules.reputationMark,
                            },
                        ],
                    ]}
                />
            </ThingTag>
        </group>
    );
}
