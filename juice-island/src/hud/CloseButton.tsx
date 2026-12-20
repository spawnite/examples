import { Button, ButtonVariant, Icon } from "@spawnite/engine";

interface CloseButtonProps {
    onPress: () => void;
}

/** The round red X in a sheet's top right corner. */
export function CloseButton({ onPress }: CloseButtonProps) {
    return (
        <Button
            variant={ButtonVariant.Plain}
            label="Close"
            onPress={onPress}
            className="absolute top-[0.5em] right-[0.5em] size-[2.4em] rounded-full border-[0.18em] border-white bg-[linear-gradient(180deg,#ff6b5b,#d92b1c)] text-white shadow-[0_0.18em_0_rgb(0_0_0/35%)] outline-[0.15em] outline-[var(--island-wood-edge)]"
        >
            <Icon name="x" className="size-[1.3em] stroke-[3.5]" />
        </Button>
    );
}
