// @vitest-environment node
import { describe, expect, it } from "vitest";
import { requireAuthority, spawn } from "@spawnite/engine/core";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { SiegeTrait } from "../../src/night/siege";
import { readSiegeRadius } from "../../src/night/WardRim";
import { readLightRadius } from "../../src/lantern/lantern";
import { PineEventTrait } from "../../src/pine/eventTrait";
import { pineWard } from "../../src/pine/rules";
import { openNight } from "./scene";

describe("the ward's rim", () => {
    it("stands at the Pine's ward for the Pine's event, and at the light for a home's night", async () => {
        const night = await openNight({
            second: cycleSeconds - nightSeconds + 1,
        });
        const writer = requireAuthority(night.world);
        const pine = spawn(writer, {
            traits: [SiegeTrait({}), PineEventTrait({})],
        });
        const home = spawn(writer, { traits: [SiegeTrait({})] });
        expect(readSiegeRadius(pine)).toBe(pineWard.radius.start);
        expect(readSiegeRadius(home)).toBe(readLightRadius(1));
    });
});
