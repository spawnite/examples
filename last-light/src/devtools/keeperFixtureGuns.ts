import type { HeldItemSockets, Position } from "@spawnite/engine";

//  The keeper fixture's guns and its cover, apart from its scene so the
//  composed check's recipe in `scripts/composed-check`, which node runs
//  with no bundler, reads the numbers it measures by.

/** Each fixture gun's hand sockets in the gun's axes, x to its right, y
 *  up and its length along -z from the grip, its hold's `aimPivot`, where
 *  the keeper's spine bends as he raises it, in metres from his capsule's
 *  middle, and its `muzzle`, where the step's shot leaves, in metres from
 *  that pivot in the aim's axes. */
//  The grasps are the engine's for a gun modelled along -z, which its
//  rifle and pistol poses lay on a level aim within the align: the trigger
//  at the grip, the rifle's fore-end where the game's own rifle hold puts
//  the left hand (`gunHolds.json`), the revolver's wrap left of its grip.
//  The rifle's pivot is the point the engine's pivot check names for it,
//  read on a538bfad9f. The revolver's is fit to the composed check's
//  drawn tips at 60 degrees up and down, its muzzle exact at a level aim.
//  Each muzzle puts the step's shot origin on the drawn tip at a
//  level aim, read off the keeper on the idle the fixture plays, his own,
//  with his chest turned back to its keyed heading in the composed
//  check's calibration.
//  (`scripts/composed-check`). The keeper's own sockets are W7's.
export const keeperFixtureGuns: Record<
    "revolver" | "rifle",
    {
        sockets: HeldItemSockets;
        shotMuzzle: Position | undefined;
        shotPivot: Position;
    }
> = {
    revolver: {
        sockets: {
            main: { position: [0, 0, 0], grasp: "trigger" },
            support: { position: [-0.04, -0.03, 0.01], grasp: "pistol-wrap" },
        },
        shotMuzzle: [0.199, 0.302, -0.672],
        shotPivot: [0.018, 0.531, 0.013],
    },
    rifle: {
        sockets: {
            main: { position: [0, 0, 0], grasp: "trigger" },
            support: { position: [0, -0.03, -0.2], grasp: "fore-end" },
        },
        shotMuzzle: [0.148, 0.298, -1.044],
        shotPivot: [0.012, 0.525, 0.022],
    },
};

/** The names of the nodes the drawn gun hangs at its muzzle and behind it
 *  on the bore's line. */
export const keeperFixtureMarker = {
    muzzle: "keeper-fixture-muzzle",
    bore: "keeper-fixture-bore",
} as const;

/** The cover shot's place, behind the stand where no other move goes:
 *  where the keeper stands facing +z, a wall 1.2 m over the ground 2.5 m
 *  before him, so the rifle's muzzle stands clear of it, and a board past
 *  it. Each box's centre and size in metres, the
 *  ground there standing about 0.5 m up. */
export const keeperFixtureCover = {
    stand: { x: 0, z: 65.3 },
    wall: {
        centre: [0, 0.7, 68] as [number, number, number],
        size: [3, 2, 0.3] as [number, number, number],
    },
    board: {
        centre: [0, 1.5, 72] as [number, number, number],
        size: [6, 4, 0.3] as [number, number, number],
    },
};
