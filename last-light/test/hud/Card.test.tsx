// @vitest-environment jsdom
import { render, waitFor } from "@testing-library/react";
import { describe, expect, it, onTestFinished } from "vitest";
import {
    BoneGauge,
    CardTone,
    FlameBar,
    formatSigned,
    isLowFlame,
    LedgerRow,
    LedgerTone,
    LitCard,
    LockedAction,
} from "../../src/hud/Card";
import { readSealGlow, Seal, SealState } from "../../src/hud/Seal";
import { Material } from "../../src/gathering/resources";
import { stubPictures } from "../items/pictureStubs";

//  The look's shared parts, as the style page draws them: each says what
//  it shows, and the states the frames draw.

const show = (element: React.ReactElement) => {
    const view = render(element);
    onTestFinished(view.unmount);
    return view;
};

describe("the lit card", () => {
    it("draws a plate warm by default and cold for a lost night", () => {
        const view = show(
            <>
                <LitCard width={470} label="Warm" />
                <LitCard width={470} label="Cold" tone={CardTone.Cold} />
            </>,
        );
        expect(view.getByLabelText("Warm").classList).toContain("ll-card");
        expect(view.getByLabelText("Warm").classList).not.toContain("ll-cold");
        expect(view.getByLabelText("Cold").classList).toContain("ll-cold");
    });
});

describe("the seal", () => {
    it("names its level, and glows brighter with each level up to 12", () => {
        const view = show(<Seal level={4} size={40} />);
        expect(view.getByRole("img", { name: "Level 4" }).textContent).toBe(
            "4",
        );
        expect(readSealGlow(8, SealState.Lit)).toBeGreaterThan(
            readSealGlow(4, SealState.Lit),
        );
        expect(readSealGlow(20, SealState.Lit)).toBe(
            readSealGlow(12, SealState.Lit),
        );
    });

    it("glows faintly when dim and not at all when it shows the next level", () => {
        expect(readSealGlow(12, SealState.Dim)).toBeLessThan(
            readSealGlow(1, SealState.Lit),
        );
        expect(readSealGlow(5, SealState.Next)).toBe(0);
        const view = show(<Seal level={5} size={40} state={SealState.Next} />);
        expect(view.getByRole("img", { name: "Next, level 5" })).toBeTruthy();
    });
});

describe("the locked action", () => {
    it("leads with the act that unlocks it, its name small above it", () => {
        const view = show(
            <LockedAction
                name="Ring the bell"
                needs={["Bell rests 4:12", "Then gather 3 embers"]}
            />,
        );
        const group = view.getByRole("group", {
            name: "Ring the bell, locked",
        });
        const lines = [...group.children].map((each) => each.textContent);
        expect(lines).toEqual([
            "Ring the bell",
            "Bell rests 4:12",
            "Then gather 3 embers",
        ]);
        expect(group.children[1].classList).toContain("ll-locked-need");
    });
});

describe("the flame bar", () => {
    it("turns red only under a third of the flame", () => {
        expect(isLowFlame(0.34)).toBe(false);
        expect(isLowFlame(1 / 3)).toBe(false);
        expect(isLowFlame(0.33)).toBe(true);
        const view = show(
            <>
                <FlameBar share={0.64} />
                <FlameBar share={0.22} />
            </>,
        );
        const [high, low] = view.getAllByRole("meter", {
            name: "Lantern flame",
        });
        expect(high.getAttribute("aria-valuenow")).toBe("64");
        expect(high.classList).not.toContain("ll-low");
        expect(low.classList).toContain("ll-low");
    });

    it("pulses once a bite, and not before the first", () => {
        const view = show(<FlameBar share={0.5} />);
        const bar = view.getByRole("meter");
        expect(bar.classList).not.toContain("ll-bit");
        view.rerender(<FlameBar share={0.4} biteKey={1} />);
        //  A bite draws the bar anew, which starts its pulse.
        const bitten = view.getByRole("meter");
        expect(bitten).not.toBe(bar);
        expect(bitten.classList).toContain("ll-bit");
        view.rerender(<FlameBar share={0.3} biteKey={1} />);
        expect(view.getByRole("meter")).toBe(bitten);
    });
});

describe("the bone gauge", () => {
    it("fills its segments in bone, the rest empty", () => {
        const view = show(
            <BoneGauge filled={3} segments={10} label="Fuel" width={200} />,
        );
        const gauge = view.getByRole("img", { name: "Fuel, 3 of 10" });
        const segments = [...gauge.children];
        expect(segments).toHaveLength(10);
        expect(
            segments.filter((each) => !each.classList.contains("ll-empty")),
        ).toHaveLength(3);
    });
});

describe("the ledger row", () => {
    it("signs a lead row and lists each material's count", () => {
        const view = show(
            <LedgerRow
                row={{
                    label: "Net",
                    amounts: { [Material.Ember]: 3, [Material.Wood]: 2 },
                    tone: LedgerTone.Lead,
                    sign: "-",
                }}
            />,
        );
        const row = view.getByRole("row", { name: "Net" });
        expect(view.getByLabelText("−3 ember")).toBeTruthy();
        expect(view.getByLabelText("−2 wood")).toBeTruthy();
        expect(row.textContent).toContain("Net");
        expect(formatSigned(100, "+")).toBe("+100");
        expect(formatSigned(4)).toBe("4");
    });

    it("draws sulfur with the same painted Tab item picture instead of a flat gem glyph", async () => {
        stubPictures();
        const view = show(
            <LedgerRow
                row={{
                    label: "Found",
                    amounts: { [Material.Sulfur]: 4 },
                    tone: LedgerTone.Plain,
                    sign: "+",
                }}
            />,
        );
        await waitFor(() => {
            const image = view.container.querySelector("img");
            expect(image?.getAttribute("src")).toBe(
                "blob:assets/ui/items/sulfur.webp",
            );
        });
    });
});
