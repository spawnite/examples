/** The treasury after paying, or the amount still needed at today's balance. */
export function describeBalance(coins: number, price: number) {
    const balance = coins - price;
    const amount = Math.abs(balance);
    const unit = amount === 1 ? "coin" : "coins";
    return balance < 0
        ? `${amount.toLocaleString("en")} more ${unit}`
        : `${amount.toLocaleString("en")} ${unit} left`;
}
