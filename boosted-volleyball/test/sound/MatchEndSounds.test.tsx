// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import type { SoundHandle, SoundProps } from "@spawnite/engine";
import { useImperativeHandle } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MatchPhase, MatchTrait } from "../../src/rules/match";
import { Side, SideTrait } from "../../src/rules/sides";
import { MatchEndSounds } from "../../src/sound/MatchEndSounds";
import {
    endMusicSeconds,
    isEndMusicDue,
    lossMusicHoldSeconds,
} from "../../src/sound/matchEnd";
import { tuningDefaults } from "../../src/tuning/defaults";

//  The view of the match's end, its engine hooks standing in for a room:
//  which crowd's file it plays for the page's side, and how often it
//  stings as that side changes.

/** A stand-in entity: what each trait reads. */
interface FakeEntity {
    get: (trait: unknown) => unknown;
}

/** The page the hooks read, and what the view did. */
const page = vi.hoisted(() => ({
    match: undefined as FakeEntity | undefined,
    ownCar: undefined as FakeEntity | undefined,
    gameSeconds: 0,
    roomElapsedSeconds: 0,
    stings: 0,
    losses: 0,
    url: undefined as string | undefined,
    /** The page's world, one object for the test. */
    world: {},
    /** Whether a played sting sounds, as its file has decoded. */
    isDecoded: true,
}));

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useWorld: () => page.world,
    useQuery: () => [],
    useQueryFirst: () => page.match,
    useControlled: () => (page.ownCar ? [page.ownCar] : []),
    useTrait: (entity: FakeEntity | undefined, trait: unknown) =>
        entity?.get(trait),
    Sound: ({ url, ref }: SoundProps) => {
        page.url = url;
        useImperativeHandle(
            ref,
            (): SoundHandle => ({ setVolume: vi.fn(), setPitch: vi.fn() }),
            [],
        );
        return null;
    },
}));
vi.mock("@spawnite/engine/core", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/core")>()),
    readGameSeconds: () => page.gameSeconds,
    readSecondsSince: () => page.roomElapsedSeconds,
}));
vi.mock("../../src/rules/match", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/rules/match")>()),
    findMatchEntity: () => page.match,
}));
vi.mock("../../src/sound/courtSounds", () => ({
    endFiles: { win: "win", loss: "loss", crowd: "near", farCrowd: "far" },
    playEndCue: (url: string) => {
        if (url === "win") page.stings += 1;
        if (url === "loss") page.losses += 1;
        return { isPlaying: () => page.isDecoded, stop: () => undefined };
    },
}));

const entity = (traits: Map<unknown, unknown>): FakeEntity => ({
    get: (trait) => traits.get(trait),
});

const car = (side: Side) => entity(new Map([[SideTrait, { side }]]));

/** The match in `phase`, won by orange at `phaseAtSeconds`. */
function setMatch(phase: MatchPhase, phaseAtSeconds = 100) {
    page.match = entity(
        new Map([
            [
                MatchTrait,
                {
                    phase,
                    winner: phase === MatchPhase.Over ? Side.Orange : null,
                    phaseAtSeconds,
                },
            ],
        ]),
    );
}

let renderer: Awaited<ReturnType<typeof create>> | undefined;
afterEach(async () => {
    await renderer?.unmount();
    renderer = undefined;
    Object.assign(page, {
        match: undefined,
        ownCar: undefined,
        stings: 0,
        losses: 0,
        url: undefined,
        world: {},
        isDecoded: true,
    });
});

/** Renders the view at `elapsedSeconds` after the win, both clocks alike,
 *  and steps one frame. */
async function frameAt(elapsedSeconds: number, phaseAtSeconds = 100) {
    page.gameSeconds = phaseAtSeconds + elapsedSeconds;
    page.roomElapsedSeconds = elapsedSeconds;
    await act(async () => {
        if (renderer) await renderer.update(<MatchEndSounds />);
        else renderer = await create(<MatchEndSounds />);
    });
    await act(async () => renderer?.advanceFrames(1, 1 / 60));
}

describe("MatchEndSounds", () => {
    it.each([
        {
            page: "a page whose side won",
            ownCar: car(Side.Orange),
            url: "near",
        },
        { page: "a page with no car", ownCar: undefined, url: "far" },
    ])("plays the $url crowd on $page", async ({ ownCar, url }) => {
        setMatch(MatchPhase.Over);
        page.ownCar = ownCar;
        await frameAt(0.02);
        expect(page.url).toBe(url);
        expect(page.stings).toBe(url === "near" ? 1 : 0);
        expect(page.losses).toBe(0);
    });

    it("plays the loss's phrase once with the verdict and no crowd on a page whose side lost", async () => {
        setMatch(MatchPhase.Over);
        page.ownCar = car(Side.Blue);
        await frameAt(0.02);
        await frameAt(2);
        await frameAt(tuningDefaults.celebrationSeconds + 0.02);
        expect(page.url).toBeUndefined();
        expect(page.losses).toBe(1);
        expect(page.stings).toBe(0);
    });

    it.each([
        { case: "where its phrase started", isDecoded: true, isDue: false },
        {
            case: "where its file had not decoded",
            isDecoded: false,
            isDue: true,
        },
    ])(
        "holds a losing page's music past the verdict's 2 s $case",
        async ({ isDecoded, isDue }) => {
            setMatch(MatchPhase.Over);
            page.ownCar = car(Side.Blue);
            page.isDecoded = isDecoded;
            await frameAt(0.2);
            expect(
                isEndMusicDue(
                    page.world,
                    100,
                    100 + 0.2 + lossMusicHoldSeconds - 0.1,
                ),
            ).toBe(isDue);
        },
    );

    it("notes no phrase for a page with no car at the verdict, which a later losing car does not wait on", async () => {
        setMatch(MatchPhase.Over);
        await frameAt(0.02);
        page.ownCar = car(Side.Blue);
        await frameAt(0.5);
        expect(page.losses).toBe(0);
        expect(isEndMusicDue(page.world, 100, 100 + endMusicSeconds)).toBe(
            true,
        );
    });

    it("plays no phrase and holds no music on a losing page that first sees the end late", async () => {
        setMatch(MatchPhase.Over);
        page.ownCar = car(Side.Blue);
        await frameAt(endMusicSeconds + 0.5);
        expect(page.losses).toBe(0);
        expect(
            isEndMusicDue(page.world, 100, 100 + endMusicSeconds + 0.5),
        ).toBe(true);
    });

    it("stings once when the page's car goes and comes back in the win", async () => {
        setMatch(MatchPhase.Over);
        page.ownCar = car(Side.Orange);
        await frameAt(0.02);
        page.ownCar = undefined;
        await frameAt(0.08);
        expect(page.url).toBe("far");
        page.ownCar = car(Side.Orange);
        await frameAt(0.12);
        expect(page.url).toBe("near");
        expect(page.stings).toBe(1);
    });

    it("plays no sting for a win the page heard of before it gained a winning car", async () => {
        setMatch(MatchPhase.Over);
        await frameAt(0.02);
        page.ownCar = car(Side.Orange);
        await frameAt(0.1);
        expect(page.url).toBe("near");
        expect(page.stings).toBe(0);
    });

    it("plays nothing while the match is not over, and stings for each match won", async () => {
        page.ownCar = car(Side.Orange);
        setMatch(MatchPhase.Playing);
        await frameAt(0.02);
        expect(page.url).toBeUndefined();
        setMatch(MatchPhase.Over);
        await frameAt(0.02);
        setMatch(MatchPhase.Playing);
        await frameAt(30);
        setMatch(MatchPhase.Over, 400);
        await frameAt(0.02, 400);
        expect(page.stings).toBe(2);
    });
});
