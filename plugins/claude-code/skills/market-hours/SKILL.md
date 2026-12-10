---
name: market-hours
description: "ProGold / PRO Agent — Trade stock contracts around market hours. Stock perpetuals follow their home exchange. How to check and what to do when closed."
---

# Trade stock contracts around market hours

get_market(symbol) returns open, tradingSession and nextOpenTime. If open is false: do not place market orders; tell the owner when it reopens. Prices near the open and close move fast — prefer limit orders in the first and last 15 minutes. Crypto and most commodity contracts trade around the clock.
