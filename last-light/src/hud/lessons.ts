import {
    addOrSetTrait,
    defineSave,
    defineTrait,
    Reach,
    type Authority,
    type Entity,
} from "@spawnite/engine/core";
import { z } from "@spawnite/schema";

//  The lessons: one line each, shown the first time its moment comes to a
//  player and never again. What a player was taught is the player's, not
//  a world's, so a friend's world or a new one teaches nothing twice.

/** Every lesson, by the id its seen mark is kept under. */
export enum Lesson {
    /** The walk's keys, at a newcomer's first spawn. */
    Move = "move",
    /** The aim and the trigger, in a night's lead. */
    Shoot = "shoot",
    /** A hunter's wind-up at the player. */
    Tell = "tell",
    Runner = "runner",
    /** The first flame-biter of the player's own night. */
    FlameBiter = "flame-biter",
    /** The first thrower, which hurls fire at the player from range. */
    Caster = "caster",
    /** The first heavy, which strikes the flame. */
    Heavy = "heavy",
    Ember = "ember",
    /** The first hurt by day outside a lantern's light, near one. */
    LightHeals = "light-heals",
    /** A guarded site ahead by day. */
    Crouch = "crouch",
    /** Two kinds of round for the gun in hand. */
    Rounds = "rounds",
    /** The group's first wall: a piece taken down gives all its cost back. */
    TakeDown = "take-down",
    /** The first bell of a home with walls: the home returns at dawn. */
    HomeReturns = "home-returns",
    /** The level that opens each kiln's goods. */
    Iron = "iron",
    HeartCharcoal = "heart-charcoal",
    /** The first hurt with a heal in the bag: over the quick item's card
     *  where it shows, on the lesson line on a touch screen. */
    Heal = "heal",
    /** The player's first combat mark: what it opens and what it bars. */
    Mark = "mark",
    /** The first crossing into the Deep, which its title teaches. */
    Deep = "deep",
    /** Embers carried where they bank, by a player who never banked. */
    Bank = "bank",
}

/** On a player, the room's and that player's page alone: each lesson the
 *  player was taught, in the order shown. */
export const LessonsSeenTrait = defineTrait(
    "lessonsSeen",
    () => ({ seen: [] as string[] }),
    { reach: Reach.Owner },
);

const none: readonly string[] = [];

/** The lessons `player` was taught: none before the page has a player. */
export const readLessonsSeen = (player: Entity | null): readonly string[] =>
    player?.get(LessonsSeenTrait)?.seen ?? none;

/** Marks `lesson` taught to `player`. */
export function markLessonSeen(
    writer: Authority,
    player: Entity,
    lesson: Lesson,
) {
    const seen = readLessonsSeen(player);
    if (!seen.includes(lesson))
        addOrSetTrait(writer, player, LessonsSeenTrait, {
            seen: [...seen, lesson],
        });
}

/** Takes every mark off `player`, so a play check meets each line again. */
export function forgetLessons(writer: Authority, player: Entity) {
    if (readLessonsSeen(player).length > 0)
        addOrSetTrait(writer, player, LessonsSeenTrait, { seen: [] });
}

/** What the player was taught, in the player's own record, in every world.
 *  A record kept before it holds none, so the player meets each line at
 *  its next moment. A mark of a lesson no longer told is kept as it is. */
export const lessonsSave = defineSave({
    scopes: ["player"],
    version: 1,
    schema: z.object({ seen: z.array(z.string()) }),
    read: ({ player }) => ({ seen: [...readLessonsSeen(player)] }),
    restore: ({ writer, player }, saved) => {
        if (saved.seen.length > 0)
            addOrSetTrait(writer, player, LessonsSeenTrait, {
                seen: [...saved.seen],
            });
    },
});
