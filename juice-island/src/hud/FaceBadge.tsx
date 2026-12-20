import { Text } from "@spawnite/engine";
import { hashName } from "./crew";

/** The skin tones, hair colours and backdrops a placeholder face draws
 *  from, picked by the person's id, so one person keeps one face. */
const skins = ["#f6d2b0", "#e8b48a", "#c98b5e", "#8d5a3b"];
const hairs = ["#3b2414", "#6b3b1c", "#c9772e", "#1f1a17", "#e2b04a"];
const backdrops = ["#8fd3f0", "#ffd88a", "#b9e6a4", "#f6b3c4"];

interface FaceBadgeProps {
    /** The person's player id, or their name where the id is unknown. */
    seed: string;
    /** Who it is, for a screen reader. */
    name: string;
    /** Whether the person is on now: a green dot. */
    isOn: boolean;
}

/** A person's round face badge on a plate, with a bright green dot while
 *  they are on, on a friend's island. */
//  ponytail: a drawn placeholder face for everyone, since no account has a
//  picture yet; the picture goes inside the ring once one does.
export function FaceBadge({ seed, name, isOn }: FaceBadgeProps) {
    const hash = hashName(seed);
    const skin = skins[hash % skins.length];
    const hair = hairs[(hash >>> 3) % hairs.length];
    const backdrop = backdrops[(hash >>> 6) % backdrops.length];
    const isLongHair = ((hash >>> 9) & 1) === 1;
    return (
        <Text as="span" className="island-badge relative">
            <svg
                viewBox="0 0 40 40"
                role="img"
                aria-label={isOn ? `${name}, on now` : name}
                className="size-full rounded-full"
            >
                <rect width="40" height="40" fill={backdrop} />
                {isLongHair && (
                    <path
                        d="M8 22 Q7 6 20 6 Q33 6 32 22 L33 36 L7 36 Z"
                        fill={hair}
                    />
                )}
                <path d="M11 40 Q11 31 20 31 Q29 31 29 40 Z" fill="#2f8f9d" />
                <rect x="17" y="25" width="6" height="7" fill={skin} />
                <ellipse cx="20" cy="19" rx="9" ry="10" fill={skin} />
                <path
                    d="M10.5 18 Q10 8 20 8 Q30 8 29.5 18 Q25 12 20 13 Q15 12 10.5 18 Z"
                    fill={hair}
                />
                <circle cx="16.5" cy="19.5" r="1.3" fill="#2b1a10" />
                <circle cx="23.5" cy="19.5" r="1.3" fill="#2b1a10" />
                <path
                    d="M16.5 23.5 Q20 26.5 23.5 23.5"
                    stroke="#7a3b22"
                    strokeWidth="1.2"
                    fill="none"
                    strokeLinecap="round"
                />
                <circle
                    cx="13.5"
                    cy="22.5"
                    r="1.6"
                    fill="#f08a7a"
                    opacity="0.5"
                />
                <circle
                    cx="26.5"
                    cy="22.5"
                    r="1.6"
                    fill="#f08a7a"
                    opacity="0.5"
                />
            </svg>
            {isOn && (
                <Text
                    as="span"
                    className="absolute -right-[0.15em] -bottom-[0.15em] size-[0.8em] rounded-full border-[0.14em] border-white bg-[var(--island-go)]"
                >
                    {null}
                </Text>
            )}
        </Text>
    );
}
