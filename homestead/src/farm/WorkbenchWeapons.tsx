import {
    Anchor,
    Button,
    ButtonVariant,
    CoverClearing,
    engineActions,
    Entity,
    Interact,
    InteractChoiceTrait,
    Image,
    InteractPrompt,
    InputType,
    isMotionReduced,
    measureLength,
    Panel,
    readBoundKeys,
    readLocalCharacter,
    Row,
    sendCommand,
    Stack,
    Text,
    TransformTrait,
    useAction,
    useCharacter,
    useEntity,
    usePlayer,
    usePreferredInput,
    useSettings,
    useTrait,
    useWorld,
    useWorldRead,
    Views,
    type Position,
} from "@spawnite/engine";
import { useThree } from "@react-three/fiber";
import { domAnimation, LazyMotion, m } from "motion/react";
import { useMemo, useState } from "react";
import { healthBarHeight } from "../combat/views/OverheadHealth";
import { WeaponName } from "../combat/weapons";
import {
    palette,
    Picker,
    useReleasePointerFocus,
} from "../kits/diorama-village";
import { KitMesh, KitStillContext } from "../kits/diorama-village/kitMesh";
import { createMeshBuilder } from "../kits/diorama-village/meshes";
import { planks } from "../kits/diorama-village/painters/buildings";
import { trimWood } from "../kits/diorama-village/painters/furniture";
import { defineFinePlantCard } from "../kits/diorama-village/painters/nature";
import { drawFineOutlined } from "../kits/diorama-village/painters/tools";
import {
    bench,
    benchPresses,
    BenchWeaponTrait,
    benchTagReach,
    canCraftSword,
    isSwordCrafted,
    isWeaponCraftable,
    swordCraftWords,
    swordWoodCost,
} from "./benchWeapons";
import { ItemCost } from "./PricedPrompt";
import { farm } from "./farm.plugin";
import { GuideStep, readLedStep } from "./guide";
import { guideTones } from "./guideTones";
import { FarmItem } from "./items";
import { farmPromptClass, touchTargetClass } from "./prompt";
import { SpriteHighlight } from "./SpriteHighlight";
import { cardButtonClass } from "./WelcomeBack";
import { BoundPrompt } from "./BoundPrompt";
import { PadCardRow } from "./PadCardRow";
import { ThingTag } from "./ThingTag";

//  Three layers by distance show one new thing at a time. From afar, the
//  sword lies on the bench, highlighted while the bench can make it, and the
//  staff stands in its rack.
//  A few steps away, a tag names each weapon. At the weapon, its card
//  grows out of it with a clip of a skill, its
//  skills' buttons and its craft button under the card. Diablo IV's and Hades' weapon pick show a
//  weapon's moves rather than its numbers (from memory), as this does.

/** One skill a weapon's card shows: its button's picture and the clip
 *  of the character using it, each under the game's public folder. */
interface BenchSkill {
    label: string;
    icon: string;
    clip: string;
}

/** One weapon on the bench, as the tag and the card read it. */
interface BenchWeaponLook {
    name: string;
    line: string;
    /** The weapon's picture under the game's public folder, as the skill
     *  bar and the training dummy's goal show it. */
    picture: string;
    /** The skills' buttons under the clip, the first chosen as the card
     *  opens. */
    skills: readonly BenchSkill[];
}

const looks: Record<WeaponName, BenchWeaponLook> = {
    [WeaponName.Sword]: {
        name: "Wooden sword",
        line: "Close and fast",
        picture: "skills/sword.png",
        skills: [
            {
                label: "Multi slash",
                icon: "skills/triple-slash.png",
                clip: "clips/sword-triple-slash.mp4",
            },
            {
                label: "Spin",
                icon: "skills/spin.png",
                clip: "clips/sword-spin.mp4",
            },
            {
                label: "Dash cut",
                icon: "skills/dash-cut.png",
                clip: "clips/sword-dash-cut.mp4",
            },
        ],
    },
    [WeaponName.Staff]: {
        name: "Staff",
        line: "Long range magic",
        picture: "skills/staff.png",
        skills: [
            {
                label: "Fire bolt",
                icon: "skills/fire-bolt.png",
                clip: "clips/staff-fire-bolt.mp4",
            },
            {
                label: "Rune circle",
                icon: "skills/rune-circle.png",
                clip: "clips/staff-rune-circle.mp4",
            },
            {
                label: "Chain bolt",
                icon: "skills/chain-bolt.png",
                clip: "clips/staff-chain-bolt.mp4",
            },
        ],
    },
};

/** The page actions that choose a card's first, second and third skill
 *  from the keyboard. */
const skillActions = [
    farm.actions.pickFirst,
    farm.actions.pickSecond,
    farm.actions.pickThird,
];

/** A skill button's classes over the picker's own: every one at full
 *  strength, as the button dims an unchosen one, and the chosen one rimmed
 *  in gold, as a crop sign's chosen card is. */
const skillButtonClass =
    "min-w-0 opacity-100! aria-pressed:border-[#ffe08a] aria-pressed:ring-[3px] aria-pressed:ring-[#ffe08a] [&_p]:leading-tight";

//  The engine's text carries a black outline for the open game, which
//  blurs a word on a solid plate, so each plate clears it and sets its own
//  ink, as the engine's Modal does.
/** The dark plate's ink, with no outline. */
const plateInkClass = "[--outlined-ink:#fff1cf] [--text-outline:none]";
/** The gold button's ink, with no outline. */
const buttonInkClass = "[--outlined-ink:#2a1a10] [--text-outline:none]";

/** A path under the game's public folder as the page reaches it. */
const publicUrl = (path: string) => `${import.meta.env.BASE_URL}${path}`;

//  Each weapon is painted on the kit's fine card, twice the texels, and
//  drawn thick: a blade, a guard and a head several texels across, so
//  its shape reads from the start camera 20 m off, where a two-texel
//  blade draws as a line.
/** A wooden sword lying along the card, its point to the right: a pale
 *  wood blade with its point, a mid wood crossguard, a grip bound in red
 *  leather and a round pommel, each a tone apart from the dark outline. */
const woodenSword = defineFinePlantCard("wooden-sword", (set) => {
    const { wood, cloth } = palette.ramps;
    const texels = new Map<number, number>();
    const put = (x: number, y: number, tone: number) =>
        texels.set(y * 32 + x, tone);
    //  The blade, lit along its top edge, and its point.
    for (let x = 11; x <= 27; x += 1)
        for (let y = 13; y <= 18; y += 1)
            put(x, y, wood[y <= 14 ? 5 : y >= 17 ? 3 : 4]);
    for (const [x, from, to] of [
        [28, 13, 18],
        [29, 14, 17],
        [30, 15, 16],
    ] as const)
        for (let y = from; y <= to; y += 1) put(x, y, wood[y <= 15 ? 5 : 4]);
    //  The crossguard.
    for (let x = 8; x <= 10; x += 1)
        for (let y = 10; y <= 21; y += 1) put(x, y, wood[x === 8 ? 3 : 2]);
    //  The grip, bound in bands.
    for (let x = 4; x <= 7; x += 1)
        for (let y = 14; y <= 17; y += 1) put(x, y, cloth[x % 2 ? 0 : 1]);
    //  The pommel.
    for (let x = 1; x <= 3; x += 1)
        for (let y = 13; y <= 18; y += 1)
            if (!((x === 1 || x === 3) && (y === 13 || y === 18)))
                put(x, y, wood[y <= 15 ? 3 : 2]);
    drawFineOutlined(set, texels, wood[0]);
});

/** A staff standing up the card, its head at the top: a wood shaft two
 *  texels wide, lit on its left, and a gnarled ring holding an ember
 *  stone, 8 texels across as the staff's head in the hand is. */
const standingStaff = defineFinePlantCard("standing-staff", (set) => {
    const { wood, fire } = palette.ramps;
    const texels = new Map<number, number>();
    const put = (x: number, y: number, tone: number) =>
        texels.set(y * 32 + x, tone);
    //  Its foot on the card's last row but one, which its outline takes.
    for (let y = 9; y <= 30; y += 1) {
        put(15, y, wood[3]);
        put(16, y, wood[2]);
    }
    //  The ring round the stone, a texel thick at its edge and two at its
    //  sides, and the stone filling it.
    for (let x = 10; x <= 21; x += 1)
        for (let y = 1; y <= 10; y += 1) {
            const across = Math.hypot(x - 15.5, y - 5.5);
            if (across > 4.6) continue;
            if (across > 2.8) put(x, y, wood[across > 3.8 ? 3 : 4]);
            else put(x, y, fire[across < 1 ? 4 : across < 2 ? 3 : 2]);
        }
    drawFineOutlined(set, texels, wood[0]);
});

/** The sword card's painted rows, 8 to 24 of its 32, the rest clear. */
const cardRows = { from: 8 / 32, to: 24 / 32 };

/** The standing staff card's painted columns, 9 to 23 of its 32. */
const staffColumns = { from: 9 / 32, to: 23 / 32 };

/** The metres a fine card's texture spans at the kit's 16 texels a
 *  metre, which its quad's UVs are laid in. */
const cardSpan = 2;

/** Metres over the ground the card's middle stands: the bench's seat at
 *  0.52 m, and the 0.08 m its tilt drops the card's near edge below its
 *  middle, with a centimetre clear. */
const seatHeight = 0.62;

//  The card stands upright in its own frame, as the highlight's rim
//  follows a card facing its own z, and the group lays it back: its far
//  edge raised 21 degrees off the seat, as a weapon propped on its own
//  crossguard or crook, so it reads at the farm camera's 32 degrees.
/** The card's turn, in radians, laying it back toward the bench. */
const lieBack = [-(90 - 21) * (Math.PI / 180), 0, 0] as const;

/** The sword's turn on the seat, in radians, its point to the back, so
 *  it reads as set down rather than laid along the bench's edge. */
const slant = 0.35;

//  The adventurer's sheet draws 58 texels a metre: its wooden sword runs
//  some 38 texels in the hand, 0.66 m, and its staff 93, 1.6 m, against
//  the body's 101, 1.75 m. On display each is drawn a fifth again over
//  that, as a shop's weapon on its wall is, so the sword reads on the
//  bench from the start camera and the staff stands plainly taller than
//  the character.
/** Metres the sword's card spans along the bench: its painted 30 texels
 *  of 32 a fifth over the sword's 0.66 m. */
const cardLength = 0.85;

/** Metres the staff stands from its foot to its head's top, a fifth over
 *  the staff in the hand. */
const staffLength = 1.9;

/** The sword's painted rows as an upright card `cardLength` long, its
 *  middle at its frame's origin. */
function shapeLyingCard() {
    const builder = createMeshBuilder();
    const along = cardLength / 2;
    const half = ((cardRows.to - cardRows.from) / 2) * cardLength;
    builder.addQuad(woodenSword, {
        corners: [
            [-along, -half, 0],
            [along, -half, 0],
            [along, half, 0],
            [-along, half, 0],
        ],
        from: [0, cardRows.from * cardSpan],
        to: [cardSpan, cardRows.to * cardSpan],
    });
    return builder.build();
}

/** The staff's painted columns as an upright card `staffLength` tall,
 *  its foot at its frame's origin. */
function shapeStandingCard() {
    const builder = createMeshBuilder();
    const texel = staffLength / 32;
    const half = ((staffColumns.to - staffColumns.from) / 2) * staffLength;
    //  The card's last row is the outline under the foot, so the foot
    //  stands on the ground.
    const bottom = -texel;
    builder.addQuad(standingStaff, {
        corners: [
            [-half, bottom, 0],
            [half, bottom, 0],
            [half, bottom + staffLength, 0],
            [-half, bottom + staffLength, 0],
        ],
        from: [staffColumns.from * cardSpan, 0],
        to: [staffColumns.to * cardSpan, cardSpan],
    });
    return builder.build();
}

//  The kit has no weapon rack, so the rack is drawn here from the bench's
//  wood: a thick plank base the staff stands on, two square uprights of
//  the furniture's dark trim wood either side of it, capped, and a bar
//  across in front of the shaft and one behind it at the top, so the
//  staff reads as held in a stand from the start camera 20 m off, where
//  thin bars drew as two pale lines.
/** The rack's base's height, which the staff's foot stands on. */
const rackFootHeight = 0.16;

/** The uprights' height, under the staff's head. */
const rackPostHeight = 1.4;

/** The uprights' and bars' thickness. */
const rackBeam = 0.14;

/** The uprights' inner faces' distance from the shaft. */
const rackPostInset = 0.22;

/** The heights of the bars' bottoms: one low in front, and one in front
 *  and one behind the shaft near the top, which hold it upright. */
const rackBarHeights = { low: 0.5, high: 1.1 } as const;

/** The rack's base, its two capped uprights and its bars, the staff
 *  standing at its frame's origin. */
function shapeStaffRack() {
    const builder = createMeshBuilder();
    const outer = rackPostInset + rackBeam;
    const half = rackBeam / 2;
    builder.addBox(
        planks,
        [-outer - 0.1, 0, -0.28],
        [outer + 0.1, rackFootHeight, 0.28],
    );
    for (const side of [-1, 1]) {
        const [from, to] =
            side < 0 ? [-outer, -rackPostInset] : [rackPostInset, outer];
        builder.addBox(
            trimWood,
            [from, rackFootHeight, -half],
            [to, rackPostHeight, half],
            ["bottom"],
        );
        builder.addBox(
            planks,
            [from - 0.03, rackPostHeight, -half - 0.03],
            [to + 0.03, rackPostHeight + 0.06, half + 0.03],
        );
    }
    const bars = [
        { bottom: rackBarHeights.low, depth: [half, half + rackBeam] },
        { bottom: rackBarHeights.high, depth: [half, half + rackBeam] },
        { bottom: rackBarHeights.high, depth: [-half - rackBeam, -half] },
    ] as const;
    for (const { bottom, depth } of bars)
        builder.addBox(
            trimWood,
            [-outer, bottom, depth[0]],
            [outer, bottom + rackBeam, depth[1]],
        );
    return builder.build();
}

//  Each press point is `benchPresses`'. Over the weapon, the card's
//  button would stand on the character's head, so on a wide screen the
//  card stands beside it, on the side away from the glade's dummies,
//  which stand west and south-west: the sword's past its tip, the
//  staff's past the staff. An upright screen has no room beside, so there it stands over
//  the character's head.
//  A weapon's tag sits just over it, as a press prompt sits just over its
//  thing. The sword's over the seat, the
//  staff's over its head.
/** Each station's press point and its reach in metres, its card's near
 *  edge, the side its card stands on, and the metres over the ground its
 *  tag's foot stands. */
interface Station {
    press: Position;
    reach: number;
    card: Position;
    side: -1 | 1;
    tag: number;
}

/** The card's height, at the character's chest. */
const cardHeight = 1.1;

/** Metres of air between a weapon's top and its tag's foot. */
const tagGap = 0.35;

/** The sword's card's near edge past the sword's tip, level with the
 *  seat, and the staff's just east of the rack, clear of the sword. */
export const weaponStations: Record<WeaponName, Station> = {
    [WeaponName.Sword]: {
        ...benchPresses[WeaponName.Sword],
        card: [cardLength / 2 + 0.05, seatHeight, 0],
        side: 1,
        tag: seatHeight + tagGap,
    },
    [WeaponName.Staff]: {
        ...benchPresses[WeaponName.Staff],
        card: [0.45, cardHeight, 0.35],
        side: 1,
        tag: rackFootHeight + staffLength + tagGap,
    },
};

/** Metres over a press point the foot of its card stands on an upright
 *  screen: clear of the character's hair and its health bar. */
const overHeadHeight = healthBarHeight + 0.3;

/** Where a weapon's card stands: its point, and the pane's own shift and
 *  the corner it grows from, which put the pane's near edge on the
 *  point. */
interface CardPlace {
    point: Position;
    className: string;
    origin: string;
}

/** What `readCardPlace` takes: whether the screen stands taller than it
 *  is wide. */
interface CardPlaceOptions {
    isUpright: boolean;
}

/** Where `weapon`'s card stands: beside the weapon on its station's
 *  side, or over the character at its press point on an upright
 *  screen. */
export function readCardPlace(
    weapon: WeaponName,
    { isUpright }: CardPlaceOptions,
): CardPlace {
    const { press, card, side } = weaponStations[weapon];
    if (isUpright)
        return {
            point: [press[0], overHeadHeight, press[2]],
            //  The pane centres on its point, so it moves its foot onto
            //  the point. The shift is the pane's own, so keeping it on
            //  the screen measures it where it stands.
            className: "-translate-x-1/2 -translate-y-full pb-2",
            origin: "origin-bottom",
        };
    return side < 0
        ? {
              point: card,
              className: "-translate-x-full pr-2",
              origin: "origin-right",
          }
        : {
              point: card,
              className: "translate-x-0 -translate-y-full pl-2",
              origin: "origin-bottom-left",
          };
}

/** Whether the player's character stands within `reach` of `at`. */
function useIsWithin(at: Position, reach: number) {
    const world = useWorld();
    return useWorldRead(() => {
        const position =
            readLocalCharacter(world)?.get(TransformTrait)?.position;
        return (
            !!position &&
            measureLength(position.x - at[0], position.z - at[2]) <= reach
        );
    });
}

/** The bench weapon whose press point the player stands at, if any. */
function useWeaponAt() {
    const at = useTrait(usePlayer(), InteractChoiceTrait)?.interactable;
    return at?.has(BenchWeaponTrait) ? at : undefined;
}

/** Whether the player stands at this weapon's press point. */
function useIsAtWeapon() {
    return useWeaponAt() === useEntity();
}

/** The weapon's name and line just over it while the player is a few
 *  steps off, and at neither weapon, whose card then shows alone. The
 *  training dummy's goal hides it: the sword is made by then, and the
 *  dummy's picture, call and pips stand near. */
function WeaponTag({ weapon, position }: BenchWeaponProps) {
    const world = useWorld();
    const isNear = useIsWithin(position, benchTagReach);
    const weaponAt = useWeaponAt();
    const isPostGoal = useWorldRead(
        () => readLedStep(world) === GuideStep.TrainPost,
    );
    if (!isNear || weaponAt || isPostGoal) return null;
    const { name, line } = looks[weapon];
    return (
        <group position={[0, weaponStations[weapon].tag, 0]}>
            <LazyMotion features={domAnimation}>
                {/*  A bare pane whose foot stands on the tag's height, its
                    translate in place of the centring one: the plate is
                    the growing m.div inside, and a pane needs a box of its
                    own, which `contents` lacks, for the layout to measure
                    and show it. */}
                <ThingTag
                    position={[0, 0, 0]}
                    className="-translate-x-1/2 -translate-y-full"
                >
                    <m.div
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        transition={{
                            type: "spring",
                            duration: 0.3,
                            bounce: 0.3,
                        }}
                        className={`${farmPromptClass} ${plateInkClass} flex origin-bottom flex-col items-center px-2 py-1`}
                    >
                        <Text size="sm" className="font-semibold text-inherit">
                            {name}
                        </Text>
                        <Text size="xs" className="text-inherit opacity-80">
                            {line}
                        </Text>
                    </m.div>
                </ThingTag>
            </LazyMotion>
        </group>
    );
}

//  Homestead's main button, gold with a dark rim, as the welcome card's
//  is, so the craft reads as the one press the card asks for. Short of
//  wood, and for the staff, a dark plate of the same size in its place: a
//  dimmed gold button reads poorly over the glade.
/** The craft button's and its plates' shared size. */
const craftSizeClass = `${touchTargetClass} min-h-[44px] gap-2 px-3`;

/** A dark plate in the craft button's place, which nothing presses. */
const craftPlateClass = `${farmPromptClass} ${plateInkClass} ${craftSizeClass} flex items-center`;

//  The farm's press key crafts while the card is up, as 4 did beside the
//  skills' 1 to 3. The sword's own press, a click on it among them, only
//  opens the card, so wood is spent at the button or its key alone. A
//  finger has no key, so the button shows none under one.
/** The sword's button: its key, Craft and the wood it takes, gold once
 *  the bag covers it, and a plate with the wood in salmon until then. */
function CraftButton() {
    const world = useWorld();
    const character = useCharacter();
    const isReady = useWorldRead(() => canCraftSword(world, character));
    const releasePointerFocus = useReleasePointerFocus();
    const craftAction = engineActions.interact;
    const craft = () => {
        if (!isReady) return;
        void sendCommand(world, bench.commands.craft, {
            weapon: WeaponName.Sword,
        });
        releasePointerFocus();
    };
    useAction(craftAction, { enabled: isReady, onPress: craft });
    const isTouch = usePreferredInput() === InputType.Touch;
    const key = readBoundKeys(craftAction)[0];
    const cost = <ItemCost item={FarmItem.Wood} need={swordWoodCost} />;
    if (!isReady)
        return (
            <Row align="center" className={craftPlateClass}>
                <Text size="base" className="font-semibold text-inherit">
                    Craft
                </Text>
                {cost}
            </Row>
        );
    return (
        <Button
            variant={ButtonVariant.Plain}
            label={swordCraftWords}
            {...(key && { keyShortcuts: key })}
            onPress={craft}
            className={`${cardButtonClass} ${buttonInkClass} ${craftSizeClass}`}
        >
            <Row gap="sm" align="center">
                {!isTouch && <BoundPrompt input={craftAction} />}
                <Text size="base" className="font-semibold text-inherit">
                    Craft
                </Text>
                {cost}
            </Row>
        </Button>
    );
}

//  The staff is shown before the bench can make it, so players see what
//  comes next, as a shop's coming item is. Its button is the dark plate at
//  full strength rather than the plain button's dimmed face, which reads
//  poorly over the glade.
/** The staff's button in the craft button's place: off, as the staff
 *  waits on its skills. */
function ComingSoonButton() {
    return (
        <Button
            variant={ButtonVariant.Plain}
            label="Coming soon"
            disabled
            //  A disabled button lands no press, but Button asks for one.
            onPress={() => undefined}
            className={`${craftPlateClass} opacity-100!`}
        >
            <Text size="base" className="font-semibold text-inherit">
                Coming soon
            </Text>
        </Button>
    );
}

/** The weapon's card while the player stands at it, beside the weapon on
 *  the side away from the character. */
function WeaponCard({ weapon }: Pick<BenchWeaponProps, "weapon">) {
    const isAt = useIsAtWeapon();
    if (!isAt) return null;
    return <WeaponCardPane weapon={weapon} />;
}

//  A phone held sideways leaves some 280 px under its browser's bars, and
//  one held upright about half its height over the character's head, where
//  the card stands there. The card's 16:9 clip took the height its craft
//  button or the head needs, so there the clip is a strip, and on an upright
//  screen under 780 px it goes, leaving the skills' buttons.
/** The clip's height on a screen too short for the whole card. */
const shortScreenClipClass = [
    "[@media(max-height:420px)]:aspect-auto [@media(max-height:420px)]:h-20",
    "[@media(orientation:portrait)_and_(max-height:1100px)]:aspect-auto",
    "[@media(orientation:portrait)_and_(max-height:1100px)]:h-20",
    "[@media(orientation:portrait)_and_(max-height:780px)]:hidden",
].join(" ");

/** A weapon's skills on its card: the chosen skill's clip and the skills'
 *  buttons under it. Mounted as the card opens, so the first skill is
 *  chosen each time. */
function CardSkills({ weapon }: Pick<BenchWeaponProps, "weapon">) {
    const { skills } = looks[weapon];
    const isStill = useSettings(isMotionReduced);
    const [chosenLabel, setChosenLabel] = useState(skills[0]?.label ?? "");
    const chosen =
        skills.find(({ label }) => label === chosenLabel) ?? skills[0];
    return (
        <>
            {chosen && (
                <m.video
                    //  A new element a skill, so the pressed skill's clip
                    //  plays from its start.
                    key={chosen.clip}
                    src={publicUrl(chosen.clip)}
                    //  Reduced motion holds the clip on its first frame,
                    //  with the browser's own controls to play it.
                    autoPlay={!isStill}
                    controls={isStill}
                    loop
                    muted
                    playsInline
                    aria-label={chosen.label}
                    className={`aspect-video w-full rounded-sm bg-black/40 object-cover ${shortScreenClipClass}`}
                />
            )}
            <m.div className="grid w-full grid-cols-3 gap-1.5">
                <Picker
                    options={skills.map(({ label, icon }, index) => ({
                        id: label,
                        label,
                        image: publicUrl(icon),
                        action: skillActions[index],
                    }))}
                    chosen={chosenLabel}
                    onChoose={setChosenLabel}
                    className={`${farmPromptClass} ${plateInkClass} ${skillButtonClass}`}
                />
            </m.div>
        </>
    );
}

/** The open card, growing out of its near edge, which stands on its
 *  place's point. */
function WeaponCardPane({ weapon }: Pick<BenchWeaponProps, "weapon">) {
    const isUpright = useThree(({ size }) => size.height > size.width);
    const { point, className, origin } = readCardPlace(weapon, { isUpright });
    return (
        <group position={point}>
            <Panel anchor={Anchor.At} keepOnScreen className={className}>
                <LazyMotion features={domAnimation}>
                    <m.div
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        transition={{
                            type: "spring",
                            duration: 0.35,
                            bounce: 0.3,
                        }}
                        className={origin}
                    >
                        <PadCardRow>
                            <WeaponCardBody weapon={weapon} />
                        </PadCardRow>
                    </m.div>
                </LazyMotion>
            </Panel>
        </group>
    );
}

//  The card shows what the weapon leads to, a clip of each skill, though
//  the farm's skills switch keeps the skills themselves off until a later
//  map: the plan page's bench card.
/** The card's page side: its picture, name and line, its skills' clip
 *  and buttons, and its craft button under the pane. */
export function WeaponCardBody({ weapon }: Pick<BenchWeaponProps, "weapon">) {
    const { name, line, picture } = looks[weapon];
    return (
        <LazyMotion features={domAnimation}>
            <m.div className="pointer-events-auto flex flex-col items-center gap-2">
                <Stack
                    gap="sm"
                    className={`${farmPromptClass} ${plateInkClass} w-72 items-center px-2 py-2`}
                >
                    <Row gap="sm" align="center">
                        <Image
                            src={publicUrl(picture)}
                            label=""
                            className="size-10 [image-rendering:pixelated]"
                        />
                        <Stack gap="none">
                            <Text
                                size="base"
                                className="font-semibold text-inherit"
                            >
                                {name}
                            </Text>
                            <Text size="xs" className="text-inherit opacity-80">
                                {line}
                            </Text>
                        </Stack>
                    </Row>
                    <CardSkills weapon={weapon} />
                </Stack>
                {isWeaponCraftable(weapon) ? (
                    <CraftButton />
                ) : (
                    <ComingSoonButton />
                )}
            </m.div>
        </LazyMotion>
    );
}

/** What `WeaponMesh` takes: the card's meshes, and whether they glow. */
interface WeaponMeshProps {
    parts: ReturnType<typeof shapeLyingCard>;
    isLit: boolean;
}

/** A weapon's card meshes, highlighted while it can be pressed. */
function WeaponMesh({ parts, isLit }: WeaponMeshProps) {
    const meshes = parts.map(({ texture, geometry }) => (
        <KitMesh
            key={texture.name}
            texture={texture}
            geometry={geometry}
            cutout
        />
    ));
    if (!isLit) return meshes;
    return (
        <SpriteHighlight tone={guideTones.everyday.colour}>
            {meshes}
        </SpriteHighlight>
    );
}

/** What `PlacedWeapon` takes. */
interface PlacedWeaponProps extends Pick<BenchWeaponProps, "weapon"> {
    isLit: boolean;
}

/** The sword lying on the bench's seat, or the staff standing in its
 *  rack, lit while `isLit`. */
function PlacedWeapon({ weapon, isLit }: PlacedWeaponProps) {
    const parts = useMemo(
        () =>
            weapon === WeaponName.Sword
                ? shapeLyingCard()
                : shapeStandingCard(),
        [weapon],
    );
    const rack = useMemo(() => shapeStaffRack(), []);
    if (weapon !== WeaponName.Sword)
        return (
            <>
                {rack.map(({ texture, geometry }) => (
                    <KitMesh
                        key={texture.name}
                        texture={texture}
                        geometry={geometry}
                    />
                ))}
                <group position={[0, rackFootHeight, 0]}>
                    <WeaponMesh parts={parts} isLit={isLit} />
                </group>
            </>
        );
    return (
        //  The sword leaves at its craft, so it casts live.
        <KitStillContext value={false}>
            <group position={[0, seatHeight, 0]} rotation={[0, slant, 0]}>
                <group rotation={lieBack}>
                    <WeaponMesh parts={parts} isLit={isLit} />
                </group>
            </group>
        </KitStillContext>
    );
}

/** What `BenchWeapon` takes. */
interface BenchWeaponProps {
    weapon: WeaponName;
    /** The sword's middle, on the ground under the bench's seat, or the
     *  staff's foot in its rack. */
    position: Position;
    /** Whether the station stands as scenery alone: no press point, tag,
     *  card or glow. */
    isQuiet?: boolean;
}

/** One weapon's station: the weapon, its press point beside it, its tag
 *  and its card, or the weapon alone while it is quiet. */
function BenchWeapon({ weapon, position, isQuiet = false }: BenchWeaponProps) {
    const traits = useMemo(() => [BenchWeaponTrait({ weapon })], [weapon]);
    //  A weapon the bench cannot make yet still opens its card, its
    //  button Coming soon, but wears no glow, which asks for a craft.
    const isPressed = !isQuiet;
    const isLit = isPressed && isWeaponCraftable(weapon);
    return (
        <Entity
            name={`${looks[weapon].name} ${weapon === WeaponName.Sword ? "on the bench" : "in its rack"}`}
            position={position}
            traits={traits}
        >
            {isPressed && (
                <>
                    <Interact
                        prompt={looks[weapon].name}
                        radius={weaponStations[weapon].reach}
                        offset={weaponStations[weapon].press}
                    />
                    {/*  The card stands in the prompt's place. */}
                    <InteractPrompt>{null}</InteractPrompt>
                </>
            )}
            <Views>
                <PlacedWeapon weapon={weapon} isLit={isLit} />
                {isPressed && (
                    <>
                        <WeaponTag weapon={weapon} position={position} />
                        <WeaponCard weapon={weapon} />
                    </>
                )}
            </Views>
        </Entity>
    );
}

/** What `BenchWeapons` takes: where the sword lies and the staff
 *  stands. */
export interface BenchWeaponsProps {
    sword: Position;
    staff: Position;
}

//  The bench stands on the camp's bare stony floor, and the staff's rack
//  on the grass at the woods' edge, whose cover would hide its ring and
//  its rack's foot. So the grass parts round the rack and its press point,
//  as round the axe's stump.
/** The staff's clearing: its middle between the rack and its press
 *  point, its radius past both, and the metres its edge fades over. */
const staffClearing = {
    offset: [-0.2, 0.4],
    radius: 1.2,
    falloff: 0.4,
} as const;

//  One weapon at this step. Once the sword
//  is made the player cannot switch to the staff here, so its rack stands
//  quiet, with no press, tag, card or glow.
/** The glade's two first weapons: the wooden sword on the workbench,
 *  until the player makes it, and the staff in its rack beside it, quiet
 *  once the sword is made. */
export function BenchWeapons({ sword, staff: staffAt }: BenchWeaponsProps) {
    const world = useWorld();
    const isMade = useWorldRead(() => isSwordCrafted(world));
    return (
        <>
            {!isMade && (
                <BenchWeapon weapon={WeaponName.Sword} position={sword} />
            )}
            <BenchWeapon
                weapon={WeaponName.Staff}
                position={staffAt}
                isQuiet={isMade}
            />
            <CoverClearing
                center={[
                    staffAt[0] + staffClearing.offset[0],
                    staffAt[2] + staffClearing.offset[1],
                ]}
                radius={staffClearing.radius}
                falloff={staffClearing.falloff}
            />
        </>
    );
}
