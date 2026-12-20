import { Text } from "@spawnite/engine";
import { IslandPicture } from "./IslandPicture";
import { SpokenAs } from "./SpokenAs";

export interface PictureLineProps {
    picture: string;
    /** The value beside the picture: a count or a word. */
    value: string;
    /** The line in words, for a screen reader. */
    label: string;
}

/** A bubble's line as a picture and a value, named in words for a screen
 *  reader, as the full queue's line is its mark and one word. */
export function PictureLine({ picture, value, label }: PictureLineProps) {
    return (
        <Text
            as="output"
            aria-label={label}
            className="island-ink flex items-center justify-center gap-2"
        >
            <SpokenAs words={label}>
                <IslandPicture
                    picture={picture}
                    label=""
                    className="size-[1.9em]"
                />
                {value}
            </SpokenAs>
        </Text>
    );
}
