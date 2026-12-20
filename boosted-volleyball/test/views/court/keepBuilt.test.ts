import { expect, test, vi } from "vitest";
import { readArenaNumbers } from "../../../src/arena/dimensions";
import { tuningDefaults } from "../../../src/tuning/defaults";
import { keepBuilt } from "../../../src/views/court/keepBuilt";

test("a view's world is built again only for other numbers, files or level", () => {
    const keep = keepBuilt<object>();
    const build = vi.fn(() => ({}));
    const numbers = readArenaNumbers(tuningDefaults);
    const file = {};
    const first = keep(numbers, false, [file], build);

    //  As a view rendered again from the start reads them.
    expect(keep({ ...numbers }, false, [file], build)).toBe(first);
    expect(build).toHaveBeenCalledTimes(1);

    keep({ ...numbers, width: numbers.width + 1 }, false, [file], build);
    keep(numbers, false, [file], build);
    keep(numbers, true, [file], build);
    keep(numbers, true, [{}], build);
    expect(build).toHaveBeenCalledTimes(5);
});
