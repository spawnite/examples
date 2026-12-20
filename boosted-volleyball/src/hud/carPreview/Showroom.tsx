import {
    Button,
    ButtonVariant,
    GamepadButton,
    InCanvas,
    LoadingBoundary,
    InputType,
    usePreferredInput,
    takeInput,
    Text,
} from "@spawnite/engine";
import {
    use,
    useLayoutEffect,
    useEffect,
    useEffectEvent,
    useMemo,
    useState,
} from "react";
import { Segmented } from "../kit/menu";
import { Side } from "../../rules/sides";
import { PointEffectPreview } from "../../views/effects/PointEffectPreview";
import type { CarBodyKey, PaintKey } from "../../car/carLook";
import { ScreenGlyph, ScreenPress, screenControls } from "../carShop/glyphs";
import { notInDeck, previewWords } from "../carShop/words";
import type { ShowroomSetup } from "./showroomSetup";
import { PreviewScheme, readBodySetup } from "./showroomLook";
import {
    followTurnKeys,
    turnFromKey,
    runPlay,
    PreviewPlay,
    type ShowroomPlay,
} from "./showroomPlay";
import {
    effectSpot,
    studioReturnMs,
    turnByPress,
    useShowroom,
} from "./showroomState";
import { StageMark } from "./StageMark";
import {
    isStudioBusy,
    isStudioOpening,
    LeavingPageContext,
    useStudioDrawn,
    useStudioSetup,
} from "./studioOpening";
import { useStage } from "./useStage";
import { Studio } from "./Studio";
import { ShowroomCar } from "./ShowroomCar";
import { BodyFileReader } from "./bodyFiles";
import { readKeyBody } from "../../views/car/carBodies";
import { isDialogInFront } from "../home/dialog";
import "./showroom.css";

// The Shop and Garage share controls. Automatic plays stay silent
// and leave any checkout sheet undisturbed.
function canReplayEffect() {
    return !document.hidden && !isDialogInFront();
}

/** The schemes in the bar's order, each with the pad's trigger on its
 *  side of the bar: the left for Orange, the right for Blue. */
const schemes: readonly {
    scheme: PreviewScheme;
    label: string;
    press: ScreenPress;
    trigger: GamepadButton;
}[] = [
    {
        scheme: PreviewScheme.Orange,
        label: previewWords.orange,
        press: ScreenPress.OrangeSide,
        trigger: GamepadButton.LeftTrigger,
    },
    {
        scheme: PreviewScheme.Blue,
        label: previewWords.blue,
        press: ScreenPress.BlueSide,
        trigger: GamepadButton.RightTrigger,
    },
];

/** What the car wears and what it shows instead, by name, which the
 *  note says beside the car. */
export interface ShowroomPreview {
    wornName: string;
    shownName: string;
}

/** The previewed car and what its play button runs. */
export interface ShowroomProps {
    bodyKey: CarBodyKey;
    /** Item-specific camera and lights. Defaults to the body’s own setup. */
    setup?: ShowroomSetup;
    /** A product inspection has its own side selector and no car for a point. */
    isInspection?: boolean;
    autoReplay?: boolean;
    paint: PaintKey;
    /** The door number the car shows. */
    number: number;
    play: ShowroomPlay;
    /** Set while the car shows a look the player does not wear. */
    preview: ShowroomPreview | null;
}

/** How long the words wait for the line that speaks them, ms. */
const cueAfterMs = 100;

/** What the car previews in place of the worn one. The picture shows it, and
 *  a screen reader hears it: a live region speaks the words that arrive once
 *  it stands on the page, so they wait for the drawn stage. */
function PreviewCue({ preview }: Pick<ShowroomProps, "preview">) {
    const isDrawn = useStudioDrawn();
    const cue =
        preview && isDrawn
            ? notInDeck.previewingCue(preview.wornName, preview.shownName)
            : "";
    const [said, setSaid] = useState("");
    useEffect(() => {
        const timer = window.setTimeout(() => setSaid(cue), cueAfterMs);
        return () => window.clearTimeout(timer);
    }, [cue]);
    return (
        <Text as="output" className="sr-only">
            {said}
        </Text>
    );
}

export function Showroom({
    bodyKey,
    setup: askedSetup = readBodySetup(bodyKey),
    isInspection = false,
    autoReplay = false,
    paint,
    number,
    play,
    preview,
}: ShowroomProps) {
    const [scheme, setScheme] = useState(PreviewScheme.Orange);
    const input = usePreferredInput();
    const isLeaving = use(LeavingPageContext);
    const showsCar = !isInspection || play.kind === PreviewPlay.Boost;
    const boostUntil = useShowroom((state) => state.boostUntil);

    // The canvas reads the clock each frame. Wake the bar just once, at
    // the end of this run, unless another press or a turn ends it first.
    useEffect(() => {
        if (!boostUntil) return;
        const timer = window.setTimeout(
            () => useShowroom.setState({ boostUntil: 0, wakeStart: null }),
            Math.max(0, boostUntil + studioReturnMs - performance.now()),
        );
        return () => window.clearTimeout(timer);
    }, [boostUntil]);

    //  The showroom shows while this mounts, and the car turns back to
    //  its rest for the next visit.
    useLayoutEffect(() => {
        if (isLeaving) return;
        useShowroom.setState({
            isShown: true,
            turnRadians: 0,
            turnOriginDegrees: null,
        });
        return () =>
            useShowroom.setState({
                isShown: false,
                stickX: 0,
                boostUntil: 0,
                wakeStart: null,
                effectUntil: 0,
                effectCount: 0,
            });
    }, [isLeaving]);
    const asked = useMemo(
        () => ({ bodyKey, paint, number, scheme }),
        [bodyKey, paint, number, scheme],
    );
    const stage = useStage({ setup: askedSetup, look: asked });
    const { setup, look, hasCar } = stage;
    useStudioSetup(stage, isLeaving);
    useLayoutEffect(() => {
        if (isLeaving) return;
        useShowroom.setState((state) => ({
            setup,
            look,
            hasCar,
            // On a different car the same turn starts from its own angle.
            turnOriginDegrees:
                state.look.bodyKey === look.bodyKey
                    ? state.turnOriginDegrees
                    : null,
        }));
    }, [hasCar, isLeaving, look, setup]);

    //  Y and R preview from anywhere on the screen, since Enter and A act
    //  on the focused card. They are taken only while the preview can
    //  play, so the screen around it keeps them otherwise.
    const effectKey =
        play.kind === PreviewPlay.Effect ? (play.effectKey ?? "") : null;
    const effectCount = useShowroom((state) => state.effectCount);
    useEffect(() => {
        useShowroom.setState({
            boostUntil: 0,
            wakeStart: null,
            effectUntil: 0,
            effectCount: 0,
        });
    }, [effectKey, bodyKey]);
    const previewFromInput = useEffectEvent(() => runPlay(play));
    useEffect(() => followTurnKeys(), []);
    useEffect(() => {
        return takeInput({
            onKey: (event) => {
                if (
                    event.type !== "keydown" ||
                    isStudioBusy() ||
                    isDialogInFront()
                )
                    return false;
                if (showsCar && turnFromKey(event)) return true;
                if (event.repeat) return false;
                if (event.code !== screenControls[ScreenPress.Preview].code)
                    return false;
                previewFromInput();
                return true;
            },
            onGamepad: (button) => {
                if (isStudioBusy() || isDialogInFront()) return false;
                if (button === screenControls[ScreenPress.Turn].pad)
                    return showsCar && turnByPress();
                if (button !== GamepadButton.North) return false;
                previewFromInput();
                return true;
            },
        });
    }, [showsCar]);

    // The triggers pick a team without moving focus. X cancels search.
    useEffect(
        () =>
            takeInput({
                onGamepad: (button) => {
                    if (isStudioOpening() || isDialogInFront()) return false;
                    const picked = schemes.find(
                        (item) => item.trigger === button,
                    );
                    if (!picked) return false;
                    setScheme(picked.scheme);
                    return true;
                },
            }),
        [],
    );

    const spot = useMemo(
        () =>
            setup.isEffect
                ? { x: setup.place.x, y: effectSpot.y, z: setup.place.z }
                : effectSpot,
        [setup],
    );
    const playLabel =
        play.kind === PreviewPlay.Boost
            ? previewWords.previewBoost
            : previewWords.playEffect;
    return (
        <>
            {!isLeaving && (
                <InCanvas>
                    {showsCar && (
                        <LoadingBoundary name="studio">
                            <ShowroomCar setup={setup} hasCar={hasCar} />
                        </LoadingBoundary>
                    )}
                    <BodyFileReader key={bodyKey} body={readKeyBody(bodyKey)} />
                    {!showsCar && (
                        <group
                            position={[
                                setup.place.x,
                                setup.place.y,
                                setup.place.z,
                            ]}
                        >
                            <Studio tint={setup.studio} isEffect />
                        </group>
                    )}
                    {effectKey !== null && (
                        <PointEffectPreview
                            effectKey={effectKey}
                            side={
                                scheme === PreviewScheme.Blue
                                    ? Side.Blue
                                    : Side.Orange
                            }
                            position={spot}
                            playCount={effectCount}
                            canReplay={autoReplay ? canReplayEffect : undefined}
                            idleAge={isInspection ? 0.85 : undefined}
                        />
                    )}
                    {!showsCar && <StageMark look={look} />}
                </InCanvas>
            )}
            <Text as="div" className="ss-showroom-bar">
                {isInspection ? (
                    <Text as="div" className="ss-inspect-sides">
                        <ScreenGlyph press={ScreenPress.OrangeSide} />
                        <Segmented
                            label={previewWords.switchSide}
                            options={schemes.map((item) => ({
                                value: item.scheme,
                                label: item.label,
                            }))}
                            value={scheme}
                            onChange={setScheme}
                        />
                        <ScreenGlyph press={ScreenPress.BlueSide} />
                    </Text>
                ) : (
                    <Text as="div" className="ss-showroom-schemes">
                        {schemes.map((item) => (
                            <Button
                                key={item.scheme}
                                variant={ButtonVariant.Plain}
                                className="ss-showroom-scheme-button"
                                onPress={() => setScheme(item.scheme)}
                                label={item.label}
                                pressed={item.scheme === scheme}
                            >
                                <Text
                                    className={
                                        item.scheme === scheme
                                            ? "ss-showroom-scheme is-chosen"
                                            : "ss-showroom-scheme"
                                    }
                                >
                                    <ScreenGlyph press={item.press} />
                                    {item.label}
                                </Text>
                            </Button>
                        ))}
                    </Text>
                )}
                <Button
                    variant={ButtonVariant.Plain}
                    className={
                        boostUntil && play.kind === PreviewPlay.Boost
                            ? "ss-showroom-button is-playing"
                            : "ss-showroom-button"
                    }
                    onPress={() => {
                        if (!isStudioBusy()) runPlay(play);
                    }}
                    disabled={!hasCar}
                    label={playLabel}
                >
                    <Text className="ss-showroom-face">
                        <ScreenGlyph press={ScreenPress.Preview} />
                        {playLabel}
                    </Text>
                </Button>
                {showsCar && hasCar && (
                    <Text className="ss-showroom-turn">
                        {input === InputType.Gamepad ? (
                            <>
                                {previewWords.press}{" "}
                                <ScreenGlyph press={ScreenPress.Turn} />{" "}
                                {previewWords.toTurn}
                            </>
                        ) : input === InputType.Touch ? (
                            previewWords.dragToTurn
                        ) : (
                            previewWords.keysToTurn
                        )}
                    </Text>
                )}
            </Text>
            <PreviewCue preview={preview} />
        </>
    );
}
