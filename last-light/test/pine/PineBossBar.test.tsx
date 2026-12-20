// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { Vector3 } from "three";
import type { ReactNode } from "react";
import { expect, it, onTestFinished, vi } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import {
    HealthTrait,
    readGameSecondsAfter,
    requireAuthority,
    setTrait,
    spawn,
} from "@spawnite/engine/core";
import {
    addPlayer,
    spawnBareCharacter,
    type WritableWorld,
} from "@spawnite/engine/testing";
import { dawnSeconds } from "../../src/night/clock";
import { ShadeKind, ShadeTrait } from "../../src/night/shades";
import { SiegeShadeTrait, SiegeStage, SiegeTrait } from "../../src/night/siege";
import { GuardianBar } from "../../src/landmarks/GuardianBar";
import { PineBossBar } from "../../src/pine/PineBossBar";
import {
    PineBossTrait,
    PineEnd,
    PineEventTrait,
} from "../../src/pine/eventTrait";
import { pineBossName } from "../../src/pine/lines";
import { pineDarkRadius } from "../../src/pine/rules";
import { openNight } from "../night/scene";

//  The Pine's Warden's bar across the top: its name, the meter of a
//  strike's wind-up or of the gap that offers its kneel, and the line
//  under it, shown to a player in the Pine's fight, and the guardian's own
//  bar never naming it.

//  The HUD draws through a screen layer this file does not mount, so its
//  panel stands in place.
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
        Panel: ({ children }: { children?: ReactNode }) => (
            <div>{children}</div>
        ),
    };
});

const timeout = 60_000;

/** The Pine's event under way in `stage`, its Warden standing at
 *  `current` of `maximum` health beside it, and the page's player
 *  `metres` from the event. */
function standBoss(
    world: WritableWorld,
    metres: number,
    {
        stage = SiegeStage.Wave,
        current = 312,
        maximum = 500,
        blowInSeconds,
    }: {
        stage?: SiegeStage;
        current?: number;
        maximum?: number;
        /** Seconds until its strike on the tree lands, none where left
         *  out. */
        blowInSeconds?: number;
    } = {},
) {
    //  The player at the 100 m meadow's middle, and the event west of it,
    //  which may stand past the meadow's edge, where a character may not.
    const [x, z] = [50 - metres, 50];
    const authority = requireAuthority(world);
    const siege = spawn(authority, {
        position: [x, 0, z],
        traits: [
            SiegeTrait({
                stage,
                wave: 4,
                waves: 5,
                flame: 100,
                fullFlame: 100,
            }),
            PineEventTrait({ wavesDone: 3 }),
        ],
    });
    const boss = spawn(authority, {
        position: [x + 20, 0, z],
        traits: [
            ShadeTrait({ kind: ShadeKind.Guardian }),
            PineBossTrait({}),
            HealthTrait({ current, maximum }),
            SiegeShadeTrait({
                siege,
                wardBlowAtSeconds:
                    blowInSeconds === undefined
                        ? -1
                        : readGameSecondsAfter(world, blowInSeconds),
            }),
        ],
    });
    addPlayer(world, {
        name: "ada",
        account: "ada",
        controlled: spawnBareCharacter(world, {
            position: new Vector3(50, 0, 50),
            facing: 0,
            health: HealthTrait.schema,
        }),
    });
    return { siege, boss };
}

const readMeter = (view: ReturnType<typeof render>) =>
    view.queryByRole("meter")?.getAttribute("aria-valuenow") ?? null;

it(
    "shows a wind-up's meter with its line to a player in the Pine's fight, the kneel's in its gap, and none while it stands or kneels",
    { timeout },
    async () => {
        const night = await openNight({ second: dawnSeconds + 60 });
        const { siege, boss } = standBoss(night.world, 10, {
            blowInSeconds: 2,
        });
        const authority = requireAuthority(night.world);
        const view = render(
            <WorldProvider world={night.world}>
                <PineBossBar />
                <GuardianBar />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        act(() => night.step(1 / 60));
        expect(view.queryByText(pineBossName)).not.toBeNull();
        expect(
            view.queryByText("Stop its strike: shoot its head"),
        ).not.toBeNull();
        //  311 of the 499 over its floor.
        expect(readMeter(view)).toBe("62");
        //  The guardian's bar is a fort's alone.
        expect(view.queryByText("The guardian")).toBeNull();

        act(() => {
            setTrait(authority, boss, SiegeShadeTrait, {
                ...boss.get(SiegeShadeTrait)!,
                wardBlowAtSeconds: -1,
            });
            setTrait(authority, siege, SiegeTrait, {
                ...siege.get(SiegeTrait)!,
                stage: SiegeStage.Gap,
            });
            night.step(1 / 60);
        });
        expect(view.queryByText("Shoot it to make it kneel")).not.toBeNull();
        expect(readMeter(view)).toBe("62");

        act(() => {
            setTrait(authority, boss, HealthTrait, { current: 1, maximum: 1 });
            setTrait(authority, boss, PineBossTrait, {
                kneels: 1,
                kneelEndsAtSeconds: readGameSecondsAfter(night.world, 600),
            });
            night.step(1 / 60);
        });
        expect(view.queryByText("Kneels through the last wave")).not.toBeNull();
        expect(readMeter(view)).toBeNull();

        act(() => {
            setTrait(authority, boss, PineBossTrait, {
                kneels: 1,
                kneelEndsAtSeconds: -1,
            });
            setTrait(authority, siege, SiegeTrait, {
                ...siege.get(SiegeTrait)!,
                stage: SiegeStage.Wave,
            });
            night.step(1 / 60);
        });
        expect(view.queryByText("Watch for its wind-up")).not.toBeNull();
        expect(readMeter(view)).toBeNull();
    },
);

it(
    "shows no bar to a player outside the Pine's dark, nor once the event ends",
    { timeout },
    async () => {
        const night = await openNight({ second: dawnSeconds + 60 });
        const { siege } = standBoss(night.world, pineDarkRadius + 5);
        const view = render(
            <WorldProvider world={night.world}>
                <PineBossBar />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        act(() => night.step(1 / 60));
        expect(view.queryByText(pineBossName)).toBeNull();
        const near = standBoss(night.world, 10);
        act(() => {
            setTrait(
                requireAuthority(night.world),
                near.siege,
                PineEventTrait,
                {
                    ...near.siege.get(PineEventTrait)!,
                    end: PineEnd.Held,
                },
            );
            setTrait(requireAuthority(night.world), siege, PineEventTrait, {
                ...siege.get(PineEventTrait)!,
                end: PineEnd.Held,
            });
            night.step(1 / 60);
        });
        expect(view.queryByText(pineBossName)).toBeNull();
    },
);
