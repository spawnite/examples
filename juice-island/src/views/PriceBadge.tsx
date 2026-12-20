import { useMemo } from "react";
import { CanvasTexture, SRGBColorSpace, SpriteMaterial } from "three";
import { islandUpgrades } from "../juice/upgrades";
import type { SaleSite } from "../land/forSale";
import { plateau } from "../land/layout";

//  The price over a site for sale: a tag with a padlock and its price in
//  coins, high over its scrub, so the core view reads the land as the
//  island's to buy.

/** Metres over the ground the price stands, over the site's scrub. */
const badgeHeight = 5;
/** The badge's size in metres: its painted canvas is 512 by 192. */
const badgeSize: [width: number, height: number] = [5.2, 1.95];

/** The price badge's picture: a cream tag with a padlock and the price
 *  in coins, or null in a headless scene, which has no page to paint on. */
function paintBadge(price: number) {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 192;
    const paint = canvas.getContext("2d");
    if (!paint) return null;
    //  The tag: a rounded cream board in a wood border.
    paint.fillStyle = "#6b3f1f";
    paint.beginPath();
    paint.roundRect(8, 8, 496, 176, 48);
    paint.fill();
    paint.fillStyle = "#fbefcf";
    paint.beginPath();
    paint.roundRect(20, 20, 472, 152, 38);
    paint.fill();
    //  The padlock: a shackle over a body.
    paint.strokeStyle = "#6b3f1f";
    paint.lineWidth = 14;
    paint.beginPath();
    paint.arc(98, 86, 26, Math.PI, 0);
    paint.lineTo(124, 104);
    paint.moveTo(72, 86);
    paint.lineTo(72, 104);
    paint.stroke();
    paint.fillStyle = "#c98a2b";
    paint.beginPath();
    paint.roundRect(54, 96, 88, 64, 12);
    paint.fill();
    //  The coin and the price.
    paint.fillStyle = "#f4c534";
    paint.beginPath();
    paint.arc(198, 96, 34, 0, Math.PI * 2);
    paint.fill();
    paint.strokeStyle = "#b8871a";
    paint.lineWidth = 6;
    paint.stroke();
    paint.fillStyle = "#3b2414";
    paint.font = `800 92px "Baloo 2", ui-rounded, "Nunito", system-ui, sans-serif`;
    paint.textBaseline = "middle";
    paint.fillText(price.toLocaleString("en"), 248, 102);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    //  Over the scrub's palms, so the price always reads.
    return new SpriteMaterial({
        map: texture,
        depthWrite: false,
        depthTest: false,
    });
}

interface SiteProps {
    site: SaleSite;
}

/** The site's price over it, facing the camera wherever it turns. */
export function PriceBadge({ site }: SiteProps) {
    const { price } = islandUpgrades[site.purchase];
    const material = useMemo(() => paintBadge(price), [price]);
    if (!material) return null;
    const [x, z] = site.zone.centre;
    return (
        <sprite
            material={material}
            position={[x, plateau + badgeHeight, z]}
            scale={[badgeSize[0], badgeSize[1], 1]}
            renderOrder={10}
        />
    );
}
