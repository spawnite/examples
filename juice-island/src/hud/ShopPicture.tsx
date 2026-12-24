import { Text } from "@spawnite/engine";
import { IslandPicture } from "./IslandPicture";
import { ShopItemKind, type ShopItem } from "./shopCatalog";

interface ShopPictureProps {
    item: ShopItem;
    className: string;
}

export function ShopPicture({ item, className }: ShopPictureProps) {
    const picture = (
        <IslandPicture
            picture={item.picture}
            label={item.name}
            className={className}
        />
    );
    if (item.kind !== ShopItemKind.IslandLevel || !item.secondPicture)
        return picture;
    return (
        <Text as="span" className="flex items-end justify-center">
            {picture}
            <Text as="span" className="-ml-2 text-[0.75em]">
                <IslandPicture
                    picture={item.secondPicture}
                    label=""
                    className={className}
                />
            </Text>
        </Text>
    );
}
