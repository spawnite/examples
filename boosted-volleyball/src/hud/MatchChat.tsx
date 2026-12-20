import {
    engineActions,
    Hud,
    Panel,
    Slot,
    Text,
    TextChat,
    TextChatMessageKind,
    type TextChatMessageProps,
    useCoarsePointer,
    useWorldRead,
} from "@spawnite/engine";
import {
    createQuery,
    findController,
    NetworkIdTrait,
    readEach,
    type World,
} from "@spawnite/engine/core";
import { findBall, RallyTrait } from "../ball/ball";
import { readPrivateLeave } from "../lobby/privateLeave";
import { PracticeActivity, readPracticeActivity } from "../practice/activity";
import { findMatchEntity, MatchTrait } from "../rules/matchState";
import { SideTrait, type Side } from "../rules/sides";
import { teamClass } from "./teams";
import { useIsPad } from "./home/HintBar";
import { InputGlyph, KeyCap } from "./kit/glyphs";
import { isRallyLive } from "./match/matchMarks";
import { isLocalDriver } from "./PlayCursor";

//  The pane inside the 16:9 frame on an ultrawide screen, as the gauge
//  is, and an idle field with no box of its own: the hint alone shows
//  until the player opens the chat.
const chatLook = [
    //  The results lift it over their rail: results.css.
    "ss-chat-pane font-menu",
    "ml-(--ss-frame-inset)",
    "[&_input]:rounded-none [&_input]:border-transparent [&_input]:bg-transparent",
].join(" ");

/** Where the chat stands, for its classes. */
export interface ChatLookState {
    /** The player drives, so a press belongs to the car. */
    isDriving: boolean;
    /** The device's pointer is a finger, so the engine draws the phone's
     *  chat window, which a tap opens and types in. */
    isCoarse: boolean;
}

/** The chat's classes: while the player drives, between points too, the
 *  desktop's unfocused field and messages let the pointer through to the
 *  court. The page takes the mouse back on the first press there after
 *  Resume, so that press has to reach the car, wherever the hidden cursor
 *  stands. The chat key still opens it. The phone's window keeps every
 *  tap. */
export function readChatLook({ isDriving, isCoarse }: ChatLookState) {
    return isDriving && !isCoarse
        ? `${chatLook} [&_input:not(:focus)]:pointer-events-none [&:not(:focus-within)_button]:pointer-events-none`
        : chatLook;
}

/** Whether the chat's idle hint shows: never over a live rally, never
 *  on the flight course, a run alone against the clock, and only with no
 *  pad in hand, since the chat's key has no pad button to draw. The chat
 *  key still opens it. */
export function isChatHintShown({
    isLive,
    isOnCourse,
    isPad,
}: {
    isLive: boolean;
    isOnCourse: boolean;
    isPad: boolean;
}): boolean {
    return !isLive && !isOnCourse && !isPad;
}

/** Whether the flight course runs on the page. */
function readIsOnCourse(world: World) {
    return (
        readPracticeActivity(world).activity === PracticeActivity.FlightCourse
    );
}

/** Whether a match's rally is live on the page. */
function readIsRallyLive(world: World) {
    return (
        !readPrivateLeave(world).isOnMenu &&
        isRallyLive({
            matchPhase: findMatchEntity(world)?.get(MatchTrait)?.phase ?? null,
            rallyPhase: findBall(world)?.get(RallyTrait)?.phase ?? null,
        })
    );
}

const seats = createQuery(SideTrait);

/** Chat identifies a sender by the room key, even if two names match.
 *  Lobby players and drivers without a seat have no team color. */
export function readChatSide(world: World, sender: string | null): Side | null {
    if (sender === null) return null;
    let side: Side | null = null;
    readEach(world, seats, ([seat], car) => {
        const driver = findController(world, car);
        if (driver?.get(NetworkIdTrait)?.id === sender) side = seat.side;
    });
    return side;
}

/** Only the line is the game's. TextChat still owns filtering, the
 *  message's action menu and the report form. */
function ChatLine({ message }: TextChatMessageProps) {
    const side = useWorldRead((world) => readChatSide(world, message.sender));
    if (message.kind === TextChatMessageKind.System)
        return (
            <Text className="ss-chat-line">
                <Text as="strong">System </Text>
                {message.parts
                    ? message.parts.map((part, index) =>
                          "entity" in part ? (
                              <Text as="strong" key={index}>
                                  {part.name}
                              </Text>
                          ) : (
                              <Text
                                  key={index}
                                  style={{
                                      color: part.color,
                                      fontWeight: part.bold ? 800 : undefined,
                                  }}
                              >
                                  {part.text}
                              </Text>
                          ),
                      )
                    : message.text}
            </Text>
        );
    return (
        <Text className="ss-chat-line">
            <Text as="strong" className={side ? teamClass[side] : undefined}>
                {message.senderName}
                {message.kind === TextChatMessageKind.Npc ? " NPC" : ""}:
            </Text>{" "}
            {message.text}
        </Text>
    );
}

/** The room's chat at the bottom left, in a Hud, since the court's views
 *  draw in the canvas and TextChat draws HTML where it stands. Idle, it
 *  shows a quiet hint on the HUD's plate, the chat key's cap and the
 *  word, between points and off the match, and nothing while a rally is
 *  live; the log stays off the play until a message comes or the player
 *  opens it. */
export function MatchChat() {
    const isLive = useWorldRead(readIsRallyLive);
    const isDriving = useWorldRead(isLocalDriver);
    const isOnCourse = useWorldRead(readIsOnCourse);
    const isCoarse = useCoarsePointer();
    const isPad = useIsPad();
    return (
        <Hud>
            {!isCoarse && (
                <Panel slot={Slot.BottomLeft} className="ss-k ss-chat-keys">
                    <Text className="ss-k-hint">
                        <KeyCap code="Enter" className="ss-k-cap" /> Send
                    </Text>
                    <Text className="ss-k-hint">
                        <KeyCap code="Escape" className="ss-k-cap" /> Cancel
                    </Text>
                </Panel>
            )}
            <TextChat
                message={ChatLine}
                className={readChatLook({ isDriving, isCoarse })}
                idleMessages={0}
                idleHint={
                    !isChatHintShown({ isLive, isOnCourse, isPad }) ? null : (
                        <Text className="ss-hud ss-chat-hint">
                            <InputGlyph input={engineActions.textChat} /> Chat
                        </Text>
                    )
                }
            />
        </Hud>
    );
}
