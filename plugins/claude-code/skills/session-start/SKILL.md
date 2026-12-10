---
name: session-start
description: "ProGold / PRO Agent — Start a trading session. What to do at the start of every session before any trade."
---

# Start a trading session

1. start_session — one call: mode, limits, 24h usage, exposure (positions + open orders, including orders placed elsewhere in live mode), discipline, house rules, preferences, recent lessons.
2. Tell the owner: mode, available balance, open positions and open orders, anything that needs attention.
3. Wait for instructions. Before every order, check get_exposure (or existingExposure in preview_order) so you never duplicate an order that is already working.
