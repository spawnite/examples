/** Every item the bench makes, by its registered name. */
export enum BenchItem {
    /** The gathering's pick, `Tool.Pick`, which mines ore and sulfur. */
    Pick = "pick",
    /** The axe's refits and the pick's, `ToolItem`'s (N7-08). */
    BlackwoodAxe = "blackwood-axe",
    HeartwoodAxe = "heartwood-axe",
    BlackwoodPick = "blackwood-pick",
    HeartwoodPick = "heartwood-pick",
    /** The first heal, `HealItem.Bandage`, as `src/deep/heals.ts` sets it. */
    Bandage = "bandage",
    /** The fast heal, `HealItem.Tonic`. */
    Tonic = "tonic",
    /** The long gun, `WeaponId.SingleShotRifle`, level 3's one rifle. */
    SingleShotRifle = "single-shot-rifle",
    /** The revolver's refit, `WeaponId.DoubleActionRevolver`. */
    DoubleAction = "double-action-revolver",
    /** The single shot's refit, `WeaponId.RifledSingleShot`. */
    RifledSingleShot = "rifled-single-shot",
    /** The rifled single shot's refit, `WeaponId.Rifle`. */
    MagazineRefit = "blackwood-rifle",
    /** The double action's refit, `WeaponId.BlackwoodRevolver`. */
    BlackwoodRevolver = "blackwood-revolver",
    /** The magazine refit's heavy refit, `WeaponId.HeartwoodRifle`. */
    HeartwoodRifle = "heartwood-rifle",
    /** The blackwood refit's, `WeaponId.HeartwoodRevolver`. */
    HeartwoodRevolver = "heartwood-revolver",
    /** The revolvers' second tier, `craftedRoundItems`' charcoal round. */
    RevolverCharcoalRounds = "revolver-charcoal-rounds",
    /** The rifles' second tier. */
    RifleCharcoalRounds = "rifle-charcoal-rounds",
    /** The revolvers' third tier, `craftedRoundItems`' heart-charcoal round. */
    RevolverHeartCharcoalRounds = "revolver-heart-charcoal-rounds",
    /** The rifles' third tier. */
    RifleHeartCharcoalRounds = "rifle-heart-charcoal-rounds",
    FinishedClaim = "finished-claim",
}
