import { useQuery, useTrait } from "@spawnite/engine";
import { MarketTrait } from "./market";

export function useMarket() {
    const [entity] = useQuery(MarketTrait);
    return useTrait(entity, MarketTrait);
}
