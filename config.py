"""
Settings for the dashboard. Change things here — no need to touch build.py.
"""

# Stocks the dip strategy trades
MAG7 = {
    "NVDA": "NVIDIA",
    "GOOGL": "Alphabet",
    "MSFT": "Microsoft",
    "META": "Meta Platforms",
    "AAPL": "Apple",
    "TSLA": "Tesla",
    "AMZN": "Amazon",
}

# Benchmarks: shown on the dashboard for comparison, but NOT traded
BENCHMARKS = {
    "SPY": "S&P 500 ETF",
    "QQQ": "Nasdaq-100 ETF",
}

# ---- Dip strategy ----
DIP_THRESHOLD = 0.15    # buy when the stock falls 15% or more over 5 trading days
WATCH_THRESHOLD = 0.10  # show "Watch" when it's down 10%+ (getting close)
LOOKBACK_DAYS = 5       # 5 trading days = 1 week
HOLD_DAYS = 63          # hold ~3 months (63 trading days), then sell

# ---- Backtest ----
BACKTEST_START = "2015-01-01"
BENCHMARK_FOR_BACKTEST = "SPY"  # each trade is compared to SPY over the same dates

# ---- Chart ----
CHART_DAYS = 504        # ~2 years of daily prices sent to the page

# ---- AI news summary (optional) ----
# Only runs if the GEMINI_API_KEY environment variable is set.
GEMINI_MODEL = "gemini-3.5-flash-lite"   # free-tier model; change if Google retires it
NEWS_PER_STOCK = 5

# ---- Market breadth (whole S&P 500, by sector) ----
# Turn off with MARKET_ENABLED = False, or run build.py --no-market
MARKET_ENABLED = True
# Current S&P 500 members with GICS sectors (free, community-maintained list on GitHub)
SP500_LIST_URL = "https://raw.githubusercontent.com/datasets/s-and-p-500-companies/main/data/constituents.csv"
MARKET_HISTORY_DAYS = 252   # ~1 year of daily breadth history for the charts
MARKET_PERIOD = "3y"        # how much price history to download (3y gives the trade-idea backtest ~2 years of signals)
# Index + sector funds shown next to the breadth numbers: symbol -> (name, sector it tracks)
MARKET_BENCHMARKS = {
    "^GSPC": ("S&P 500 index", "S&P 500"),
    "SPY": ("SPDR S&P 500 ETF", None),
    "RSP": ("S&P 500 Equal Weight ETF", None),
    "QQQ": ("Nasdaq-100 ETF", None),
    "DIA": ("Dow Jones ETF", None),
    "IWM": ("Russell 2000 small caps ETF", None),
    "^VIX": ("VIX volatility index", None),
    "XLC": ("Communication Services SPDR", "Communication Services"),
    "XLY": ("Consumer Discretionary SPDR", "Consumer Discretionary"),
    "XLP": ("Consumer Staples SPDR", "Consumer Staples"),
    "XLE": ("Energy SPDR", "Energy"),
    "XLF": ("Financials SPDR", "Financials"),
    "XLV": ("Health Care SPDR", "Health Care"),
    "XLI": ("Industrials SPDR", "Industrials"),
    "XLK": ("Technology SPDR", "Information Technology"),
    "XLB": ("Materials SPDR", "Materials"),
    "XLRE": ("Real Estate SPDR", "Real Estate"),
    "XLU": ("Utilities SPDR", "Utilities"),
}

# ---- Watchlist for the Options, Pre-market tabs ----
# Extra tickers on top of the Mag 7. They are NOT part of the dip strategy or its backtest.
WATCHLIST = {
    "ORCL": "Oracle",
    "SMCI": "Super Micro Computer",
    "MSTR": "Strategy (MicroStrategy)",
    "ASTS": "AST SpaceMobile",
    "TMDX": "TransMedics",
    "TTD": "The Trade Desk",
    "INTC": "Intel",
    "COST": "Costco",
    "UNH": "UnitedHealth",
}
TRACKED = {**MAG7, **WATCHLIST}

# Sector fund and close peers for each ticker (used to spot "the whole group is moving")
SECTOR_ETF = {
    "NVDA": "XLK", "MSFT": "XLK", "AAPL": "XLK", "ORCL": "XLK", "SMCI": "XLK", "MSTR": "XLK", "INTC": "XLK",
    "GOOGL": "XLC", "META": "XLC", "TTD": "XLC", "ASTS": "XLC",
    "TSLA": "XLY", "AMZN": "XLY", "COST": "XLP", "TMDX": "XLV", "UNH": "XLV",
}
PEERS = {
    "NVDA": ["AMD", "AVGO", "SMCI"], "GOOGL": ["META", "MSFT", "AMZN"], "MSFT": ["ORCL", "GOOGL", "AMZN"],
    "META": ["GOOGL", "PINS", "SNAP"], "AAPL": ["MSFT", "GOOGL"], "TSLA": ["RIVN", "GM", "F"],
    "AMZN": ["WMT", "MSFT", "GOOGL"], "ORCL": ["MSFT", "CRM", "NOW"], "SMCI": ["NVDA", "DELL", "HPE"],
    "MSTR": ["COIN", "MARA", "RIOT"], "ASTS": ["RKLB", "GSAT", "IRDM"], "TMDX": ["ISRG", "EW", "MDT"],
    "TTD": ["META", "PINS", "MGNI"], "INTC": ["AMD", "NVDA", "MU"], "COST": ["WMT", "TGT", "BJ"],
    "UNH": ["HUM", "CVS", "ELV"],
}

# ---- Options data (options.py -> options.json) ----
OPTIONS_ENABLED = True
OPTIONS_MAX_EXPIRIES = 8      # spread out from the nearest expiry to the longest one allowed below
OPTIONS_MAX_DTE = 190         # ignore expiries further out than this many days
OPTIONS_STRIKE_WINDOW = 0.40  # keep strikes within +/-40% of the share price

# ---- Pre-market moves (premarket.py -> premarket.json) ----
PREMARKET_ENABLED = True
GAP_HISTORY_DAYS = 60         # past opening gaps used to judge what is "normal" for each stock

# ---- CTA (trend-following fund) model (cta.py -> cta.json) ----
CTA_ENABLED = True
CTA_ASSETS = {"SPY": "S&P 500", "QQQ": "Nasdaq-100"}
