//  Stardew Valley's mine and its Skull Cavern are each a door off the
//  map outside, and Core Keeper's caves are rooms of one world. Here each
//  of the mountainside's three mouths opens onto a room of its own, which
//  one map holds apart in rock,
//  so each mouth is a door with a road of its own.
/** The mine's three mouths, west to east, each the door to its own room
 *  of the inside. */
export enum MineDoor {
    West = "west",
    Main = "main",
    Ledge = "ledge",
}

/** The inside's three rooms, each behind its own door: the flooded drift
 *  behind the west mouth, the copper workings behind the main one, and
 *  the crystal gallery behind the ledge's. */
export enum MineRoom {
    Drift = "drift",
    Workings = "workings",
    Gallery = "gallery",
}

/** The door into each room, and out of it. */
export const roomDoors: Record<MineRoom, MineDoor> = {
    [MineRoom.Drift]: MineDoor.West,
    [MineRoom.Workings]: MineDoor.Main,
    [MineRoom.Gallery]: MineDoor.Ledge,
};
