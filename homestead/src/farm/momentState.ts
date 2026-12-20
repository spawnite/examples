import { defineTrait } from "@spawnite/engine/core";
import type { FarmCrop } from "./crops";

//  The lessons' ids and the world's record of them, apart from their
//  rules, so the guide's chain reads a lesson done, such as the first
//  ship's, without importing the rules that read the chain.

/** A mechanic the guide teaches the moment it first matters. */
export enum GuideMoment {
    /** The farmhouse door at the first evening, with the bed. */
    Sleep = "sleep",
    /** The inn's door on the village from bedtime, until a night there. */
    Inn = "inn",
    /** The ship at the quay's berth, at the first ship the player meets
     *  there, until a crate is loaded. Before the board's lesson, since a
     *  ship's hours pass and a pinned request waits. */
    Ship = "ship",
    /** The harbour's board at the first special request the player meets
     *  there, until one is filled. It comes before the house's lead, which
     *  points off the harbour, which has no bed, so a player who never
     *  buys the house still meets it, by day or night. */
    SpecialRequest = "special-request",
    /** The player's house for sale once the inn's lesson is done, to buy,
     *  repair and sleep in, until a night there. */
    Home = "home",
    /** The harbour hill's gate once the first ship's lesson is done, a
     *  milestone, until the hill stands open. */
    Hill = "hill",
    /** The keeper's line on the first rain. */
    Rain = "rain",
    /** The board's line at its reveal: filling it brings a neighbour. */
    Neighbour = "neighbour",
    /** A crop other than wheat, through the picker at a plot's sign. */
    AnotherCrop = "another-crop",
    /** An overgrown patch, once the mill stands, to clear into a plot. */
    NewPlot = "new-plot",
    /** The village's locked plots, once its farmhand works its fields. */
    VillagePlot = "village-plot",
    /** The woodlot's sign, the seed bin, then a spot, once a house's
     *  repair lacks wood or the woodlot opens. */
    Woodlot = "woodlot",
    /** The barn's trough and its wheat, from the first afternoon on the
     *  village. */
    Barn = "barn",
    /** The village bakery's site, once its baker has moved in. */
    VillageBakery = "village-bakery",
    /** The larder, once the baker holds her job. */
    Larder = "larder",
    /** Each hill house in turn once the hill stands open, until all three
     *  stand whole. */
    HillHouse = "hill-house",
    /** Tobin once he moves in, to hire, then the cart's post, until his
     *  cart's first load reaches the larder. */
    Cart = "cart",
    /** A cue on the welcome card's tour alone, or a replay: the goal
     *  plate, which a press opens on the road ahead. A new farm learns the
     *  plate from its first step. */
    Plate = "plate",
    /** A cue after the first sale: the book, opened on bread, says why
     *  the farm needs a mill. */
    Book = "book",
    /** A cue after the book's: the bag and its groups. */
    Bag = "bag",
    /** A cue as the first customer sets out for the village bakery. */
    Customers = "customers",
    /** A line on the first arrival card that shows work done away, said
     *  on the card itself, so no lesson in the step row hides it. */
    Arrival = "arrival",
    /** A cue on the first snowy morning. */
    Snow = "snow",
    /** A cue once the quay stands: the harbour's store. */
    Store = "store",
    /** A cue once the craft street stands: its shops' upgrades. */
    Shops = "shops",
    /** A cue at the forge: it waits for ore from the mine. */
    Smith = "smith",
    /** The game's title card as a new glade opens, before every other
     *  tip there. Done at the player's first move or at its seconds'
     *  close. */
    Title = "title",
    /** The movement controls over the movement control on a new glade,
     *  once the title has left. Done once the player has walked a few
     *  steps, which the coach counts. */
    Run = "run",
    /** The bag's button on the glade once its first wood is in the bag,
     *  over a dimmed screen. Done at a press, the bag opened, or the
     *  glade passed. */
    FirstWood = "first-wood",
    /** The adventurer's thoughts on the glade, one line at the bottom as
     *  each of its steps starts, as gladeThoughts.ts words them: on
     *  waking, near the axe, and as the oaks', the bench's, the post's
     *  and the road's steps start. Each is a tip, done at its seconds'
     *  close, a click, or its step passed. */
    ThoughtWake = "thought-wake",
    ThoughtNearAxe = "thought-near-axe",
    ThoughtFellOaks = "thought-fell-oaks",
    ThoughtCraftWeapon = "thought-craft-weapon",
    ThoughtTrainPost = "thought-train-post",
    ThoughtDodgeDummy = "thought-dodge-dummy",
    ThoughtTravelFarm = "thought-travel-farm",
    /** The dash's button, with its key or its pad button, on the farm
     *  as an enemy first notices the player there. Done at the player's
     *  first dash. */
    Dodge = "dodge",
    /** The multi slash's button, with its key or its pad button, on the
     *  farm as an enemy notices the player once the dodge's lesson is
     *  done. Done at the player's first slash. */
    Skills = "skills",
}

/** Every moment, in the order one takes the marker over another: the
 *  doors' and the rain's first, since their hours pass. The house's sits
 *  with the doors: its bedtime lead passes with the hours, and by day it
 *  is a milestone, which leads before a lesson as the chain's do. */
export const guideMoments: readonly GuideMoment[] = Object.values(GuideMoment);

/** On the world: the moments triggered and waiting, those done, which
 *  never show again, the crop the crop lesson asked for as it triggered,
 *  which it keeps until that crop is sown, whether the board's line has
 *  spoken while the player stood away from the board, and whether the
 *  inn's lesson has marked the inn's door itself, and whether the ship's
 *  has marked the berth. The save keeps the first three, so a reload
 *  says the board's line and marks the inn and the berth again. It also
 *  keeps whether the welcome card is due, true for a player whose save
 *  came from before the chapters and false on a new farm, and the replay
 *  of the lessons: null while none runs, else the lessons it has passed,
 *  those shown since it began or, on the welcome card's tour, every
 *  lesson but the tour's three from the start. */
export const MomentsTrait = defineTrait("guideMoments", {
    due: (): GuideMoment[] => [],
    done: (): GuideMoment[] => [],
    crop: null as FarmCrop | null,
    isBoardLineHeard: false,
    isInnMarked: false,
    isShipMarked: false,
    isWelcomeDue: false,
    replay: (): GuideMoment[] | null => null,
    /** The lessons the player has seen while the replay runs, before
     *  their end read true, so their end now counts them shown. A lesson
     *  whose thing already stands, such as a mill built, is never seen
     *  before its end and ends at its close alone. The save keeps none:
     *  a reload reads each lesson again. */
    replaySeen: (): GuideMoment[] => [],
});
