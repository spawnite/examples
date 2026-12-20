import type { PlaytestAction } from "@spawnite/devtools";
import type { CarBodyKey } from "../car/carLook";
import { setBoostDev, setCarBodyDev } from "../views/car/carBodyDev";
import type { DevtoolsSeam } from "./seam";

//  The car's tools for a play check: put a sold skin on every car, so a
//  still or a clip shows it before a player can buy it, and draw every
//  car's boost lit, so a profile reads four boosting cars' cost.

/** Each action's name after "Car skin ", and the body key it puts on
 *  every car: the stock car's gives each driver's own back. */
const skins: readonly (readonly [string, CarBodyKey | null])[] = [
    ["stock", null],
    ["night-tide", "nightTide"],
    ["apex-gt", "predator"],
];

const skinActions: PlaytestAction[] = skins.map(
    ([name, key]): PlaytestAction => ({
        name: `Car skin ${name}`,
        group: "Car skin",
        run: () => {
            setCarBodyDev(key);
            return Promise.resolve(
                key
                    ? `Every car wears ${name}.`
                    : "Every car wears its driver's own body.",
            );
        },
    }),
);

const boostActions: PlaytestAction[] = [
    {
        name: "Boost every car",
        group: "Car skin",
        run: () => {
            setBoostDev(true);
            return Promise.resolve("Every car's boost is drawn lit.");
        },
    },
    {
        name: "Boost as driven",
        group: "Car skin",
        run: () => {
            setBoostDev(false);
            return Promise.resolve("Each car's boost is drawn as driven.");
        },
    },
];

/** The devtools the car's area adds. That area owns this file. */
export const carDevtools: DevtoolsSeam = {
    panels: [],
    playtestActions: [...skinActions, ...boostActions],
};
