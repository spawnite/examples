import { Image } from "@spawnite/engine";

interface IslandPictureProps {
    /** The file under the game's `assets/ui` folder. */
    picture: string;
    label: string;
    className?: string;
}

/** One of the HUD's painted icons, by its file's name. */
export function IslandPicture({
    picture,
    label,
    className,
}: IslandPictureProps) {
    return (
        <Image
            src={`assets/ui/${picture}.webp`}
            label={label}
            className={`object-contain drop-shadow-[0_0.15em_0_rgb(0_0_0/25%)] ${className ?? ""}`}
        />
    );
}
