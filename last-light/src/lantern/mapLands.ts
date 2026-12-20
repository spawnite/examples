import {
    lineRadius,
    mapHalfSize,
    pinePosition,
    plazaRadius,
    readSpacing,
    roadBearings,
    roadClearance,
    roadHalfWidth,
} from "./claims";
import { gameValley } from "./valley";
import { isLanternUser, LanternTrait, type LanternLight } from "./lantern";

//  What the claim map shows, apart from how it draws: every land with whose
//  it is, the line, the plaza and the roads, and the ground a new lantern's
//  centre may not take. A view draws it; a test reads it.

/** Whose a land is, as the player reading the map sees it. */
export enum LandKind {
    /** A lantern the player planted. */
    Own = "own",
    /** A lantern in whose group the player is. */
    Friend = "friend",
    /** Anyone else's. */
    Stranger = "stranger",
}

/** One land on the map. */
export interface MapLand {
    x: number;
    z: number;
    /** The lantern's light now, in metres, inside its land. */
    lightRadius: number;
    /** The land's own radius, the reservation. */
    landRadius: number;
    /** The radius round it no new lantern of the reader's may stand in:
     *  the spacing a friend's or a stranger's land keeps; 0 everywhere
     *  while the reader's group keeps its home, since a group plants one
     *  lantern. */
    keepOutRadius: number;
    kind: LandKind;
    isLit: boolean;
}

/** Every land, as the player of id `playerId` reads them. */
export function readMapLands(
    lights: readonly LanternLight[],
    playerId: string,
): MapLand[] {
    const isUser = (light: LanternLight) => {
        const record = light.entity.get(LanternTrait);
        return record !== undefined && isLanternUser(record, playerId);
    };
    const keepsHome = lights.some(isUser);
    return lights.map((light) => {
        const record = light.entity.get(LanternTrait);
        const kind =
            record?.planter === playerId
                ? LandKind.Own
                : isUser(light)
                  ? LandKind.Friend
                  : LandKind.Stranger;
        return {
            x: light.position.x,
            z: light.position.z,
            lightRadius: light.radius,
            landRadius: light.landRadius,
            keepOutRadius: keepsHome ? 0 : readSpacing(light, playerId),
            kind,
            isLit: light.isLit,
        };
    });
}

/** The valley the map shows: the Pine at its middle, the line round it,
 *  the plaza, each road as a strip with the ground beside it no land may
 *  reach, and the map's edge. */
export const mapValley = {
    center: pinePosition,
    lineRadius,
    /** Metres from the map's middle to each side, past which is no ground. */
    halfSize: mapHalfSize,
    plazaRadius,
    roads: roadBearings.map((bearing) => ({
        bearing,
        halfWidth: roadHalfWidth,
        clearHalfWidth: roadHalfWidth + roadClearance,
    })),
    /** The metres from the Pine the map shows out to: the line and a
     *  margin of the Deep past it. */
    shownRadius: lineRadius + 40,
} as const;

/** Where the map hatches the dark player damage is on, and the name it
 *  writes there. */
export interface MapPvpZone {
    /** The wedge's two bearings from the Pine, in radians from +x toward
     *  +z. */
    bearings: readonly [from: number, to: number];
    name: string;
}

/** The dark the map hatches: the PvP zone, named. */
export function readMapPvpZone(): MapPvpZone {
    return { bearings: gameValley.wedgeBearings, name: "PvP zone" };
}
