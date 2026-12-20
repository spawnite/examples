import { expect, it } from "vitest";
import { islandNameLimit, nameIsland } from "../../src/hud/islandIdentity";

//  An island's name: its owner's by default.

it("names a new island for its owner, inside the platform's limit", () => {
    expect(nameIsland("Ada")).toBe("Ada's Island");
    expect(nameIsland("  Ada ")).toBe("Ada's Island");
    const long = nameIsland("A".repeat(80));
    expect(long).toHaveLength(islandNameLimit);
    expect(long.endsWith("'s Island")).toBe(true);
});
