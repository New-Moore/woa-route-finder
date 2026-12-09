"""Download the community ARPA spreadsheets and turn them into JSON for the website.

    python scripts/build_data.py            # download the latest sheets and rebuild site/data
    python scripts/build_data.py --offline  # rebuild from the files already in .cache/

Source: "WoA - Airliner Routes and Profits" (ARPA) by Geoball_TA and the World of Airports
community. The main sheet's Home Page links to one spreadsheet per aircraft family, plus the
"Airport and Aircraft Information" sheet that holds the aircraft specifications.

Output (site/data/):
    meta.json          build info, airports, aircraft, contributors, column names
    routes/<DEP>.json  every route from one departure airport, as compact rows
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import shutil
import sys
import urllib.parse
import urllib.request
from pathlib import Path

import openpyxl

try:
    import pycountry
except ImportError:  # flags are optional
    pycountry = None

MAIN_SHEET_ID = "1xPZPF4k-sLj20lAuRMT21fLLYmIyF7JqoBsyEC1a8R4"
SHEET_URL = "https://docs.google.com/spreadsheets/d/{}"
EXPORT_URL = SHEET_URL + "/export?format=xlsx"
FAMILY_PREFIX = "ARP - "
INFO_PREFIX = "Airport and Aircraft Information"
NON_AIRCRAFT = {"Home Page", "Aircraft Data", "Destination List", "Regression Formulae",
                "Destination Demands", "Playsheet"}

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / ".cache"
OUT = ROOT / "site" / "data"

# Columns of one route row in routes/<DEP>.json (order matters, the site reads them by name).
ROUTE_COLS = ["to", "ac", "dist", "time", "e", "b", "f", "cargo",
              "pred", "rev", "profit", "perHour", "testRev", "testProfit", "by"]

# Country names used by the sheet that pycountry does not resolve on its own.
COUNTRY_OVERRIDES = {
    "Kosovo": "XK", "Russia": "RU", "South Korea": "KR", "North Korea": "KP", "Iran": "IR",
    "Syria": "SY", "Laos": "LA", "Vietnam": "VN", "Bolivia": "BO", "Venezuela": "VE",
    "Tanzania": "TZ", "Moldova": "MD", "Taiwan": "TW", "Brunei": "BN", "Turkey": "TR",
    "Ivory Coast": "CI", "Cote d'Ivoire": "CI", "Cape Verde": "CV", "Czech Republic": "CZ",
    "Czechia": "CZ", "Macau": "MO", "Macao": "MO", "Hong Kong": "HK", "Palestine": "PS",
    "Micronesia": "FM", "Democratic Republic of the Congo": "CD", "DR Congo": "CD",
    "Republic of the Congo": "CG", "Congo": "CG", "Eswatini": "SZ", "Swaziland": "SZ",
    "East Timor": "TL", "Saint Martin": "MF", "Sint Maarten": "SX", "Curacao": "CW",
    "Reunion": "RE", "Bonaire": "BQ", "Caribbean Netherlands": "BQ", "Saint Barthelemy": "BL",
    "United States": "US", "United Kingdom": "GB", "The Bahamas": "BS", "Bahamas": "BS",
    "U.S. Virgin Islands": "VI", "The Gambia": "GM", "Gambia": "GM", "Falkland Islands": "FK", "Vatican City": "VA",
}


# ---------------------------------------------------------------------------- download
def download(sheet_id: str, dest: Path) -> str:
    """Download a sheet as xlsx; return the sheet's title (from the download file name)."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(".part")
    with urllib.request.urlopen(EXPORT_URL.format(sheet_id), timeout=300) as r, open(tmp, "wb") as f:
        disposition = r.headers.get("Content-Disposition", "")
        shutil.copyfileobj(r, f)
    tmp.replace(dest)
    m = re.search(r"filename\*=UTF-8''([^;]+)", disposition)
    title = urllib.parse.unquote(m.group(1)).removesuffix(".xlsx") if m else ""
    dest.with_suffix(".title").write_text(title, encoding="utf-8")
    return title


def cached_title(path: Path) -> str:
    t = path.with_suffix(".title")
    return t.read_text(encoding="utf-8") if t.exists() else ""


# ---------------------------------------------------------------------------- cell helpers
def value(v):
    """Normalise a cell: blanks, '-' and spreadsheet errors become None."""
    if isinstance(v, str):
        v = v.strip()
        return None if v in ("", "-") or v.startswith("#") else v
    return v


def number(v, digits=1):
    v = value(v)
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        return None
    return int(v) if float(v).is_integer() else round(float(v), digits)


def seconds(v):
    """Durations come as time-of-day, datetime (>24h) or a fraction of a day."""
    v = value(v)
    if isinstance(v, dt.datetime):
        return round((v - dt.datetime(1899, 12, 30)).total_seconds())
    if isinstance(v, dt.time):
        return round(v.hour * 3600 + v.minute * 60 + v.second + v.microsecond / 1e6)
    if isinstance(v, dt.timedelta):
        return round(v.total_seconds())
    if isinstance(v, (int, float)):
        return round(v * 86400)
    return None


def iso2(country: str | None) -> str | None:
    if not country:
        return None
    if country in COUNTRY_OVERRIDES:
        return COUNTRY_OVERRIDES[country]
    if pycountry is None:
        return None
    try:
        return pycountry.countries.lookup(country).alpha_2
    except LookupError:
        try:
            return pycountry.countries.search_fuzzy(country)[0].alpha_2
        except LookupError:
            return None


# ---------------------------------------------------------------------------- readers
def home_page_links(path: Path) -> list[tuple[str, str]]:
    wb = openpyxl.load_workbook(path)
    links = []
    for row in wb["Home Page"].iter_rows():
        for c in row:
            target = c.hyperlink.target if c.hyperlink else None
            if target and "/spreadsheets/d/" in target:
                links.append((str(c.value).strip(), target.split("/d/")[1].split("/")[0]))
    return links


def read_family(path: Path, family: str, airports: dict, contributors: dict, routes: dict):
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    aircraft = []
    for sheet in wb.sheetnames:
        # "(Pre-3.2.0)" style tabs hold numbers from before a game update: skip them.
        if sheet in NON_AIRCRAFT or "(" in sheet:
            continue
        rows = wb[sheet].iter_rows(values_only=True)
        next(rows, None)
        header = [str(h).strip() if h is not None else "" for h in (next(rows, None) or ())]
        if "From" not in header or "B" not in header:
            continue
        col = {h: i for i, h in enumerate(header) if h}
        load_col = header.index("B") - 1          # "E" (economy seats) or "C" (cargo kg)
        is_cargo = header[load_col] == "C"
        cell = lambda r, name: r[col[name]] if name in col and col[name] < len(r) else None
        count = 0
        for r in rows:
            if not r or len(r) <= col["To"]:
                continue
            dep, arr = value(cell(r, "From")), value(cell(r, "To"))
            profit = number(cell(r, "Profit"))
            dist = number(cell(r, "Distance"), 0)
            if not dep or not arr or dist is None or profit is None:
                continue   # routes the community has not calculated yet
            name, country = value(cell(r, "Destination")), value(cell(r, "Country"))
            if arr not in airports and name:
                airports[arr] = [name, country, iso2(country)]
            by = value(cell(r, "Status"))
            if isinstance(by, float) or isinstance(by, int):
                by = None                         # numeric status codes are sheet bookkeeping
            by_idx = contributors.setdefault(by, len(contributors)) if by else -1
            test_rev = number(cell(r, "Mean Revenue"))
            routes.setdefault(dep, []).append([
                arr, sheet, dist, seconds(cell(r, "Roundtrip Time")),
                None if is_cargo else number(r[load_col], 0), number(cell(r, "B"), 0),
                number(cell(r, "F"), 0), number(r[load_col], 0) if is_cargo else None,
                number(cell(r, "Lower Bound")), number(cell(r, "Revenue")), profit,
                number(cell(r, "Profit Per Hour")), test_rev,
                number(cell(r, "Mean Profit")) if test_rev is not None else None, by_idx,
            ])
            count += 1
        if count:
            aircraft.append(sheet)
    wb.close()
    return aircraft


SPEC_FIELDS = {   # site key -> "Aircraft Data" header
    "maker": "Manufacturer", "name": "Marketing Name", "size": "ICAO Size", "load": "Load Type",
    "gen": "Model Generation", "crew": "Aircrew", "seatsMin": "Minimum Seats",
    "seatsMax": "Maximum Seats", "cargoKg": "Cargo (kg)", "fuelKg": "Fuel (kg)",
    "mtowKg": "MTOW (kg)", "gold": "Unlock Price (Golden Airplanes)",
    "price": "Unit Price (Wollars)", "smallCheck": "Small Check (Wollars)",
    "largeCheck": "Large Check (Wollars)", "silver": "Deal Manager (Silver Airplanes)",
    "handlingCrew": "Maximum Handling Crew", "rampCost": "Ramp Agent Cost (Wollars)",
    "handlingTime": "Handling Time", "rangeMin": "Minimum Player Range (NM)",
    "rangeMax": "Maximum Player Range (NM)", "rangeDefault": "Maximum Default Range (NM)",
    "takeoffM": "Takeoff Distance (m)", "landing": "Landing Category",
    "approachKt": "Approach Speed (knots)", "cruiseKt": "Cruise Speed (knots)",
    "contractMax": "Maximum Contract Distance (NM)", "spMin": "Estimated Minimum SP",
    "spMax": "Estimated Maximum SP", "sizeOrder": "Size Order", "since": "Version",
}


def read_aircraft(path: Path) -> dict:
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    rows = wb["Aircraft Data"].iter_rows(values_only=True)
    next(rows)
    header = [str(h).strip() if h else "" for h in next(rows)]
    idx = {h: i for i, h in enumerate(header) if h}
    specs = {}
    for r in rows:
        code = value(r[idx["(Modified) ICAO Code"]]) if r else None
        if not code:
            continue
        spec = {}
        for key, head in SPEC_FIELDS.items():
            raw = r[idx[head]] if head in idx and idx[head] < len(r) else None
            if key == "handlingTime":
                spec[key] = seconds(raw)
            elif key in ("maker", "name", "size", "load", "crew", "landing", "since"):
                v = value(raw)
                spec[key] = None if v is None else str(v)
            else:
                spec[key] = number(raw)
        spec["xp"] = [number(r[idx[f"Lv.{i}"]]) for i in range(1, 11) if f"Lv.{i}" in idx]
        specs[code] = spec
    wb.close()
    return specs


# ---------------------------------------------------------------------------- main
def main():
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--offline", action="store_true", help="use the files already in .cache/")
    args = ap.parse_args()

    main_path = CACHE / "main.xlsx"
    if not args.offline:
        print("Downloading ARPA main sheet…")
        download(MAIN_SHEET_ID, main_path)
    title = cached_title(main_path)
    version = (re.search(r"WoA\s*(\d+(?:\.\d+)+)", title) or [None, None])[1]

    links = home_page_links(main_path)
    families = [(t[len(FAMILY_PREFIX):], sid) for t, sid in links if t.startswith(FAMILY_PREFIX)]
    info = next((sid for t, sid in links if t.startswith(INFO_PREFIX)), None)
    if not families or not info:
        sys.exit("Could not find the family / aircraft links on the Home Page; the sheet layout changed.")

    airports, contributors, routes, family_of = {}, {}, {}, {}
    for family, sid in families:
        path = CACHE / (re.sub(r"[^\w.-]+", "_", family) + ".xlsx")
        if not args.offline:
            print(f"Downloading {family}…")
            download(sid, path)
        for code in read_family(path, family, airports, contributors, routes):
            family_of[code] = family
        print(f"  {family}: done")

    info_path = CACHE / "aircraft_info.xlsx"
    if not args.offline:
        print("Downloading aircraft information…")
        download(info, info_path)
    specs = read_aircraft(info_path)

    aircraft = {}
    for code, family in sorted(family_of.items()):
        aircraft[code] = {"family": family, **specs.get(code, {})}

    routes_dir = OUT / "routes"
    if routes_dir.exists():
        shutil.rmtree(routes_dir)
    routes_dir.mkdir(parents=True)
    total = 0
    for dep, rows in sorted(routes.items()):
        rows.sort(key=lambda r: -(r[10] or 0))
        (routes_dir / f"{dep}.json").write_text(
            json.dumps({"dep": dep, "rows": rows}, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8")
        total += len(rows)

    meta = {
        "builtAt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "gameVersion": version,
        "source": {"title": title or "WoA - Airliner Routes and Profits",
                   "url": SHEET_URL.format(MAIN_SHEET_ID)},
        "columns": ROUTE_COLS,
        "departures": {dep: len(rows) for dep, rows in sorted(routes.items())},
        "airports": dict(sorted(airports.items())),
        "aircraft": aircraft,
        "contributors": list(contributors),
        "routeCount": total,
    }
    (OUT / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, separators=(",", ":")),
                                   encoding="utf-8")
    missing = sorted(c for c, a in airports.items() if not a[2])
    print(f"\n{total:,} routes from {len(routes)} airports, {len(aircraft)} aircraft, "
          f"{len(contributors)} contributors (game {version}).")
    if missing:
        print("Airports without a country code:", ", ".join(f"{c} ({airports[c][1]})" for c in missing))


if __name__ == "__main__":
    main()
