import {
    Button,
    ButtonVariant,
    engineActions,
    Image,
    InputKind,
    InputPrompt,
    PromptBindings,
    InputType,
    isTeleportAvailable,
    MenuItem,
    MenuItemPlacement,
    Modal,
    PauseOnMenu,
    Row,
    sendCommand,
    Stack,
    Text,
    useCoarsePointer,
    usePreferredInput,
    useProducts,
    useTrait,
    useWorld,
    useWorldRead,
    Views,
    type InputPromptProps,
    type KeyCode,
} from "@spawnite/engine";
import { characters } from "@spawnite/engine/characters";
import { isValidElement, useState, type ReactElement } from "react";
import { skillRows } from "../combat/skills";
import { dashCut } from "../combat/dashCut";
import { SkillName } from "../combat/skillHits";
import { dashSwitch, skillsSwitch, swordplay } from "../combat/swordplay";
import { farmKeys } from "../game";
import { useIsBagShown } from "./BagPanel";
import { isSwordCrafted, swordStances } from "./benchWeapons";
import { farmSkillKeys, isFarmSkill } from "./combat";
import { HudPiece, useIsHudPieceShown } from "./hudPieces";
import { readCount } from "./countLooks";
import { farm } from "./farm.plugin";
import { horseProduct, horses } from "./horse.plugin";
import { drawPicture, goalPictures } from "./goalPictures";
import { FarmItem } from "./items";
import { MomentsTrait } from "./moments";
import { newFarm } from "./newFarm";
import { openTownDoor } from "./TownDoorPicker";
import { PadCardPrompt } from "./PadCardPrompt";
import { farmPromptClass } from "./prompt";
import { cardButtonClass } from "./WelcomeBack";
import { attackPicture } from "./SwordClick";
import { moreBelowClass, useMoreBelow } from "./useMoreBelow";
import { walking } from "./walk.plugin";
import { FarmCalendarTrait } from "./weather";

//  The engine's menu holds Play, Settings with the volumes, the quality
//  levels and the keys to rebind on a computer, and on a phone its corner
//  button, as Roblox's does: the farm adds how to play, as Roblox's Help
//  tab draws a game's controls, and so leaves out the engine's Controls
//  row. The farm's own Game row opens a card that holds the new farm, one
//  press off the menu's first list, and the farm holds still while the
//  menu is open, as Stardew Valley's does.

/** The farm's wooden plate, for a menu card: the prompts' rim and wood,
 *  one width for every card whatever it holds. */
const cardClass =
    "w-md max-w-full rounded-md border-2 border-[#c99a4a] bg-[#2a1a10]/95 p-4 text-[#fff1cf] shadow-[0_3px_0_#1a0f08]";
const titleClass = "font-display text-2xl text-[#ffe08a]";
const buttonClass = `${farmPromptClass} min-h-[44px] px-(--farm-button-padding) text-base`;

/** The controls' pictures, drawn as the goal card's places are. */
const controlPictures = {
    /** A boot mid-stride. */
    walk: drawPicture(
        `<path d="M10 4 H18 V18 L27 21 V27 H8 Z"/><path d="M8 24 H27" fill="none"/>`,
    ),
    /** A hand reaching to press. */
    use: drawPicture(
        `<path d="M12 28 V12 A2 2 0 0 1 16 12 V18 V9 A2 2 0 0 1 20 9 V18 V11 A2 2 0 0 1 24 11 V22 A6 6 0 0 1 18 28 Z"/><path d="M12 19 L8 15 A2 2 0 0 0 5 18 L12 26" fill="none"/>`,
    ),
    /** Two arrows round a circle, each a cream band in its outline, as a
     *  bare dark stroke vanishes on the card's wood. */
    turn: drawPicture(
        `<path d="M6 16 A10 10 0 0 1 24 10 M26 16 A10 10 0 0 1 8 22" fill="none" stroke-width="6"/><path d="M6 16 A10 10 0 0 1 24 10 M26 16 A10 10 0 0 1 8 22" fill="none" stroke="#fff1cf" stroke-width="2.5"/><path d="M20 4 L28 10 L19 14 Z"/><path d="M12 28 L4 22 L13 18 Z"/>`,
    ),
    /** A magnifying glass. */
    zoom: drawPicture(
        `<path d="M19 19 L28 28" stroke-width="7" stroke-linecap="round"/><path d="M19 19 L28 28" stroke="#fff1cf" stroke-width="3" stroke-linecap="round"/><circle cx="13" cy="13" r="8"/><path d="M9 13 H17 M13 9 V17" fill="none"/>`,
    ),
    /** A hop away over a red lash, landed on its arrow. */
    dodge: drawPicture(
        `<path d="M4 27 A9 9 0 0 1 13 18" fill="none" stroke="#e2574c" stroke-width="3" stroke-linecap="round"/><path d="M9 22 Q14 4 24 15" fill="none" stroke-width="6"/><path d="M9 22 Q14 4 24 15" fill="none" stroke="#fff1cf" stroke-width="2.5"/><path d="M19 13 L28 20 L27 9 Z"/>`,
    ),
    /** The bag: a sack tied at its neck. */
    bag: drawPicture(
        `<path d="M11 10 L9 5 H23 L21 10 Q29 16 27 24 Q25 29 16 29 Q7 29 5 24 Q3 16 11 10 Z" fill="#d9b27a"/><path d="M10 10 H22" fill="none" stroke-width="3"/>`,
    ),
    /** A folded map, its spot marked. */
    map: drawPicture(
        `<path d="M3 8 L11 5 L21 8 L29 5 V24 L21 27 L11 24 L3 27 Z"/><path d="M11 5 V24 M21 8 V27" fill="none"/><path d="M14 12 L18 16 M18 12 L14 16" fill="none" stroke="#e2574c" stroke-width="2.5"/>`,
    ),
    /** A request card on its pin. */
    request: drawPicture(
        `<rect x="7" y="6" width="18" height="22" rx="1"/><circle cx="16" cy="6" r="2.5" fill="#e2574c"/><path d="M11 14 H21 M11 19 H21 M11 24 H17" fill="none"/>`,
    ),
    /** A horse's head, its mane down its neck. */
    horse: drawPicture(
        `<path d="M9 29 L11 17 L9 8 L13 11 L15 4 L18 10 L25 14 L28 20 L25 23 L19 20 L18 29 Z"/><circle cx="20" cy="14" r="1.5" fill="#2a1a10"/>`,
    ),
    /** Three bars, the menu's own. */
    menu: drawPicture(
        `<rect x="5" y="7" width="22" height="4" rx="1"/><rect x="5" y="14" width="22" height="4" rx="1"/><rect x="5" y="21" width="22" height="4" rx="1"/>`,
    ),
};

/** A key's code as its cap reads, such as Q for `KeyQ`. */
const nameCap = (code: KeyCode) =>
    code === "Escape"
        ? "Esc"
        : code === "MouseLeft"
          ? "Click"
          : code.startsWith("Shift")
            ? "Shift"
            : code.startsWith("Wheel")
              ? "Wheel"
              : code.replace(/^(Key|Digit)/, "");

const move = characters.inputs.move;
const walk = walking.inputs.walk;
const { up, left, down, right } = (move.kind === InputKind.Vector &&
    move.keys) || { up: [], left: [], down: [], right: [] };

/** What the player must have before a row stands on the card. */
enum ControlNeed {
    Horse = "horse",
    Sword = "sword",
    /** The sword and the dash switched on as the dodge, on the farm. */
    Dash = "dash",
    /** The HUD's tiles: a row stands while its tile does, or for the book
     *  and the map, while a key opens them. */
    Bag = "bag",
    Book = "book",
    Map = "map",
}

interface ControlRow {
    picture: string | undefined;
    label: string;
    /** The label on a touch screen or a pad, where it reads otherwise. */
    touchLabel?: string;
    /** The key caps, each of the codes' first, or words where no key
     *  does it. */
    keys: readonly KeyCode[] | string;
    /** What a finger does on a touch screen, or none for a row the card
     *  leaves out under a finger. */
    touch?: string;
    need?: ControlNeed;
    /** The sword skill the row names, which stands while its switch
     *  holds it on. */
    skill?: SkillName;
    /** The pad's control, as the action whose glyph it draws, as words or
     *  as a prompt of its own, or none for a row the card leaves out while
     *  a pad is in hand. */
    pad?: InputPromptProps["input"] | string | ReactElement;
}

const ride = horses.inputs.ride;
const stance = swordStances.inputs.stance;
const { toggleBag, toggleBook, toggleMap } = farm.actions;
const pickKeys = [
    ...farm.actions.pickFirst.keys,
    ...farm.actions.pickSecond.keys,
    ...farm.actions.pickThird.keys,
];
//  A row of cards on a pad: no d-pad press picks a card straight away.
const padCardPrompt = <PadCardPrompt />;

/** The sword's skills the farm binds, in the bar's order, by the names
 *  the bar's icons carry. */
const skillControlRows = skillRows.flatMap((skill): ControlRow[] =>
    isFarmSkill(skill.name)
        ? [
              {
                  picture: `${import.meta.env.BASE_URL}${skill.icon}`,
                  label: skill.label,
                  keys: [farmSkillKeys[skill.name]],
                  //  A skill held to charge takes a button by its name on
                  //  a touch screen's bar, in place of its icon.
                  touch: skill.readCharge
                      ? `Tap ${skill.label}`
                      : "Tap its icon",
                  pad: skill.padInput ?? skill.input,
                  need: ControlNeed.Sword,
                  skill: skill.name,
              },
          ]
        : [],
);

const controlRows: ControlRow[] = [
    {
        picture: controlPictures.walk,
        label: "Move",
        keys: [up[0], left[0], down[0], right[0]].filter(
            (code) => code !== undefined,
        ),
        touch: "Tap the ground or drag the stick",
        pad: move,
    },
    {
        picture: controlPictures.walk,
        label: "Toggle walk",
        touchLabel: "Walk",
        keys: walk.kind === InputKind.Button ? walk.keys.slice(0, 1) : [],
        touch: "Push the stick part way",
        pad: "Push the stick part way",
    },
    {
        picture: controlPictures.horse,
        label: "Call the horse",
        keys: ride.kind === InputKind.Button ? ride.keys.slice(0, 1) : [],
        touch: "Tap the horse",
        pad: ride,
        need: ControlNeed.Horse,
    },
    {
        picture: controlPictures.use,
        label: "Dig, plant, water, harvest, build",
        //  A click on a press plate presses it, as the plate reads on a
        //  computer, whatever the sword's stance; Space presses too.
        keys: ["MouseLeft", ...farmKeys.interact],
        touch: "Tap the prompt",
        pad: engineActions.interact,
    },
    {
        picture: readCount(FarmItem.Wheat).image,
        label: "Choose a plot's crop at its stake",
        keys: pickKeys,
        touch: "Tap a crop",
        pad: padCardPrompt,
    },
    {
        picture: controlPictures.request,
        label: "Fill a request at the board",
        keys: pickKeys,
        touch: "Tap Fill",
        pad: padCardPrompt,
    },
    {
        picture: controlPictures.use,
        label: "Choose at a counter, the forge, a bench or a signpost",
        keys: pickKeys,
        touch: "Tap a card",
        pad: padCardPrompt,
    },
    {
        picture: attackPicture,
        label: "Attack",
        //  `SwordClick` swings on the left button, which no key rebinds.
        keys: ["MouseLeft"],
        touch: "Tap Attack",
        pad: swordplay.inputs.attack,
        need: ControlNeed.Sword,
    },
    {
        picture: attackPicture,
        label: "Ready or put away the sword",
        keys: stance.keys,
        need: ControlNeed.Sword,
    },
    //  The hayknot dummy teaches the dodge as a step out of its lash, on
    //  the move alone, with no button, as its "Step away!" says.
    {
        picture: controlPictures.dodge,
        label: "Dodge",
        keys: "Step away before it swings",
        touch: "Step away before it swings",
        pad: "Step away before it swings",
        need: ControlNeed.Sword,
    },
    //  The dash on the farm, while it is the dodge: the dash cut's own row
    //  names it once its cut is on.
    {
        picture: `${import.meta.env.BASE_URL}skills/dash-cut.png`,
        label: "Dash",
        keys: [farmSkillKeys[SkillName.DashCut]],
        touch: "Tap the dash button",
        pad: dashCut.inputs.dash,
        need: ControlNeed.Dash,
    },
    ...skillControlRows,
    {
        picture: controlPictures.bag,
        label: "Bag",
        keys: toggleBag.keys,
        touch: "Tap the bag",
        pad: toggleBag,
        need: ControlNeed.Bag,
    },
    {
        picture: goalPictures.book,
        label: "Book",
        keys: toggleBook.keys,
        touch: "Tap the book",
        pad: toggleBook,
        need: ControlNeed.Book,
    },
    {
        picture: controlPictures.map,
        label: "Map",
        keys: toggleMap.keys,
        touch: "Tap the map",
        need: ControlNeed.Map,
        pad: toggleMap,
    },
    {
        picture: controlPictures.turn,
        label: "Turn the view",
        keys: [...farmKeys.orbitLeft, ...farmKeys.orbitRight],
        touch: "Twist two fingers",
    },
    {
        picture: controlPictures.zoom,
        label: "Zoom",
        keys: [farmKeys.zoomIn[0], farmKeys.zoomOut[0], farmKeys.zoomIn[1]],
        touch: "Pinch",
    },
    {
        picture: controlPictures.menu,
        label: "This menu",
        keys: ["Escape"],
        touch: "Tap the corner button",
        pad: engineActions.menu,
    },
];

interface CardProps {
    open: boolean;
    onClose: () => void;
}

/** What the farm's menu row and its card are called. */
const howToPlayLabel = "How to play";

/** The farm's controls: each act's picture, then its key caps on a
 *  keyboard, what a finger does on a touch screen or the pad's control
 *  while a pad is in hand, as Roblox's Help tab draws them, and the press
 *  that replays the lessons. */
function HowToPlayCard({ open, onClose }: CardProps) {
    const world = useWorld();
    const coarse = useCoarsePointer();
    const isPad = usePreferredInput() === InputType.Gamepad;
    const isReplaying = !!useTrait(world, MomentsTrait)?.replay;
    const hasHorse = useProducts().owns(horseProduct);
    const hasSword = useWorldRead(() => isSwordCrafted(world));
    const isDashOn = useWorldRead(() => dashSwitch.isOn(world));
    const isTouch = coarse && !isPad;
    const [list, setList] = useState<HTMLElement | null>(null);
    const isMoreBelow = useMoreBelow(list);
    const has = {
        [ControlNeed.Horse]: hasHorse,
        [ControlNeed.Sword]: hasSword,
        //  The skills' switch, read as the card opens.
        [ControlNeed.Dash]:
            hasSword &&
            !skillsSwitch.isOn(world, SkillName.DashCut) &&
            isDashOn,
        //  Tab and B open no empty bag.
        [ControlNeed.Bag]: useIsBagShown(),
        //  J and M open the book and the map with no tile, so only a finger
        //  needs the tile it taps.
        [ControlNeed.Book]: useIsHudPieceShown(HudPiece.Book) || !isTouch,
        [ControlNeed.Map]: useIsHudPieceShown(HudPiece.Minimap) || !isTouch,
    };
    const rows = controlRows.filter(
        (row) =>
            (!row.need || has[row.need]) &&
            (!row.skill || skillsSwitch.isOn(world, row.skill)) &&
            (isPad ? row.pad : coarse ? row.touch : true),
    );
    return (
        <Modal
            open={open}
            title={howToPlayLabel}
            pause
            onClose={onClose}
            className={cardClass}
            classNames={{ title: titleClass }}
            actions={
                <>
                    {/*  Factorio's /reset-tips brings its tips back; this
                         shows every lesson again and clears nothing. */}
                    <Button
                        variant={ButtonVariant.Plain}
                        onPress={() =>
                            void sendCommand(
                                world,
                                farm.commands.replayLessons,
                                { isReplaying: !isReplaying },
                            )
                        }
                        className={buttonClass}
                    >
                        {isReplaying
                            ? "Stop replaying lessons"
                            : "Replay lessons"}
                    </Button>
                    <Button
                        variant={ButtonVariant.Plain}
                        onPress={onClose}
                        className={buttonClass}
                    >
                        Back
                    </Button>
                </>
            }
        >
            {/*  The fade at the cut says more rows lie below, as the
                 bag's page does. */}
            <Stack
                ref={setList}
                role="list"
                gap={coarse ? "none" : "xs"}
                align="stretch"
                className={`min-h-0 shrink overflow-y-auto [scrollbar-width:none] ${isMoreBelow ? moreBelowClass : ""}`}
            >
                {rows.map(
                    ({ picture, label, touchLabel, keys, touch, pad }) => {
                        const words = isPad
                            ? typeof pad === "string" && pad
                            : coarse
                              ? touch
                              : typeof keys === "string" && keys;
                        return (
                            <Row key={label} role="listitem" gap="base">
                                {picture && (
                                    <Image
                                        src={picture}
                                        label=""
                                        className={coarse ? "size-6" : "size-7"}
                                    />
                                )}
                                <Text className="grow text-inherit">
                                    {coarse || isPad
                                        ? (touchLabel ?? label)
                                        : label}
                                </Text>
                                {words ? (
                                    //  One line, so a long label wraps alone.
                                    <Text
                                        size="sm"
                                        className="whitespace-nowrap text-[#ffe08a]"
                                    >
                                        {words}
                                    </Text>
                                ) : isPad && pad && typeof pad !== "string" ? (
                                    isValidElement(pad) ? (
                                        pad
                                    ) : (
                                        //  Every button, so a row of
                                        //  several shows them all.
                                        <InputPrompt
                                            input={pad}
                                            bindings={PromptBindings.All}
                                        />
                                    )
                                ) : (
                                    typeof keys !== "string" && (
                                        <Row gap="xs">
                                            {keys.map((code) => (
                                                <Text
                                                    as="kbd"
                                                    key={code}
                                                    className="min-w-7 rounded border-2 border-b-4 border-[#c99a4a] bg-[#4a2e14] px-1.5 text-center font-sans text-sm font-semibold text-[#fff1cf]"
                                                >
                                                    {nameCap(code)}
                                                </Text>
                                            ))}
                                        </Row>
                                    )
                                )}
                            </Row>
                        );
                    },
                )}
            </Stack>
        </Modal>
    );
}

interface ConfirmProps extends CardProps {
    onConfirm: () => void;
}

/** The second press a new farm asks, as Stardew Valley asks "Really
 *  delete file?" before it deletes a save. */
export function NewFarmConfirm({ open, onClose, onConfirm }: ConfirmProps) {
    return (
        <Modal
            open={open}
            title="Start a new farm?"
            pause
            onClose={onClose}
            className={cardClass}
            classNames={{ title: titleClass }}
            actions={
                <>
                    <Button
                        variant={ButtonVariant.Plain}
                        onPress={onClose}
                        className={buttonClass}
                    >
                        Keep this farm
                    </Button>
                    <Button
                        variant={ButtonVariant.Plain}
                        onPress={onConfirm}
                        className={cardButtonClass}
                    >
                        Start over
                    </Button>
                </>
            }
        >
            <Row gap="base">
                <Image
                    src={goalPictures.cottage}
                    label=""
                    className="size-[48px]"
                />
                <Text className="text-inherit">
                    The land, the coins and the bag go back to the first
                    morning&apos;s. This farm is not kept.
                </Text>
            </Row>
        </Modal>
    );
}

interface GameCardProps extends CardProps {
    onNewFarm: () => void;
}

/** What the farm's Game row and its card are called. */
const gameLabel = "Game";

/** The game's own choices, off the menu's first list: the farm's day and
 *  the new farm, which asks once more before it starts over. Back comes
 *  first and the main action last, as the new farm's confirm lays them. */
function GameCard({ open, onClose, onNewFarm }: GameCardProps) {
    const day = useTrait(useWorld(), FarmCalendarTrait)?.day ?? 0;
    return (
        <Modal
            open={open}
            title={gameLabel}
            pause
            onClose={onClose}
            className={cardClass}
            classNames={{ title: titleClass }}
            actions={
                <>
                    <Button
                        variant={ButtonVariant.Plain}
                        onPress={onClose}
                        className={buttonClass}
                    >
                        Back
                    </Button>
                    <Button
                        variant={ButtonVariant.Plain}
                        onPress={onNewFarm}
                        className={buttonClass}
                    >
                        New farm
                    </Button>
                </>
            }
        >
            <Row gap="base">
                <Image
                    src={goalPictures.cottage}
                    label=""
                    className="size-[48px]"
                />
                <Stack gap="xs" align="start">
                    <Text className="text-[#ffe08a]">
                        Day {day + 1} of this farm
                    </Text>
                    <Text className="text-inherit">
                        New farm starts over on the first morning. You lose this
                        farm&apos;s land, buildings, tools, coins and bag.
                    </Text>
                </Stack>
            </Row>
        </Modal>
    );
}

enum FarmMenuCard {
    HowToPlay = "how-to-play",
    Game = "game",
    NewFarm = "new-farm",
}

/** The farm's rows in the engine's menu, Visit the town under Play and
 *  How to play and Game under the engine's own, and the hold
 *  that stops the farm while the menu is open. A page's alone: a headless
 *  mount draws no menu. */
export function FarmMenu() {
    return (
        <Views>
            <FarmMenuOnPage />
        </Views>
    );
}

function FarmMenuOnPage() {
    const world = useWorld();
    const [card, setCard] = useState<FarmMenuCard | null>(null);
    const close = () => setCard(null);
    const canVisitTown = useWorldRead(isTeleportAvailable);
    return (
        <>
            <PauseOnMenu />
            {/*  Roblox's menus lead with a game's own way out, as Leave;
                 here the town stands under Play, the signpost's town
                 card from wherever the player stands, and none where
                 nothing could take the player there. */}
            {canVisitTown && (
                <MenuItem
                    label="Visit the town"
                    placement={MenuItemPlacement.Top}
                    onPress={openTownDoor}
                />
            )}
            <MenuItem
                label={howToPlayLabel}
                onPress={() => setCard(FarmMenuCard.HowToPlay)}
            />
            <MenuItem
                label={gameLabel}
                onPress={() => setCard(FarmMenuCard.Game)}
            />
            <GameCard
                open={card === FarmMenuCard.Game}
                onClose={close}
                onNewFarm={() => setCard(FarmMenuCard.NewFarm)}
            />
            <HowToPlayCard
                open={card === FarmMenuCard.HowToPlay}
                onClose={close}
            />
            <NewFarmConfirm
                open={card === FarmMenuCard.NewFarm}
                onClose={close}
                onConfirm={() => {
                    close();
                    void sendCommand(world, newFarm.commands.start, {});
                }}
            />
        </>
    );
}
