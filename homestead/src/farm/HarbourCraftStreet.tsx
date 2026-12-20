import {
    Counter,
    Entity,
    Image,
    Interact,
    InteractChoiceTrait,
    InteractPrompt,
    Row,
    Stack,
    Text,
    usePlayer,
    useTrait,
    useWorld,
    useWorldRead,
    Views,
} from "@spawnite/engine";
import { useMemo } from "react";
import {
    BuildingSite,
    buildingSiteFields,
    buildForge,
    buildHouse,
    DoorTrait,
    fenceFields,
    Forge,
    forgeFields,
    House,
    houseFields,
    RoofTexture,
    SignPicture,
    SiteStage,
    WallTexture,
    Work,
    WorldTag,
} from "../kits/diorama-village";
import {
    craftLots,
    craftShopSize,
    forgeSiteSize,
    forgeTurnRadians,
    harbourPlaces,
    readLotPoint,
    forgeAnvilReach,
} from "../maps/harbourPlaces";
import { FarmVillager } from "../views/Characters";
import {
    CraftStreetTrait,
    craftStreetRules,
    findCraftStreet,
    forgeOffers,
    forgeReach,
    isCraftStreetBuilt,
    readStreetStage,
} from "./craftStreet";
import { harbourDayPlaces, harbourDoors, shopDays, smithDay } from "./days";
import { FarmItem } from "./items";
import { isPlayerNear } from "./nearPlayer";
import { coinName } from "./Pickups";
import {
    farmPressPromptClass,
    farmPromptClass,
    kitPressReach,
    readFarmPromptHeight,
} from "./prompt";
import { readCount } from "./countLooks";
import { PromptFace } from "./PricedPrompt";
import { isShopOpen, ShopTrait } from "./shops";
import { SiteGate, type GateFence } from "./SiteGate";
import { ForgeTrait } from "./forge";
import { forgePictures } from "./ForgePanel";
import { Shop } from "./upgrades";
import { CharacterPreset, SwingAct } from "../kits/diorama-village/characters";
import { ForgeTool } from "./forged";

//  The harbour's craft street: shut behind its gate as a building site,
//  its three shops and the forge rising a stage at each press that pays
//  one, and once built, each shop's keeper at the counter by its door and
//  the smith at his lit forge, its offers over it.

const flatGround = () => 0;

/** The fence across the lane's mouth, as the map draws the builders'
 *  fence round the street: 5 m of two rails, a post every 0.6 m. */
const streetFence: GateFence = {
    length: 5,
    fields: fenceFields.parse({ height: 1.3, railCount: 2, spacing: 0.6 }),
    seed: 310,
};

/** The stage each shop stands at, by the street's stages raised, from
 *  the frames the map drew before the street was a site: the cooper's
 *  first, nearest the square, then the cartwright's and the tinker's. */
const shopStages: Record<Shop, readonly (SiteStage | null)[]> = {
    [Shop.Cooper]: [SiteStage.Frame, SiteStage.Walls, null, null, null],
    [Shop.Cartwright]: [
        SiteStage.Frame,
        SiteStage.Frame,
        SiteStage.Walls,
        null,
        null,
    ],
    [Shop.Tinker]: [
        SiteStage.Frame,
        SiteStage.Frame,
        SiteStage.Frame,
        SiteStage.Walls,
        null,
    ],
};

/** The forge's lot rises from pegs to its posts, and stands lit at the
 *  last stage. */
const forgeStages = [
    SiteStage.Pegs,
    SiteStage.Pegs,
    SiteStage.Sill,
    SiteStage.Posts,
    null,
] as const;

/** Each shop's look, no two alike, its sign showing its trade, and the
 *  seed it is drawn from, the map's sites' own. */
const shopLooks: Record<
    Shop,
    { wall: WallTexture; roof: RoofTexture; sign: SignPicture; seed: number }
> = {
    [Shop.Cooper]: {
        wall: WallTexture.TimberFrame,
        roof: RoofTexture.RoofTiles,
        sign: SignPicture.Barrel,
        seed: 312,
    },
    [Shop.Cartwright]: {
        wall: WallTexture.StoneWall,
        roof: RoofTexture.Slate,
        sign: SignPicture.Wheel,
        seed: 313,
    },
    [Shop.Tinker]: {
        wall: WallTexture.Plaster,
        roof: RoofTexture.Thatch,
        sign: SignPicture.WateringCan,
        seed: 314,
    },
};

/** Each shop's keeper: name and look. */
export const shopKeepers: Record<
    Shop,
    { name: string; kind: CharacterPreset; seed: number }
> = {
    [Shop.Cooper]: { name: "Hollis", kind: CharacterPreset.Villager, seed: 61 },
    [Shop.Cartwright]: {
        name: "Dunstan",
        kind: CharacterPreset.Guard,
        seed: 68,
    },
    [Shop.Tinker]: { name: "Ivy", kind: CharacterPreset.Villager, seed: 71 },
};

/** The smith, Garrick. */
export const smith = {
    name: "Garrick",
    kind: CharacterPreset.Smith,
    seed: 73,
};

/** Each shop whole, as its last stage leaves it. */
const shopFields = Object.fromEntries(
    Object.values(Shop).map((shop) => [
        shop,
        houseFields.parse({
            ...craftShopSize,
            wall: shopLooks[shop].wall,
            roof: shopLooks[shop].roof,
            door: true,
            doorName: harbourDoors[shop].name,
            sign: true,
            signPicture: shopLooks[shop].sign,
            lantern: true,
            chimney: false,
            flowerBoxes: shop === Shop.Tinker,
            seeThrough: true,
        }),
    ]),
) as Record<Shop, ReturnType<typeof houseFields.parse>>;

/** What `CraftShop` takes: which shop. */
interface CraftShopProps {
    shop: Shop;
}

/** One shop on its lot, its front to the lane: a site at the stage the
 *  street's site has raised it to, or whole with its door. */
function CraftShop({ shop }: CraftShopProps) {
    const world = useWorld();
    const stage = useWorldRead(() => readStreetStage(findCraftStreet(world)));
    const site = shopStages[shop][Math.min(stage, 4)];
    const fields = shopFields[shop];
    const look = shopLooks[shop];
    const lot = craftLots[shop];
    const siteFields = useMemo(
        () =>
            site && buildingSiteFields.parse({ ...craftShopSize, stage: site }),
        [site],
    );
    const walls = useMemo(
        () =>
            buildHouse({
                fields,
                seed: look.seed,
                readGroundHeight: flatGround,
            }).collider,
        [fields, look.seed],
    );
    return (
        <Entity
            name={`the ${shop}'s`}
            position={lot.middle}
            rotation={[0, lot.turnRadians, 0]}
            collider={walls}
            traits={[DoorTrait({ door: harbourDoors[shop].name })]}
        >
            <Views>
                {siteFields ? (
                    <BuildingSite fields={siteFields} seed={look.seed} />
                ) : (
                    <House
                        fields={fields}
                        seed={look.seed}
                        readGroundHeight={flatGround}
                        seeThrough
                    />
                )}
            </Views>
        </Entity>
    );
}

/** The counter at a shop's door, where a press opens its offers at the
 *  foot of the screen, and its keeper, who keeps the job villagers'
 *  hours. */
function ShopCounter({ shop }: CraftShopProps) {
    const world = useWorld();
    const isOpen = useWorldRead(() => isShopOpen(world));
    const keeper = shopKeepers[shop];
    const lot = craftLots[shop];
    return (
        <>
            <Entity
                name={`the ${shop}'s counter`}
                position={readLotPoint(lot, 0.9)}
                traits={[ShopTrait({ shop })]}
            >
                <Interact
                    prompt={isOpen ? `Shop at the ${shop}'s` : "Shut"}
                    radius={kitPressReach}
                />
                <InteractPrompt
                    className={farmPressPromptClass}
                    promptHeight={readFarmPromptHeight(kitPressReach)}
                >
                    <PromptFace word={isOpen ? "Shop" : "Shut"} />
                </InteractPrompt>
            </Entity>
            <FarmVillager
                name={keeper.name}
                kind={keeper.kind}
                seed={keeper.seed}
                position={readLotPoint(lot, 0.9, 1.4)}
                schedule={shopDays[shop]}
            />
        </>
    );
}

/** The forge's offers over it while the farmer is near and not yet at
 *  its anvil, where the panel at the foot of the screen takes over: each
 *  tool's picture, the ore it takes and its coins. */
function ForgeCard() {
    const world = useWorld();
    const choice = useTrait(usePlayer(), InteractChoiceTrait);
    const isAtAnvil = !!choice?.interactable?.has(ForgeTrait);
    const isNear = useWorldRead(() =>
        isPlayerNear(world, { place: harbourPlaces.forge, reach: forgeReach }),
    );
    if (!isNear || isAtAnvil) return null;
    return (
        <WorldTag position={[0, 4.6, 0]} className={farmPromptClass}>
            <Stack gap="xs">
                {Object.values(ForgeTool).map((tool) => (
                    <Row key={tool} gap="sm" className="items-center">
                        <Image
                            src={forgePictures[tool]}
                            label={forgeOffers[tool].name}
                            className="size-6"
                        />
                        <Counter
                            {...readCount(FarmItem.CopperOre)}
                            value={String(forgeOffers[tool].copperOre)}
                            size="sm"
                        />
                        <Counter
                            {...readCount(coinName)}
                            value={String(forgeOffers[tool].coins)}
                            size="sm"
                        />
                    </Row>
                ))}
                <Text size="sm" className="font-semibold">
                    Copper ore from the mine
                </Text>
            </Stack>
        </WorldTag>
    );
}

const forgeLook = forgeFields.parse({});
const forgeSolids = buildForge().collider;
const forgeSeed = 316;

/** The forge on the grass west of the lane: a site rising with the
 *  street's, then lit with the smith at the anvil and its offers over
 *  it. */
function ForgeLot() {
    const world = useWorld();
    const stage = useWorldRead(() => readStreetStage(findCraftStreet(world)));
    const site = forgeStages[Math.min(stage, 4)];
    const siteFields = useMemo(
        () =>
            site && buildingSiteFields.parse({ ...forgeSiteSize, stage: site }),
        [site],
    );
    if (siteFields)
        return (
            <Entity
                name="the forge's site"
                position={harbourPlaces.forge}
                rotation={[0, forgeTurnRadians, 0]}
            >
                <Views>
                    <BuildingSite fields={siteFields} seed={forgeSeed} />
                </Views>
            </Entity>
        );
    return (
        <Entity
            name="the forge"
            position={harbourPlaces.forge}
            rotation={[0, forgeTurnRadians, 0]}
            collider={forgeSolids}
        >
            <Views>
                <Forge fields={forgeLook} seed={forgeSeed} />
                <ForgeCard />
            </Views>
        </Entity>
    );
}

/** The forge's anvil, before its open front on the lane, where a press
 *  opens its tools at the foot of the screen while the smith keeps the
 *  shops' hours. */
function ForgeAnvil() {
    const world = useWorld();
    const isOpen = useWorldRead(() => isShopOpen(world));
    return (
        <Entity
            name="the forge's anvil"
            position={harbourPlaces.forgeAnvil}
            traits={[ForgeTrait()]}
        >
            <Interact
                prompt={isOpen ? "Forge a tool" : "Shut"}
                radius={forgeAnvilReach}
            />
            <InteractPrompt
                className={farmPressPromptClass}
                promptHeight={readFarmPromptHeight(forgeAnvilReach)}
            >
                <PromptFace word={isOpen ? "Forge" : "Shut"} />
            </InteractPrompt>
        </Entity>
    );
}

/** The craft street, whole: its site at the gate, its shops and the
 *  forge, and once built its counters, keepers and smith. */
export function HarbourCraftStreet() {
    const world = useWorld();
    const isBuilt = useWorldRead(() => isCraftStreetBuilt(world));
    return (
        <>
            {/*  The goal plate's "Build the craft street" cut short, so a
                 refused press's counts still fit a phone held upright. */}
            <SiteGate
                name="the craft street's site"
                gateName="the craft street's gate"
                word="Build the street"
                position={harbourPlaces.craftGate}
                rules={craftStreetRules}
                fence={streetFence}
                traits={[CraftStreetTrait()]}
                isBuilt={isBuilt}
            />
            {Object.values(Shop).map((shop) => (
                <CraftShop key={shop} shop={shop} />
            ))}
            <ForgeLot />
            {isBuilt && (
                <>
                    {Object.values(Shop).map((shop) => (
                        <ShopCounter key={shop} shop={shop} />
                    ))}
                    <ForgeAnvil />
                    <FarmVillager
                        {...smith}
                        position={harbourPlaces.forge}
                        schedule={smithDay}
                    >
                        {/* Stardew Valley's Clint strikes his anvil while
                            the shop is open; here the hammer row, at the
                            stop he keeps there. */}
                        <Work
                            place={harbourDayPlaces.forge}
                            act={SwingAct.Build}
                            path={{
                                from: harbourDayPlaces.forge.at,
                                to: harbourDayPlaces.forge.at,
                            }}
                        />
                    </FarmVillager>
                </>
            )}
        </>
    );
}
