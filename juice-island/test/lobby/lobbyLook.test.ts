import { clearWeather } from "@spawnite/engine/weather";
import { expect, it } from "vitest";
import { createLobbyLook, lobbyWeather } from "../../src/lobby/lobbyLook";
import { islandHeat, islandRain } from "../../src/weather/weather";

//  The lobby's mist is the frame's own, a band over its top edge sized by
//  the camera's distance, so every weather window greys the frame but
//  leaves the island in front of the mist.

it("keeps the island in front of the lobby's mist in every weather window", () => {
    const distance = 312;
    const look = createLobbyLook({ distance, fovDegrees: 30, aspect: 0.5 });
    const fog = look.fog;
    if (!fog || !("near" in fog)) throw new Error("The lobby's mist is linear");
    for (const preset of [clearWeather, islandRain, islandHeat]) {
        //  A linear fog's distances divide by the weather's fog factor,
        //  the scene's layer laid over the preset's.
        const factor = lobbyWeather.fog ?? preset.factors.fog ?? 1;
        expect(fog.near / factor, preset.name).toBeGreaterThan(distance);
    }
});
