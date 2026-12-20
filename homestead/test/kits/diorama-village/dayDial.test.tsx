// @vitest-environment jsdom
import { act, fireEvent, render } from "@testing-library/react";
import { expect, it, onTestFinished, vi } from "vitest";
import {
    DayDial,
    DialBody,
    DialWeather,
    readDialBody,
} from "../../../src/kits/diorama-village";

const day = { dawnHour: 6, duskHour: 18 };

it("carries the sun over the dial from dawn to dusk, and the moon from dusk to dawn", () => {
    expect(readDialBody(6, day)).toEqual({ body: DialBody.Sun, share: 0 });
    expect(readDialBody(12, day)).toEqual({ body: DialBody.Sun, share: 0.5 });
    expect(readDialBody(15, day)).toEqual({ body: DialBody.Sun, share: 0.75 });
    expect(readDialBody(18, day)).toEqual({ body: DialBody.Moon, share: 0 });
    expect(readDialBody(0, day)).toEqual({ body: DialBody.Moon, share: 0.5 });
    expect(readDialBody(3, day)).toEqual({ body: DialBody.Moon, share: 0.75 });
});

const picture = (label: string) => ({ image: `data:,${label}`, label });

function renderDial(props: Partial<Parameters<typeof DayDial>[0]> = {}) {
    const view = render(
        <DayDial hour={18.5} {...day} weather={DialWeather.Rain} {...props} />,
    );
    onTestFinished(view.unmount);
    return view;
}

/** Each picture the dial draws, by its label, and the face's own. */
function readFace(props: Partial<Parameters<typeof DayDial>[0]>) {
    const view = renderDial(props);
    const pictures = view.getAllByRole("img");
    const face = {
        labels: pictures.map((one) => one.getAttribute("alt")),
        src: pictures[0]?.getAttribute("src"),
    };
    view.unmount();
    return face;
}

it("draws the weather in the dial's own sky, with no picture beside it", () => {
    const clear = readFace({ hour: 12, weather: DialWeather.Clear });
    const rain = readFace({ hour: 12, weather: DialWeather.Rain });
    const snow = readFace({ hour: 12, weather: DialWeather.Snow });
    expect(clear.labels).toEqual(["Sun, clear"]);
    expect(rain.labels).toEqual(["Sun, rain"]);
    expect(snow.labels).toEqual(["Sun, snow"]);
    expect(new Set([clear.src, rain.src, snow.src]).size).toBe(3);
    expect(readFace({}).labels).toEqual(["Moon, rain"]);
    expect(readFace({ weather: undefined }).labels).toEqual(["Moon, clear"]);
});

/** The marks the face's picture draws: rain's streaks, snow's flakes and
 *  the snow on the hill's crest, counted in its SVG. */
function readMarks(src: string | null | undefined) {
    const svg = decodeURIComponent(
        (src ?? "").replace("data:image/svg+xml,", ""),
    );
    const picture = new DOMParser().parseFromString(svg, "image/svg+xml");
    const marks = (name: string) => [
        ...picture.querySelectorAll(`[data-mark="${name}"]`),
    ];
    return {
        streaks: marks("rain").reduce(
            (count, path) =>
                count + (path.getAttribute("d")?.match(/M/gu)?.length ?? 0),
            0,
        ),
        flakes: marks("snow").reduce(
            (count, group) => count + group.querySelectorAll("circle").length,
            0,
        ),
        crests: marks("crest").length,
    };
}

it("draws rain's streaks, snow's flakes and crest, and a clear sky bare, by day and by night", () => {
    for (const hour of [12, 22]) {
        expect(
            readMarks(readFace({ hour, weather: DialWeather.Clear }).src),
        ).toEqual({
            streaks: 0,
            flakes: 0,
            crests: 0,
        });
        expect(
            readMarks(readFace({ hour, weather: DialWeather.Rain }).src),
        ).toEqual({
            streaks: 8,
            flakes: 0,
            crests: 0,
        });
        expect(
            readMarks(readFace({ hour, weather: DialWeather.Snow }).src),
        ).toEqual({
            streaks: 0,
            flakes: 8,
            crests: 1,
        });
    }
});

it("takes the weather as an enum member or its string, and no other", () => {
    expect(readFace({ hour: 12, weather: "clear" }).labels).toEqual([
        "Sun, clear",
    ]);
    expect(readFace({ hour: 12, weather: "rain" }).labels).toEqual([
        "Sun, rain",
    ]);
    expect(readFace({ hour: 12, weather: "snow" }).labels).toEqual([
        "Sun, snow",
    ]);
    expect(readFace({ hour: 12, weather: DialWeather.Snow }).labels).toEqual([
        "Sun, snow",
    ]);
    // @ts-expect-error A weather the dial does not draw is refused.
    const unknown: Parameters<typeof DayDial>[0]["weather"] = "hail";
    expect(unknown).toBe("hail");
});

it("shows the hour in digits only on a hover or a tap", () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    const view = renderDial();
    const dial = view.getByRole("timer");
    const digits = () => view.queryByText(/6:30\sPM/u);
    expect(digits()).toBeNull();

    fireEvent.pointerEnter(dial, { pointerType: "mouse" });
    expect(digits()).not.toBeNull();
    fireEvent.pointerLeave(dial, { pointerType: "mouse" });
    expect(digits()).toBeNull();

    const tap = () => fireEvent.pointerDown(dial, { pointerType: "touch" });
    const wait = (milliseconds: number) =>
        act(() => void vi.advanceTimersByTime(milliseconds));
    tap();
    expect(digits()).not.toBeNull();
    wait(2999);
    expect(digits()).not.toBeNull();
    wait(1);
    expect(digits()).toBeNull();

    //  A second tap inside the window starts it again.
    tap();
    wait(2000);
    tap();
    wait(2999);
    expect(digits()).not.toBeNull();
    wait(1);
    expect(digits()).toBeNull();
});

//  A clock's reader draws the dial again each step it runs; a still hour
//  writes nothing, so the page has nothing to paint.
it("writes nothing to the page while the hour and the weather hold", () => {
    const view = renderDial({ hour: 16.6, badge: picture("Sleep") });
    const writes: MutationRecord[] = [];
    const watch = new MutationObserver((records) => writes.push(...records));
    watch.observe(view.container, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
    });
    for (let step = 0; step < 3; step++)
        view.rerender(
            <DayDial
                hour={16.6}
                {...day}
                weather={DialWeather.Rain}
                badge={picture("Sleep")}
            />,
        );
    writes.push(...watch.takeRecords());
    watch.disconnect();

    expect(writes).toEqual([]);
});

it("pulses its badge while it is given, and shows none without it", () => {
    expect(renderDial().queryByRole("img", { name: "Sleep" })).toBeNull();
    const badge = renderDial({ badge: picture("Sleep") }).getByRole("img", {
        name: "Sleep",
    });
    expect(badge.closest(".motion-safe\\:animate-pulse")).not.toBeNull();
});
