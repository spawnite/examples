import {
    createQuery,
    findController,
    PlayerTrait,
    readEach,
    readTrait,
    Role,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { readEntityCourt } from "../arena/courts";
import { CarTrait, readLocalCar } from "../car/car";

const cars = createQuery(CarTrait);

/** The partner bot's car on the player's own court, as the page sees it. */
export function findPartnerCar(world: World): Entity | null {
    const own = readLocalCar(world);
    if (!own) return null;
    let partner: Entity | null = null;
    readEach(world, cars, (_, car) => {
        if (car === own || readEntityCourt(car) !== readEntityCourt(own))
            return;
        const player = findController(world, car);
        if (player && readTrait(player, PlayerTrait)?.role === Role.Bot)
            partner = car;
    });
    return partner;
}
