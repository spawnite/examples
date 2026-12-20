import { Image, Text } from "@spawnite/engine";
import { useState, type ReactNode } from "react";
import { DrillKind } from "../../practice/drillKind";
import { Side } from "../../rules/sides";
import { posters, TileExtra } from "../practice/tileKind";
import {
    BarPlate,
    SettingsButton,
    HeadingRole,
    KeyHints,
    MainButton,
    MainState,
    MenuFrame,
    MenuHeading,
    MenuLine,
    MenuPress,
    MenuRow,
    Plate,
    PlateKind,
    QuestionPlate,
    QuietButton,
    SegmentForm,
    Segmented,
    Tile,
    TileSize,
    type SegmentOption,
} from "../kit/menu";

//  The menus' kit page, development only: every part in every state over
//  the lobby's scene. Nothing here takes the focus, so each sample shows
//  the state it names.

const noop = () => undefined;

const sides: readonly SegmentOption<Side>[] = [
    { value: Side.Orange, label: "Orange", swatch: "var(--ss-orange)" },
    { value: Side.Blue, label: "Blue", swatch: "var(--ss-blue)" },
];

enum Skill {
    Rookie = "rookie",
    Casual = "casual",
    Pro = "pro",
}

const skills: readonly SegmentOption<Skill>[] = [
    { value: Skill.Rookie, label: "Rookie" },
    { value: Skill.Casual, label: "Casual" },
    { value: Skill.Pro, label: "Pro" },
];

/** One sample and the state it shows, named under it. */
function Sample({ name, children }: { name: string; children: ReactNode }) {
    return (
        <Text as="div" className="ss-mk-sample">
            {children}
            <Text className="ss-mk-name">{name}</Text>
        </Text>
    );
}

function Section({
    className,
    children,
}: {
    className: string;
    children: ReactNode;
}) {
    return (
        <Text as="div" className={`ss-mk-section ${className}`}>
            {children}
        </Text>
    );
}

function FullscreenIcon() {
    return (
        <svg viewBox="0 0 20 20" aria-hidden className="ss-mk-icon">
            <path
                d="M2 7V2h5M13 2h5v5M18 13v5h-5M7 18H2v-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
            />
        </svg>
    );
}

/** The kit's controls: the type, the buttons, the plates, the segmented
 *  control, its small forms and the top bar's plates. */
export function MenuKitProof() {
    const [side, setSide] = useState(Side.Orange);
    const [skill, setSkill] = useState(Skill.Casual);
    return (
        <Text as="div" className="ss-k-scope ss-mk-root">
            <MenuFrame className="ss-mk-page">
                <Section className="is-top">
                    <BarPlate
                        label="Fullscreen"
                        icon={<FullscreenIcon />}
                        onPress={noop}
                    />
                    <SettingsButton onPress={noop} />
                    <SettingsButton onPress={noop} showFocus />
                </Section>
                <Section className="is-type">
                    <MenuHeading role={HeadingRole.Hero}>Victory</MenuHeading>
                    <MenuHeading role={HeadingRole.Page}>Training</MenuHeading>
                    <MenuHeading role={HeadingRole.Division}>
                        Gold II
                    </MenuHeading>
                    <MenuHeading role={HeadingRole.Title}>
                        Hanging ball
                    </MenuHeading>
                    <MenuLine>Read the ball off the wall and set it.</MenuLine>
                </Section>
                <Section className="is-main">
                    <Sample name="Main, focused">
                        <MainButton
                            label="Play ranked"
                            onPress={noop}
                            showFocus
                        />
                    </Sample>
                    <Sample name="At rest">
                        <MainButton label="Play ranked" onPress={noop} />
                    </Sample>
                    <Sample name="Locked, with its reason">
                        <MainButton
                            label="Play ranked"
                            state={MainState.Locked}
                            reason="Ranked is offline right now"
                            onPress={noop}
                        />
                    </Sample>
                    <Sample name="Busy">
                        <MainButton
                            label="Starting"
                            state={MainState.Busy}
                            onPress={noop}
                        />
                    </Sample>
                </Section>
                <Section className="is-quiet">
                    <Sample name="Quiet, at rest">
                        <QuietButton label="Back to setup" onPress={noop} />
                    </Sample>
                    <Sample name="Focused">
                        <QuietButton
                            label="Back to lobby"
                            onPress={noop}
                            showFocus
                        />
                    </Sample>
                    <Sample name="Locked">
                        <QuietButton
                            label="Invite"
                            line="Only the leader invites"
                            isLocked
                            onPress={noop}
                        />
                    </Sample>
                </Section>
                <Section className="is-plates">
                    <Sample name="Asks">
                        <QuestionPlate
                            title="Leave the party?"
                            line="You go back to your own lobby. The others stay in the party."
                            safe={{ label: "Stay", onPress: noop }}
                            other={{ label: "Leave party", onPress: noop }}
                            isFocusPlaced={false}
                            showFocus
                        />
                    </Sample>
                    <Sample name="Informs">
                        <Plate kind={PlateKind.Inform}>
                            Searching for Quick Play
                            <Text className="ss-k-digits">0:12</Text>
                        </Plate>
                    </Sample>
                    <Sample name="Plain">
                        <Plate>
                            <MenuLine>
                                2v2, first to 7, only your lobby plays
                            </MenuLine>
                        </Plate>
                    </Sample>
                </Section>
                <Section className="is-controls">
                    <Sample name="Segmented, a side chosen">
                        <Segmented
                            label="Your side"
                            options={sides}
                            value={side}
                            onChange={setSide}
                        />
                    </Sample>
                    <Sample name="Focused">
                        <Segmented
                            label="Bot skill"
                            options={skills}
                            value={skill}
                            onChange={setSkill}
                            showFocus={skill}
                        />
                    </Sample>
                    <Sample name="Read-only">
                        <Segmented
                            label="Bot skill"
                            options={skills}
                            value={Skill.Casual}
                            onChange={noop}
                            readOnly={{ who: "Leader picks" }}
                        />
                    </Sample>
                </Section>
                <Section className="is-small-forms">
                    <Sample name="Stepper">
                        <Segmented
                            label="Your side"
                            options={sides}
                            value={Side.Blue}
                            onChange={noop}
                            form={SegmentForm.Stepper}
                        />
                    </Sample>
                    <Sample name="Stepper, compact, focused">
                        <Segmented
                            label="Bot skill"
                            options={skills}
                            value={Skill.Casual}
                            onChange={noop}
                            form={SegmentForm.Stepper}
                            isCompact
                            showFocus={Skill.Casual}
                        />
                    </Sample>
                    <Sample name="Compact track">
                        <Segmented
                            label="Bot skill"
                            options={skills}
                            value={Skill.Pro}
                            onChange={noop}
                            isCompact
                        />
                    </Sample>
                    <Sample name="Text-only quiet">
                        <QuietButton
                            label="Back to setup"
                            onPress={noop}
                            isTextOnly
                        />
                    </Sample>
                    <Sample name="Text-only, focused">
                        <QuietButton
                            label="Back to lobby"
                            onPress={noop}
                            isTextOnly
                            showFocus
                        />
                    </Sample>
                    <Sample name="Compact quiet, focused">
                        <QuietButton
                            label="Join"
                            onPress={noop}
                            isCompact
                            showFocus
                        />
                    </Sample>
                </Section>
                <Section className="is-hints">
                    <Sample name="Hint row">
                        <KeyHints
                            hints={[
                                { press: MenuPress.Back, label: "Back" },
                                {
                                    press: MenuPress.SwitchSide,
                                    label: "Switch side",
                                },
                                { press: MenuPress.Invite, label: "Invite" },
                            ]}
                        />
                    </Sample>
                </Section>
            </MenuFrame>
        </Text>
    );
}

/** A stand-in picture for the kit page's picture tiles: the court's sand
 *  from above, one of the game's own textures. */
function ProofArt() {
    return <Image src="assets/court/sand-aerial-shade.webp" label="" />;
}

/** The kit's items: the tile at both sizes and the row, in every state. */
export function MenuKitItemsProof() {
    return (
        <Text as="div" className="ss-k-scope ss-mk-root">
            <MenuFrame className="ss-mk-page">
                <Section className="is-tiles">
                    <Sample name="Poster, at rest">
                        <Tile
                            isPoster
                            art={
                                <Image
                                    src={posters[DrillKind.FreePlay]}
                                    label=""
                                />
                            }
                            title="Free play"
                            onPress={noop}
                        />
                    </Sample>
                    <Sample name="Focused">
                        <Tile
                            isPoster
                            art={
                                <Image
                                    src={posters[TileExtra.Learn]}
                                    label=""
                                />
                            }
                            title="Learn to play"
                            onPress={noop}
                            showFocus
                        />
                    </Sample>
                    <Sample name="Current">
                        <Tile
                            isPoster
                            art={
                                <Image
                                    src={posters[TileExtra.Course]}
                                    label=""
                                />
                            }
                            title="Flight course"
                            line="Best 1:42.3"
                            tag="Playing"
                            isCurrent
                            onPress={noop}
                        />
                    </Sample>
                </Section>
                <Section className="is-small">
                    <Sample name="Small poster, at rest">
                        <Tile
                            size={TileSize.Small}
                            isPoster
                            art={
                                <Image src={posters[DrillKind.Dig]} label="" />
                            }
                            title="Dig"
                            line="3 shots"
                            onPress={noop}
                        />
                    </Sample>
                    <Sample name="Focused">
                        <Tile
                            size={TileSize.Small}
                            isPoster
                            art={
                                <Image
                                    src={posters[DrillKind.Smash]}
                                    label=""
                                />
                            }
                            title="Smash"
                            line="4 shots"
                            onPress={noop}
                            showFocus
                        />
                    </Sample>
                    <Sample name="Dimmed">
                        <Tile
                            size={TileSize.Small}
                            isPoster
                            art={
                                <Image
                                    src={posters[DrillKind.Serve]}
                                    label=""
                                />
                            }
                            title="Serve"
                            line="1 shot"
                            isDimmed
                            onPress={noop}
                        />
                    </Sample>
                    <Sample name="Locked">
                        <Tile
                            size={TileSize.Small}
                            isPoster
                            art={
                                <Image
                                    src={posters[DrillKind.WallRead]}
                                    label=""
                                />
                            }
                            title="Wall read"
                            line="Solo only"
                            isLocked
                            onPress={noop}
                        />
                    </Sample>
                </Section>
                <Section className="is-art">
                    <Sample name="Picture, focused">
                        <Tile
                            art={<ProofArt />}
                            title="Smash"
                            line="10 shots off a high set"
                            onPress={noop}
                            showFocus
                        />
                    </Sample>
                    <Sample name="Picture, at rest">
                        <Tile
                            size={TileSize.Small}
                            art={<ProofArt />}
                            title="Dig"
                            line="10 shots"
                            onPress={noop}
                        />
                    </Sample>
                    <Sample name="Current">
                        <Tile
                            size={TileSize.Small}
                            art={<ProofArt />}
                            title="Serve"
                            line="10 shots"
                            tag="Playing"
                            isCurrent
                            onPress={noop}
                        />
                    </Sample>
                    <Sample name="Locked">
                        <Tile
                            size={TileSize.Small}
                            art={<ProofArt />}
                            title="Wall read"
                            line="Solo only"
                            isLocked
                            onPress={noop}
                        />
                    </Sample>
                </Section>
                <Section className="is-rows">
                    <Sample name="Row, at rest">
                        <MenuRow
                            title="Practice"
                            line="Free play, packs and the course"
                            onPress={noop}
                        />
                    </Sample>
                    <Sample name="Focused">
                        <MenuRow
                            title="Custom match"
                            onPress={noop}
                            showFocus
                        />
                    </Sample>
                    <Sample name="Searching">
                        <MenuRow
                            title="Play Ranked"
                            isSearched
                            onPress={noop}
                        />
                    </Sample>
                    <Sample name="Dimmed">
                        <MenuRow
                            title="Training"
                            line="Opens after this match"
                            isDimmed
                            onPress={noop}
                        />
                    </Sample>
                    <Sample name="Locked">
                        <MenuRow
                            title="Play ranked"
                            line="Finish Learn to play first"
                            isLocked
                            onPress={noop}
                        />
                    </Sample>
                </Section>
            </MenuFrame>
        </Text>
    );
}
