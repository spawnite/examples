// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    buildTravelArch,
    TravelArchSign,
} from "../../src/kits/diorama-village";
import { FarmMap, roads } from "../../src/farm/maps";
import { gateLength, placeGate } from "../../src/farm/RoadGate";
import { archSetBack, listTravelArches } from "../../src/farm/TravelArches";

describe("the travel arches", () => {
    it("stand past the end of every map-edge road a player walks out by, its sign the map it leads to", () => {
        expect(archSetBack).toBeLessThan(0);
        //  The harbour's road west, seen side on, takes a coach instead.
        const edgeRoads = roads.filter(
            ({ door, from, to }) =>
                door === null &&
                to !== FarmMap.Glade &&
                !(from === FarmMap.Harbour && to === FarmMap.Village),
        );
        expect(edgeRoads).toHaveLength(6);
        for (const road of edgeRoads) {
            const arches = listTravelArches(road.from).filter(
                ({ to }) => to === road.to,
            );
            expect(arches, `${road.from} to ${road.to}`).toHaveLength(1);
            expect(Object.values(TravelArchSign)).toContain(
                arches[0].look.sign,
            );
            //  Past the road's end, at the map's end.
            expect(arches[0].placement).toEqual(
                placeGate(road.from, road.to, { setBack: archSetBack }),
            );
        }
    });

    it("gives the glade's one-way road one arch, on the glade's side, and the harbour's road west none", () => {
        expect(listTravelArches(FarmMap.Glade).map(({ to }) => to)).toEqual([
            FarmMap.Farm,
        ]);
        expect(
            listTravelArches(FarmMap.Farm).map(({ to }) => to),
        ).not.toContain(FarmMap.Glade);
        expect(listTravelArches(FarmMap.MineInside)).toEqual([]);
        expect(listTravelArches(FarmMap.Harbour).map(({ to }) => to)).toEqual([
            FarmMap.Mine,
        ]);
    });

    it("signs each map's roads in with one picture, its own", () => {
        const signsByMap = new Map<FarmMap, Set<TravelArchSign>>();
        for (const map of Object.values(FarmMap))
            for (const { to, look } of listTravelArches(map))
                signsByMap.set(
                    to,
                    new Set([...(signsByMap.get(to) ?? []), look.sign]),
                );
        const signs = [...signsByMap.values()].map((each) => [...each]);
        for (const each of signs) expect(each).toHaveLength(1);
        expect(new Set(signs.flat()).size).toBe(signs.length);
    });

    it("blocks only with its posts, which leave the gate's width free", () => {
        const colliders = buildTravelArch();
        expect(colliders).toHaveLength(2);
        const innerFaces = colliders.map(({ shape, offset }) => {
            if (!shape || !("size" in shape) || !offset)
                throw new Error("An arch's post stands with no box.");
            return Math.abs(offset[0]) - shape.size[0] / 2;
        });
        for (const face of innerFaces)
            expect(face).toBeGreaterThanOrEqual(gateLength / 2);
    });
});
