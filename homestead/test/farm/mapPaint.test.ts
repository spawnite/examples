// @vitest-environment node
import { expect, it } from "vitest";
import { readMapPaint } from "../../src/farm/FarmMinimap";
import { FarmMap } from "../../src/farm/maps";

//  A paint naming a block a map's set lacks fails that map's bake, so
//  only the map that lays a chasm paints one.
it("paints the chasm on the mine inside's map alone", () => {
    for (const map of Object.values(FarmMap))
        if (map === FarmMap.MineInside)
            expect(readMapPaint(map)?.colors).toHaveProperty("chasm");
        else expect(readMapPaint(map), map).toBeUndefined();
});
