import {
    addTrait,
    createQuery,
    readEach,
    readGameSeconds,
    removeTrait,
    setTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    FieldAct,
    GatheringTrait,
    isAtGathering,
    setWorking,
    WorkshopMachine,
    WorkshopTrait,
    WorkTrait,
} from "../kits/diorama-village";
import { harbourDayPlaces } from "./days";
import { isForgeWorking } from "./forge";
import { GuideTrait, isCelebrating } from "./guide";
import { FarmMap } from "./maps";
import { FarmWorkPlace } from "./workPlaces";
import { bakery, mill } from "./workshops";

//  The workshops' recipe names are the places' own.
const workshopPlaces: Readonly<Record<string, FarmWorkPlace>> = {
    [mill.name]: FarmWorkPlace.Mill,
    [bakery.name]: FarmWorkPlace.Bakery,
};

const workers = /*#__PURE__*/ createQuery(WorkTrait);

/** Whether the workshop named `place` works a batch now. */
function isWorkshopWorking(world: World, place: string) {
    for (const workshop of world.query(WorkshopTrait))
        if (workshopPlaces[workshop.get(WorkshopTrait)?.recipe ?? ""] === place)
            return WorkshopMachine.read(workshop).value === "working";
    return false;
}

//  Stardew Valley's villagers stand in a crowd before the Community
//  Center's finished rooms, facing the player.
/** The points before the stall's counter the villagers gather at for
 *  the village's finish, in a crescent facing the path. */
const cheerSpots: readonly (readonly [number, number])[] = [
    [7.2, 3.4],
    [8.5, 3.9],
    [9.8, 3.4],
    [6.3, 2.7],
];

//  Scratch, filled and emptied each step.
const calling: Entity[] = [];

/** Calls each villager who works a place to the stall for the road's
 *  opening, both arms up there, and lets them go once its moment ends. */
export function gatherForCheer(step: AuthoritativeStep) {
    //  The village's road alone gathers the farm's crowd at its stall.
    const isOn =
        isCelebrating(step.world) &&
        step.world.get(GuideTrait)?.cheerTo === FarmMap.Village;
    let gathered = 0;
    let isEveryoneThere = true;
    readEach(step.world, workers, (_traits, entity) => {
        const isGathered = entity.has(GatheringTrait);
        if (isGathered) gathered += 1;
        if (isOn !== isGathered) calling.push(entity);
        else if (isGathered && !isAtGathering(entity)) isEveryoneThere = false;
    });
    if (
        isOn &&
        isEveryoneThere &&
        calling.length === 0 &&
        step.world.get(GuideTrait)?.gatheredAtSeconds === null
    )
        setTrait(step, step.world, GuideTrait, {
            gatheredAtSeconds: readGameSeconds(step.world),
        });
    for (const entity of calling) {
        if (!isOn) {
            removeTrait(step, entity, GatheringTrait);
            continue;
        }
        const [x, z] = cheerSpots[gathered % cheerSpots.length] ?? [0, 0];
        gathered += 1;
        addTrait(step, entity, GatheringTrait, {
            x,
            z,
            act: FieldAct.Cheer,
        });
    }
    calling.length = 0;
}

/** Whether the place named `place` works now. */
function isPlaceWorking(world: World, place: string) {
    if (place === harbourDayPlaces.forge.name) return isForgeWorking(world);
    return place !== FarmWorkPlace.Stall && isWorkshopWorking(world, place);
}

/** Puts each villager to work while its place works: the miller while the
 *  mill grinds, the baker while the bakery bakes, and the smith while the
 *  forge keeps its hours. The keeper stands at her counter: her stoop
 *  between trades read as a fault. She keeps her `Work` so the finish
 *  still calls her to the cheer. */
export function setVillagersWorking(step: AuthoritativeStep) {
    readEach(step.world, workers, ([work], entity) => {
        setWorking(step, entity, isPlaceWorking(step.world, work.place));
    });
}
