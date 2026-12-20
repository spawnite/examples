// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect, it, onTestFinished, vi } from "vitest";
import { MarkCard } from "../../src/map/MarkCard";
import { describeSignalAction } from "../../src/map/SignalLook";

//  Signal for help's button on a card: its words say why it does not
//  press, the wait's countdown before the reach, and it greys while it
//  cannot.

it("reads the wait's countdown, then the reach, then the press", () => {
    expect(
        describeSignalAction({
            isAtSite: true,
            nowSeconds: 1000,
            waitUntilSeconds: 1252,
        }),
    ).toEqual({ label: "Signal again in 4:12", isDisabled: true });
    expect(
        describeSignalAction({
            isAtSite: false,
            nowSeconds: 1000,
            waitUntilSeconds: 1252,
        }),
    ).toEqual({ label: "Signal again in 4:12", isDisabled: true });
    expect(
        describeSignalAction({
            isAtSite: false,
            nowSeconds: 1000,
            waitUntilSeconds: 0,
        }),
    ).toEqual({ label: "Stand at the site to signal", isDisabled: true });
    expect(
        describeSignalAction({
            isAtSite: true,
            nowSeconds: 1000,
            waitUntilSeconds: 1000,
        }),
    ).toEqual({ label: "Signal for help", isDisabled: false });
});

it("greys a card's action that cannot press, its words standing", () => {
    const view = render(
        <MarkCard
            title="The lookout"
            noun="the Fort"
            point={{ waypoint: null, ping: null }}
            actions={[
                {
                    label: "Stand at the site to signal",
                    isDisabled: true,
                    onPress: vi.fn(),
                },
                { label: "Share it", onPress: vi.fn() },
            ]}
        />,
    );
    onTestFinished(view.unmount);
    const signal = screen.getByRole("button", {
        name: "Stand at the site to signal",
    });
    expect(signal).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "Share it" })).toHaveProperty(
        "disabled",
        false,
    );
});
