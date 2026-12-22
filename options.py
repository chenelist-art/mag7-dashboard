"""
Options chains for the Options Workbench -> public/data/options.json

Yahoo's own implied volatility is NOT used: outside market hours it is often close to zero.
We save the raw quotes, and the page works out implied volatility itself (src/quant/ivSolver.ts).

Each option is saved as [strike, bid, ask, last, volume, open interest, days since last trade].
"""
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone

import pandas as pd

import config as C
from common import clean, now_iso, save


def is_monthly(e):
    """Standard monthly expiry: the third Friday (or the Thursday before, if that Friday is a holiday)."""
    d = date.fromisoformat(e)
    return (d.weekday() == 4 and 15 <= d.day <= 21) or (d.weekday() == 3 and 14 <= d.day <= 20)


def pick_expiries(expiries, today, max_dte, count):
    """The 3 nearest, then the monthlies (where most open interest sits), then other weeklies."""
    ok = [e for e in sorted(set(expiries)) if 0 <= (date.fromisoformat(e) - today).days <= max_dte]
    near = ok[:3]
    fridays = {e for e in ok if date.fromisoformat(e).weekday() == 4}
    monthly = [e for e in ok[3:] if is_monthly(e) and
               not (date.fromisoformat(e).weekday() == 3 and (date.fromisoformat(e) + timedelta(1)).isoformat() in fridays)]
    other = [e for e in ok[3:] if e not in monthly]
    return sorted((near + monthly + other)[:count])


def chain_rows(df, spot, window, now):
    """Compact rows for one side of the chain. Skips strikes nobody holds or trades."""
    rows = []
    if df is None or df.empty:
        return rows
    for r in df.itertuples(index=False):
        k = clean(getattr(r, "strike", None), 3)
        if not k or k <= 0 or abs(k / spot - 1) > window:
            continue
        vol = int(clean(getattr(r, "volume", 0)) or 0)
        oi = int(clean(getattr(r, "openInterest", 0)) or 0)
        bid, ask, last = (clean(getattr(r, f, 0), 2) or 0 for f in ("bid", "ask", "lastPrice"))
        if vol <= 0 and oi <= 0 and bid <= 0:
            continue
        traded = pd.to_datetime(getattr(r, "lastTradeDate", None), utc=True, errors="coerce")
        age = None if pd.isna(traded) else max(0, round((now - traded).total_seconds() / 86400, 1))
        rows.append([k, bid, ask, last, vol, oi, age])
    return sorted(rows, key=lambda x: x[0])


def fetch_chain(sym, name):
    import yfinance as yf

    for attempt in range(3):
        try:
            t = yf.Ticker(sym)
            now = datetime.now(timezone.utc)
            exps = pick_expiries(t.options, now.date(), C.OPTIONS_MAX_DTE, C.OPTIONS_MAX_EXPIRIES)
            if not exps:
                raise ValueError("no expiries listed")
            spot, info, out = None, {}, []
            for e in exps:
                c = t.option_chain(e)
                info = c.underlying or info
                spot = clean(info.get("regularMarketPrice"), 2) or spot
                if not spot:
                    raise ValueError("no share price")
                calls = chain_rows(c.calls, spot, C.OPTIONS_STRIKE_WINDOW, now)
                puts = chain_rows(c.puts, spot, C.OPTIONS_STRIKE_WINDOW, now)
                if calls or puts:
                    out.append({"date": e, "calls": calls, "puts": puts})
            if not out:
                raise ValueError("chain is empty")
            when = info.get("regularMarketTime")
            return {
                "name": name, "spot": spot,
                "spot_time": datetime.fromtimestamp(when, tz=timezone.utc).isoformat() if when else None,
                "market_state": info.get("marketState"),
                "div_yield": clean(info.get("trailingAnnualDividendYield"), 5) or 0,
                "fetched_at": now.isoformat(timespec="seconds"), "expiries": out,
            }
        except Exception as e:
            print(f"  options {sym}: attempt {attempt + 1} failed ({e})")
            time.sleep(2 * (attempt + 1))
    return None


def risk_free():
    """13-week T-bill yield, as a fraction."""
    import yfinance as yf
    try:
        return clean(yf.Ticker("^IRX").history(period="5d").Close.dropna().iloc[-1] / 100, 5)
    except Exception as e:
        print(f"  options: T-bill rate failed ({e}), using 4%")
        return 0.04


def build_options():
    print(f"Options: fetching {len(C.TRACKED)} chains...")
    with ThreadPoolExecutor(4) as ex:
        got = dict(zip(C.TRACKED, ex.map(lambda kv: fetch_chain(*kv), C.TRACKED.items())))
    chains = {s: c for s, c in got.items() if c}
    if not chains:
        raise RuntimeError("no option chains at all")
    print(f"  {len(chains)} of {len(got)} chains OK" + ("" if len(chains) == len(got) else f", missing {sorted(set(got) - set(chains))}"))
    save("options.json", {"generated_at": now_iso(), "source": "Yahoo Finance (via yfinance)", "risk_free": risk_free(),
                          "strike_window": C.OPTIONS_STRIKE_WINDOW, "chains": chains})


if __name__ == "__main__":
    build_options()
