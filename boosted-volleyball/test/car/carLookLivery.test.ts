// @vitest-environment node
import {
    CommandStatus,
    findCommandResult,
    readPlayerId,
    requireAuthority,
    setTrait,
    writeCommand,
} from "@spawnite/engine/core";
import { addPlayer, test as it } from "@spawnite/engine/testing";
import { describe, expect, vi } from "vitest";
import {
    MatchPhase,
    MatchTrait,
    RefereeTrait,
} from "../../src/rules/matchState";
import {
    carLook,
    CarLookTrait,
    LiveryKey,
    liveryKeys,
    PaintKey,
    pickFirstLook,
    readFreeLivery,
} from "../../src/car/carLook";

//  The look with the livery switch on, as the dress builder's merge turns
//  it: the room takes a livery, and the first look draws one.
//  `carLookFields.test.ts` covers the switch off.

vi.mock("../../src/car/liveryChoice", () => ({ isLiveryChoiceOn: true }));

describe("the livery choice, switched on", () => {
    it("takes a livery the Garage offers", ({ createTestWorld }) => {
        const made = createTestWorld({ plugins: [carLook()] });
        const car = made.world.spawn();
        const ada = addPlayer(made.world, { name: "Ada", controlled: car });
        const sent = writeCommand(requireAuthority(made.world), ada, {
            command: carLook.commands.setLivery,
            payload: { livery: LiveryKey.TwinStripe },
        });
        made.step();
        expect(findCommandResult(made.world, ada, sent)?.status).toBe(
            CommandStatus.Accepted,
        );
        expect(ada.get(CarLookTrait)?.livery).toBe(LiveryKey.TwinStripe);
        expect(readFreeLivery(made.world, car)).toBe(LiveryKey.TwinStripe);
    });

    it("draws the first look's livery from the player's account", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: [carLook()] });
        const ada = addPlayer(made.world, { name: "Ada" });
        expect(ada.get(CarLookTrait)?.livery).toBe(
            pickFirstLook(readPlayerId(ada)).livery,
        );
        const liveries = new Set(
            Array.from(
                { length: 60 },
                (_, index) => pickFirstLook(`account-${index}`).livery,
            ),
        );
        expect([...liveries].sort()).toEqual([...liveryKeys].sort());
    });

    it("takes all three changes outside play, and keeps the look on a refusal in play", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: [carLook()] });
        const ada = addPlayer(made.world, { name: "Ada" });
        const before = ada.get(CarLookTrait);
        const match = made.world.spawn(MatchTrait, RefereeTrait);
        const send = (index: number) => {
            //  Each batch waits out the engine's four commands a second.
            for (let step = 0; step < 120; step++) made.step();
            const sent = [
                writeCommand(requireAuthority(made.world), ada, {
                    command: carLook.commands.setPaint,
                    payload: { paint: [PaintKey.Teal, PaintKey.Lime][index] },
                }),
                writeCommand(requireAuthority(made.world), ada, {
                    command: carLook.commands.setNumber,
                    payload: { number: [42, 43][index] },
                }),
                writeCommand(requireAuthority(made.world), ada, {
                    command: carLook.commands.setLivery,
                    payload: {
                        livery: [LiveryKey.CleanBody, LiveryKey.TwinStripe][
                            index
                        ],
                    },
                }),
            ];
            made.step();
            return sent.map(
                (each) => findCommandResult(made.world, ada, each)?.status,
            );
        };
        setTraitForPhase(MatchPhase.Playing);
        expect(send(0)).toEqual(Array(3).fill(CommandStatus.Refused));
        expect(ada.get(CarLookTrait)).toEqual(before);
        setTraitForPhase(MatchPhase.Off);
        expect(send(0)).toEqual(Array(3).fill(CommandStatus.Accepted));
        setTraitForPhase(MatchPhase.Over);
        expect(send(1)).toEqual(Array(3).fill(CommandStatus.Accepted));
        expect(ada.get(CarLookTrait)).toEqual({
            paint: PaintKey.Lime,
            number: 43,
            livery: LiveryKey.TwinStripe,
        });

        function setTraitForPhase(phase: MatchPhase) {
            setTrait(requireAuthority(made.world), match, MatchTrait, {
                phase,
            });
        }
    });
});
