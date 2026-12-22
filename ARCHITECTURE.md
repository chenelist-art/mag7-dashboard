# Architecture

A static website on GitHub Pages. There is no server: a scheduled GitHub Action fetches market data with Python and saves it as JSON, and a TypeScript page reads those files.

```
Yahoo Finance, CFTC, S&P 500 list, Gemini (optional)
        |  build.py, market.py, options.py, premarket.py, cta.py     (GitHub Actions)
        v
public/data/*.json
        |  src/data/load.ts        fetch, timeout, one retry, fallback
        |  src/data/normalize.ts   unknown JSON -> typed data, never throws
        v
src/state/store.ts                 one typed resource per file, with a status
        |
        +--> src/quant/*           pure maths: no page access, no network
        v
src/views/*                        draws each tab
```

## Why data is fetched ahead of time
Yahoo's options data and CBOE's can't be called from a web page (they block other sites). So the Action fetches, and the page only reads files from its own address. No API keys reach the browser.

## Layers

| Folder | Job | Rules |
|---|---|---|
| `src/data` | Types, loading, checking, fallback data | The only place that touches the network or trusts nothing |
| `src/quant` | Options, volatility, gamma, anomaly, attribution and CTA maths | Pure functions. The clock and data are passed in, so everything can be tested |
| `src/state` | Small typed store | Loads once, never rejects, survives a broken view |
| `src/views` | One folder per tab | `options`, `premarket` and `cta` are separate downloads. Three.js loads only when the 3D surface is shown |
| `src/styles` | `picturebook.css` is the site's look, `panels.css` adds pieces for the three newer tabs | Chart and 3D colours are in `src/lib/panels.ts` and `src/views/options/colors.ts` |

### Data status
Each file is `loading`, `live`, `stale`, `simulated` or `error`.

- **stale**: older than 5 days, which means the daily job has stopped.
- **simulated**: options, pre-market and CTA only. If the file is missing or damaged, repeatable made-up data is shown with a `Simulated / Fallback Data` badge. Add `?mock=1` to the address to force it.
- **error**: market breadth and Mag 7 never show made-up prices. They show a message and a retry button.

## Data files

| File | Made by | Contents |
|---|---|---|
| `data.json` | `build.py` | Mag 7 prices, dip signals, backtest, news |
| `market.json` | `market.py` | S&P 500 breadth and trade ideas |
| `options.json` | `options.py` | Up to 8 expiries for 16 stocks, strikes within 40% of the share price |
| `premarket.json` | `premarket.py` | Latest 4:00–9:30am New York session, rebuilt from 5-minute bars |
| `cta.json` | `cta.py` | About 3 years of SPY and QQQ closes, plus CFTC weekly positions |

Each job fails on its own and leaves its previous file in place.

## Formulas

**Options** (`optionsMath.ts`): Black-Scholes-Merton with a dividend yield. Theta and charm are per calendar day; vega and vanna are per 1 volatility point. With no time or no volatility left, price is intrinsic value and only delta is non-zero.

**Implied volatility** (`ivSolver.ts`): Yahoo's own column is unusable after hours, so it is solved here by bisection. The price is the middle of bid and ask, otherwise the last trade if it is 4 days old or less. Only out-of-the-money options are used, outliers are dropped, and each expiry is smoothed with a vega-weighted average. Between expiries, total variance (IV² × T) is joined in a straight line.

**Gamma exposure**: `gamma × open interest × 100 × S² × 1%`, calls positive and puts negative. This assumes dealers own calls and are short puts. Nobody outside can check that. The **gamma flip** is the price nearest to spot where the total changes sign when every option is re-priced (within 25% of spot).

**Max pain**: the strike with the smallest `Σ call OI × max(P − K, 0) + put OI × max(K − P, 0)`. Ties go to the strike closest to spot.

**Anomaly score** (`anomaly.ts`): gap Z-score (40%), gap ÷ ATR(14) (35%), pre-market volume ratio (15%) and spread (10%). Each is divided by its threshold and capped at 2×, so 50 means "at the threshold". Missing inputs are left out and the other weights scaled up. Yahoo has no pre-market volume, so that input is normally missing.

**Attribution** (`attribution.ts`): earnings, macro, dealer hedging and sector sympathy each get a score from 0 to 1 from their own evidence. The highest wins if it reaches 0.35, otherwise the move is "Unexplained". Simulated options data can never explain a real move. These rules show what fits the timing, not proof of cause.

**CTA model** (`cta.ts`): a generic trend-following replica, not any fund's real book.

- Six signals: price against its 20, 50 and 200-day average, and against the close 21, 63 and 252 days earlier. Each is scaled by normal volatility and capped at ±1.
- `position = average signal × min(1, 12% ÷ current volatility)`, from −100% to +100%.
- A trigger is the exact next close at which one signal changes sign: a buy above the current price, a sell below it.
- Dollar sizes only scale by an amount the reader types in. That amount is an assumption, not data.

## Tests
- `npm test` (Vitest): put-call parity, every Greek against finite differences, IV round trips, max pain by hand, every CTA trigger, each attribution driver, damaged files, and the store. Uses saved data in `tests/fixtures`, so new market data can't break it.
- `python -m pytest tests_py`: the data jobs, with no network.

## Build and deployment
`vite.config.ts` sets the base path `/mag7-dashboard/`. **If you rename the repo, change it there.**

- `ci.yml` runs on pull requests: type check, tests, build.
- `daily.yml` runs on pushes to `main`, on a schedule, and by hand: the same checks, then a data refresh (not on pushes), build and deploy. If a check fails, nothing is published and the old site stays up.
