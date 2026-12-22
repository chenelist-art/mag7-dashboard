"""
Pre-market moves for the watchlist -> public/data/premarket.json

GitHub often starts scheduled runs hours late. So instead of reading "the price right now", this
rebuilds the latest pre-market session (4:00-9:30am New York) from Yahoo's 5-minute bars. A late
run gives the same answer as an on-time one.

Yahoo's free pre-market bars have prices but no volume (it is always 0), so pre-market volume is
saved as null rather than guessed.
"""
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, time as dtime, timezone

import pandas as pd

import config as C
from common import clean, now_iso, save

NY = "America/New_York"
PRE_OPEN, OPEN = dtime(4, 0), dtime(9, 30)


def latest_session(bars):
    """Date of the newest pre-market session in a set of 5-minute bars."""
    if bars is None or bars.empty:
        return None
    pre = bars[(bars.index.time >= PRE_OPEN) & (bars.index.time < OPEN)]
    return pre.index[-1].date() if len(pre) else None


def summarise(bars, daily, session, gap_days=60):
    """One ticker's pre-market move. bars: 5-min with pre/post; daily: OHLCV; session: date."""
    d = daily.dropna(subset=["Close"])
    before = d[d.index.date < session]
    if len(before) < 20:
        return None
    prev_close = float(before.Close.iloc[-1])
    pre = bars[(bars.index.date == session) & (bars.index.time >= PRE_OPEN) & (bars.index.time < OPEN)] if len(bars) else bars
    pre = pre.dropna(subset=["Close"])
    price = float(pre.Close.iloc[-1]) if len(pre) else None
    tr = pd.concat([before.High - before.Low, (before.High - before.Close.shift()).abs(),
                    (before.Low - before.Close.shift()).abs()], axis=1).max(axis=1)
    gaps = (before.Open / before.Close.shift() - 1).dropna().tail(gap_days)
    vol = float(pre.Volume.sum()) if len(pre) else 0
    prior_vol = before.Volume.iloc[-21:-1].mean()
    return {
        "prev_close": clean(prev_close, 2), "price": clean(price, 2),
        "price_time": pre.index[-1].isoformat() if len(pre) else None, "bars": int(len(pre)),
        "high": clean(pre.High.max(), 2) if len(pre) else None, "low": clean(pre.Low.min(), 2) if len(pre) else None,
        "gap": clean(price / prev_close - 1, 5) if price else None,
        "atr14": clean(tr.tail(14).mean(), 3),
        "gap_mean": clean(gaps.mean(), 5), "gap_sd": clean(gaps.std(), 5), "gap_n": int(len(gaps)),
        "pm_volume": vol if vol > 0 else None,
        "last_rvol": clean(before.Volume.iloc[-1] / prior_vol, 2) if prior_vol else None,
    }


def day_change(daily, session, points=False):
    """Open on the session day vs the previous close (for VIX and the 10-year yield)."""
    d = daily.dropna(subset=["Close"])
    before, today = d[d.index.date < session], d[d.index.date == session]
    if before.empty or today.empty:
        return None
    a, b = float(before.Close.iloc[-1]), float(today.Open.iloc[0])
    return clean(b - a if points else b / a - 1, 5)


def beta(daily, bench):
    j = pd.concat([daily.Close.pct_change(), bench.Close.pct_change()], axis=1).dropna().tail(252)
    v = j.iloc[:, 1].var()
    return clean(j.iloc[:, 0].cov(j.iloc[:, 1]) / v, 2) if len(j) > 60 and v else None


def _history(sym):
    import yfinance as yf
    for attempt in range(3):
        try:
            t = yf.Ticker(sym)
            daily = t.history(period="1y", auto_adjust=False)
            bars = t.history(period="5d", interval="5m", prepost=True, auto_adjust=False)
            if daily.empty:
                raise ValueError("no prices")
            daily.index = daily.index.tz_convert(NY)
            if not bars.empty:
                bars.index = bars.index.tz_convert(NY)
            return bars, daily
        except Exception as e:
            print(f"  premarket {sym}: attempt {attempt + 1} failed ({e})")
            time.sleep(2 * (attempt + 1))
    return None


def _extras(sym):
    """Earnings dates, headlines and the current quote. Each one is optional."""
    import yfinance as yf
    from build import fetch_news
    t, out = yf.Ticker(sym), {"earnings": [], "bid": None, "ask": None, "news": fetch_news(sym)}
    try:
        e = t.get_earnings_dates(limit=8)
        out["earnings"] = sorted(ts.tz_convert(NY).isoformat() for ts in e.index)
    except Exception as err:
        print(f"  premarket {sym}: earnings dates failed ({err})")
    try:
        info = t.info
        if info.get("marketState") == "PRE":  # any other time the quote says nothing about the pre-market
            out["bid"], out["ask"] = clean(info.get("bid"), 2) or None, clean(info.get("ask"), 2) or None
    except Exception as err:
        print(f"  premarket {sym}: quote failed ({err})")
    return out


def build_premarket():
    etfs = sorted(set(C.SECTOR_ETF.values()))
    peers = sorted({p for v in C.PEERS.values() for p in v} - set(C.TRACKED))
    symbols = [*C.TRACKED, "SPY", "QQQ", "^VIX", "^TNX", *etfs, *peers]
    print(f"Pre-market: fetching {len(symbols)} symbols...")
    with ThreadPoolExecutor(6) as ex:
        hist = {s: h for s, h in zip(symbols, ex.map(_history, symbols)) if h}
        extras = dict(zip(C.TRACKED, ex.map(_extras, C.TRACKED)))
    if "SPY" not in hist:
        raise RuntimeError("SPY missing, can't date the session")
    session = latest_session(hist["SPY"][0])
    if session is None:
        raise RuntimeError("no pre-market bars for SPY")
    spy_daily = hist["SPY"][1]

    def move(s):
        return summarise(*hist[s], session, C.GAP_HISTORY_DAYS) if s in hist else None

    tickers = {}
    for s, name in C.TRACKED.items():
        m = move(s)
        if m:
            tickers[s] = {"name": name, "sector_etf": C.SECTOR_ETF.get(s), "peers": C.PEERS.get(s, []),
                          "beta": beta(hist[s][1], spy_daily), **m, **extras.get(s, {})}
    if not tickers:
        raise RuntimeError("no ticker had usable prices")
    now_ny = datetime.now(timezone.utc).astimezone(spy_daily.index.tz)
    gaps = {s: m["gap"] for s in ["SPY", "QQQ", *etfs, *peers] if (m := move(s))}
    spy = move("SPY")
    save("premarket.json", {
        "generated_at": now_iso(), "session_date": session.isoformat(),
        "in_progress": now_ny.date() == session and now_ny.time() < OPEN,
        "source": "Yahoo Finance (via yfinance), 5-minute bars",
        "context": {
            "gaps": gaps,
            "spy_z": clean((spy["gap"] - spy["gap_mean"]) / spy["gap_sd"], 2) if spy and spy["gap"] is not None and spy["gap_sd"] else None,
            "vix_chg": day_change(hist["^VIX"][1], session) if "^VIX" in hist else None,
            "tnx_chg_bp": clean((day_change(hist["^TNX"][1], session, points=True) or 0) * 100, 1)
            if "^TNX" in hist and day_change(hist["^TNX"][1], session, points=True) is not None else None,
        },
        "tickers": tickers,
    })
    print(f"  session {session}: {sum(t['gap'] is not None for t in tickers.values())} of {len(C.TRACKED)} traded pre-market")


if __name__ == "__main__":
    build_premarket()
