// @vitest-environment node
import { afterAll, describe, expect, it, vi } from "vitest";
import { wedgeSetback } from "../../src/gathering/bands";
import { lineRadius } from "../../src/lantern/claims";
import { designMapValley } from "../../src/lantern/valley";
import { findGuardianFort } from "../../src/hud/stepSites";
import {
    landmarkSites,
    laterForts,
    placeBesideRoad,
    watchpost,
} from "../../src/landmarks/sites";
import { isInPvpZone } from "../../src/pvp/zone";

//  The valley's rules, hoisted over the imports, before any module reads
//  its map: the config pins the forest edge.
vi.hoisted(() => {
    vi.stubEnv("SCENE_GAME_MAP", "valley");
});
afterAll(() => {
    vi.unstubAllEnvs();
});

//  The fort a rise's card sends a player to: the nearest of its band whose
//  whole yard lies clear of the PvP zone in a PvE world, where the band
//  has one.

const zoneFort = laterForts[0];
const pine = designMapValley.pine;
const [southEdge, northEdge] = designMapValley.wedgeBearings.map(
    (bearing) => (bearing * 180) / Math.PI,
);
/** The rule read on a table whose band 2 holds the watchpost and the
 *  zone's fort alone, the site sheet's later forts left out, so each case
 *  names the fort its rule picks among the two. */
const twoForts = landmarkSites.filter((site) => !/^fort-\d-\d+$/.test(site.id));

describe("the guardian fort a card names", () => {
    it("names band 2's fort clear of the PvP zone, the watchpost, though the zone's fort is nearer", () => {
        expect(zoneFort.id).toBe("fort-zone");
        const fromWest = { x: -100, z: 0 };
        const away = (to: { x: number; z: number }) =>
            Math.hypot(to.x - fromWest.x, to.z - fromWest.z);
        expect(away(zoneFort.middle)).toBeLessThan(away(watchpost.middle));
        expect(findGuardianFort(twoForts, 2, fromWest)).toBe(watchpost);
        expect(findGuardianFort(twoForts, 2, pine)).toBe(watchpost);
        expect(findGuardianFort(twoForts, 2, zoneFort.middle)).toBe(watchpost);
    });

    it("names the nearest of the band's forts clear of the zone, where it has two", () => {
        const northEast = {
            ...watchpost,
            id: "fort-north-east-2",
            middle: placeBesideRoad(-30, 800),
        };
        const sites = [...twoForts, northEast];
        expect(findGuardianFort(sites, 2, { x: 300, z: 370 })).toBe(watchpost);
        expect(findGuardianFort(sites, 2, { x: 500, z: -250 })).toBe(northEast);
    });

    it("passes over a fort whose middle lies outside the zone while its yard crosses the zone's edge", () => {
        //  Half a degree outside the southern edge, about 7 m into the yard.
        const edgeFort = {
            ...zoneFort,
            id: "fort-edge",
            middle: placeBesideRoad(southEdge - 0.5, 790),
        };
        expect(isInPvpZone(edgeFort.middle)).toBe(false);
        expect(findGuardianFort([...twoForts, edgeFort], 2, pine)).toBe(
            watchpost,
        );
    });

    it("passes over a fort whose yard crosses the zone by a few centimetres, at either edge or at the setback", () => {
        //  Each yard reaches 5 cm into the zone.
        const centimetresInside = 0.05;
        const outside = zoneFort.yardRadius - centimetresInside;
        const crossing = [
            placeBesideRoad(northEdge, 790, outside),
            placeBesideRoad(southEdge, 790, -outside),
            placeBesideRoad(
                (southEdge + northEdge) / 2,
                lineRadius + wedgeSetback - outside,
            ),
        ];
        for (const middle of crossing) {
            const fort = { ...zoneFort, id: "fort-crossing", middle };
            expect(isInPvpZone(middle)).toBe(false);
            expect(findGuardianFort([...twoForts, fort], 2, middle)).toBe(
                watchpost,
            );
        }
    });

    it("names the nearest of the zone's forts where its band has none clear of the zone", () => {
        const southWest = {
            ...zoneFort,
            id: "fort-zone-2",
            middle: placeBesideRoad(220, 810),
        };
        const sites = [
            ...twoForts.filter((site) => site !== watchpost),
            southWest,
        ];
        expect(findGuardianFort(sites, 2, pine)).toBe(zoneFort);
        expect(findGuardianFort(sites, 2, { x: -450, z: -400 })).toBe(
            southWest,
        );
    });
});
