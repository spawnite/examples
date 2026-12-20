// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { expect, onTestFinished } from "vitest";
import { measureLength, useSettings, WorldProvider } from "@spawnite/engine";
import { stepSeconds } from "@spawnite/engine/core";
import { WeaponName } from "../../src/combat/weapons";
import { FarmMap } from "../../src/farm/maps";
import { healthBarHeight } from "../../src/combat/views/OverheadHealth";
import {
    readCardPlace,
    WeaponCardBody,
    weaponStations,
} from "../../src/farm/WorkbenchWeapons";
import { Glade } from "../../src/scenes/Glade";
import { it } from "./farmyard";

//  The bench's card at the sword: the clip of its first skill playing
//  over the skills' buttons, and the card standing at the sword rather
//  than past the character.

//  The glade mounted in jsdom takes some seconds on a cold worker.
const timeout = 120_000;

it(
    "plays the sword's first skill's clip on its card, from the page's own folder",
    { timeout },
    async ({ scene }) => {
        const glade = await scene(Glade, undefined, { name: FarmMap.Glade });
        stepSeconds(glade, 0.2);
        const view = render(
            <WorldProvider world={glade.world}>
                <WeaponCardBody weapon={WeaponName.Sword} />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);

        const clip = view.container.querySelector("video");
        expect(clip?.getAttribute("aria-label")).toBe("Multi slash");
        //  Relative to the page, so a published version's path finds it.
        expect(clip?.getAttribute("src")).toBe(
            `${import.meta.env.BASE_URL}clips/sword-triple-slash.mp4`,
        );
        expect(clip?.autoplay).toBe(true);
        expect(clip?.muted).toBe(true);
    },
);

it(
    "holds the clip still with its controls while Reduced motion is on",
    { timeout },
    async ({ scene }) => {
        useSettings.setState({ reducedMotion: true });
        onTestFinished(() => {
            useSettings.setState({ reducedMotion: null });
        });
        const glade = await scene(Glade, undefined, { name: FarmMap.Glade });
        stepSeconds(glade, 0.2);
        const view = render(
            <WorldProvider world={glade.world}>
                <WeaponCardBody weapon={WeaponName.Sword} />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);

        const clip = view.container.querySelector("video");
        expect(clip?.autoplay).toBe(false);
        expect(clip?.controls).toBe(true);
    },
);

it("stands the sword's card past its tip, east of its press point, within half a metre of its middle", () => {
    const { card, side, press } = weaponStations[WeaponName.Sword];
    const [x, , z] = card;
    expect(measureLength(x, z)).toBeLessThanOrEqual(0.5);
    //  The dummies stand south-west.
    expect(press[0]).toBeLessThan(x);
    expect(x).toBeGreaterThan(0);
    expect(side).toBe(1);
});

it.for([WeaponName.Sword, WeaponName.Staff])(
    "stands the %s's card over the character's head on an upright screen",
    (weapon) => {
        const { press } = weaponStations[weapon];
        const { point } = readCardPlace(weapon, { isUpright: true });
        expect([point[0], point[2]]).toEqual([press[0], press[2]]);
        expect(point[1]).toBeGreaterThan(healthBarHeight);
    },
);

it.for([WeaponName.Sword, WeaponName.Staff])(
    "stands the %s's card on its station's side on a wide screen",
    (weapon) => {
        const { card } = weaponStations[weapon];
        expect(readCardPlace(weapon, { isUpright: false }).point).toEqual(card);
    },
);
