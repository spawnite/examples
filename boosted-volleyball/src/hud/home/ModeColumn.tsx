import {
    Button,
    ButtonVariant,
    FocusEdge,
    FocusGroup,
    Text,
} from "@spawnite/engine";
import {
    HomeMode,
    readClosedReason,
    type HomeColumn,
    type HomeModeButton,
} from "../../lobby/homeModes";
import { MainButton, MainState, MenuRow, Plate, PlateKind } from "../kit/menu";
import { menuWords } from "../../lobby/menuContent";
import { PartyAskKind, usePartyAsk } from "../party/partyAsk";
import { withModifiers } from "./modifiers";
import { privateWords } from "../../lobby/homeContent";

//  The home's mode column on the menus' kit: Quick Play as the page's main
//  button in the first slot, every other mode a row, and a closed one's
//  line saying why. With the pointer off the controls the primary takes
//  gold. A member can practice while the leader picks the match.

/** The class on a mode's slot, such as `is-mode-learn`, which the focus
 *  finds a mode's button by. */
export function modeClass(mode: HomeMode): string {
    return `is-mode-${mode}`;
}

/** The class of the leader's Remove beside Quick Play, which no
 *  first focus takes: it removes a friend. */
export const awayRemoveClass = "ss-modes-remove";

/** The selector of `mode`'s own button inside the column, never the
 *  Remove beside it. */
export function modeButtonSelector(mode: HomeMode): string {
    return `.ss-mode-slot.${modeClass(mode)} button:not(.${awayRemoveClass})`;
}

/** The strip explains a search. Other waits belong on Quick Play itself. */
export interface CasualMain {
    state: MainState.Ready | MainState.Muted;
    reason?: string;
}

/** Quick Play's main button for `column`. */
export function readCasualMain(column: HomeColumn): CasualMain {
    const casual = column.buttons.find(
        (button) => button.mode === HomeMode.Casual,
    );
    if (casual === undefined || casual.isEnabled)
        return { state: MainState.Ready };
    if (column.buttons.some((button) => button.isSearched))
        return { state: MainState.Muted };
    return {
        state: MainState.Muted,
        reason: readClosedReason(column, HomeMode.Casual) ?? undefined,
    };
}

/** What a row's line says: a closed row's reason, else its own line,
 *  which holds the cap or the block where it is locked, or null where it
 *  says nothing. The searched row keeps its own, so the strip alone holds
 *  the search's words. A wait that Quick Play already explains appears
 *  only once. Both queues show a size limit as a tag. */
export function readRowLine(
    button: HomeModeButton,
    casual: CasualMain,
): string | null {
    const isClosed = !button.isEnabled && !button.isSearched;
    const line = (isClosed ? button.reason : null) ?? button.line;
    return line === casual.reason ? null : line;
}

/** The leader's Remove beside Quick Play, next to the wait for a
 *  member to reconnect: the same ask as Remove under the member's car,
 *  where the eye already is. */
function AwayRemove({ away }: { away: { id: string; name: string } }) {
    const openAsk = usePartyAsk((ask) => ask.openAsk);
    const label = `${menuWords.remove} ${away.name}`;
    return (
        <Button
            variant={ButtonVariant.Plain}
            className={awayRemoveClass}
            label={label}
            onPress={() =>
                openAsk({
                    kind: PartyAskKind.Remove,
                    targetId: away.id,
                    targetName: away.name,
                })
            }
        >
            {label}
        </Button>
    );
}

/** One mode's button in its slot. The slot carries the mode's class and
 *  its state for the focus code, and draws nothing itself. */
function ModeSlot({
    button,
    casual,
    isSearching,
    away,
    onPress,
}: {
    button: HomeModeButton;
    casual: CasualMain;
    isSearching: boolean;
    away: { id: string; name: string } | null;
    onPress: (mode: HomeMode) => void;
}) {
    //  The searched row stays open to the focus, so the search reads on
    //  it, and its press does nothing: the strip holds Cancel.
    const press = () => {
        if (button.isEnabled) onPress(button.mode);
    };
    const isCasual = button.mode === HomeMode.Casual;
    const line = isCasual
        ? button.tag
            ? undefined
            : casual.reason
        : (readRowLine(button, casual) ?? undefined);
    return (
        <Text
            as="div"
            className={withModifiers(`ss-mode-slot ${modeClass(button.mode)}`, {
                primary: button.isPrimary,
                off: !button.isEnabled,
            })}
        >
            {isCasual && !casual.reason ? (
                <MainButton
                    label={button.label}
                    state={casual.state}
                    onPress={press}
                />
            ) : (
                <MenuRow
                    title={button.label}
                    line={line}
                    tag={button.tag ?? undefined}
                    isSearched={button.isSearched}
                    //  The rows a search closes go quiet, so the strip and
                    //  the searched row read first.
                    isDimmed={
                        isSearching && !button.isEnabled && !button.isSearched
                    }
                    isMuted={!button.isEnabled && !button.isSearched}
                    onPress={press}
                />
            )}
            {isCasual && away && <AwayRemove away={away} />}
        </Text>
    );
}

/** The column for `column`, with its notice above the first slot. */
export function ModeColumn({
    column,
    onPress,
}: {
    column: HomeColumn;
    onPress: (mode: HomeMode) => void;
}) {
    const isSearching = column.buttons.some((button) => button.isSearched);
    const casual = readCasualMain(column);
    // A shared notice belongs on just one row.
    const party = column.memberParty;
    const notice =
        party || casual.reason === column.notice ? null : column.notice;
    const buttons = party
        ? column.buttons.filter(
              ({ mode }) =>
                  mode === HomeMode.Practice || mode === HomeMode.Learn,
          )
        : column.buttons;
    return (
        <Text as="nav" className="ss-modes" aria-label="Modes">
            {party && (
                <Plate kind={PlateKind.Inform} className="ss-member-party">
                    <Text className="ss-member-name">{party.title}</Text>
                    <Text>{party.status}</Text>
                </Plate>
            )}
            {notice ? (
                <Plate kind={PlateKind.Inform} className="ss-modes-notice">
                    {notice}
                </Plate>
            ) : null}
            <FocusGroup
                edges={{
                    left: FocusEdge.Stop,
                    right: FocusEdge.Stop,
                    down: FocusEdge.Stop,
                }}
            >
                {buttons.map((button) => (
                    <ModeSlot
                        key={button.mode}
                        button={button}
                        casual={casual}
                        isSearching={isSearching}
                        away={column.away ?? null}
                        onPress={onPress}
                    />
                ))}
                {party && (
                    <MenuRow
                        title={privateWords.leaveParty}
                        onPress={() =>
                            usePartyAsk
                                .getState()
                                .openAsk({ kind: PartyAskKind.LeaveParty })
                        }
                    />
                )}
            </FocusGroup>
        </Text>
    );
}
