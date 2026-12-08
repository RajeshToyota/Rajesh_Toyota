#!/usr/bin/env python3
"""Load an RTO registration dump (.xlsx) into all_rto_data, cars only.

The same rules as the Lost to Competition upload (web/src/lib/lost-sales.ts parseRto and the
database's lost_sales_add_rows): column names are matched loosely, a sheet may repeat its header
(several months pasted together, each with its own column order), only cars are kept
(rto_is_car), and a registration number already in the table is skipped.

For dumps too large for the browser. Talks to the Supabase Management API (SQL endpoint), so it
needs SUPABASE_ACCESS_TOKEN unless a proxy adds the token.

    python3 scripts/load-rto-dump.py <project-ref> <file.xlsx> [--name "Cars 2025.xlsx"] [--dry-run]
"""
import argparse
import datetime as dt
import json
import os
import re
import sys
import time
import urllib.request

from openpyxl import load_workbook

COLUMNS = {
    "office": ["officename", "office", "rtooffice"],
    "reg_no": ["regnumber", "vehiclenumber", "registrationnumber", "vehnumber", "regnno", "regno", "registrationno", "vehicleno"],
    "reg_date": ["regdate", "registrationdate", "regndate"],
    "vehicle_class": ["vehicleclass", "class"],
    "owner": ["ownername", "owner", "name"],
    "mobile": ["ownermobilenumber", "mobilenumber", "mobile", "mobileno", "ownermobile", "contactno", "phone"],
    "address": ["currentaddress", "currentadress", "currentadd", "address"],
    "financer": ["financername", "financer"],
    "maker": ["makername", "maker", "manufacturer", "make"],
    "model": ["modelname", "model"],
    "purchase_date": ["purchaseddate", "purchasedate"],
    "amount": ["saleamount", "amount"],
    "dealer": ["dealername", "dealer"],
    "father_name": ["fname", "fathername", "fathersname"],
    "permanent_address": ["permanentaddress", "permanentadress", "permanentadd"],
    "chassis_no": ["chasisnumber", "chassisnumber", "chasisno", "chassisno"],
    "engine_no": ["enginnumber", "enginenumber", "engineno", "enginno"],
    "cc": ["cc", "cubiccap", "cubiccapacity"],
    "seats": ["seatcapacity", "seatingcapacity", "seats"],
    "fuel": ["fueltype", "fuel"],
    "colour": ["color", "colour"],
    "body_type": ["bodytype"],
    "owner_type": ["ownertype"],
    "norms": ["vehiclenorms", "norms", "emissionnorms"],
}
REQUIRED = ("mobile", "maker", "dealer")

BRANDS = [
    (r"TOYOTA", "Toyota"), (r"MARUTI", "Maruti Suzuki"), (r"HYUNDAI", "Hyundai"), (r"TATA", "Tata"),
    (r"MAHINDRA", "Mahindra"), (r"\bKIA\b", "Kia"), (r"HONDA", "Honda"), (r"SKODA|VOLKSWAGEN", "Skoda / VW"),
    (r"\bMG\b|MG MOTOR", "MG"), (r"RENAULT", "Renault"), (r"NISSAN", "Nissan"),
    (r"CITROEN|STELLANTIS|\bJEEP\b|FCA", "Citroen / Jeep"), (r"MERCEDES", "Mercedes-Benz"), (r"\bBMW\b", "BMW"),
    (r"AUDI", "Audi"), (r"JAGUAR|LAND ROVER", "JLR"), (r"VOLVO", "Volvo"), (r"\bBYD\b", "BYD"),
    (r"VINFAST", "VinFast"), (r"FORCE MOTORS", "Force"), (r"ISUZU", "Isuzu"), (r"LEXUS", "Lexus"),
    (r"TAFE|ESCORTS|SONALIKA|INTERNATIONAL TRACTORS|JOHN DEERE|NEW HOLLAND|SWARAJ|KUBOTA|CNH", "Tractor"),
]
NOT_A_CAR = re.compile(r"TRACTOR|BUS|AMBULANCE|HARVESTER|TRAILER|GOODS|TRUCK|LOADER", re.I)


def key(h):
    return re.sub(r"[^a-z]", "", str(h or "").lower())


def header_map(row):
    keys = [key(v) for v in row]
    cols = {}
    for name, aliases in COLUMNS.items():
        for a in aliases:
            if a in keys:
                cols[name] = keys.index(a)
                break
    return cols if all(k in cols for k in REQUIRED) else None


def text(v):
    if v is None:
        return ""
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return re.sub(r"\s+", " ", str(v)).strip()


def date(v):
    if isinstance(v, (dt.datetime, dt.date)):
        return v.strftime("%Y-%m-%d")
    s = text(v)
    for fmt in ("%d-%m-%Y", "%d/%m/%Y", "%Y-%m-%d", "%d-%b-%Y", "%d-%b-%y"):
        try:
            return dt.datetime.strptime(s[:11].strip(), fmt).strftime("%Y-%m-%d")
        except ValueError:
            pass
    return None


def number(v):
    s = re.sub(r"[^\d.]", "", text(v))
    try:
        n = float(s)
    except ValueError:
        return None
    return n if n > 0 else None


def mobile(v):
    d = re.sub(r"\D", "", text(v))
    if len(d) > 10 and (d.startswith("91") or d.startswith("0")):
        d = d[-10:]
    return d if re.fullmatch(r"[6-9]\d{9}", d) else None


def brand_of(maker):
    m = maker.upper()
    for rx, b in BRANDS:
        if re.search(rx, m):
            return b
    return maker or "Unknown"


def rows_of(path):
    wb = load_workbook(path, read_only=True, data_only=True)
    for ws in wb.worksheets:
        cols = None
        for row in ws.iter_rows(values_only=True):
            if not row or all(v is None or v == "" for v in row):
                continue
            h = header_map(row)
            if h:
                cols = h
                continue
            if not cols:
                continue
            at = lambda k: row[cols[k]] if k in cols and cols[k] < len(row) else None
            maker = text(at("maker"))
            brand = brand_of(maker)
            vclass = text(at("vehicle_class"))
            seats = number(at("seats"))
            yield {
                "office": text(at("office")), "reg_no": text(at("reg_no")).upper().replace(" ", ""),
                "reg_date": date(at("reg_date")), "vehicle_class": vclass, "owner": text(at("owner")),
                "father_name": text(at("father_name")) or None, "mobile": mobile(at("mobile")),
                "address": text(at("address")), "permanent_address": text(at("permanent_address")) or None,
                "financer": text(at("financer")), "maker": maker, "brand": brand, "model": text(at("model")),
                "purchase_date": date(at("purchase_date")), "amount": number(at("amount")), "dealer": text(at("dealer")),
                "chassis_no": text(at("chassis_no")) or None, "engine_no": text(at("engine_no")) or None,
                "cc": number(at("cc")), "seats": round(seats) if seats else None, "fuel": text(at("fuel")) or None,
                "colour": text(at("colour")) or None, "body_type": text(at("body_type")) or None,
                "owner_type": text(at("owner_type")) or None, "norms": text(at("norms")) or None,
                "is_car": brand != "Tractor" and not NOT_A_CAR.search(vclass) and not re.search("TRACTOR", maker, re.I),
                "is_toyota": brand in ("Toyota", "Lexus"),
            }


def sql(ref, query):
    req = urllib.request.Request(
        f"https://api.supabase.com/v1/projects/{ref}/database/query",
        data=json.dumps({"query": query}).encode(),
        headers={"Content-Type": "application/json",
                 "Authorization": "Bearer " + os.environ.get("SUPABASE_ACCESS_TOKEN", "proxy")},
        method="POST")
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=300) as r:
                return json.loads(r.read())
        except Exception as e:  # noqa: BLE001
            body = e.read().decode() if hasattr(e, "read") else str(e)
            if attempt == 4:
                raise RuntimeError(body)
            time.sleep(2 ** attempt)


def lit(s):
    return "'" + s.replace("'", "''") + "'"


INSERT = """
insert into all_rto_data (file_id, office, reg_no, reg_date, vehicle_class, owner, father_name, mobile, address,
  permanent_address, financer, maker, brand, model, purchase_date, amount, dealer, chassis_no, engine_no, cc, seats,
  fuel, colour, body_type, owner_type, norms, is_car, is_toyota)
select {fid}, r.office, coalesce(r.reg_no, ''), r.reg_date, r.vehicle_class, r.owner, r.father_name, r.mobile, r.address,
  r.permanent_address, r.financer, r.maker, r.brand, r.model, r.purchase_date, r.amount, r.dealer, r.chassis_no,
  r.engine_no, r.cc, r.seats, r.fuel, r.colour, r.body_type, r.owner_type, r.norms, true, r.is_toyota
from jsonb_to_recordset({rows}::jsonb) as r(office text, reg_no text, reg_date date, vehicle_class text, owner text,
  father_name text, mobile text, address text, permanent_address text, financer text, maker text, brand text,
  model text, purchase_date date, amount numeric, dealer text, chassis_no text, engine_no text, cc numeric,
  seats integer, fuel text, colour text, body_type text, owner_type text, norms text, is_car boolean, is_toyota boolean)
where rto_is_car(r.vehicle_class, {fname}, r.is_car)
on conflict (reg_no) where reg_no <> '' do nothing
returning 1
"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("ref")
    ap.add_argument("file")
    ap.add_argument("--name", help="file name to record (default: the file's own name)")
    ap.add_argument("--batch", type=int, default=2500)
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    name = a.name or os.path.basename(a.file)

    if a.dry_run:
        from collections import Counter
        c, months, n = Counter(), Counter(), 0
        for r in rows_of(a.file):
            n += 1
            c[r["vehicle_class"] or "(blank)"] += 1
            months[(r["reg_date"] or "")[:7]] += 1
        print(n, "rows"); print(c.most_common(20)); print(sorted(months.items()))
        return

    # Reuse the file's row in lost_sales_files (a re-run adds only what is missing).
    fid = sql(a.ref, f"""
      with ins as (
        insert into lost_sales_files (kind, file_name) values ('rto', {lit(name)})
        on conflict (kind, file_name) do nothing returning id)
      select id from ins union all select id from lost_sales_files where kind = 'rto' and file_name = {lit(name)}
    """)[0]["id"]
    added = read = 0
    batch = []

    def flush():
        nonlocal added, batch
        if batch:
            res = sql(a.ref, INSERT.format(fid=lit(fid) + "::uuid", rows=lit(json.dumps(batch)), fname=lit(name)))
            added += len(res)
            batch = []

    for r in rows_of(a.file):
        read += 1
        batch.append(r)
        if len(batch) >= a.batch:
            flush()
            print(f"{read:,} read, {added:,} added", file=sys.stderr, flush=True)
    flush()
    sql(a.ref, f"update lost_sales_files set row_count = (select count(*) from all_rto_data where file_id = {lit(fid)}::uuid) where id = {lit(fid)}::uuid")
    print(f"{name}: {read:,} rows read, {added:,} new cars added")


if __name__ == "__main__":
    main()
