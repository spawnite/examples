import {
    Row,
    SettingKind,
    SettingRow,
    useDeviceSetting,
} from "@spawnite/engine";
import type { ComponentProps } from "react";

/** What `BookRow` takes: a Row's own props. */
export type BookRowProps = ComponentProps<typeof Row>;

//  Factoriopedia's and Satisfactory's codex entries read as one column
//  of lines under thin rules, with no box round each.
/** One line of a book page's open list: what it is at the left, its value
 *  at the right, 11 px above and below. Its list draws the rule between
 *  lines with `bookListClass`. */
export function BookRow({ className, ...props }: BookRowProps) {
    return (
        <Row
            gap="sm"
            justify="between"
            {...props}
            className={`min-w-0 py-[11px] ${className ?? ""}`}
        />
    );
}

/** The classes on a book page's list: a thin rule between its lines. */
export const bookListClass = "divide-y divide-current/15";

//  A locked thing's lock shows in its grey picture and the lock mark, so
//  its words stay legible: this ink reads at about 6:1 on the plate.
/** The ink of a locked thing's words in the book, dimmer than the
 *  plate's own. */
export const lockedInkClass = "text-[#a8987c]";

/** A locked thing's picture in the book: grey and dimmed, its shape
 *  still clear on the plate. */
export const lockedPictureClass = "opacity-65 grayscale";

/** Whether this device keeps the book on the farm's solid plate, and its
 *  setter. The book is see-through until the player turns it solid. */
export const useSolidBook = () => useDeviceSetting("solidBook", false);

/** The Game tab's Solid book switch. */
export function SolidBookSetting() {
    const [isSolid, setSolid] = useSolidBook();
    return (
        <SettingRow
            kind={SettingKind.Toggle}
            label="Solid book"
            value={isSolid}
            defaultValue={false}
            onChange={setSolid}
        />
    );
}
