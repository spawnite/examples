// @vitest-environment node
import { expect, it } from "vitest";
import {
    bookBuildings,
    readWorkshopBuildingId,
} from "../../src/farm/buildings";
import { HillHouse } from "../../src/farm/hill";
import { VillageHouse } from "../../src/farm/houses";
import { patchPrices } from "../../src/farm/plot";
import { farmWorkshops } from "../../src/farm/workshops";

it("holds a building for each the game declares, each once", () => {
    const ids = bookBuildings.map(({ id }) => id);
    expect([...ids].sort()).toEqual(
        [
            ...farmWorkshops.map(({ name }) => readWorkshopBuildingId(name)),
            ...Object.values(VillageHouse).map((house) => `house:${house}`),
            ...Object.values(HillHouse).map((house) => `house:${house}`),
            ...Object.keys(patchPrices).map((name) => `plot:${name}`),
            "cottage",
            "home",
            "site:quay",
            "site:hill",
            "site:craft-street",
            "barn",
            "orchard",
            "inn",
        ].sort(),
    );
});

it("costs each workshop as its recipe does", () => {
    for (const workshop of farmWorkshops)
        expect(
            bookBuildings.find(
                ({ id }) => id === readWorkshopBuildingId(workshop.name),
            )?.whole,
        ).toEqual(workshop.cost);
});
