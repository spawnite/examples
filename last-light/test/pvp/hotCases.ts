import { PvpRefusal } from "../../src/pvp/rule";

//  The PvP rule's cases, which the room's and the page's tests both run:
//  `hot.test.ts` and `hotPage.test.tsx`. Each mocks the zone as the
//  meadow's stand-in: the zone every x from 20, past the home line every
//  x from -20.

/** Where a player stands in a case. */
export enum Ground {
    /** In the PvP zone. */
    Zone = "zone",
    /** Past the home line, outside the zone. */
    Dark = "dark",
    /** Inside the home line. */
    Home = "home",
    /** In the zone, in a lantern's light round (40, 25). */
    Light = "light",
}

/** One side of a case. */
export interface CaseSide {
    ground: Ground;
    isMarked: boolean;
}

/** One case: the dealer, the target, and the rule's answer. */
export interface HotCase {
    name: string;
    dealer: CaseSide;
    target: CaseSide;
    refusal: PvpRefusal | null;
}

const zone = { ground: Ground.Zone, isMarked: false };
const markedZone = { ground: Ground.Zone, isMarked: true };
const dark = { ground: Ground.Dark, isMarked: false };
const markedDark = { ground: Ground.Dark, isMarked: true };
const markedHome = { ground: Ground.Home, isMarked: true };

/** The PvP rule's case table, but the group's, which its own case
 *  reads. */
export const hotCases: readonly HotCase[] = [
    { name: "1 both in the zone", dealer: zone, target: zone, refusal: null },
    {
        name: "2 zone on marked dark",
        dealer: zone,
        target: markedDark,
        refusal: null,
    },
    {
        name: "3 marked dark on zone",
        dealer: markedDark,
        target: zone,
        refusal: null,
    },
    {
        name: "4 both marked in the dark",
        dealer: markedDark,
        target: markedDark,
        refusal: null,
    },
    {
        name: "5 zone on unmarked dark",
        dealer: zone,
        target: dark,
        refusal: PvpRefusal.OutsidePvp,
    },
    {
        name: "6 unmarked dark on zone",
        dealer: dark,
        target: zone,
        refusal: PvpRefusal.OutsidePvp,
    },
    {
        name: "7 marked dark on unmarked dark",
        dealer: markedDark,
        target: dark,
        refusal: PvpRefusal.OutsidePvp,
    },
    {
        name: "8 unmarked dark on marked dark",
        dealer: dark,
        target: markedDark,
        refusal: PvpRefusal.OutsidePvp,
    },
    {
        name: "11 marked inside the line on marked dark",
        dealer: markedHome,
        target: markedDark,
        refusal: PvpRefusal.InsideLine,
    },
    {
        name: "12 marked dark on marked inside the line",
        dealer: markedDark,
        target: markedHome,
        refusal: PvpRefusal.InsideLine,
    },
    {
        name: "13 zone on zone in a light",
        dealer: markedZone,
        target: { ground: Ground.Light, isMarked: false },
        refusal: PvpRefusal.InLight,
    },
];

/** Where a side of a case stands on the meadow. The dealer and the target
 *  of one case never share a ground's spot: the target stands 6 m on. */
export function place({ ground }: CaseSide, isTarget = false) {
    const on = isTarget ? 6 : 0;
    switch (ground) {
        case Ground.Zone:
            return { x: 30 + on, z: 0 };
        case Ground.Dark:
            return { x: 0 + on, z: 0 };
        case Ground.Home:
            return { x: -30 + on, z: 0 };
        case Ground.Light:
            return { x: 40, z: 20 };
    }
}
