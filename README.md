# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/mttprau-cyber/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/mttprau-cyber/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar is a dashboard that ranks **758 pre-token DeFi protocols** by the implied value of the token each one might issue, so you can see at a glance where a future airdrop or token launch is most likely to be worth farming. Every protocol on the board comes with a concrete farm plan: the exact steps to take, what it costs, and what to watch for.

The ranking model is transparent and reproducible: each protocol's score is **TVL × 7-day growth × maturity × chain reach**. TVL measures how much capital already trusts the protocol, 7-day growth catches momentum before it peaks, maturity rewards protocols that have survived long enough to be real, and chain reach credits protocols live on more networks. The board shows all 226 rows of the ranked list with sortable columns for score, TVL, growth, and chain count, plus a detail view per protocol with its farm plan and a filtered view to narrow the hunt to the chains and categories you care about.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-ke-snapshot.json>
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=x0g1k8r6&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
