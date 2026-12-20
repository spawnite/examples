import { useFrame } from "@react-three/fiber";
import {
    calculateDaylight,
    findTimeOfDay,
    useLookGrading,
    useWorld,
} from "@spawnite/engine";
import { Color } from "three";
import { useLobby } from "../lobby/lobbyStore";
import { islandGrading } from "./look";

const day = new Color(islandGrading.tint);
const sunset = new Color("#ffc290");
//  A pale night tint, so the palms and the plots far from a lantern keep
//  their green: the engine's moon is whole for only about 50 s of the
//  island's night, and the night fill alone lights them the rest of it.
//  ponytail: retune once the engine's moon spans a short night.
const night = new Color("#eef2ff");
/** How much the night raises the day's saturation: double at full night,
 *  so the foliage reads green, and no more, so the sea's blue does not
 *  run to a bright electric blue. */
const nightSaturationGain = 1;
/** The lobby's night: a deeper tint that greys the frame, since its sea
 *  fills the frame and the island's night grade would push it to a
 *  bright electric blue. */
const lobbyNight = new Color("#d6deff");
const lobbyNightSaturationGain = -0.6;

/** Warms the frame as the sun sets and cools it at night, as the clip's
 *  sunset and a Hay Day night read: the low sun's own light is too weak to
 *  colour the island alone. The engine's weather greys it in the rain and
 *  warms it on a hot afternoon, over this. */
export function IslandGrade() {
    const world = useWorld();
    const grading = useLookGrading();
    const isLobbyOpen = useLobby((state) => state.isOpen);
    useFrame(() => {
        const hour = findTimeOfDay(world);
        if (hour === undefined) return;
        const { sunShare, nightShare } = calculateDaylight(hour);
        //  Whole with the sun on the horizon, gone at its peak and by the
        //  end of twilight; squared, so the golden afternoon keeps its blues.
        const sunsetShare = (1 - sunShare) ** 2 * (1 - nightShare);
        grading.tint
            .lerpColors(day, sunset, sunsetShare)
            .lerp(isLobbyOpen ? lobbyNight : night, nightShare);
        const saturationGain = isLobbyOpen
            ? lobbyNightSaturationGain
            : nightSaturationGain;
        grading.saturation =
            islandGrading.saturation * (1 + saturationGain * nightShare);
    });
    return null;
}
