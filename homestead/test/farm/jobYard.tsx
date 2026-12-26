import { requireAuthority, setTimeOfDay } from "@spawnite/engine/core";
import type { Scene } from "@spawnite/engine/testing";
import { FarmCrop } from "../../src/farm/crops";
import { jobHours } from "../../src/farm/days";
import { PlotTrait } from "../../src/farm/plot";
import { openHiredFarm } from "./cartYard";
import { findHand } from "./farmJobYard";
import { harvestCount, type Farmyard } from "./farmyard";
import { setTrait } from "../writes";

/** Hazel as the farm keeps her after she moves in. */
export function requireHand(yard: Farmyard) {
    const hand = findHand(yard);
    if (!hand) throw new Error("no hand on the farm");
    return hand;
}

/** Hazel hired and at the fields during her afternoon shift. */
export async function openAfternoonJob(scene: Scene) {
    const yard = await openHiredFarm(scene);
    setTimeOfDay(requireAuthority(yard.farm.world), jobHours.afterNoon + 0.5);
    return yard;
}

/** The player's ripe wheat in the home plot, with no claim of the job's. */
export function keepPlayerWheat(yard: Farmyard) {
    setTrait(requireAuthority(yard.farm.world), yard.plot, PlotTrait, {
        state: "ripe",
        crop: FarmCrop.Wheat,
        planted: harvestCount,
        waitStartAtSeconds: null,
    });
}
