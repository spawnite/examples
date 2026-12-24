import {
    Hud,
    Icon,
    InputKind,
    InputPrompt,
    InputType,
    Panel,
    PanelVariant,
    readGameSeconds,
    Slot,
    Text,
    TransformTrait,
    useCoarsePointer,
    usePreferredInput,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import { sendCommand } from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { ChevronsUp } from "lucide-react";
import {
    AnimatePresence,
    domAnimation,
    LazyMotion,
    m,
    type Transition,
} from "motion/react";
import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { farm } from "./farm.plugin";
import { farmerSpeeds } from "./farmer";
import { findPlayersCharacter } from "./guide";
import { GuideMoment, isMomentWaiting } from "./moments";
import { moveCapSets, moveLesson, type MoveCaps } from "./moveLesson";
import { CoachBox } from "./CoachBox";
import { OpeningVeil, type VeilHole } from "./OpeningVeil";
import { farmPromptClass } from "./prompt";

/** Seconds of game time between the title leaving and the coach, so the
 *  card shrinks away before the controls grow, the glade veiled
 *  throughout. */
const coachWaitSeconds = 0.4;

/** Where the coach stands. */
enum CoachPhase {
    /** Not waiting. */
    Hidden = "hidden",
    /** The title stands, with the coach's veil already behind it. */
    Title = "title",
    /** The beat after the title, the glade still veiled. */
    Waiting = "waiting",
    Shown = "shown",
    /** The player has walked its metres, so its end is sent. */
    Over = "over",
}

/** The face the coach shows, by the input in hand. */
enum CoachFace {
    Keys = "keys",
    Pad = "pad",
    Stick = "stick",
}

const grow = { type: "spring", duration: 0.35, bounce: 0.2 } as const;

/** The coach's shrink as it leaves, quicker than its grow, so it is out
 *  of the way as soon as the player moves. */
const shrink = { duration: 0.15, ease: "easeIn" } as const;

/** Where each piece of the coach shrinks to as it leaves. */
const gone = { scale: 0, transition: shrink };

/** A ghost knob's push forward and back, on the touch stick and the
 *  pad's. */
const push: Transition = {
    duration: 1.6,
    times: [0, 0.35, 0.65, 1],
    ease: "easeInOut",
    repeat: Infinity,
    repeatDelay: 0.3,
};

/** A move between two reads faster than this, in metres a second of game
 *  time, is a spawn or a teleport rather than steps, so the walk leaves it
 *  out. Twice the run, which no walk nears. By speed and not by length,
 *  since several steps can pass between two reads: a quarter of a second
 *  of the run is a whole metre. */
const jumpSpeed = farmerSpeeds.run * 2;

/** The coach's walk: the game second it started, the game second and the
 *  character's place at the last read, and the metres walked since. */
interface CoachWalk {
    at: number;
    readAt: number;
    x: number;
    z: number;
    walked: number;
}

//  The lesson stands over the movement control, with the glade veiled
//  round it: the keys on a keyboard, the left stick on a pad and the
//  stick on a touch screen, each pushed forward, by the input the player
//  last used, so it follows a pad picked up mid-lesson.
/** The movement controls on a new glade: the glade is veiled from the
 *  title on, and once the title has left the lesson stands over the
 *  movement control for the input in hand, until the player has walked
 *  `moveLesson.walkMetres` from where it showed, which ends it for good.
 *  The veil takes no press. */
export function MoveCoach() {
    const world = useWorld();
    const inputType = usePreferredInput();
    //  The engine draws its touch stick only on a coarse pointer, so a tap
    //  on a touch laptop's screen keeps the keys, which still move it.
    const isStickShown = useCoarsePointer();
    //  Game time, so a paused menu holds the coach with the world.
    const walkRef = useRef<CoachWalk | null>(null);
    const phase = useWorldRead(() => {
        if (!isMomentWaiting(world, GuideMoment.Run)) {
            walkRef.current = null;
            return CoachPhase.Hidden;
        }
        if (isMomentWaiting(world, GuideMoment.Title)) {
            walkRef.current = null;
            return CoachPhase.Title;
        }
        const position =
            findPlayersCharacter(world)?.get(TransformTrait)?.position;
        if (!position) return CoachPhase.Hidden;
        const now = readGameSeconds(world);
        walkRef.current ??= {
            at: now,
            readAt: now,
            x: position.x,
            z: position.z,
            walked: 0,
        };
        const walk = walkRef.current;
        //  The straight lines between reads, summed, so a turn back still
        //  counts. A turn between two reads is cut short, which the lesson
        //  can bear: it asks for a step or two. A walk that must be exact
        //  adds up in a system, as `moveLesson` says.
        const step = Math.hypot(position.x - walk.x, position.z - walk.z);
        const longest = jumpSpeed * (now - walk.readAt);
        //  The walk counts from where the coach shows, so the read that
        //  first shows it adds nothing: its steps came before.
        const wasShown = walk.readAt - walk.at >= coachWaitSeconds;
        walk.readAt = now;
        walk.x = position.x;
        walk.z = position.z;
        if (now - walk.at < coachWaitSeconds) return CoachPhase.Waiting;
        if (wasShown && step < longest) walk.walked += step;
        return walk.walked < moveLesson.walkMetres
            ? CoachPhase.Shown
            : CoachPhase.Over;
    });
    useEffect(() => {
        if (phase !== CoachPhase.Over) return;
        void sendCommand(world, farm.commands.endCue, {
            moment: GuideMoment.Run,
        });
    }, [phase, world]);
    const face =
        inputType === InputType.Touch && isStickShown
            ? CoachFace.Stick
            : inputType === InputType.Gamepad
              ? CoachFace.Pad
              : CoachFace.Keys;
    const findHole = useCallback(() => findOpeningHole(face), [face]);
    const isVeiled =
        phase === CoachPhase.Title ||
        phase === CoachPhase.Waiting ||
        phase === CoachPhase.Shown;
    return (
        <Hud>
            <LazyMotion features={domAnimation}>
                <AnimatePresence>
                    {isVeiled && (
                        //  One veil from the title through the controls, so
                        //  the glade stays blurred across the beat. The
                        //  title's card holds the hole until it has shrunk
                        //  away, which outlasts the beat.
                        <OpeningVeil key="veil" findHole={findHole} />
                    )}
                </AnimatePresence>
                <AnimatePresence>
                    {phase === CoachPhase.Shown &&
                        (face === CoachFace.Stick ? (
                            <StickCoach key="stick" />
                        ) : face === CoachFace.Pad ? (
                            <PadCoach key="pad" />
                        ) : (
                            <KeysCoach key="keys" />
                        ))}
                </AnimatePresence>
            </LazyMotion>
        </Hud>
    );
}

const move = characters.inputs.move;

/** The label the engine's move stick carries, which names its element. */
const stickLabel =
    move.kind === InputKind.Vector ? move.touch?.label : undefined;

//  ponytail: the engine names no handle to where it draws a declared
//  stick, so the coach finds the move stick's element by the label the
//  engine gives it, `role="application"` and `aria-label`. A stick a game
//  relabels or restyles still reads; one the engine stops labelling does
//  not, and the coach then draws nothing. A ref or a box from the
//  engine's touch controls, such as a `useTouchControlBox(input)`, lifts
//  it.
const findStick = () =>
    stickLabel === undefined
        ? null
        : document.querySelector(
              `[role="application"][aria-label="${CSS.escape(stickLabel)}"]`,
          );

/** The stick's knob's width as a share of the stick, and its travel from
 *  the centre to the edge as a share of its own width: the ui's knob is
 *  `size-14` in a `size-32` ring. */
const knob = { width: 14 / 32, travel: (32 - 14) / 2 / 14 };

/** On a touch screen: the stick kept sharp through the veil, a ghost of
 *  its knob pushed forward and back, and the action's name over it. */
function StickCoach() {
    //  Up the screen, the way the character moves forward.
    const reach = `${-knob.travel * moveLesson.knobReach * 100}%`;
    return (
        <CoachBox findTarget={findStick}>
            <m.div
                data-coach-knob
                aria-hidden
                className="absolute top-1/2 left-1/2 aspect-square -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/90 bg-white/35 shadow-[0_0_16px_rgb(255_241_207/0.7)]"
                style={{ width: `${knob.width * 100}%` }}
                initial={{ scale: 0 }}
                animate={{ scale: 1, y: ["0%", reach, reach, "0%"] }}
                exit={gone}
                transition={{ scale: grow, y: push }}
            />
            <m.div
                className="absolute bottom-full left-1/2 mb-4 -translate-x-1/2"
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                exit={gone}
                transition={grow}
                style={{ originY: 1 }}
            >
                <LessonLabel />
            </m.div>
        </CoachBox>
    );
}

/** The pad's stick ring and its knob, in pixels: the knob travels the
 *  lesson's share of the way from the ring's centre to its edge. */
const padStick = { ring: 64, knob: 36 };
const padReach = (-(padStick.ring - padStick.knob) / 2) * moveLesson.knobReach;

//  Held forward rather than moving, so the stick reads as pushed in any
//  one frame: it is a picture of the pad's stick, where the touch coach's
//  ghost moves over the stick the thumb uses.
/** On a gamepad: a picture of the left stick, its knob, which carries the
 *  engine's glyph for the move's stick, held forward. */
function PadCoach() {
    return (
        <CoachPlate face={CoachFace.Pad}>
            <m.span
                data-coach-pad
                className="grid shrink-0 place-items-center rounded-full border-2 border-[#f3e6c8]/60 bg-[#1a0f08]/40"
                style={{ width: padStick.ring, height: padStick.ring }}
            >
                <m.span
                    data-coach-knob
                    className="grid place-items-center rounded-full bg-[#ffd166] shadow-[0_0_10px_#ffd166]"
                    style={{
                        width: padStick.knob,
                        height: padStick.knob,
                        y: padReach,
                    }}
                >
                    <InputPrompt
                        input={move}
                        className="bg-transparent text-[#2a1a10]"
                    />
                </m.span>
            </m.span>
        </CoachPlate>
    );
}

/** On a keyboard: each set of the movement keys as caps, W A S D and the
 *  arrows by default, each set's forward key lit. */
function KeysCoach() {
    return (
        <CoachPlate face={CoachFace.Keys}>
            {moveCapSets.map((caps) => (
                <KeyCaps key={caps.up} caps={caps} />
            ))}
        </CoachPlate>
    );
}

/** What `CoachPlate` takes: the picture of the control it teaches. */
interface CoachPlateProps {
    face: CoachFace;
    children: ReactNode;
}

//  The keys and the pad's stick are pictures of a control with no place
//  on the screen, so they stand where the eye already is: a little under
//  the character, who stands at the screen's centre, clear of the title
//  above it and the thought's line at the bottom. A touch's stick is a
//  real control, so its coach stands over it instead.
/** The plate a control's picture and the lesson stand on, in the middle
 *  of the screen under the character, growing from its centre, sharp
 *  through the veil. */
function CoachPlate({ face, children }: CoachPlateProps) {
    return (
        <Panel
            slot={Slot.Center}
            variant={PanelVariant.Bare}
            className="translate-y-[18vh]"
        >
            {/*  As wide as its caps, past the middle slot's third of the
                screen where it must, since the caps' columns would squeeze
                to nothing inside it; on a screen narrower than the row, the
                key sets and the label wrap whole. */}
            <m.div
                data-coach-plate={face}
                className={`${farmPromptClass} flex w-max max-w-[calc(100vw-1rem)] flex-wrap items-center justify-center gap-3 px-3 py-2`}
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                exit={gone}
                transition={grow}
            >
                {children}
                <LessonLabel />
            </m.div>
        </Panel>
    );
}

/** The hole the veil keeps clear for `face`: the glade's title card,
 *  standing or shrinking away, then the face's control. A plate is found
 *  by its face, since a plate leaving on a switch of input stays in the
 *  page while the next grows, and one switched back to is the same
 *  element again. */
function findOpeningHole(face: CoachFace): VeilHole | null {
    const card = document.querySelector("[data-glade-title]");
    if (card) return { element: card, isRound: false };
    const control =
        face === CoachFace.Stick
            ? findStick()
            : document.querySelector(`[data-coach-plate="${face}"]`);
    return control && { element: control, isRound: face === CoachFace.Stick };
}

/** What `KeyCaps` takes: one set of the movement keys' caps. */
interface KeyCapsProps {
    caps: MoveCaps;
}

/** One set of movement keys as a keyboard lays them, forward lit. */
function KeyCaps({ caps }: KeyCapsProps) {
    return (
        <m.span className="grid shrink-0 grid-cols-3 gap-0.5">
            <KeyCap cap={caps.up} isLit className="col-start-2" />
            <KeyCap cap={caps.left} className="col-start-1" />
            <KeyCap cap={caps.down} />
            <KeyCap cap={caps.right} />
        </m.span>
    );
}

/** The action's name, the loudest thing on the coach, after its sign. */
function LessonLabel() {
    return (
        <m.span className="flex items-center gap-1 text-[#ffd166] drop-shadow-[0_2px_0_#1a0f08]">
            <Icon name={ChevronsUp} className="size-7 text-inherit" />
            <Text size="xl" className="font-bold text-inherit">
                {moveLesson.label}
            </Text>
        </m.span>
    );
}

/** What `KeyCap` takes: the cap's text, whether it is lit,
 *  and classes merged over the cap's. */
interface KeyCapProps {
    cap: string;
    isLit?: boolean;
    className?: string;
}

/** A key's cap, lit gold when it moves the character forward. */
function KeyCap({ cap, isLit = false, className = "" }: KeyCapProps) {
    return (
        <m.kbd
            data-lit={isLit ? "" : undefined}
            className={`min-w-6 rounded px-1.5 text-center text-sm font-bold ${isLit ? "bg-[#ffd166] text-[#2a1a10] shadow-[0_0_10px_#ffd166]" : "bg-[#f3e6c8]/70 text-[#3a2a18]"} ${className}`}
        >
            {cap}
        </m.kbd>
    );
}
