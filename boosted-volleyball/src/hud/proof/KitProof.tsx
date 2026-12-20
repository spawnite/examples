import {
    AxisDirection,
    GamepadButton,
    GamepadStick,
    Text,
} from "@spawnite/engine";
import { balls } from "../../ball/balls";
import { driving } from "../../car/inputs";
import { drills } from "../../practice/drills";
import { InputGlyph, KeyCap, PadGlyph, type GlyphInput } from "../kit/glyphs";

//  The kit's sheet, development only: the plates, the slabs, the type scale,
//  gold over warm ground, and every glyph, the car's inputs for the device
//  in hand and each key, mouse and pad shape by itself, over the live court.

/** The car's inputs and the set, each named as a lesson names it. */
const inputs: readonly { name: string; prompt: GlyphInput }[] = [
    {
        name: "Drive",
        prompt: {
            input: driving.inputs.throttle,
            direction: AxisDirection.Positive,
        },
    },
    { name: "Steer", prompt: { input: driving.inputs.steer } },
    { name: "Boost", prompt: { input: driving.inputs.boost } },
    { name: "Jump", prompt: { input: driving.inputs.jump } },
    { name: "Lift", prompt: { input: driving.inputs.lift } },
    { name: "Slide", prompt: { input: driving.inputs.slide } },
    { name: "Set", prompt: { input: balls.actions.set } },
    { name: "Reset", prompt: { input: drills.actions.resetDrill } },
    { name: "Look", prompt: { input: driving.actions.look } },
];

const pads = [
    GamepadButton.South,
    GamepadButton.East,
    GamepadButton.West,
    GamepadButton.North,
    GamepadButton.LeftShoulder,
    GamepadButton.RightTrigger,
    GamepadStick.Left,
    GamepadButton.Start,
] as const;

export function KitProof() {
    return (
        <Text as="div" className="ss-hud ss-kit-sheet">
            <Text as="div" className="ss-kit-col">
                <Text as="div" className="ss-kit-head ss-label">
                    Plates and slabs
                </Text>
                <Text as="div" className="ss-slab is-gold">
                    <Text>JUMP</Text>
                </Text>
                <Text as="div" className="ss-slab is-orange">
                    <Text>POINT</Text>
                </Text>
                <Text as="div" className="ss-slab is-mint ss-kit-small-slab">
                    <Text>CLEAN DIG</Text>
                </Text>
                <Text
                    as="div"
                    className="ss-plate ss-current-bottom ss-kit-prompt"
                >
                    <Text>Press</Text>
                    <InputGlyph input={driving.inputs.jump} />
                    <Text>to jump</Text>
                </Text>
                <Text as="div" className="ss-plate ss-notch ss-kit-row">
                    <Text className="ss-label">Label</Text>
                    <Text className="ss-kit-body">Body line at its floor</Text>
                </Text>
            </Text>
            <Text as="div" className="ss-kit-col">
                <Text as="div" className="ss-kit-head ss-label">
                    The device in hand
                </Text>
                {inputs.map(({ name, prompt }, index) => (
                    <Text
                        as="div"
                        key={name}
                        className={`ss-plate ss-kit-row${index === 3 ? " ss-current-left" : ""}`}
                    >
                        <Text>{name}</Text>
                        <InputGlyph {...prompt} />
                    </Text>
                ))}
                <Text as="div" className="ss-plate ss-kit-row">
                    <Text>Two inputs</Text>
                    <InputGlyph
                        input={[
                            { input: driving.inputs.boost },
                            { input: driving.inputs.lift },
                        ]}
                    />
                </Text>
            </Text>
            <Text as="div" className="ss-kit-col">
                <Text as="div" className="ss-kit-head ss-label">
                    Every shape, large
                </Text>
                <Text
                    as="div"
                    className="ss-plate ss-kit-row ss-kit-shapes ss-kit-large"
                >
                    <KeyCap code="KeyF" />
                    <KeyCap code="ShiftLeft" />
                    <KeyCap code="Backspace" />
                    <KeyCap code="MouseLeft" />
                    <KeyCap code="MouseRight" />
                    <KeyCap code="MouseMiddle" />
                    <KeyCap code="MouseBack" />
                    <KeyCap code="MouseForward" />
                </Text>
                <Text
                    as="div"
                    className="ss-plate ss-kit-row ss-kit-shapes ss-kit-large"
                >
                    {pads.map((pad) => (
                        <PadGlyph key={pad} control={pad} />
                    ))}
                </Text>
                <Text as="div" className="ss-kit-head ss-label">
                    In play
                </Text>
                <Text as="div" className="ss-plate ss-kit-row ss-kit-shapes">
                    <KeyCap code="KeyF" />
                    <KeyCap code="ShiftLeft" />
                    <KeyCap code="Backspace" />
                    <KeyCap code="MouseLeft" />
                    <KeyCap code="MouseRight" />
                </Text>
                <Text as="div" className="ss-plate ss-kit-row ss-kit-shapes">
                    {pads.map((pad) => (
                        <PadGlyph key={pad} control={pad} />
                    ))}
                </Text>
            </Text>
        </Text>
    );
}
