import { useFrame } from "@react-three/fiber";
import {
    Hud,
    readDrawnPose,
    Text,
    useWorld,
    useWorldRead,
    type DrawnPose,
} from "@spawnite/engine";
import { useRef } from "react";
import { Quaternion, Vector3 } from "three";
import { findBall } from "../../ball/ball";
import { Side } from "../../rules/sides";
import { readTuning } from "../../tuning/tuning";
import {
    readScreenPoint,
    type ScreenPoint,
} from "../../views/camera/screenProjection";
import {
    CourtMarksView,
    pillHeight,
    readBallOutline,
    placeEdgeMark,
    placeMark,
    type CourtParts,
} from "../match/CourtMarks";
import { readLocalMatch } from "../match/localMatch";
import {
    MateMode,
    placeBallMark,
    placeEdgeArrow,
    SetKeyState,
    type PipRow,
} from "../match/matchMarks";
import { MeterPlate, type SetKeyShown } from "../match/MeterPlate";
import { goBeat, Moment, type MomentShown } from "../match/Moment";
import { ScoreBlock, type ScoreBlockProps } from "../match/ScoreBlock";
import { CenterKind, readClock } from "../scoreboard";
import type { MatchProofState } from "./proofState";
import "../match/match.css";

//  The match HUD's states, development only:
//  fixtures for the score, the pips, the meters and the moment, over the
//  live court. The crossed ball stands at the live ball, placed each frame
//  from its projection as the match places it. The teammate's pill and
//  the edge arrow stand over the live teammate's car in a match with one,
//  and otherwise where a rally's teammate stands, in units of the
//  16:9 frame, since free practice seats no teammate.

interface Fixture {
    pips: PipRow | null;
    isBallMarked: boolean;
    isAlert?: boolean;
    /** The teammate's mode and where its pill stands in the frame's units,
     *  or an off-screen point for the edge arrow. */
    mate: { mode: MateMode; x: number; y: number } | null;
    boost: number;
    lift: number;
    setKey: SetKeyShown;
    moment?: MomentShown;
    points?: Record<Side, number>;
    /** The serving side, orange where left out, none once won. */
    serving?: Side | null;
    /** The edge arrow held to the centred 16:9 frame's edge rather than
     *  the screen's, for an ultrawide screen. */
    isArrowFramed?: boolean;
    /** The centre tile, TO over 7 where left out. */
    center?: ScoreBlockProps["center"];
}

const orange = (used: number, extra: Partial<PipRow> = {}): PipRow => ({
    side: Side.Orange,
    used,
    total: 3,
    isLast: used === 2,
    isFull: used === 3,
    ...extra,
});
const set = (state: SetKeyState, left = 0): SetKeyShown => ({
    state,
    left,
    cooldownSeconds: 8,
});
/** Where the rally's teammate, Kai, stands, in the frame's units. */
const kai = { x: 404, y: 484 };

const fixtures: Record<MatchProofState, Fixture> = {
    "match-1": {
        pips: orange(1),
        isBallMarked: false,
        mate: { mode: MateMode.Dim, ...kai },
        boost: 0.62,
        lift: 0.4,
        setKey: set(SetKeyState.Ready),
    },
    "match-2": {
        pips: orange(1, { ownAt: 0 }),
        isBallMarked: true,
        mate: { mode: MateMode.Must, ...kai },
        boost: 0.48,
        lift: 0.22,
        setKey: set(SetKeyState.Locked),
    },
    "match-3a": {
        pips: orange(1),
        isBallMarked: false,
        mate: null,
        boost: 0.54,
        lift: 1,
        setKey: set(SetKeyState.Ready),
    },
    "match-3b": {
        pips: orange(1, { ownAt: 0 }),
        isBallMarked: true,
        mate: null,
        boost: 0.54,
        lift: 1,
        setKey: set(SetKeyState.Locked),
    },
    "match-4": {
        pips: orange(1, { ownAt: 0 }),
        isBallMarked: true,
        mate: { mode: MateMode.Must, x: -300, y: 560 },
        boost: 0.3,
        lift: 0.64,
        setKey: set(SetKeyState.Locked),
    },
    "match-5": {
        pips: orange(1, { ownAt: 0 }),
        isBallMarked: true,
        isAlert: true,
        mate: null,
        boost: 0.3,
        lift: 0.7,
        setKey: set(SetKeyState.Locked),
    },
    "match-6a": {
        pips: orange(2),
        isBallMarked: false,
        mate: { mode: MateMode.Dim, ...kai },
        boost: 0.7,
        lift: 0.52,
        setKey: set(SetKeyState.Ready),
    },
    "match-6b": {
        pips: orange(3),
        isBallMarked: true,
        mate: { mode: MateMode.Dim, ...kai },
        boost: 0.7,
        lift: 0.52,
        setKey: set(SetKeyState.Locked),
    },
    "match-7": {
        pips: orange(1),
        isBallMarked: false,
        mate: { mode: MateMode.Plain, ...kai },
        boost: 0.62,
        lift: 0.4,
        setKey: set(SetKeyState.Cooling, 0.6),
    },
    "match-two-locked": {
        pips: orange(2, { ownAt: 1 }),
        isBallMarked: true,
        mate: { mode: MateMode.Must, ...kai },
        boost: 0.48,
        lift: 0.3,
        setKey: set(SetKeyState.Locked),
    },
    "match-2-blue": {
        pips: orange(1, { side: Side.Blue, ownAt: 0 }),
        isBallMarked: true,
        mate: null,
        boost: 0.48,
        lift: 0.22,
        setKey: set(SetKeyState.Locked),
        serving: Side.Blue,
    },
    "match-two-locked-blue": {
        pips: orange(2, { side: Side.Blue, ownAt: 1 }),
        isBallMarked: true,
        mate: null,
        boost: 0.48,
        lift: 0.3,
        setKey: set(SetKeyState.Locked),
        serving: Side.Blue,
    },
    "match-third": {
        pips: orange(3, { flashAt: 1 }),
        isBallMarked: true,
        mate: { mode: MateMode.Dim, ...kai },
        boost: 0.44,
        lift: 0.2,
        setKey: set(SetKeyState.Locked),
    },
    "match-crossed": {
        pips: {
            side: Side.Blue,
            used: 0,
            total: 3,
            isLast: false,
            isFull: false,
        },
        isBallMarked: false,
        mate: { mode: MateMode.Dim, ...kai },
        boost: 0.6,
        lift: 0.8,
        setKey: set(SetKeyState.Ready),
    },
    "match-serve-other": {
        pips: null,
        isBallMarked: false,
        mate: null,
        boost: 1,
        lift: 1,
        setKey: set(SetKeyState.Ready),
        points: { [Side.Orange]: 5, [Side.Blue]: 4 },
        serving: Side.Blue,
    },
    "match-4-framed": {
        pips: orange(1, { ownAt: 0 }),
        isBallMarked: true,
        mate: { mode: MateMode.Must, x: -300, y: 560 },
        boost: 0.3,
        lift: 0.64,
        setKey: set(SetKeyState.Locked),
        isArrowFramed: true,
    },
    "match-8a": {
        pips: null,
        isBallMarked: false,
        mate: null,
        boost: 1,
        lift: 1,
        setKey: set(SetKeyState.Ready),
        moment: {
            kind: "point",
            side: Side.Orange,
            scorer: "KAI",
            words: "scored",
            slab: "POINT",
        },
        points: { [Side.Orange]: 5, [Side.Blue]: 3 },
    },
    "match-you-scored": {
        pips: null,
        isBallMarked: false,
        mate: null,
        boost: 1,
        lift: 1,
        setKey: set(SetKeyState.Ready),
        moment: {
            kind: "point",
            side: Side.Orange,
            scorer: "You",
            words: "scored",
            slab: "POINT",
        },
        points: { [Side.Orange]: 5, [Side.Blue]: 3 },
    },
    "match-8b": {
        pips: null,
        isBallMarked: false,
        mate: null,
        boost: 1,
        lift: 1,
        setKey: set(SetKeyState.Ready),
        moment: {
            kind: "serve",
            words: "YOUR SERVE",
            count: 3,
            call: null,
        },
        points: { [Side.Orange]: 5, [Side.Blue]: 3 },
    },
    "match-serve-clock": {
        pips: null,
        isBallMarked: false,
        mate: null,
        boost: 1,
        lift: 1,
        setKey: set(SetKeyState.Ready),
        moment: {
            kind: "serve",
            words: "YOUR SERVE",
            count: null,
            call: null,
        },
        points: { [Side.Orange]: 5, [Side.Blue]: 3 },
        center: { ...readClock(CenterKind.Serve, 7), isServe: true },
    },
    "match-side-clock": {
        pips: orange(1),
        isBallMarked: false,
        mate: { mode: MateMode.Plain, ...kai },
        boost: 0.62,
        lift: 0.4,
        setKey: set(SetKeyState.Ready),
        center: { label: "", value: ":10", isUrgent: false },
    },
    "match-point-match": {
        pips: orange(2),
        isBallMarked: false,
        mate: { mode: MateMode.Dim, ...kai },
        boost: 0.7,
        lift: 0.52,
        setKey: set(SetKeyState.Ready),
        points: { [Side.Orange]: 6, [Side.Blue]: 5 },
        center: {
            label: "TO",
            value: "7",
            isUrgent: false,
            isMatchPoint: true,
        },
    },
    "match-final": {
        pips: null,
        isBallMarked: false,
        mate: null,
        boost: 1,
        lift: 1,
        setKey: set(SetKeyState.Ready),
        moment: {
            kind: "point",
            side: Side.Orange,
            scorer: "You",
            words: "scored",
            slab: "MATCH",
        },
        points: { [Side.Orange]: 7, [Side.Blue]: 5 },
        serving: null,
        center: { label: "TO", value: "7", isUrgent: false },
    },
    "match-point-serve": {
        pips: null,
        isBallMarked: false,
        mate: null,
        boost: 1,
        lift: 1,
        setKey: set(SetKeyState.Ready),
        moment: {
            kind: "serve",
            words: "YOUR SERVE",
            count: 1,
            call: { words: "MATCH POINT", isGold: true },
        },
        points: { [Side.Orange]: 6, [Side.Blue]: 5 },
        center: {
            label: "TO",
            value: "7",
            isUrgent: false,
            isMatchPoint: true,
        },
    },
    "match-count": {
        pips: null,
        isBallMarked: false,
        mate: null,
        boost: 1,
        lift: 1,
        setKey: set(SetKeyState.Ready),
        moment: {
            kind: "count",
            beat: "3",
            serve: { side: Side.Orange, words: "YOUR SERVE" },
        },
        points: { [Side.Orange]: 0, [Side.Blue]: 0 },
    },
    "match-count-other": {
        pips: null,
        isBallMarked: false,
        mate: null,
        boost: 1,
        lift: 1,
        setKey: set(SetKeyState.Ready),
        moment: {
            kind: "count",
            beat: "2",
            serve: { side: Side.Blue, words: "BLUE SERVES" },
        },
        points: { [Side.Orange]: 0, [Side.Blue]: 0 },
        serving: Side.Blue,
    },
    "match-count-mate": {
        pips: null,
        isBallMarked: false,
        mate: null,
        boost: 1,
        lift: 1,
        setKey: set(SetKeyState.Ready),
        moment: {
            kind: "count",
            beat: "1",
            serve: { side: Side.Orange, words: "KAI SERVES" },
        },
        points: { [Side.Orange]: 0, [Side.Blue]: 0 },
    },
    "match-go": {
        pips: null,
        isBallMarked: false,
        mate: null,
        boost: 1,
        lift: 1,
        setKey: set(SetKeyState.Ready),
        moment: { kind: "count", beat: goBeat, serve: null },
        points: { [Side.Orange]: 0, [Side.Blue]: 0 },
        center: { ...readClock(CenterKind.Serve, 8), isServe: true },
    },
    "match-waiting": {
        pips: null,
        isBallMarked: false,
        mate: null,
        boost: 1,
        lift: 1,
        setKey: set(SetKeyState.Ready),
        moment: { kind: "waiting" },
        points: { [Side.Orange]: 0, [Side.Blue]: 0 },
    },
    "match-win-by": {
        pips: null,
        isBallMarked: false,
        mate: null,
        boost: 1,
        lift: 1,
        setKey: set(SetKeyState.Ready),
        moment: {
            kind: "serve",
            words: null,
            count: null,
            call: { words: "WIN BY 2", isGold: false },
        },
        points: { [Side.Orange]: 6, [Side.Blue]: 6 },
        serving: Side.Blue,
        center: { label: "TO", value: "8", isUrgent: false },
    },
};

const ballPose: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};
const matePose: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};

export function MatchProof({ state }: { state: MatchProofState }) {
    const world = useWorld();
    //  The crossed ball only where the look's switch draws it in a match.
    const isMarkOn = useWorldRead(
        (read) => readTuning(read).touchBallMark === 1,
    );
    const fixture = {
        ...fixtures[state],
        isBallMarked: fixtures[state].isBallMarked && isMarkOn,
    };
    const parts = useRef<CourtParts>({
        badge: null,
        mate: null,
        edge: null,
        foes: [],
    }).current;

    useFrame(({ camera, size }) => {
        const unit = Math.max(0.75, size.height / 1080);
        const inset = Math.max(0, (size.width - (size.height * 16) / 9) / 2);
        const ball = findBall(world);
        let badge: { x: number; y: number } | null = null;
        if (
            fixture.isBallMarked &&
            ball &&
            readDrawnPose(world, ball, ballPose)
        ) {
            camera.updateMatrixWorld();
            const centre = readScreenPoint(ballPose.position, camera, size);
            badge = placeBallMark({
                x: centre.x,
                y: centre.y,
                extents: readBallOutline(
                    ballPose.position,
                    readTuning(world).ballRadius,
                    camera,
                    size,
                ),
                unit,
                badge: Math.max(28 * unit, 22),
                width: size.width,
                height: size.height,
                peakScale: readTuning(world).touchAlertScale,
            });
        }
        placeMark(parts.badge, badge);
        //  The live teammate's car where a match seats one, else the
        //  still's place for it.
        const teammate = fixture.mate && readLocalMatch(world)?.teammate;
        let mate: ScreenPoint | null = fixture.mate && {
            x: inset + fixture.mate.x * unit,
            y: fixture.mate.y * unit,
            isBehind: false,
        };
        if (teammate && readDrawnPose(world, teammate, matePose)) {
            camera.updateMatrixWorld();
            matePose.position.y += pillHeight;
            mate = readScreenPoint(matePose.position, camera, size);
        }
        //  The framed alternative places the arrow in the frame's own
        //  pixels, then moves it back by the frame's inset.
        const frame = fixture.isArrowFramed ? inset : 0;
        const framed =
            mate &&
            placeEdgeArrow({
                ...mate,
                x: mate.x - frame,
                width: size.width - 2 * frame,
                height: size.height,
                unit,
            });
        const arrow = framed && { ...framed, x: framed.x + frame };
        placeMark(parts.mate, arrow ? null : mate);
        placeEdgeMark(parts.edge, arrow);
    });

    return (
        <Hud>
            <Text as="div" className="ss-proof">
                <Text as="div" className="ss-hud ss-match-frame">
                    <ScoreBlock
                        points={
                            fixture.points ?? {
                                [Side.Orange]: 4,
                                [Side.Blue]: 3,
                            }
                        }
                        serving={
                            fixture.serving === undefined
                                ? Side.Orange
                                : fixture.serving
                        }
                        scoring={
                            fixture.moment?.kind === "point"
                                ? fixture.moment.side
                                : null
                        }
                        center={
                            fixture.center ?? {
                                label: "TO",
                                value: "7",
                                isUrgent: false,
                            }
                        }
                        pips={fixture.pips}
                    />
                    <Moment moment={fixture.moment ?? null} />
                    <MeterPlate
                        boost={fixture.boost}
                        lift={fixture.lift}
                        setKey={fixture.setKey}
                    />
                </Text>
                <Text as="div" className="ss-hud ss-match-world">
                    <CourtMarksView
                        ball={
                            fixture.isBallMarked
                                ? {
                                      x: 0,
                                      y: 0,
                                      isAlert: fixture.isAlert ?? false,
                                  }
                                : null
                        }
                        mate={
                            fixture.mate && {
                                x: 0,
                                y: 0,
                                mode: fixture.mate.mode,
                            }
                        }
                        edge={null}
                        name="KAI"
                        team={Side.Orange}
                        parts={parts}
                    />
                </Text>
            </Text>
        </Hud>
    );
}
