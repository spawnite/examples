import { Text } from "@spawnite/engine";

interface RopeBannerProps {
    title: string;
}

/** A row's banner: a wooden board hung from two short rope stubs, with a
 *  flower at each end, hung over the sea. */
export function RopeBanner({ title }: RopeBannerProps) {
    return (
        <Text as="div" className="island-hud relative pt-[1.1em]">
            <Text
                as="span"
                className="island-rope absolute top-0 left-[1.1em] h-[1.5em] w-[0.3em]"
            >
                {null}
            </Text>
            <Text
                as="span"
                className="island-rope absolute top-0 right-[1.1em] h-[1.5em] w-[0.3em]"
            >
                {null}
            </Text>
            <Text
                as="div"
                className="island-wood island-outlined island-cream relative rounded-[0.5em] px-[1.6em] py-[0.15em] text-[1.45em] whitespace-nowrap"
            >
                {title}
            </Text>
            <Flower className="absolute top-[0.6em] -left-[0.55em]" />
            <Flower className="absolute top-[0.6em] -right-[0.55em]" />
        </Text>
    );
}

interface FlowerProps {
    className: string;
}

/** A white frangipani on two leaves, pinned to a banner's end. */
function Flower({ className }: FlowerProps) {
    return (
        <svg
            viewBox="0 0 40 40"
            aria-hidden
            className={`size-[1.9em] ${className}`}
        >
            <ellipse
                cx="10"
                cy="26"
                rx="10"
                ry="4.5"
                fill="#3f8f2a"
                transform="rotate(-30 10 26)"
            />
            <ellipse
                cx="30"
                cy="27"
                rx="10"
                ry="4.5"
                fill="#56a83a"
                transform="rotate(25 30 27)"
            />
            {[0, 72, 144, 216, 288].map((turn) => (
                <ellipse
                    key={turn}
                    cx="20"
                    cy="12"
                    rx="5.5"
                    ry="8"
                    fill="#fffaf0"
                    stroke="#e9d9b8"
                    strokeWidth="0.8"
                    transform={`rotate(${turn} 20 20)`}
                />
            ))}
            <circle cx="20" cy="20" r="4" fill="#ffc93c" />
        </svg>
    );
}
