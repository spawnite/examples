import {
    addOrSetTrait,
    defineTrait,
    NpcTrait,
    useAuthorityEffect,
    useEntity,
    useTrait,
    type CharacterViewProps,
} from "@spawnite/engine";
import {
    CharacterSprite,
    SpriteShadowCasting,
    type CharacterSpriteProps,
    type SpriteClip,
    type SpriteLightingOptions,
    type SpriteSheet,
} from "@spawnite/engine/2d";
import {
    CharacterPreset,
    defineCharacterSheet,
    HatStyle,
    readSheetDirections,
    type CharacterSheet,
    type CharacterSheetOptions,
    type FieldClip,
} from "./characters";
import { requireOneOf } from "./painters/characters";
import { CritterKind, defineCritterSheet } from "./painters/critters";
import { useFootstepCount } from "./strides";
import type { FigureClip, FigureSheet } from "./painters/figure";
import { DoorwayStep } from "./doorwayStep";

/** Which sheet a character wears: a drawn character's preset or a
 *  critter's kind, and the seed that picks its parts. */
export type AppearanceKind = `${CharacterPreset}` | `${CritterKind}`;

//  Roblox's HumanoidDescription and Unity's Sprite Resolver hold a look's
//  choice on the instance, which a renderer applies; this trait does the
//  same for a painted sheet, as plain values a room streams.
export const AppearanceTrait = defineTrait("appearance", {
    kind: "villager",
    seed: 0,
    /** The hat it wears in place of the one its seed picks, or "" for
     *  the seed's own. */
    hat: "",
});

/** What `Appearance` takes: the trait's values. */
export interface AppearanceProps {
    kind: AppearanceKind;
    seed: number;
    /** A hat it wears in place of the one its seed picks, such as a
     *  villager's Santa hat for the season, on the same drawing.
     *  @defaultValue the seed's own */
    hat?: HatStyle | `${HatStyle}`;
}

/** Gives the character it stands in, such as an `Npc`, its sheet:
 *  `<Npc name="Mira"><Appearance kind="villager" seed={8} /></Npc>`. */
export function Appearance({ kind, seed, hat }: AppearanceProps) {
    const entity = useEntity();
    useAuthorityEffect(
        //  Set in place, with no cleanup: the trait goes with its
        //  character, which may be gone by the time a cleanup ran.
        (authority) => {
            addOrSetTrait(authority, entity, AppearanceTrait, {
                kind,
                seed,
                hat: hat ?? "",
            });
        },
        [entity, kind, seed, hat],
    );
    return null;
}

/** A player's look: a sheet's kind and seed, and a person's parts the
 *  seed would otherwise pick, such as `topColor`, which no trait streams
 *  since every page draws its players from the same module. */
export interface PlayerAppearance
    extends
        AppearanceProps,
        Partial<Omit<CharacterSheetOptions, "preset" | "seed">> {}

const kinds: readonly AppearanceKind[] = [
    ...Object.values(CharacterPreset),
    ...Object.values(CritterKind),
];
/** A look's sheet, and the recolor a drawn character's top wears. */
type AppearanceSheet = FigureSheet & Partial<Pick<CharacterSheet, "recolor">>;

const sheets = new Map<string, AppearanceSheet>();

//  ponytail: one texture, so one batch and one draw, per appearance; an
//  atlas of several characters, as RPG Maker packs eight a file, lifts it
//  once a village's count costs a frame.
/** A look to paint: a player's, or a trait's, whose kind a room sent. */
interface SheetRequest extends Omit<PlayerAppearance, "kind" | "hat"> {
    kind: string;
    hat?: string;
}

/** The sheet for `kind` and `seed` with a person's `parts`, painted
 *  once for the page however many characters wear it. The trait arrives
 *  from a room, so its kind is checked here. */
export function requireAppearanceSheet({
    kind,
    seed,
    hat,
    ...parts
}: SheetRequest): AppearanceSheet {
    //  The trait's "" and a player's look with no hat are one sheet.
    const named = { ...parts, ...(hat && { hat }) };
    const key = `${kind}:${String(seed)}:${JSON.stringify(named)}`;
    let sheet = sheets.get(key);
    if (!sheet) {
        const checked = requireOneOf("appearance kind", kind, kinds);
        const isCritter = (Object.values(CritterKind) as string[]).includes(
            checked,
        );
        if (isCritter && hat)
            throw new Error(
                `A ${checked} wears no hat: leave the hat out of its appearance.`,
            );
        sheet = isCritter
            ? defineCritterSheet({ kind: checked as CritterKind, seed })
            : defineCharacterSheet({
                  ...parts,
                  ...(hat && {
                      hat: requireOneOf("hat", hat, Object.values(HatStyle)),
                  }),
                  preset: checked as CharacterPreset,
                  seed,
              });
        sheets.set(key, sheet);
    }
    return sheet;
}

/** Starts the sheet of a look the game draws as it opens loading with the
 *  page, rather than when its character mounts: called at module scope,
 *  such as `preloadAppearanceSheet({ kind: "chicken", seed: 1 })` beside
 *  the scene that places the hen. */
export function preloadAppearanceSheet(appearance: PlayerAppearance): void {
    requireAppearanceSheet(appearance);
}

/** What `PaintedCharacter` takes: the engine's character view props, the
 *  player's look, and how it casts. `Drawn` names the clips a game's own
 *  sheet adds beside the kit's, such as a held weapon's idle. */
export interface PaintedCharacterProps<
    Drawn extends string = never,
> extends CharacterViewProps {
    /** The look of a player's character, which holds no appearance. */
    player: PlayerAppearance;
    /** @defaultValue `SpriteShadowCasting.Proxy` */
    castShadow?: SpriteShadowCasting;
    /** How it takes the light, as `CharacterSprite`'s `lit`, such as a
     *  brighter night glow so it reads on dark ground.
     *  @defaultValue `true`, the engine's lit sprite */
    lit?: true | SpriteLightingOptions;
    /** The sheet's clips it plays for its movement, such as
     *  `{ idle: "carry-idle", walk: "carry", run: "carry" }` while it carries a load.
     *  @defaultValue `idle`, `walk` and `run` */
    clips?: CharacterSpriteProps<FigureClip | FieldClip | Drawn>["clips"];
    /** Metres a second from which it plays its run, as `CharacterSprite`'s
     *  `runSpeed`: above a stroll's 1.4 m/s.
     *  @defaultValue `2.5` */
    runSpeed?: number;
    /** A hit flash over the sheet, as `CharacterSprite`'s `flash`. */
    flash?: CharacterSpriteProps<FigureClip>["flash"];
    /** Times the rate its run's stride gives that it plays the run, read
     *  each frame, as `readCadencedSheet` says: a tuning aid.
     *  @defaultValue the stride's rate */
    runCadence?: () => number;
}

/** A character as a lit sprite standing upright, as the reference's do,
 *  in its sheet: an NPC's from its appearance, a player's from
 *  `player`. Casts its silhouette and its contact blob. A game's
 *  `characters({ view })` draws it with its own player look:
 *  `(props) => <PaintedCharacter {...props} player={look} />`. */
export function PaintedCharacter<Drawn extends string = never>({
    player,
    castShadow = SpriteShadowCasting.Proxy,
    lit = true,
    clips,
    runSpeed = 2.5,
    runCadence,
    ...props
}: PaintedCharacterProps<Drawn>) {
    const isNpc = useTrait(props.entity, NpcTrait) !== undefined;
    const worn = useTrait(props.entity, AppearanceTrait);
    //  An NPC draws nothing until its appearance arrives, never the
    //  player's look.
    const appearance = worn ?? (isNpc ? undefined : player);
    const drawn = appearance && requireAppearanceSheet(appearance);
    const sheet =
        drawn && runCadence ? readCadencedSheet(drawn, runCadence) : drawn;
    const onFrameChange = useFootstepCount(props.entity, sheet);
    if (!sheet) return null;
    const draw = (isStepping: boolean) => (
        <CharacterSprite
            {...props}
            sheet={isStepping ? readSteppingSheet(sheet) : sheet}
            recolor={sheet.recolor}
            directions={readSheetDirections(sheet)}
            runSpeed={runSpeed}
            onFrameChange={onFrameChange}
            upright
            lean={0}
            lit={lit}
            castShadow={castShadow}
            blobShadow
            //  A sheet is typed by the clips every kind draws, and a
            //  critter's lacks the field clips; the sprite names a clip its
            //  sheet lacks as it draws.
            {...((isStepping || clips) && {
                clips: (isStepping
                    ? readSteppingClips(clips as PaintedCharacterProps["clips"])
                    : clips) as CharacterSpriteProps<FigureClip>["clips"],
            })}
        />
    );
    //  An NPC may be a villager its door draws through the doorway, its
    //  walk playing as its drawing steps while its body stands.
    return isNpc ? (
        <DoorwayStep entity={props.entity}>{draw}</DoorwayStep>
    ) : (
        draw(false)
    );
}

//  ponytail: a sprite paces a strided walk by its body's ground speed
//  alone, and the body stands on the doorway's step, so the step draws a
//  copy of the sheet with no stride. Its walk plays at its drawn pace, the
//  farmer's 1.08 m/s against the step's 1.2. A new sheet restarts the
//  sprite's playback, so the walk starts afresh at the step's ends, and a
//  row turned mid-step starts at its first frame. A speed a view could
//  hand the sprite, for a drawing moved apart from its body, would lift
//  the copy and both.
const steppingSheets = new WeakMap<FigureSheet, FigureSheet>();

/** `sheet` as a look draws it through the doorway: each clip at its drawn
 *  pace, with no stride to pace it by a body that stands still. Made once
 *  a sheet, and `sheet` itself where no clip has a stride. */
export function readSteppingSheet(sheet: FigureSheet): FigureSheet {
    const made = steppingSheets.get(sheet);
    if (made) return made;
    const isStrided = Object.values<SpriteClip>(sheet.clips).some(
        (clip) => clip.strideSpeed !== undefined,
    );
    const stepping = isStrided
        ? {
              ...sheet,
              //  Every key comes from the sheet's own clips, which
              //  fromEntries cannot type back to its clip names.
              clips: Object.fromEntries(
                  Object.entries<SpriteClip>(sheet.clips).map(
                      ([name, clip]) => [
                          name,
                          { ...clip, strideSpeed: undefined },
                      ],
                  ),
              ) as FigureSheet["clips"],
          }
        : sheet;
    steppingSheets.set(sheet, stepping);
    return stepping;
}

//  ponytail: one cadence a sheet, the first one asked for; a second
//  tuned look of one sheet would key the copies by the cadence too.
const cadencedSheets = new WeakMap<FigureSheet, FigureSheet>();

/** `sheet` with its `run-<way>` clips, a held thing's among them, played `readCadence()` times the
 *  rate their stride gives, read as they play, so a devtools row lands on
 *  the next frame. Over 1 the feet outrun the ground and slide back, under
 *  1 they lag and slide forward. Made once a sheet. */
export function readCadencedSheet<Sheet extends FigureSheet>(
    sheet: Sheet,
    readCadence: () => number,
): Sheet {
    //  The copy was made from this very sheet, so it has its type.
    const made = cadencedSheets.get(sheet) as Sheet | undefined;
    if (made) return made;
    const clips = Object.fromEntries(
        Object.entries<SpriteClip>(sheet.clips).map(([name, clip]) => {
            const { strideSpeed } = clip;
            if (!/(^|-)run-/.test(name) || strideSpeed === undefined)
                return [name, clip];
            return [
                name,
                {
                    ...clip,
                    get strideSpeed() {
                        return strideSpeed / readCadence();
                    },
                },
            ];
        }),
    );
    //  Every key comes from the sheet's own clips, which fromEntries
    //  cannot type back to its clip names.
    const cadenced = { ...sheet, clips: clips as Sheet["clips"] };
    cadencedSheets.set(sheet, cadenced);
    return cadenced;
}

//  The walk a villager plays through its doorway, made once for the
//  sheet's own clips.
const steppingClips = { idle: "walk", run: "walk" } as const;

/** The clips a character plays while its door draws it stepping through
 *  the doorway: its walk, `clips`' own where given, in place of its idle
 *  and its run, since its body stands still on the step. */
export function readSteppingClips(
    clips: PaintedCharacterProps["clips"],
): NonNullable<PaintedCharacterProps["clips"]> {
    if (!clips?.walk) return steppingClips;
    return { ...clips, idle: clips.walk, run: clips.walk };
}

const layerSheets = new WeakMap<SpriteSheet, Map<SpriteSheet, SpriteSheet>>();

/** The name a layer's copy of its body's mark `mark` takes. */
export const readLayerMark = (mark: string) => `layer:${mark}`;

const layerClips = new WeakMap<object, SpriteSheet["clips"]>();

/** `clips` with every mark renamed by `readLayerMark`, made once a body.
 *  Every sprite raises its own clip's marks on the entity, so a layer that
 *  kept the body's would raise each footstep and strike twice, and one
 *  stripped of them would carry a gait's phase where the body resets,
 *  since playback compares a sheet's marks by name. A clip's own getters,
 *  such as a cadenced run's stride, stay live. */
function readLayerClips<Clips extends SpriteSheet["clips"]>(
    clips: Clips,
): Clips {
    //  ponytail: a renamed copy still raises its events, which nothing
    //  hears; a layer that follows its body's playback would
    //  raise none.
    //  The copy was made from these very clips, so it has their type.
    const made = layerClips.get(clips) as Clips | undefined;
    if (made) return made;
    const renamed = Object.fromEntries(
        Object.entries<SpriteClip>(clips).map(([name, clip]) => [
            name,
            Object.defineProperties(
                {},
                {
                    ...Object.getOwnPropertyDescriptors(clip),
                    frames: {
                        value: clip.frames.map((frame) => ({
                            ...frame,
                            marks: frame.marks.map(readLayerMark),
                        })),
                        enumerable: true,
                    },
                },
            ),
        ]),
    );
    //  Every key comes from the body's own clips, which fromEntries
    //  cannot type back to its clip names.
    layerClips.set(clips, renamed as Clips);
    return renamed as Clips;
}

/** `body` drawn with `layer`'s picture: the body's own clips, so the
 *  layer keeps its run's stride and every pace, over `layer`'s frames,
 *  which share the body's order, its marks renamed so only the body's
 *  are heard. No recolor. Made once a pair. */
export function readLayerSheet<Sheet extends SpriteSheet>(
    body: Sheet,
    layer: SpriteSheet,
): Sheet {
    let made = layerSheets.get(body);
    if (!made) layerSheets.set(body, (made = new Map()));
    //  The copy was made from this very body, so it has its type.
    const drawn = made.get(layer) as Sheet | undefined;
    if (drawn) return drawn;
    const sheet = {
        ...body,
        clips: readLayerClips(body.clips),
        image: layer.image,
        name: layer.name,
        frames: layer.frames,
        imageWidth: layer.imageWidth,
        imageHeight: layer.imageHeight,
        recolor: undefined,
    };
    made.set(layer, sheet);
    return sheet;
}
