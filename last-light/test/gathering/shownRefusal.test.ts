// @vitest-environment node
import { expect, it } from "vitest";
import { GatherRefusal } from "../../src/gathering/gather";
import { chooseShownRefusal } from "../../src/gathering/GatheringNodes";

//  The readout shows the newest refusal of the page's own and the room's,
//  so a later refusal never waits behind an older one.

it("shows the newest shown refusal under two seconds old, the page's or the room's", () => {
    const own = { refusal: GatherRefusal.SmallGrowth, ageSeconds: 1.2 };
    const room = { refusal: GatherRefusal.WrongTool, ageSeconds: 0.3 };
    expect(chooseShownRefusal([own, room])).toBe(GatherRefusal.WrongTool);
    expect(chooseShownRefusal([{ ...own, ageSeconds: 0.1 }, room])).toBe(
        GatherRefusal.SmallGrowth,
    );
    expect(chooseShownRefusal([{ ...own, ageSeconds: 2.5 }, null])).toBeNull();
    expect(
        chooseShownRefusal([
            own,
            { refusal: GatherRefusal.Swinging, ageSeconds: 0 },
        ]),
    ).toBe(GatherRefusal.SmallGrowth);
});
