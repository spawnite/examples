// @vitest-environment node
import { expect } from "vitest";
import { WorkshopMachine, WorkshopTrait } from "../../src/kits/diorama-village";
import { JobHeldTrait } from "../../src/farm/jobs";
import { bakery, mill } from "../../src/farm/workshops";
import { farmRoadPosition, findWorkshop, it, travel } from "./farmyard";
import { BakeSource } from "./farmJobYard";
import {
    afternoonTrip,
    hireTobin,
    passTo,
    past,
    readCart,
    readHoursSeconds,
} from "./cartYard";
import {
    bakeLoaves,
    comeHome,
    millLeaving,
    openFirstBake,
    openMillDue,
    openPlayersGrind,
    openUnderWay,
    readKeptBread,
    readKeptCrate,
    settleFarmNow,
} from "./cartAwayYard";

//  The time away alone, read against what each trip and walk home must
//  hold. cartAwayTrips.extended.test.tsx and cartAwayBakes.extended.test.tsx
//  wait each farm out live beside it.

for (const isMeadowOpen of [false, true])
    it(`loads the afternoon's trip off the farm from what Hazel had under way at a leaving at 13:00, ${isMeadowOpen ? "with the meadow open" : "on one plot"}`, async ({
        scene,
    }) => {
        const farm = await openUnderWay(scene, isMeadowOpen);
        const village = await travel(scene, farm, farmRoadPosition);
        hireTobin(village);
        passTo(village, afternoonTrip + past);

        expect(readCart(village).load).toBeGreaterThan(0);
    }, 180_000);

for (const { source, isMeadowOpen, hour } of [
    { source: BakeSource.Bag, isMeadowOpen: false, hour: 13 },
    { source: BakeSource.Mill, isMeadowOpen: false, hour: millLeaving },
    { source: BakeSource.Bag, isMeadowOpen: true, hour: 13 },
])
    it(`loads the afternoon's trip off the farm from a first bake from her ${source} at a leaving at ${hour}:00, her oven idle, ${isMeadowOpen ? "with the meadow open" : "on one plot"}`, async ({
        scene,
    }) => {
        const farm = await openFirstBake(scene, {
            source,
            isMeadowOpen,
            hour,
        });
        const village = await travel(scene, farm, farmRoadPosition);
        hireTobin(village);
        passTo(village, afternoonTrip + past);

        expect(readCart(village).load).toBeGreaterThan(0);
    }, 180_000);

it("loads the afternoon's trip from the flour in her bag past the player's batch in the mill, and leaves that batch whole", async ({
    scene,
}) => {
    const farm = await openPlayersGrind(scene);
    const village = await travel(scene, farm, farmRoadPosition);
    hireTobin(village);
    passTo(village, afternoonTrip + past);
    const away = readCart(village).load;
    const home = await comeHome(scene, village);
    const theMill = findWorkshop(home, mill.name);

    expect(away).toBeGreaterThan(0);
    expect(theMill.get(WorkshopTrait)).toMatchObject({
        state: "ready",
        units: 3,
    });
    expect(theMill.has(JobHeldTrait)).toBe(false);
}, 180_000);

//  The extended file compares with live play every sixth second from 36 to 60.
it("stacks no bread from her bag sooner than an order at the mill in the oven's wait lets her, 36 s after a leaving", async ({
    scene,
}) => {
    const seconds = 36;
    const farm = await openMillDue(scene);
    const village = await travel(scene, farm, farmRoadPosition);
    passTo(village, 13 + seconds / readHoursSeconds(village, 1));
    settleFarmNow(village);
    const away = readKeptCrate(village) + readKeptBread(village);
    await village.farm.unmount();

    expect(away).toBe(0);
}, 180_000);

it("takes what Hazel had under way off her stations at the trip that settles the farm, so the walk home finds it once", async ({
    scene,
}) => {
    const farm = await openUnderWay(scene);
    const village = await travel(scene, farm, farmRoadPosition);
    hireTobin(village);
    passTo(village, afternoonTrip + past);
    const carted = readCart(village).load;
    const home = await comeHome(scene, village);

    //  The oven's batch, then a loaf from the two flour in her bag.
    expect(carted).toBe(bakeLoaves + 1);
    expect(findWorkshop(home, bakery.name).has(WorkshopMachine.is.ready)).toBe(
        false,
    );
}, 180_000);
