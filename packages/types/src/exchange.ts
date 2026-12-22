// The ledger reasons of the deep-sea exchange, removed 2026-12 (docs/archive/design/exchange.md): its rows
// stay in members' wallets, so the economy still reads them (their labels in a statement, their
// class in the health table). Nothing writes them any more but the plugin's last migration, which
// gave members back what they still had in it (`exchange_refund`).

/** The ledger reasons of the exchange (statements and the health table read them). */
export const EXCHANGE_REASONS = {
  /** Coins a member puts in: a buy's margin (the whole cost of a plain buy), margin added. */
  in: "exchange_in",
  /** Coins back to a member: a sale, what a liquidation left, a buy that did not fill. */
  out: "exchange_out",
  /** Burned: the buy fee, the sale fee and tax, the carry fee of leverage. */
  fee: "exchange_fee",
  /** The fee of a buy that did not fill, given back. */
  feeBack: "exchange_fee_back",
  /** Real instruments (the house is the counterparty): coins burned into a position by a buy. */
  burn: "exchange_burn",
  /** The burn of a real buy that did not fill, given back. */
  burnBack: "exchange_burn_back",
  /** Coins minted back by a real sale, a payout, what a liquidation left. */
  mint: "exchange_mint",
  /** A leveraged loss past its margin, taken from the wallet (cross margin). */
  loss: "exchange_loss",
  /**
   * The exchange was removed (2026-12): what a member still had in it given back at cost, one row
   * per buy still held. A refund: its `ref` is the ledger row that paid for the buy.
   */
  refund: "exchange_refund",
} as const;

export type ExchangeReason = (typeof EXCHANGE_REASONS)[keyof typeof EXCHANGE_REASONS];
