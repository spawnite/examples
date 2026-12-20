// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { expect, onTestFinished, vi } from "vitest";
import { WorldProvider, type PanelProps } from "@spawnite/engine";
import {
    pauseDayClock,
    requireAuthority,
    setTimeOfDay,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { FarmClock } from "../../src/farm/FarmClock";
import { Village } from "../../src/scenes/Village";
import { bedtimeHour, wakeHour } from "../../src/farm/sleep";
import { FarmCalendarTrait, FarmWeather } from "../../src/farm/weather";
import { it, openFarm, type Farmyard } from "./farmyard";

//  The HUD layer lives in the canvas; here it draws in place.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Panel: ({ children }: Pick<PanelProps, "children">) => (
        <div>{children}</div>
    ),
}));

//  The farm mounted in jsdom takes up to ten seconds on a cold worker.
const timeoutSeconds = 30;
const timeout = timeoutSeconds * 1000;

/** The farm's clock mounted once, and a write that puts the farm at an
 *  hour, with today's spell of `weather` from 13 to 17 or a clear day,
 *  and returns what the clock then draws. */
function mountClock({ farm }: Pick<Farmyard, "farm">) {
    const authority = requireAuthority(farm.world);
    const view = render(
        <WorldProvider world={farm.world}>
            <FarmClock />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    const readPictures = () =>
        view
            .getAllByRole("img")
            .map(
                (picture) =>
                    picture.getAttribute("aria-label") ??
                    picture.getAttribute("alt"),
            );
    return {
        view,
        authority,
        at(hour: number, weather: FarmWeather = FarmWeather.Clear) {
            act(() => {
                setTrait(authority, farm.world, FarmCalendarTrait, {
                    spell:
                        weather === FarmWeather.Clear
                            ? null
                            : { weather, fromHour: 13, toHour: 17 },
                });
                setTimeOfDay(authority, hour);
                stepSeconds(farm, 0.05);
            });
            return readPictures();
        },
    };
}

it(
    "draws the farm's hour and the spell it stands in on its one dial, and the bed from bedtime to the wake hour",
    { timeout },
    async ({ scene }) => {
        const clock = mountClock(await openFarm(scene));

        expect(clock.at(12)).toEqual(["Sun, clear"]);
        expect(clock.at(14, FarmWeather.Rain)).toEqual(["Sun, rain"]);
        expect(clock.at(14, FarmWeather.Snow)).toEqual(["Sun, snow"]);
        expect(clock.at(bedtimeHour - 0.1)).toEqual(["Sun, clear"]);
        expect(clock.at(bedtimeHour)).toEqual(["Moon, clear", "Sleep"]);
        expect(clock.at(0)).toEqual(["Moon, clear", "Sleep"]);
        //  The sun is up at 6:00, half an hour before the door wakes the
        //  farm, and that dawn draws the day's spell, which starts by 7:00.
        expect(clock.at(wakeHour - 0.1)).toEqual(["Sun, clear", "Sleep"]);
        expect(clock.at(wakeHour)).toEqual(["Sun, clear"]);
    },
);

it(
    "turns the dial's weather as the spell changes under a held hour",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const clock = mountClock(yard);
        expect(clock.at(14)).toEqual(["Sun, clear"]);
        pauseDayClock(clock.authority);

        act(() => {
            setTrait(clock.authority, yard.farm.world, FarmCalendarTrait, {
                spell: { weather: FarmWeather.Rain, fromHour: 13, toHour: 17 },
            });
            stepSeconds(yard.farm, 0.05);
        });

        expect(
            await clock.view.findByRole("img", { name: "Sun, rain" }),
        ).toBeTruthy();
    },
);

it(
    "draws the bed on the village from bedtime, for the inn's door",
    { timeout },
    async ({ scene }) => {
        const clock = mountClock({ farm: await scene(Village) });

        expect(clock.at(bedtimeHour - 0.1)).toEqual(["Sun, clear"]);
        expect(clock.at(bedtimeHour)).toEqual(["Moon, clear", "Sleep"]);
    },
);
