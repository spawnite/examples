// @vitest-environment node
import { Color, BufferGeometry, Float32BufferAttribute, Vector3 } from "three";
import {
    beachRadiance,
    glassReflection,
} from "../../../src/views/car/carReflection";
import { pickBayView } from "../../../src/views/venue/GoldenBay";
import { moon } from "../../../src/views/venue/venueLayout";
import {
    pickBeachScreen,
    pickVenueScreen,
    VenueScreen,
} from "../../../src/views/venue/venueScreens";
import { LobbyView } from "../../../src/lobby/lobbyRecord";
import { expect, it } from "vitest";
import hour from "../../../src/views/light/beachLighting.json";
import { pickCourtLook } from "../../../src/views/light/courtLook";
import {
    pickSceneWhere,
    SceneWhere,
} from "../../../src/views/venue/sceneDetail";
import {
    afternoon,
    beachView,
    lobbyView,
    showShoreLight,
} from "../../../src/views/light/seasideLight";
import { stageLights } from "../../../src/views/lobby/HomeStage";
import { bakeBeachLight } from "../../../src/views/light/beachBake";
import { lobbyLight } from "../../../src/views/light/lobbyLight";
import { homeStage } from "../../../src/views/lobby/lobbyStage";

it("lights the set from a low sun with a cooler, weaker sky", () => {
    const { sun, sky, sand } = lobbyLight;
    const elevation = Math.asin(sun.direction[1]) * (180 / Math.PI);
    expect(elevation).toBeGreaterThanOrEqual(10);
    expect(elevation).toBeLessThanOrEqual(15);
    expect(sky.gain / sun.gain).toBeGreaterThanOrEqual(0.3);
    expect(sky.gain / sun.gain).toBeLessThanOrEqual(0.4);
    expect(sky.linear[2]).toBeGreaterThan(sky.linear[0]);
    expect(sand.linear[0]).toBeGreaterThan(sand.linear[2]);
});

it("puts the car's warm rim on the same ray as the sand's sun", () => {
    const own = homeStage.lineups[0][0];
    const { rim } = stageLights;
    const x = rim.at.x - own.x;
    const y = rim.at.y;
    const z = rim.at.z - own.z;
    const distance = Math.hypot(x, y, z);
    expect(rim.color).toBe(lobbyLight.sun.color);
    for (const axis of [0, 1, 2] as const)
        expect(([x, y, z] as const)[axis] / distance).toBeCloseTo(
            lobbyLight.sun.direction[axis],
            5,
        );
    expect(distance).toBeLessThan(rim.distance);
});

it("gives setup and play the brighter court exposure and keeps the course at Home’s exposure", () => {
    const lobby = pickCourtLook(VenueScreen.Home);
    const match = pickCourtLook(VenueScreen.Match);
    const course = pickCourtLook(VenueScreen.Course);
    expect(pickCourtLook(VenueScreen.Practice)).toBe(match);
    expect(lobby.daylight.nightFillColor).toBe(lobbyLight.sky.color);
    const courtSky = new Color(match.daylight.nightFillColor);
    expect(courtSky.r).toBeGreaterThan(courtSky.b);
    expect(match.daylight.moonColor).toBe(lobbyLight.sun.color);
    expect(courtSky.b).toBeLessThan(lobbyLight.sky.linear[2]);
    expect(match.daylight.nightExposure).toBe(hour.exposure.court);
    expect(match.daylight.fillGroundColor).toBe(lobbyLight.sand.color);
    expect(lobby.bloom.threshold).toBeGreaterThan(2.2);
    expect(match.bloom.threshold).toBe(1.25);
    expect(course.bloom.threshold).toBe(match.bloom.threshold);
    expect(match.bloom.intensity).toBeLessThan(course.bloom.intensity);
    expect(course.daylight).toEqual(lobby.daylight);
    expect(course.vignette).toEqual(lobby.vignette);
    expect(lobby.daylight.nightExposure).toBeLessThan(
        match.daylight.nightExposure,
    );
});

it("turns the evening sky toward the setup camera only before kickoff", () => {
    expect(pickBayView(SceneWhere.Lobby, VenueScreen.Home)?.yaw).toBe(0);
    const setup = pickBayView(SceneWhere.Lobby, VenueScreen.Match);
    if (!setup) throw new Error("Setup needs the evening sky");
    const normal = new Vector3(-1, 0, 0).applyAxisAngle(
        new Vector3(0, 1, 0),
        setup.yaw,
    );
    expect(normal.z).toBeCloseTo(1);
    // 58.7 degrees vertically and 2.4:1 at the back of the seating range.
    expect(300 * setup.width).toBeGreaterThan(
        (318 + 60) * 2.4 * Math.tan((58.7 * Math.PI) / 360),
    );
    expect(pickBayView(SceneWhere.Match, VenueScreen.Match)).toBeUndefined();
    expect(pickBayView(SceneWhere.Course, VenueScreen.Course)).toBeUndefined();
});

const court = {
    view: undefined,
    isPrivateCourt: false,
    isCourseRunning: false,
    isMatchLive: false,
};

it.each([
    { page: "the home", view: LobbyView.Menu, lobby: 1 },
    { page: "a custom match's setup", view: LobbyView.PrivateSetup, lobby: 1 },
    { page: "practice", view: LobbyView.Practice, lobby: 0 },
    {
        page: "the flight course",
        view: LobbyView.Practice,
        isCourseRunning: true,
        lobby: 0,
    },
    { page: "a player's own court", isPrivateCourt: true, lobby: 0 },
    {
        page: "a match on the lobby's court",
        view: LobbyView.Menu,
        isMatchLive: true,
        lobby: 0,
    },
    { page: "a match's own room", lobby: 0 },
])(
    "keeps the same hour and selects the floor for $page",
    ({ page: _, lobby, ...facts }) => {
        const here = { ...court, ...facts };
        showShoreLight(pickVenueScreen(here), pickSceneWhere(here));
        expect(afternoon.value).toBe(1);
        expect(lobbyView.value).toBe(lobby);
    },
);

it("lights the home of a player who left a match that still plays", () => {
    const screen = pickBeachScreen(VenueScreen.Match, true);
    showShoreLight(screen, SceneWhere.Lobby);
    expect(afternoon.value).toBe(1);
    showShoreLight(VenueScreen.Match, SceneWhere.Match);
    expect(afternoon.value).toBe(1);
});

it("leaves the moon out of every evening sky", () => {
    expect(moon.shownOn).toEqual([]);
});

it("keeps the lookout reflection broad and below the sun", () => {
    const atCabin = beachRadiance(new Vector3(32, 7.8, 4.7).normalize());
    const beside = beachRadiance(new Vector3(32, 7.8, 6.7).normalize());
    const sun = beachRadiance(new Vector3(...lobbyLight.sun.direction));
    expect(atCabin.r).toBeLessThan(beside.r * 1.5);
    expect(atCabin.r).toBeLessThan(sun.r);
    expect(atCabin.r).toBeGreaterThan(atCabin.b);
});

it("bakes the warm key, cool shade, low bounce and local lamp into separate light", () => {
    const mesh = new BufferGeometry();
    mesh.setAttribute(
        "position",
        new Float32BufferAttribute([0, 4, 0, 0, 4, 0, 0, 0.4, 0, 0, 4, 12], 3),
    );
    mesh.setAttribute(
        "normal",
        new Float32BufferAttribute([1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0], 3),
    );
    bakeBeachLight(mesh, [{ x: -1, y: 4, z: 12 }]);
    const light = mesh.getAttribute("beachLight");
    expect(light.getX(0)).toBeGreaterThan(light.getZ(0));
    // Opposite upright faces get the same fill. Only the sunward
    // one should gain the extra direct light of the model bake.
    const { sun } = lobbyLight;
    const direct = sun.direction[0] * sun.linear[0];
    const key = (light.getX(0) - light.getX(1)) / direct;
    expect(key).toBeGreaterThanOrEqual(1.25);
    expect(key).toBeLessThanOrEqual(1.35);
    expect(light.getZ(1)).toBeGreaterThan(light.getX(1));
    expect(light.getX(2)).toBeGreaterThan(light.getX(1));
    expect(light.getX(3)).toBeGreaterThan(light.getX(1));
    expect(mesh.getAttribute("color")).toBeUndefined();
});

it("mirrors the sun over blue sky and warm sand on the parked buggy", () => {
    const sun = beachRadiance(new Vector3(...lobbyLight.sun.direction));
    const blue = beachRadiance(new Vector3(0, 1, 0));
    const sand = beachRadiance(new Vector3(0, -0.5, 0.866));
    expect(sun.r).toBeGreaterThan(blue.b * 5);
    expect(sun.r).toBeGreaterThan(sun.b);
    expect(blue.b).toBeGreaterThan(blue.r);
    // Keep sky visible above the warm cloud, even on the darker side
    // of the windshield. The frame still needs a distinct silhouette.
    expect(blue.b * glassReflection).toBeGreaterThan(0.5);
    expect(blue.b * glassReflection).toBeLessThan(1);
    expect(sand.r).toBeGreaterThan(sand.b);
});

it("separates the sunset on the hood bevel from the blue above the windshield", () => {
    // Reflected rays from the shaped coat at the parked camera. The
    // bevel turns up into the warm cloud above the lookout.
    const bevel = beachRadiance(new Vector3(0.945, 0.326, 0.032).normalize());
    const top = beachRadiance(new Vector3(0.902, 0.431, -0.004).normalize());
    const pane = beachRadiance(new Vector3(0.653, 0.727, -0.213).normalize());
    expect(bevel.g).toBeGreaterThan(top.g);
    expect(bevel.r).toBeGreaterThan(bevel.b * 1.5);
    expect(pane.b).toBeGreaterThan(pane.g * 2);
    const grey = pane.r * 0.2126 + pane.g * 0.7152 + pane.b * 0.0722;
    expect(grey).toBeLessThan(0.17);
});

it("catches warm sky at the seaward edge of the parked windshield", () => {
    // Reflection directions from the two lower corners of the rally
    // buggy's glass at the home camera, 46 and 50 degrees above the sea.
    const left = beachRadiance(new Vector3(0.62, 0.72, -0.29).normalize());
    const right = beachRadiance(new Vector3(0.59, 0.77, -0.25).normalize());
    expect(right.b * glassReflection).toBeGreaterThan(0.6);
    expect(left.r).toBeGreaterThan(2 * right.r);
    expect(left.b).toBeGreaterThan(2 * right.b);
});

it("separates the cool side reflection from the warm patch on the hood", () => {
    // The window mesh looks back at the court about eight degrees up.
    // The hood sees the lookout, with the sun off to the side.
    const window = beachRadiance(new Vector3(0.1, 0.14, 1).normalize());
    const hood = beachRadiance(new Vector3(32, 7.8, 4.7).normalize());
    expect(window.b).toBeGreaterThan(1.6 * window.r);
    expect(hood.r).toBeLessThan(1.6);
    expect(hood.r).toBeGreaterThan(window.b);
});

it("clears the upper cage from the beach and restores it for setup and play", () => {
    showShoreLight(VenueScreen.Home, SceneWhere.Lobby);
    expect(beachView.value).toBe(1);
    showShoreLight(VenueScreen.Match, SceneWhere.Lobby);
    expect(beachView.value).toBe(0);
    showShoreLight(VenueScreen.Home, SceneWhere.Lobby);
    showShoreLight(VenueScreen.Match, SceneWhere.Match);
    expect(beachView.value).toBe(0);
});

it("rolls from sand to sky without a line across the parked coat", () => {
    for (const z of [-0.46, 0.14, 1]) {
        const below = beachRadiance(new Vector3(1, -0.001, z).normalize());
        const above = beachRadiance(new Vector3(1, 0.001, z).normalize());
        for (const channel of ["r", "g", "b"] as const)
            expect(Math.abs(above[channel] - below[channel])).toBeLessThan(
                0.025,
            );
    }
});

it("reflects a painted cloud along its bearing and keeps it off the sand", () => {
    const data = new Uint8ClampedArray(24 * 8 * 4);
    const sky = { width: 24, height: 8, data };
    const east = new Vector3(1, 0.17, 0).normalize();
    const west = new Vector3(-1, 0.17, 0).normalize();
    const sand = new Vector3(1, -0.3, 0).normalize();
    // Right of the painting's middle, and the same spot left of it.
    const cloud = new Vector3(1, 0.17, 0.3).normalize();
    const mirror = new Vector3(1, 0.17, -0.43).normalize();
    const before = beachRadiance(cloud, undefined, sky);
    const mirrored = beachRadiance(mirror, undefined, sky);
    const ahead = beachRadiance(east, undefined, sky);
    const otherSide = beachRadiance(west, undefined, sky);
    const below = beachRadiance(sand, undefined, sky);
    // A warm cloud 10 degrees above the sea. The source rows start at
    // the sea, just like the UV.
    for (const row of [2, 3])
        for (const column of [16, 17, 18])
            data.set([255, 195, 145, 255], 4 * (24 * row + column));
    const after = beachRadiance(cloud, undefined, sky);
    expect(after.r).toBeGreaterThan(before.r + 0.1);
    expect(beachRadiance(mirror, undefined, sky)).toEqual(mirrored);
    expect(beachRadiance(east, undefined, sky)).toEqual(ahead);
    expect(beachRadiance(west, undefined, sky)).toEqual(otherSide);
    expect(beachRadiance(sand, undefined, sky)).toEqual(below);
});
