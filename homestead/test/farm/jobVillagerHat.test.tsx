// @vitest-environment node
import { expect, onTestFinished, vi } from "vitest";
import { JobVillager } from "../../src/farm/JobVillager";
import { VillagerJob } from "../../src/farm/jobs";
import { AppearanceTrait } from "../../src/kits/diorama-village";
import { HatStyle } from "../../src/kits/diorama-village/characters";
import { readSeasonByCalendar } from "../seasonHold";
import { it } from "./farmyard";

//  A villager who moved into a repaired house wears the season's hat as
//  every other villager does, and only in its season.

const Hand = () => (
    <JobVillager
        name="Hazel"
        job={VillagerJob.Farm}
        door={[0, 0, 0]}
        seed={3}
        wander={1}
    />
);

for (const [day, hat] of [
    ["25 December", HatStyle.Santa],
    ["1 July", ""],
] as const)
    it(`dresses a job villager on ${day} in ${hat || "no hat"}`, async ({
        scene,
    }) => {
        await readSeasonByCalendar();
        vi.useFakeTimers({ toFake: ["Date"] });
        onTestFinished(() => void vi.useRealTimers());
        vi.setSystemTime(new Date(`${day} 2026 12:00`));
        const { world } = await scene(Hand);
        const looks = world
            .query(AppearanceTrait)
            .map((entity) => entity.get(AppearanceTrait));
        expect(looks).toEqual([{ kind: "villager", seed: 3, hat }]);
    });
