/** A camera that keeps one distance from the character: the wheel neither
 *  zooms it nor takes the eye into the character's head. Last Light keeps
 *  one third-person distance, as PUBG and The Division do, where the
 *  engine's own stops run 0.7 to 9 m with a first person past the near
 *  one. A wall or the ground still brings the eye in. */
export const createFixedDistanceProps = (distance: number) => ({
    distance,
    minDistance: distance,
    maxDistance: distance,
    firstPerson: false,
});

/** The play camera's lens: its field of view in degrees across a 16:9
 *  screen, the horizontal angle, and the metres the eye stands back. The
 *  eye stands at 2.8 m scaled by the lens, so the keeper draws as large
 *  and in the same place as at the 72 the frame was set at: the shoulder
 *  and the rise sit at his depth and need no scaling.
 *
 *  90 across, 58.7 top to bottom, is Unreal's third-person template. Arc
 *  Raiders' default 70 is degrees top to bottom, 102 across (measured from
 *  its frames), and Fortnite, PUBG, Gears 5 and Lyra keep 80
 *  across. The ground's speed on screen is speed times lens, and the
 *  keeper runs near Arc's, 3.75 and 6.25 m/s against 3.65 and 6.32: at 90
 *  his sprint streams the ground about a fifth slower than Arc's, and a
 *  player 50 m off draws 33 px tall at 1080p, where Arc's lens draws 27. */
export const playLens = { fieldOfView: 90, distance: 2.03 } as const;

/** A play lens: the field of view across 16:9 and the eye's distance. */
export type PlayLens = Readonly<{ fieldOfView: number; distance: number }>;

/** Last Light's third-person camera, low and close over the right
 *  shoulder, from Arc Raiders' frame at a stand (read 2026-11-07): the
 *  head level with the crosshair and 0.4 m left of it, the body in the
 *  left third and the frame cut at the knees, 8 degrees down. The aim
 *  stands 0.25 m over the eye line, at the top of the head, where 0.9 set
 *  the eye over him and filled the frame with ground. The lens, in degrees
 *  across 16:9, and the distance are `playLens`'s. A provisional value
 *  for the play check. */
export const forestEdgeCamera = {
    ...createFixedDistanceProps(playLens.distance),
    pitch: 8,
    fieldOfView: playLens.fieldOfView,
    minFieldOfView: 50,
    maxFieldOfView: 120,
    shoulderOffset: 0.45,
    pivotRise: 0.25,
} as const;

/** Metres back the planting clears for the camera, level: 2.8, the eye's
 *  distance at the 72 degree lens, past the play lens's 2.03, which the
 *  map's young growth was planted to. */
const plantedEyeDistance = 2.8;

/** Metres the camera reaches from the character across the ground as the
 *  planting keeps it, level and shouldered: young growth inside it of a
 *  line a player walks stands between the camera and the character as the
 *  view turns. */
export const forestEdgeCameraReach = Math.hypot(
    plantedEyeDistance,
    forestEdgeCamera.shoulderOffset,
);
