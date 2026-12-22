"""
Inputs for the CTA (trend-following fund) model -> public/data/cta.json

Saves ~3 years of SPY and QQQ closes plus the CFTC's weekly futures positions. The model itself
runs in the page (src/quant/cta.ts). Closes are NOT dividend-adjusted, so the trigger levels match
the price you see on a broker's screen.
"""
import time
from datetime import datetime, time as dtime
from zoneinfo import ZoneInfo

import requests

import config as C
from common import clean, now_iso, save

COT_URL = "https://publicreporting.cftc.gov/resource/gpe5-46if.json"  # Traders in Financial Futures
COT_CODES = {"13874+": "SPY", "20974+": "QQQ"}  # S&P 500 and Nasdaq-100, consolidated


def parse_cot(rows):
    """CFTC rows -> {SPY: [{date, long, short, oi}], ...}, oldest first. Skips bad rows."""
    out = {a: {} for a in COT_CODES.values()}
    for r in rows if isinstance(rows, list) else []:
        asset = COT_CODES.get(r.get("cftc_contract_market_code"))
        long, short, oi = (clean(r.get(k), 0) for k in
                           ("lev_money_positions_long", "lev_money_positions_short", "open_interest_all"))
        day = str(r.get("report_date_as_yyyy_mm_dd", ""))[:10]
        if asset and len(day) == 10 and None not in (long, short, oi) and oi > 0:
            out[asset][day] = {"date": day, "long": int(long), "short": int(short), "oi": int(oi)}
    return {a: [d[k] for k in sorted(d)] for a, d in out.items()}


def fetch_cot():
    codes = ",".join(f"'{c}'" for c in COT_CODES)
    try:
        r = requests.get(COT_URL, timeout=30, params={
            "$select": "report_date_as_yyyy_mm_dd,cftc_contract_market_code,open_interest_all,lev_money_positions_long,lev_money_positions_short",
            "$where": f"cftc_contract_market_code in({codes})", "$order": "report_date_as_yyyy_mm_dd DESC", "$limit": "160"})
        r.raise_for_status()
        return parse_cot(r.json())
    except Exception as e:
        print(f"  CTA: CFTC positions failed ({e})")
        return {}


def settled(closes, now=None):
    """Drops today's bar until the US market has closed: before then it is not a closing price."""
    now = now or datetime.now(ZoneInfo("America/New_York"))
    if len(closes) and closes.index[-1].date() == now.date() and now.time() < dtime(16, 15):
        return closes.iloc[:-1]
    return closes


def fetch_closes(sym):
    import yfinance as yf
    for attempt in range(3):
        try:
            c = settled(yf.Ticker(sym).history(period="3y", auto_adjust=False).Close.dropna())
            if len(c) < 300:
                raise ValueError(f"only {len(c)} days")
            return {"dates": [d.strftime("%Y-%m-%d") for d in c.index], "closes": [clean(x, 2) for x in c]}
        except Exception as e:
            print(f"  CTA {sym}: attempt {attempt + 1} failed ({e})")
            time.sleep(2 * (attempt + 1))
    return None


def build_cta():
    print("CTA model: fetching prices and CFTC positions...")
    assets = {s: {"name": n, **p} for s, n in C.CTA_ASSETS.items() if (p := fetch_closes(s))}
    if not assets:
        raise RuntimeError("no index prices")
    save("cta.json", {"generated_at": now_iso(), "source": "Yahoo Finance closes, CFTC Traders in Financial Futures",
                      "assets": assets, "cot": fetch_cot()})


if __name__ == "__main__":
    build_cta()
