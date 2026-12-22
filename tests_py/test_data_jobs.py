"""Tests for the data scripts. No network: every input is built here."""
import json
from datetime import date, datetime, timedelta, timezone

import numpy as np
import pandas as pd
import pytest

import build
import common
import cta
import options
import premarket

NY = "America/New_York"


# ---------------------------------------------------------------- options
def test_pick_expiries_keeps_near_and_monthly_dates():
    exps = [(date(2026, 12, 22) + timedelta(d)).isoformat() for d in range(0, 40)] + ["2027-02-19", "2027-03-19", "2027-12-17"]
    got = options.pick_expiries(exps, date(2026, 12, 22), 190, 8)
    assert got[:3] == ["2026-12-22", "2026-12-23", "2026-12-24"]
    assert {"2027-01-15", "2027-02-19", "2027-03-19"} <= set(got)
    assert "2027-01-14" not in options.pick_expiries(exps, date(2026, 12, 22), 190, 6)  # Friday exists, so Thursday isn't the monthly
    assert "2027-12-17" not in got and len(got) == 8 and got == sorted(got)


def test_pick_expiries_drops_expired_and_handles_empty():
    assert options.pick_expiries(["2026-01-01"], date(2026, 12, 22), 190, 8) == []
    assert options.pick_expiries([], date(2026, 12, 22), 190, 8) == []


def test_chain_rows_cleans_bad_values():
    now = datetime(2026, 12, 22, tzinfo=timezone.utc)
    df = pd.DataFrame({
        "strike": [100, 110, 300, 90, np.nan], "bid": [np.nan, 1, 1, 0, 1], "ask": [2, 1.5, 1, 0, 1], "lastPrice": [1.9, 1.2, 1, 0.1, 1],
        "volume": [np.nan, 5, 5, np.nan, 1], "openInterest": [10, 20, 5, 0, 1],
        "lastTradeDate": [now - timedelta(days=2), None, now, now, now]})
    rows = options.chain_rows(df, 100, 0.4, now)
    assert rows == [[100.0, 0, 2.0, 1.9, 0, 10, 2.0], [110.0, 1.0, 1.5, 1.2, 5, 20, None]]
    assert options.chain_rows(None, 100, 0.4, now) == []


# ---------------------------------------------------------------- pre-market
def _daily(n=80, last="2026-12-21"):
    idx = pd.bdate_range(end=last, periods=n, tz=NY)
    c = 100 + np.sin(np.arange(n))
    return pd.DataFrame({"Open": c + 0.1, "High": c + 1, "Low": c - 1, "Close": c, "Volume": 1000.0}, index=idx)


def _bars(day="2026-12-21", start="04:00", n=80, price=110.0):
    idx = pd.date_range(f"{day} {start}", periods=n, freq="5min", tz=NY)
    return pd.DataFrame({"High": price, "Low": price - 1, "Close": price, "Volume": 0.0}, index=idx)


def test_premarket_uses_only_bars_before_the_open():
    b = _bars()
    b.loc[b.index.time >= premarket.OPEN, "Close"] = 999  # regular-session bars must be ignored
    d = _daily()
    m = premarket.summarise(b, d, date(2026, 12, 21))
    assert m["price"] == 110 and m["bars"] == 66
    assert m["gap"] == pytest.approx(110 / d.Close.iloc[-2] - 1, abs=1e-5)  # previous day's close, not the same day's
    assert m["pm_volume"] is None  # Yahoo's zero means "unknown"


def test_premarket_without_trades_gives_nulls():
    m = premarket.summarise(_bars(start="10:00"), _daily(), date(2026, 12, 21))
    assert m["price"] is None and m["gap"] is None and m["bars"] == 0
    assert premarket.summarise(_bars(), _daily(n=5), date(2026, 12, 21)) is None


def test_latest_session():
    b = pd.concat([_bars("2026-12-18"), _bars("2026-12-21", "10:00", 10)])
    assert premarket.latest_session(b) == date(2026, 12, 18)
    assert premarket.latest_session(b.iloc[0:0]) is None


def test_day_change():
    d = _daily()
    d.loc[d.index[-1], "Open"] = d.Close.iloc[-2] * 1.1
    assert premarket.day_change(d, date(2026, 12, 21)) == pytest.approx(0.1, abs=1e-5)
    assert premarket.day_change(d, date(2027, 1, 5)) is None


# ---------------------------------------------------------------- CTA inputs
def test_parse_cot_sorts_and_skips_bad_rows():
    ok = {"cftc_contract_market_code": "13874+", "lev_money_positions_long": "5", "lev_money_positions_short": "7", "open_interest_all": "100"}
    rows = [{**ok, "report_date_as_yyyy_mm_dd": "2026-12-16T00:00:00.000"}, {**ok, "report_date_as_yyyy_mm_dd": "2026-12-08T00:00:00.000"},
            {**ok, "report_date_as_yyyy_mm_dd": "2026-12-01T00:00:00.000", "open_interest_all": None}, {"cftc_contract_market_code": "other"}]
    got = cta.parse_cot(rows)
    assert [r["date"] for r in got["SPY"]] == ["2026-12-08", "2026-12-16"] and got["QQQ"] == []
    assert cta.parse_cot({"error": True}) == {"SPY": [], "QQQ": []}


# ---------------------------------------------------------------- shared
def test_save_refuses_nan_and_keeps_the_old_file(tmp_path, monkeypatch):
    monkeypatch.setattr(common, "DATA_DIR", str(tmp_path))
    common.save("x.json", {"a": 1})
    with pytest.raises(ValueError):
        common.save("x.json", {"a": float("nan")})
    assert json.loads((tmp_path / "x.json").read_text()) == {"a": 1}


def test_clean():
    assert common.clean("1.23456") == 1.2346
    assert common.clean(float("inf")) is None and common.clean(None) is None and common.clean("x") is None


def test_one_failed_job_does_not_stop_the_others(monkeypatch):
    done = []
    monkeypatch.setattr(options, "build_options", lambda: 1 / 0)
    monkeypatch.setattr(premarket, "build_premarket", lambda: done.append("pre"))
    monkeypatch.setattr(cta, "build_cta", lambda: done.append("cta"))
    assert build.build_extras() == 2 and done == ["pre", "cta"]


def test_cta_ignores_an_unfinished_trading_day():
    from datetime import datetime
    from zoneinfo import ZoneInfo
    ny = ZoneInfo("America/New_York")
    closes = pd.Series([1.0, 2.0], index=pd.DatetimeIndex(["2026-12-21", "2026-12-22"], tz=ny))
    assert list(cta.settled(closes, datetime(2026, 12, 22, 10, 0, tzinfo=ny))) == [1.0]
    assert list(cta.settled(closes, datetime(2026, 12, 22, 16, 30, tzinfo=ny))) == [1.0, 2.0]
    assert list(cta.settled(closes, datetime(2026, 12, 23, 10, 0, tzinfo=ny))) == [1.0, 2.0]
    assert len(cta.settled(closes.iloc[:0])) == 0
