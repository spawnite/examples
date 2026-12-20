import { Text } from "@spawnite/engine";

/** A round clock badge on a plate, in a face badge's ring, for a place
 *  the player was lately. */
export function ClockBadge() {
    return (
        <Text as="span" className="island-badge">
            <svg
                viewBox="0 0 40 40"
                role="img"
                aria-label="Recent"
                className="size-full rounded-full"
            >
                <circle cx="20" cy="20" r="20" fill="var(--island-parchment)" />
                <circle
                    cx="20"
                    cy="20"
                    r="14"
                    fill="none"
                    stroke="var(--island-wood-edge)"
                    strokeWidth="3"
                />
                <path
                    d="M20 12 V20 L26 23"
                    stroke="var(--island-wood-edge)"
                    strokeWidth="3.2"
                    fill="none"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
            </svg>
        </Text>
    );
}
