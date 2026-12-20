import { Text } from "@spawnite/engine";
import type { ReactNode } from "react";

//  The page frame and the type roles every menu page uses.

/** The page frame: one centred 16:9 frame inside any screen, which every
 *  menu's chrome keeps to while the scene behind it stays full bleed. */
export function MenuFrame({
    className,
    children,
}: {
    className?: string;
    children: ReactNode;
}) {
    return (
        <Text
            as="div"
            className={`ss-k ss-k-frame${className ? ` ${className}` : ""}`}
        >
            {children}
        </Text>
    );
}

/** A heading's role, which sets its face and size. */
export enum HeadingRole {
    /** The results' headline: VICTORY, DEFEAT. 72 at 1080. */
    Hero = "hero",
    /** A page's title: TRAINING, CUSTOM MATCH. 48 at 1080. */
    Page = "page",
    /** The Rank page's division: GOLD II. 36 at 1080. */
    Division = "division",
    /** An item's title in the UI face, in title case. 24 at 1080. */
    Title = "title",
}

const headingTags: Readonly<Record<HeadingRole, "h1" | "h2" | "h3">> = {
    [HeadingRole.Hero]: "h1",
    [HeadingRole.Page]: "h1",
    [HeadingRole.Division]: "h2",
    [HeadingRole.Title]: "h3",
};

/** A heading in its role's face and size. The wide face draws in
 *  capitals by its style, so the words are written as a sentence. */
export function MenuHeading({
    role,
    className,
    children,
}: {
    role: HeadingRole;
    className?: string;
    children: ReactNode;
}) {
    return (
        <Text
            as={headingTags[role]}
            className={`ss-k-${role}${className ? ` ${className}` : ""}`}
        >
            {children}
        </Text>
    );
}

/** A line under a title, a label or a hint's words, in the UI face at 17
 *  at 1080 and never under 14 px. */
export function MenuLine({ children }: { children: ReactNode }) {
    return <Text className="ss-k-line">{children}</Text>;
}
