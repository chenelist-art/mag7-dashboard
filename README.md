# Market & Mag 7 Dashboard

A free, auto-updating dashboard:

- **S&P 500 market breadth**: how many of the ~500 stocks are rising or falling, overall and in each of the 11 sectors, over 1 day to 1 year. Also shows the share of stocks above their 50/200-day averages, new 52-week highs and lows, sector fund returns, top movers and a searchable table of every stock.
- **Trade ideas**: stocks matching common technical setups (RSI, MACD, Bollinger Bands), each with its track record over the past ~2 years.
- **Mag 7 dip strategy**: the Magnificent 7 (NVDA, GOOGL, MSFT, META, AAPL, TSLA, AMZN), with SPY and QQQ as benchmarks.
- **Options 3D**: an interactive 3D surface of implied volatility, gamma exposure, delta or open interest for the Mag 7 and a 9-stock watchlist, with max pain, gamma flip, put/call ratios and Greeks.
- **Pre-market**: ranks unusual moves before the open and suggests what fits them (earnings, the whole market, options hedging, or peers).
- **CTA flows**: a model of where trend-following funds would buy and sell SPY and QQQ. It is an estimate, not real fund orders.

Every weekday after the US market closes, GitHub runs a script that:

1. Downloads prices from Yahoo Finance
2. Checks the **dip rule**: buy when a stock falls **15%+ in 5 trading days**, then hold for **63 trading days (~3 months)**
3. Backtests that rule since 2015 and compares every trade with SPY over the same dates
4. Grabs the latest headlines and (optionally) asks Gemini for a 2–3 sentence summary
5. Builds the S&P 500 market breadth numbers (`market.py`)
6. Fetches options chains, pre-market moves and CTA model inputs
7. Type-checks, tests and builds the page, then publishes it on GitHub Pages

Cost: **$0** (public GitHub repo + Gemini free tier).

---

## What's in the folder

| File | What it does |
|---|---|
| `config.py` | All settings: tickers, 15% threshold, hold period, AI model. **Edit this one.** |
| `build.py` | Downloads data, computes signals + backtest, writes `public/data/data.json`, then runs the other jobs |
| `market.py` | S&P 500 market breadth: downloads every member's prices, counts rising/falling stocks by sector, writes `public/data/market.json` |
| `options.py`, `premarket.py`, `cta.py` | Data for the three newer tabs |
| `index.html`, `src/` | The dashboard page, in TypeScript |
| `tests/`, `tests_py/` | Tests for the page and the data jobs |
| `ARCHITECTURE.md` | How it fits together, and every formula |
| `.github/workflows/daily.yml` | The daily schedule on GitHub Actions |

---

## Setup (about 15 minutes)

### 1. Put it on GitHub
1. Create a GitHub account if you don't have one.
2. Create a **new public repository** (e.g. `mag7-dashboard`). Public is required for free GitHub Pages.
3. Upload everything in this folder, **including the hidden `.github` folder**.
   - Easiest: install [GitHub Desktop](https://desktop.github.com/), clone your empty repo, copy these files in, then commit and push.
   - Uploading in the browser can skip the `.github` folder. If it does, create the file by hand: **Add file → Create new file**, name it `.github/workflows/daily.yml`, then paste in the contents.

### 2. Turn on GitHub Pages
Repo → **Settings → Pages** → under "Build and deployment", set **Source = GitHub Actions**.

### 3. (Optional) Add the AI summary
1. Get a free API key at [Google AI Studio](https://aistudio.google.com/apikey).
2. Repo → **Settings → Secrets and variables → Actions → New repository secret**
   - Name: `GEMINI_API_KEY`
   - Value: your key

Without this key everything else still works; the AI box just won't appear.

### 4. Run it once
Repo → **Actions** tab → enable workflows if asked → **Daily update → Run workflow**.
After ~5 minutes your site is live at:

```
https://<your-username>.github.io/<repo-name>/
```

If your repo isn't called `mag7-dashboard`, change `base` in `vite.config.ts` to match its name.

After that it updates by itself: full updates after each US trading day, and options, pre-market and CTA data twice more on weekdays. GitHub often starts these runs 2–5 hours late. Pushing a code change to `main` also republishes the site.

To update by hand: **Actions → Daily update → Run workflow**, then pick which data to refresh.

---

## Run it on your own computer (optional)

You need [Node.js](https://nodejs.org/) 22 or newer.

```bash
npm ci
npm run dev                  # then open http://localhost:5173/mag7-dashboard/
npm run check                # type check, tests and production build
```

To refresh the data yourself (needs Python 3.12 or newer):

```bash
pip install -r requirements.txt
python build.py              # everything (add --no-ai to skip Gemini, --no-market to skip market breadth)
python build.py --only-extras   # just options, pre-market and CTA
```

Add `?mock=1` to the address to see the options, pre-market and CTA tabs with simulated data.

`python build.py --sample` makes **fake** random prices, so you can test the page without internet.

---

## Changing things

Everything is in `config.py`:

- **Different threshold or hold period**: change `DIP_THRESHOLD`, `HOLD_DAYS`, `LOOKBACK_DAYS`
- **Add or remove stocks**: edit the `MAG7` dictionary (the name doesn't matter; every stock in it gets traded)
- **Options and pre-market watchlist**: edit `WATCHLIST`, `SECTOR_ETF` and `PEERS`. These stocks don't affect the dip backtest
- **Longer or shorter backtest**: change `BACKTEST_START`
- **AI model**: change `GEMINI_MODEL` if Google retires the current one (see the [models list](https://ai.google.dev/gemini-api/docs/models))
- **Update time**: edit the `cron` line in `.github/workflows/daily.yml` (times are in UTC; Malaysia is UTC+8)

---

## How the market breadth works

- **Members and sectors:** the current S&P 500 list with GICS sectors, from the free [datasets/s-and-p-500-companies](https://github.com/datasets/s-and-p-500-companies) list on GitHub (it updates when the index changes)
- **Prices:** ~2 years of daily closes for every member plus the index (^GSPC), SPY, RSP (equal weight), QQQ, DIA, IWM, VIX and the 11 SPDR sector funds, from Yahoo Finance. Returns are price changes only (no dividends)
- **Rising / falling:** a stock is "rising" over a period if its close is higher than at the start of the period. Periods: 1 day, 1 week (5 trading days), 1 month (21), 3 months (63), year to date, 1 year (252)
- **Median stock:** the middle stock's return. If the index beats the median stock, a few big companies are carrying it (a "narrow" market)
- **% above 50/200-day average:** share of stocks whose close is above the mean of their last 50/200 closes. Above 50% = most stocks in an uptrend
- **New 52-week high/low:** today's close is above/below every close in the previous 251 trading days
- Takes about 1–2 minutes extra in the daily run. If it fails (e.g. Yahoo rate-limits), the Mag 7 part still updates and the page keeps yesterday's `market.json`

## Indicators and trade ideas

- **RSI (14):** 0–100 score of recent up vs down moves (Wilder smoothing). Above 70 overbought, below 30 oversold
- **MACD (12, 26, 9):** 12-day EMA minus 26-day EMA, with a 9-day EMA "signal" line; the histogram is the gap between them
- **Bollinger Bands (20, 2):** 20-day average ± 2 standard deviations. %B = where the price sits in the band (0 = lower, 1 = upper). Squeeze = band width in its narrowest 10% of the last 6 months
- The Mag 7 detail chart shows the bands on the price chart, with RSI and MACD panels under it (calculated in the page from the price history)
- **Trade ideas** (`market.py`, `SETUPS`): rule-based screens over all S&P 500 stocks: pullback in an uptrend, lower-band bounce, MACD bullish crossover, Bollinger squeeze, 52-week-high breakout, overbought, MACD bearish crossover in a downtrend. Edit or add rules in `_setup_conditions()` and `SETUPS`
- **Past record:** every time a setup first appeared during the test window, the stock's return over the next 21 trading days is recorded, then compared with all stocks on all days. `MARKET_PERIOD` in `config.py` sets how much history is downloaded (3 years ≈ 2 years of test window)
- Limitations: today's members only (survivorship bias), no fees, overlapping 1-month windows, and a short test period. These are screens, not recommendations

## How the backtest works (for your write-up)

- **Entry:** at the close on the day the 5-day return first hits −15% or worse
- **Exit:** at the close 63 trading days later
- **One position per stock at a time:** new signals are ignored while holding
- **Benchmark:** SPY's return over the exact same dates as each trade, which shows whether buying the dip beat simply holding the market
- Prices are adjusted for splits and dividends (`auto_adjust=True`)

**Limitations to mention honestly:** no fees, taxes or slippage; buying at the exact close of the signal day is optimistic; the Mag 7 were picked *because* they did well (survivorship / hindsight bias); a small number of trades makes averages noisy.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| Action fails at "Refresh everything" with no prices | Yahoo sometimes rate-limits. Re-run it. The site keeps yesterday's data until then. |
| Action fails at "deploy" | Check **Settings → Pages → Source = GitHub Actions**. A one-off "No artifacts named github-pages" error is a GitHub hiccup; the workflow now waits a minute and retries once. |
| Action fails at "git push" | **Settings → Actions → General → Workflow permissions → Read and write** |
| Market breadth section says "No market data yet" | Check the Action log for "Market breadth failed". Usually Yahoo rate-limiting — re-run the workflow. |
| A tab says "Simulated / Fallback Data" | Its data file is missing or damaged. Re-run the workflow. |
| Pre-market volume shows "n/a" | Normal: Yahoo's free feed has no pre-market volume. |
| AI summary missing | Check the secret name is exactly `GEMINI_API_KEY`, and look at the Action log for "AI summary failed" |
| Updates stopped after a couple of months | GitHub pauses schedules on inactive repos. Open the **Actions** tab and re-enable the workflow. |

---

*Not financial advice. A personal learning project. yfinance is an unofficial tool that uses Yahoo Finance's public data; it is for personal/educational use.*
