import { useEffect, useState, type CSSProperties } from "react";
import {
    Align,
    Hud,
    readGameSeconds,
    Stack,
    Text,
    TransformTrait,
    useCharacter,
    useLoading,
    useSettings,
    useWorld,
    useWorldRead,
    isMotionReduced,
} from "@spawnite/engine";
import { readLocalPlayer, type World } from "@spawnite/engine/core";
import { findGuardianShare } from "../landmarks/GuardianBar";
import { isNightNear, readReaderId } from "../map/mapPicture";
import { useLessonMarks } from "./lessonMarks";
import { readLessonsSeen } from "./lessons";
import { useShownLesson } from "./shownLesson";
import { isNewsAbove, NewsRank, TopNews } from "./topSlots";
import {
    noteTaughtLesson,
    readTitleEnd,
    settleTaughtLessons,
    stepPlaceTitles,
    TitleTone,
    type PlaceTitle,
    type TitleSource,
} from "./placeTitle";

//  The place's title in the top's news row: the name between two thin
//  rules in the place's accent, its one line under it, and a first visit's
//  lines on a soft wash. It fades in, holds and fades out over its seconds,
//  and draws nothing while a fight's own prompt holds the top of the
//  screen: a lesson, a guardian's bar or a night near. A news line that
//  outranks it, or a loading screen over the page, stands its clock still,
//  so it goes on after from where it stood. Its look is the `ll-place` classes in src/styles.css.

/** Whether a fight's own prompt holds the top of the screen for the
 *  reader standing at `at`. */
function isTopHeld(
    world: Parameters<Parameters<typeof useWorldRead>[0]>[0],
    at: { x: number; z: number } | undefined,
) {
    if (useShownLesson.getState().lesson !== null) return true;
    if (!at) return false;
    return (
        findGuardianShare(world, at) !== null ||
        isNightNear(world, readReaderId(world), at)
    );
}

/** The title `source` posted, while it is the one showing. Every
 *  source's view steps the one queue, so one title shows at a time. */
export function PlaceTitleView({ source }: { source: TitleSource }) {
    const world = useWorld();
    const character = useCharacter();
    const isStill = useSettings(isMotionReduced);
    const shown = useWorldRead((read) => {
        const at = character?.get(TransformTrait)?.position;
        const now = readGameSeconds(read);
        const showing = stepPlaceTitles(
            read,
            now,
            isTopHeld(read, at),
            isNewsAbove(NewsRank.Place) || useLoading.getState().covered,
        );
        if (!showing || showing.title.source !== source) return null;
        return {
            ...showing.title,
            atSeconds: showing.atSeconds,
            endsAtSeconds: readTitleEnd(showing),
        };
    });
    const lesson = shown?.lesson;
    useEffect(() => {
        if (lesson) noteTaughtLesson(world, lesson);
    }, [lesson, world]);
    if (!shown) return null;
    return (
        <Hud>
            <TopNews rank={NewsRank.Place}>
                <TitleCard
                    key={`${shown.title} ${shown.atSeconds}`}
                    shown={shown}
                    world={world}
                    isStill={isStill}
                />
            </TopNews>
        </Hud>
    );
}

/** One title as it shows, its fade fitted from when it showed to its
 *  end. It starts as far in as its seconds have run, so a title a hold
 *  hid comes back where its clock stands. */
function TitleCard({
    shown,
    world,
    isStill,
}: {
    shown: PlaceTitle & { atSeconds: number; endsAtSeconds: number };
    world: World;
    isStill: boolean;
}) {
    const { title, line, more, tone, atSeconds, endsAtSeconds } = shown;
    const [intoSeconds] = useState(
        () =>
            Math.round(Math.max(0, readGameSeconds(world) - atSeconds) * 1000) /
            1000,
    );
    return (
        <Stack
            role="status"
            align={Align.Center}
            data-place-title={tone}
            className={`ll-place${isStill ? " ll-still" : ""}${tone === TitleTone.Plain ? "" : ` ll-place-${tone}`}`}
            style={
                {
                    "--ll-place-seconds": `${endsAtSeconds - atSeconds}s`,
                    "--ll-place-delay": `${-intoSeconds}s`,
                } as CSSProperties
            }
        >
            <Text className="ll-place-name">{title}</Text>
            {line && <Text className="ll-place-line">{line}</Text>}
            {more && more.length > 0 && (
                <Stack align={Align.Center} className="ll-place-more">
                    {more.map((each) => (
                        <Text key={each} className="ll-place-more-line">
                            {each}
                        </Text>
                    ))}
                </Stack>
            )}
        </Stack>
    );
}

/** Marks in the player's record each lesson a title taught, and sends a
 *  mark the link lost again until the record holds it, as the lesson
 *  line does. Mounted once, beside the titles that teach. */
export function useTaughtLessonMarks() {
    const world = useWorld();
    const pendingKey = useWorldRead((read) =>
        settleTaughtLessons(
            read,
            readLessonsSeen(readLocalPlayer(read) ?? null),
        ).join(","),
    );
    useLessonMarks(world, pendingKey);
}
