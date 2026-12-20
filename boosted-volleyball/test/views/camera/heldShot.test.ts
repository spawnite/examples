// @vitest-environment node
import { Vector3 } from "three";
import { afterEach, expect, it } from "vitest";
import {
    createShowroomShot,
    placeShowroomShot,
} from "../../../src/hud/carPreview/showroomShot";
import { useShowroom } from "../../../src/hud/carPreview/showroomState";
import { RailTab } from "../../../src/lobby/homeRail";
import { MatchPhase } from "../../../src/rules/matchState";
import {
    createHeldShot,
    placeHeldShot,
    type HeldShot,
} from "../../../src/views/camera/heldShot";

//  Which shot holds the car's camera: the showroom's while the shop or the
//  garage shows it outside a live rally, over the winners' at a match's
//  end, and the chase otherwise, told once that a shot let go. On the
//  home, the Shop and Garage tabs move the camera.

const lens = { fieldOfViewDegrees: 50, aspect: 16 / 9 };
const winners = { eye: new Vector3(1, 2, 3), target: new Vector3(4, 5, 6) };
const showroom = placeShowroomShot(createShowroomShot(), lens);

afterEach(() => useShowroom.setState({ isShown: false }));

function place(
    held: HeldShot,
    end: typeof winners | null,
    phase = MatchPhase.Off,
    tab: RailTab | null = null,
) {
    const shot = placeHeldShot(held, { end, lens, phase, tab });
    return shot && [shot.eye.toArray(), shot.target.toArray()];
}

const showroomPlace = [showroom.eye.toArray(), showroom.target.toArray()];
const winnersPlace = [winners.eye.toArray(), winners.target.toArray()];

it("frames the showroom's car while it shows in the lobby, and gives the chase back once it closes", () => {
    const held = createHeldShot();
    expect(place(held, null)).toBeNull();
    expect(held.isReleased).toBe(false);
    useShowroom.setState({ isShown: true });
    expect(place(held, null)).toEqual(showroomPlace);
    expect(place(held, null)).toEqual(showroomPlace);
    expect(held.isReleased).toBe(false);
    useShowroom.setState({ isShown: false });
    expect(place(held, null)).toBeNull();
    expect(held.isReleased).toBe(true);
    place(held, null);
    expect(held.isReleased).toBe(false);
});

it("puts the showroom over the winners, and the winners back when it closes", () => {
    const held = createHeldShot();
    useShowroom.setState({ isShown: true });
    expect(place(held, winners, MatchPhase.Over)).toEqual(showroomPlace);
    useShowroom.setState({ isShown: false });
    expect(place(held, winners, MatchPhase.Over)).toEqual(winnersPlace);
    expect(held.isReleased).toBe(false);
});

it.each([MatchPhase.Countdown, MatchPhase.Playing, MatchPhase.Point])(
    "keeps the chase through a live match's %s while the showroom shows",
    (phase) => {
        const held = createHeldShot();
        useShowroom.setState({ isShown: true });
        expect(place(held, null, phase)).toBeNull();
        expect(held.isReleased).toBe(false);
    },
);

it.each([
    { tab: RailTab.Garage, isMoved: true },
    { tab: RailTab.Shop, isMoved: true },
    { tab: RailTab.Rank, isMoved: false },
    { tab: RailTab.Home, isMoved: false },
])(
    "takes the camera to the showroom's car on the home's $tab tab: $isMoved",
    ({ tab, isMoved }) => {
        const held = createHeldShot();
        useShowroom.setState({ isShown: true });
        expect(place(held, null, MatchPhase.Off, tab)).toEqual(
            isMoved ? showroomPlace : null,
        );
    },
);
