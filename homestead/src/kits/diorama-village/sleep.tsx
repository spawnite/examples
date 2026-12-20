import {
    addTrait,
    createQuery,
    DayClockTrait,
    defineCommand,
    defineEvent,
    definePlugin,
    defineSystem,
    defineTrait,
    emitEvent,
    findEntity,
    EventScope,
    findTimeOfDay,
    pauseDayClock,
    Phase,
    readCommands,
    readGameSeconds,
    readSecondsSince,
    resumeDayClock,
    setTimeOfDay,
    setTrait,
    WhenAbsent,
    type AuthoritativeStep,
    type Entity,
    type TraitRecord,
} from "@spawnite/engine/core";
import { useFrame } from "@react-three/fiber";
import {
    Button,
    ButtonVariant,
    engineActions,
    Panel,
    PanelVariant,
    sendCommand,
    Slot,
    useAction,
    useTrait,
    useWorld,
    Views,
} from "@spawnite/engine";
import { useRef, type ReactNode } from "react";
import {
    MathUtils,
    Matrix4,
    OrthographicCamera,
    PerspectiveCamera,
    type Camera,
    type Mesh,
    type MeshBasicMaterial,
} from "three";

//  A night slept through at a press, as Stardew Valley's bed ends the
//  day, where Animal Crossing's clock runs on the real one and has no
//  sleep: the screen falls dark, the day clock
//  jumps to the morning, and the game's timers take the hours skipped,
//  which `NightSleptEvent` hands the game at the dark. Stardew's shipping
//  report stands over that dark until a press; a sleep given
//  `reportSeconds` holds it for the game's `SleepReport`.

/** Where a sleep stands. */
export enum SleepPhase {
    Awake = "awake",
    /** The screen falls dark, the clock held. */
    FallingAsleep = "falling-asleep",
    /** The morning stands while the screen stays dark under the game's
     *  report, until its dismissal or its `reportSeconds`. */
    Report = "report",
    /** The morning stands, and the screen fades up. */
    Waking = "waking",
}

/** The seconds of one sleep's fade. */
export interface SleepBeats {
    /** Seconds the screen takes to fall dark. */
    fallSeconds: number;
    /** Seconds it stays dark before the morning. */
    darkSeconds: number;
    /** Seconds the morning stays dark under the game's report, which a
     *  dismissal ends sooner; 0 for no report. */
    reportSeconds: number;
    /** Seconds it takes to fade up on the morning. */
    riseSeconds: number;
}

/** Seconds the screen takes to fall dark, stays dark, and takes to fade
 *  up on the morning, unless `startSleep` is handed its own. */
export const sleepBeats: Readonly<SleepBeats> = Object.freeze({
    fallSeconds: 0.5,
    darkSeconds: 0.3,
    reportSeconds: 0,
    riseSeconds: 1,
});

/** On the world: the sleep under way, the game seconds its phase began,
 *  the hour it wakes at, its fade's seconds, whether the day clock ran
 *  before it, and who sleeps. */
// ponytail: one sleep for the world, which suits a game played alone; in
// a room one press sleeps every player, until a vote, as Stardew's
// farmhands hold one.
export const SleepTrait = defineTrait(
    "sleep",
    {
        phase: SleepPhase.Awake,
        phaseStartAtSeconds: 0,
        wakeHour: 6,
        ...sleepBeats,
        wasClockRunning: true,
        by: null as Entity | null,
    },
    { entities: ["by"] },
);

/** A night slept through, at the dark: who slept, and the real seconds
 *  the day clock skipped at its day length, which the game's own timers
 *  take. */
export const NightSleptEvent = defineEvent(
    "nightSlept",
    () => ({ by: null as Entity | null, skippedSeconds: 0 }),
    { scope: EventScope.Global, entities: { by: WhenAbsent.Null } },
);

/** What `startSleep` takes. */
export interface StartSleepOptions extends Partial<SleepBeats> {
    /** The character who sleeps. */
    by: Entity;
    /** The hour the morning opens on, such as the look's sunrise. A wake
     *  hour the clock stands at sleeps a whole day. */
    wakeHour: number;
}

type SleepRecord = TraitRecord<typeof SleepTrait>;

const clocks = createQuery(DayClockTrait);

/** Starts a sleep: holds the day clock and falls the screen dark. False,
 *  starting nothing, while one is under way. Throws, holding nothing, on
 *  a wake hour or a beat that is not finite, and where no day clock
 *  stands. */
export function startSleep(
    step: AuthoritativeStep,
    { by, wakeHour, ...beats }: StartSleepOptions,
) {
    const fade = { ...sleepBeats, ...beats };
    //  Checked before the clock is held, so a refusal leaves it running.
    for (const [name, value] of Object.entries({ wakeHour, ...fade }))
        if (!Number.isFinite(value) || (name !== "wakeHour" && value < 0))
            throw new Error(
                `startSleep was handed ${name} ${value}: pass a finite number${name === "wakeHour" ? ", such as 6 for six in the morning" : " of seconds, 0 or more"}.`,
            );
    if (step.world.get(SleepTrait)?.phase !== SleepPhase.Awake) return false;
    const wasClockRunning =
        findEntity(step.world, clocks)?.get(DayClockTrait)?.pausedAtSeconds ===
        null;
    pauseDayClock(step);
    setTrait(step, step.world, SleepTrait, {
        phase: SleepPhase.FallingAsleep,
        phaseStartAtSeconds: readGameSeconds(step),
        wakeHour: ((wakeHour % 24) + 24) % 24,
        ...fade,
        wasClockRunning,
        by,
    });
    return true;
}

/** The hours a clock walks from one hour to another. */
interface ClockSpan {
    from: number;
    to: number;
}

/** The real seconds the world's clock takes from `from` to `to`, the next
 *  time it reads it, a whole day where the two match. */
function countSecondsUntil(step: AuthoritativeStep, { from, to }: ClockSpan) {
    const dayLength =
        findEntity(step.world, clocks)?.get(DayClockTrait)?.dayLengthSeconds ??
        0;
    return (((to - from + 24) % 24 || 24) * dayLength) / 24;
}

/** Jumps the clock to the morning and hands the game the seconds it
 *  skipped: none where the clock is gone, as a Landscape unmounted
 *  mid-sleep leaves it, or where a tool holds the hour, so it never
 *  moved. The clock stays held until the screen fades up. */
function wake(step: AuthoritativeStep, { wakeHour, by }: SleepRecord) {
    const hour = findTimeOfDay(step.world);
    if (hour === undefined) {
        console.warn(
            "A sleep reached the dark with no day clock in the world, so it wakes with no hours skipped: keep the <Landscape> mounted through a sleep.",
        );
        emitEvent(step, NightSleptEvent, { by, skippedSeconds: 0 });
        return;
    }
    setTimeOfDay(step, wakeHour);
    //  A write anchors the clock at this step's game time; a tool's hold
    //  refuses it, even where the held hour is the wake hour.
    const anchor = findEntity(step.world, clocks)?.get(DayClockTrait);
    const isMoved =
        anchor !== undefined && readSecondsSince(step, anchor.atSeconds) === 0;
    emitEvent(step, NightSleptEvent, {
        by,
        skippedSeconds: isMoved
            ? countSecondsUntil(step, { from: hour, to: wakeHour })
            : 0,
    });
}

/** Starts the screen fading up on the morning, the clock running again
 *  where it ran before the sleep. */
function rise(step: AuthoritativeStep, { wasClockRunning }: SleepRecord) {
    if (wasClockRunning && findEntity(step.world, clocks)) resumeDayClock(step);
    setTrait(step, step.world, SleepTrait, {
        phase: SleepPhase.Waking,
        phaseStartAtSeconds: readGameSeconds(step),
    });
}

/** Ends the report over a sleep's morning, so the screen fades up at
 *  once. False, changing nothing, where no report stands. */
export function dismissSleepReport(step: AuthoritativeStep) {
    const sleep = step.world.get(SleepTrait);
    if (sleep?.phase !== SleepPhase.Report) return false;
    rise(step, sleep);
    return true;
}

/** Moves the sleep on: at the dark, the morning and its event, then the
 *  report where the sleep holds one; once the screen has faded up,
 *  awake. */
function stepSleep(step: AuthoritativeStep) {
    const sleep = step.world.get(SleepTrait);
    if (!sleep || sleep.phase === SleepPhase.Awake) return;
    const seconds = readSecondsSince(step, sleep.phaseStartAtSeconds);
    if (sleep.phase === SleepPhase.Waking) {
        if (seconds >= sleep.riseSeconds)
            setTrait(step, step.world, SleepTrait, {
                phase: SleepPhase.Awake,
                by: null,
            });
        return;
    }
    if (sleep.phase === SleepPhase.Report) {
        if (seconds >= sleep.reportSeconds) rise(step, sleep);
        return;
    }
    if (seconds < sleep.fallSeconds + sleep.darkSeconds) return;
    wake(step, sleep);
    if (sleep.reportSeconds > 0)
        setTrait(step, step.world, SleepTrait, {
            phase: SleepPhase.Report,
            phaseStartAtSeconds: readGameSeconds(step),
        });
    else rise(step, sleep);
}

/** Answers each dismissal of the report over a sleep's morning. */
function takeReportDismissals(step: AuthoritativeStep) {
    for (const command of readCommands(step, sleeps.commands.dismissReport))
        if (dismissSleepReport(step)) command.accept();
        else command.refuse("no-report");
}

/** Sleeps: a game's press calls `startSleep`, its systems read
 *  `NightSleptEvent` to run their timers through the night, and a
 *  player's dismissal ends the report over the morning. */
export const sleeps = definePlugin(() => ({
    name: "sleeps",
    description:
        "A night slept through at a press: the screen falls dark, the day clock jumps to the morning, and the game's timers take the hours skipped.",
    commands: {
        //  Any player's: one sleep holds the whole world.
        /** Ends the report over the morning, so the screen fades up. */
        dismissReport: defineCommand(
            {},
            { refusals: ["no-report"], perSecond: 4, burst: 4 },
        ),
    },
    setup(world, writer) {
        addTrait(writer, world, SleepTrait);
    },
    systems: [
        defineSystem({
            name: "stepSleep",
            phase: Phase.Rules,
            description:
                "Jumps the day clock to the morning once the screen has fallen dark, and wakes once it has faded up.",
            run: stepSleep,
        }),
        defineSystem({
            name: "takeReportDismissals",
            phase: Phase.Rules,
            description:
                "Ends the report over a sleep's morning at a player's dismissal.",
            answers: ["dismissReport"],
            run: takeReportDismissals,
        }),
    ],
}));

//  A black card over the camera's near plane, since the HUD's primitives
//  hold no whole-screen layer.
// ponytail: drawn in the scene, so the HUD stays over it; an engine
// screen fade over the HUD too replaces it.
/** How far past the near plane the card stands, as a share of it, and how
 *  much wider than the frame it is drawn, so no edge shows. */
const fadeCard = { nearShare: 1.5, margin: 1.2 };

const inverse = new Matrix4();

/** Stands `card` across the whole of `camera`'s frame, just past its
 *  near plane, whatever its projection, zoom or aspect, and whatever
 *  either one's parent. It reads the pose the camera renders from, which
 *  three keeps free of scale, and refreshes both parents' matrices first,
 *  since a frame callback runs before the scene updates them. It writes
 *  the card's matrix whole, since a parent turned and scaled unevenly
 *  shears it past what a position, a turn and a scale can hold. */
export function coverFrame(card: Mesh, camera: Camera) {
    let distance = 0.01;
    let width = 1;
    let height = 1;
    //  A frame off its camera's axis, as a view offset makes one; a zoom
    //  shrinks the frame about its centre.
    let centreX = 0;
    let centreY = 0;
    if (camera instanceof PerspectiveCamera) {
        distance = camera.near * fadeCard.nearShare;
        height =
            (2 * distance * Math.tan(MathUtils.degToRad(camera.fov) / 2)) /
            camera.zoom;
        width = height * camera.aspect;
    } else if (camera instanceof OrthographicCamera) {
        distance = Math.max(camera.near, 0) + 0.01;
        width = (camera.right - camera.left) / camera.zoom;
        height = (camera.top - camera.bottom) / camera.zoom;
        centreX = (camera.left + camera.right) / 2;
        centreY = (camera.top + camera.bottom) / 2;
    }
    camera.updateWorldMatrix(true, false);
    card.matrixAutoUpdate = false;
    card.matrix
        .makeScale(width * fadeCard.margin, height * fadeCard.margin, 1)
        .setPosition(centreX, centreY, -distance)
        .premultiply(inverse.copy(camera.matrixWorldInverse).invert());
    if (card.parent) {
        card.parent.updateWorldMatrix(true, false);
        card.matrix.premultiply(inverse.copy(card.parent.matrixWorld).invert());
    }
    card.matrixWorldNeedsUpdate = true;
}

/** The screen falling dark as a sleep starts and fading up on the
 *  morning, over the whole scene. */
export function SleepFade() {
    return (
        <Views>
            <FadeCard />
        </Views>
    );
}

function FadeCard() {
    const sleep = useTrait(useWorld(), SleepTrait);
    const cardRef = useRef<Mesh>(null);
    const materialRef = useRef<MeshBasicMaterial>(null);
    useFrame(({ camera }, delta) => {
        const card = cardRef.current;
        const material = materialRef.current;
        if (!card || !material) return;
        if (!sleep) return;
        const isFalling =
            sleep.phase === SleepPhase.FallingAsleep ||
            sleep.phase === SleepPhase.Report;
        //  A beat of 0 cuts at once.
        const seconds = Math.max(
            isFalling ? sleep.fallSeconds : sleep.riseSeconds,
            1e-3,
        );
        material.opacity = MathUtils.clamp(
            material.opacity + (isFalling ? delta : -delta) / seconds,
            0,
            1,
        );
        card.visible = material.opacity > 0;
        if (!card.visible) return;
        coverFrame(card, camera);
    });
    return (
        <mesh
            ref={cardRef}
            visible={false}
            renderOrder={10_000}
            frustumCulled={false}
        >
            <planeGeometry />
            <meshBasicMaterial
                ref={materialRef}
                color="#000"
                transparent
                opacity={0}
                depthTest={false}
                depthWrite={false}
                toneMapped={false}
                fog={false}
            />
        </mesh>
    );
}

/** What `SleepReport` takes. */
export interface SleepReportProps {
    /** The report's rows, such as what the day earned and the night ran. */
    children: ReactNode;
    /** The card's classes, merged over the plain button's, such as the
     *  game's own plate. */
    className?: string;
    /** What a reader hears for the card, whose press wakes.
     *  @defaultValue `"Wake up"` */
    label?: string;
}

/** The game's report over the dark of a sleep's morning, as Stardew's
 *  shipping report stands before its new day: a card in the screen's
 *  middle while the sleep holds its report, which a tap or a click on it,
 *  or the interact action's press, dismisses. Inside a `<Hud>`. */
export function SleepReport({
    children,
    className,
    label = "Wake up",
}: SleepReportProps) {
    const world = useWorld();
    const isReport = useTrait(world, SleepTrait)?.phase === SleepPhase.Report;
    const dismiss = () =>
        void sendCommand(world, sleeps.commands.dismissReport, {});
    useAction(engineActions.interact, { enabled: isReport, onPress: dismiss });
    if (!isReport) return null;
    return (
        <Panel slot={Slot.Center} variant={PanelVariant.Bare}>
            <Button
                variant={ButtonVariant.Plain}
                label={label}
                onPress={dismiss}
                className={className}
            >
                {children}
            </Button>
        </Panel>
    );
}
