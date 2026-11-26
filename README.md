# ShipIt

**Push it. Get paid.** Open-source projects on Solana, with upside routed to the builders whose work lands.

[![Live site](https://img.shields.io/badge/live-shipit.ink-e0fc45?style=flat-square&labelColor=000000)](https://shipit.ink)
[![Chain](https://img.shields.io/badge/chain-Solana-e0fc45?style=flat-square&labelColor=000000)](https://solana.com)

**Contract address:** `CA_PLACEHOLDER` (not announced yet)

## Overview

ShipIt is a static site with a live Solana market board. The board reads boosted Solana pairs from DexScreener, keeps the last good snapshot when a refresh fails, and pins ShipIt's own token as row #1 as soon as its contract address is stated in the register.

## Features

- Contract-address slot pinned to the top of every page, click-to-copy, inert until the address is stated
- Live board: top ten boosted Solana tokens, ticker, movers, count-up numbers with change flashes
- Own-token row #1: DexScreener and pump.fun fetched in parallel, duplicates removed from the trending list
- Register pattern: every external fact is a record with a state (`stated`, `absent`, `unconfirmed`); anything not stated renders inert
- Spring-driven scroll reveals, hero parallax, scroll progress bar, spotlight hover, full `prefers-reduced-motion` fallback

## Links

- Site: https://shipit.ink
- X: https://x.com/shipitink
- Whitepaper: [docs/whitepaper.md](docs/whitepaper.md)

## Develop

```
npm install
npm run build      # writes dist/
npm run test       # build + browser gates
npm run serve      # serves dist/ on http://127.0.0.1:4173
```

To state the contract address, edit `src/register.json` (`ca.state` to `stated`, `ca.value` to the address) and rebuild, or replace `register.json` in the deployed `dist/`; the page re-reads it on every refresh.

## License

MIT, see [LICENSE](LICENSE).
