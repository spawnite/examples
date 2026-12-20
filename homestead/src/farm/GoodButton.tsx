import { Button, ButtonVariant } from "@spawnite/engine";
import { createContext, useContext, type ReactNode, type Ref } from "react";
import { followGood, openGoodPage } from "./bookStore";
import { itemNames, type FarmItem } from "./items";

/** Whether a good's press stands inside the book, where it follows the
 *  trail, rather than outside it, where it starts one. */
export const InBookContext = createContext(false);

/** What `GoodButton` takes: the good, what a reader hears after its name,
 *  such as its price or a count, and the face it draws. */
export interface GoodButtonProps {
    item: FarmItem;
    /** Read after the name, such as "20 coins, locked" or "2 of 3". */
    detail?: string;
    /** Whether the face's own text names the button: the good's name and
     *  any text for a reader alone beside it, such as a count that changes
     *  while it shows. Button keys its face by its label, so a label that
     *  changed with a count would replay the face's swap at each change.
     *  @defaultValue `false`: the good's name and `detail` */
    isNamedByFace?: boolean;
    className?: string;
    children: ReactNode;
    ref?: Ref<HTMLButtonElement>;
}

/** A good's picture or name as a press that opens its page in the book,
 *  named for a reader by the good and what the face shows of it. */
export function GoodButton({
    item,
    detail,
    isNamedByFace = false,
    className,
    children,
    ref,
}: GoodButtonProps) {
    const name = itemNames[item].one;
    const open = useContext(InBookContext) ? followGood : openGoodPage;
    return (
        <Button
            ref={ref}
            variant={ButtonVariant.Plain}
            label={
                isNamedByFace ? undefined : detail ? `${name}, ${detail}` : name
            }
            onPress={() => open(item)}
            className={className}
        >
            {children}
        </Button>
    );
}
