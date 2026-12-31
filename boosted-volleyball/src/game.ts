import { controls, defineGame } from "@spawnite/engine/core";
import { machines } from "@spawnite/engine/machines";
import { matches } from "@spawnite/engine/matches";
import { cameras } from "@spawnite/engine/cameras";
import { registerMaps } from "@spawnite/engine";
import { arenas } from "./arena/arena";
import { courts } from "./arena/courtKeeper";
import { balls } from "./ball/balls";
import { botDrivers } from "./bots/botDrivers";
import { cars } from "./car/cars";
import { carLook } from "./car/carLook";
import { driving } from "./car/inputs";
import { lobbyParties } from "./lobby/party";
import { lobbies } from "./lobby/lobby";
import { rankedAbandons } from "./lobby/rankedAbandon";
import { practiceProgress } from "./practice/progress";
import { drills } from "./practice/drills";
import { flightCourses } from "./practice/flightCourses";
import { room } from "./room";
import { rallies } from "./rules/rallies";
import { tuning } from "./tuning/tuning";
import { playerSettings } from "./settings/playerSettings";

//  Every map file under src/maps, each by its file name, for the page, the
//  room and spawnite simulate alike, which all load this module.
registerMaps(import.meta.glob("./maps/*.json"));

/** The game, whose plugins the page and the room run. Each plugin lives in
 *  its own area's folder, so work on one area never edits this list. */
export const game = defineGame({
    room,
    stylizedWater: true,
    name: "boosted-volleyball",
    start: "court",
    plugins: [
        //  First, so every plugin after it reads the tuning record.
        tuning(),
        arenas(),
        cameras(),
        //  Left Shift is the powerslide and air roll, so the camera's lock
        //  leaves it. The chat opens on T, as Rocket League's match chat,
        //  and Enter only sends, so it stays Select on every menu.
        controls({
            keys: {
                cameraLock: [],
                textChat: ["KeyT"],
                interact: [],
                zoomIn: [],
                zoomOut: [],
            },
            gamepad: { interact: [] },
            keySections: [
                {
                    heading: "Driving",
                    rows: [
                        { handles: [driving.inputs.throttle] },
                        {
                            displayName: "Steer",
                            handles: [
                                driving.inputs.steer,
                                driving.inputs.stickSteer,
                            ],
                        },
                        {
                            displayName: "Pitch in the air",
                            handles: [
                                driving.inputs.pitch,
                                driving.inputs.stickPitch,
                            ],
                        },
                        //  Each press shares its held input's row and
                        //  name, so the Controls list shows Boost and
                        //  Jump once.
                        {
                            displayName: "Boost",
                            handles: [
                                driving.inputs.boost,
                                driving.inputs.boostPress,
                            ],
                        },
                        {
                            displayName: "Jump",
                            handles: [
                                driving.inputs.jump,
                                driving.inputs.jumpPress,
                            ],
                        },
                        { handles: [driving.inputs.lift] },
                        { handles: [driving.inputs.slide] },
                        {
                            displayName: "Air roll alone",
                            handles: [driving.inputs.airRoll],
                        },
                        { handles: [driving.actions.look] },
                        { handles: [driving.actions.ballCam] },
                    ],
                },
            ],
        }),
        driving(),
        cars(),
        carLook(),
        balls(),
        machines(),
        matches(),
        rallies(),
        drills(),
        lobbyParties(),
        lobbies(),
        rankedAbandons(),
        botDrivers(),
        playerSettings(),
        practiceProgress(),
        flightCourses(),
        //  Last, so it keeps the courts apart after every court has stepped.
        courts(),
    ],
});
