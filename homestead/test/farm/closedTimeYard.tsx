import { expect } from "vitest";
import { requireAuthority, setTrait } from "@spawnite/engine/core";
import type { Scene } from "@spawnite/engine/testing";
import { farmDaySeconds } from "../../src/farm/closedTime";
import { HillHouse } from "../../src/farm/hill";
import { QuayTrait, readDayOrder, readOpeningShip } from "../../src/farm/quay";
import {
    openHillJob,
    openStockedHarbour,
    readShip,
    requireQuay,
    setClock,
    stockStore,
    type HarbourPaceOptions,
} from "./harbourYard";

//  The harbour's spans the game stands closed through, shared by the
//  standard file, which reads what each span's load pays, and the extended
//  sweep, which also waits each span out live to compare.

/** The stall at work with a good the day's ship does not ask. */
export const stallSpan: HarbourPaceOptions = {
    open: (scene) => openStockedHarbour(scene, HillHouse.Stallkeeper),
    seconds: 240,
};

/** The quay at work with what the day's ship asks. */
export const quaySpan: HarbourPaceOptions = {
    open: (scene) => openStockedHarbour(scene, HillHouse.QuayHand),
    seconds: 240,
};

/** The next day's ship reserves its whole order at
 *  dawn, so a stall left idle overnight beside exactly that stock sells
 *  none of it. */
export const dawnReserveSpan: HarbourPaceOptions = {
    open: async (scene: Scene) => {
        const yard = await openHillJob(scene, HillHouse.Stallkeeper, {
            day: 3,
            hour: 22,
        });
        stockStore(yard, readDayOrder(4, false).items);
        return yard;
    },
    seconds: 600,
};

/** The day's ship docked during the span, after the
 *  last one sailed, and the quay hand loads it from its dock. 13 hours,
 *  from 20:00 to 09:00, two hours after the dock: a span from 09:00 would
 *  hold day 3's ship too, which loads none. */
export const dockedSpan: HarbourPaceOptions = {
    open: async (scene: Scene) => {
        const yard = await openHillJob(scene, HillHouse.QuayHand, {
            day: 3,
            hour: 20,
        });
        stockStore(yard, readDayOrder(4, false).items);
        return yard;
    },
    seconds: (13 * farmDaySeconds) / 24,
};

/** The opening ship docked at noon stands at the quay till midnight, and
 *  the next day's docks at 7:00 once it has sailed clear: the closed time
 *  loads that ship from its dock, as waiting does. */
export const earlierShipSpan: HarbourPaceOptions = {
    open: async (scene: Scene) => {
        const yard = await openHillJob(scene, HillHouse.QuayHand, {
            day: 3,
            hour: 12,
        });
        setTrait(
            requireAuthority(yard.farm.world),
            requireQuay(yard),
            QuayTrait,
            readOpeningShip(yard.farm.world),
        );
        setClock(yard, 3, 20);
        expect(readShip(yard)?.sailsAtHours).toBeGreaterThan(3 * 24 + 24);
        stockStore(yard, readDayOrder(4, false).items);
        return yard;
    },
    seconds: (13 * farmDaySeconds) / 24,
};

/** The day's ship had sailed full before the span, so
 *  its order no longer holds the store's stock back. */
export const sailedShipSpan: HarbourPaceOptions = {
    open: async (scene: Scene) => {
        const yard = await openHillJob(scene, HillHouse.Stallkeeper, {
            day: 3,
            hour: 9,
        });
        const quay = requireQuay(yard);
        const ship = readShip(yard) ?? expect.unreachable("no ship");
        setTrait(requireAuthority(yard.farm.world), quay, QuayTrait, {
            ship: { ...ship, sailedAtHours: 3 * 24 + 9 },
        });
        stockStore(yard, readDayOrder(3, false).items);
        return yard;
    },
    seconds: 240,
};
