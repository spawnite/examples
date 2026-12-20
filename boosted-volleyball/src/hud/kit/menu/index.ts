//  The menus' kit, one import for every lobby page: see README.md beside
//  this file.
import "./menu.css";

export {
    MainButton,
    MainState,
    MenuRow,
    Plate,
    PlateKind,
    QuietButton,
    Tile,
    TileSize,
    type ItemStateProps,
    type MainButtonProps,
    type PressableProps,
} from "./buttons";
export {
    BarPlate,
    SettingsButton,
    MenuTab,
    KeyHints,
    QuestionPlate,
    type Answer,
    type MenuHint,
} from "./bars";
export {
    LockMark,
    MenuGlyph,
    MenuPress,
    menuPresses,
    type MenuPressControl,
} from "./press";
export {
    SegmentForm,
    Segmented,
    type SegmentedProps,
    type SegmentOption,
    type SegmentReadOnly,
} from "./Segmented";
export { MenuFoot } from "./MenuFoot";
export { SearchStrip } from "./SearchStrip";
export { useMenuBack } from "./useMenuBack";
export { HeadingRole, MenuFrame, MenuHeading, MenuLine } from "./type";
