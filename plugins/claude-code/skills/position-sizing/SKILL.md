---
name: position-sizing
description: "ProGold / PRO Agent — Size a position from risk. Turn 'how much am I willing to lose' into a quantity and leverage."
---

# Size a position from risk

Inputs: equity E, risk per trade r (owner preference; default 1% of E), entry price P, stop price S.
Risk amount R = E × r. Quantity q = R / |P − S|. Order value = q × P; it must fit the per-order limit and the remaining 24h limit (connection_status). Leverage only decides margin, not risk: choose the lowest leverage whose margin (q × P / leverage) fits available balance.
Round q down to the contract's quantity decimals (get_market). If q is below the minimum quantity or the order value below the minimum, the trade is too small for this account — say so instead of raising risk.
