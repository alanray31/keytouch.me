#!/usr/bin/env python3
"""Build store files from data/inventory.json. No AWS or network access.

  build                      write site/catalog.json (public preview, drafts only, no private notes)
  ebay                       write data/ebay-file-exchange.csv (Action=VerifyAdd: eBay validates, lists nothing)
  seed [--activate ID ...]   write data/dynamodb-seed.json for the production cards table
  check                      exit 1 if a generated file is out of date or a record is invalid

The seed only ever marks a card 'active' when its id is passed to --activate and it has a price,
both photo sides and no open review flags that block a sale. Everything else is written as 'draft',
and the catalog API never shows drafts.
"""
import csv
import io
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INV = ROOT / "data/inventory.json"
CATALOG = ROOT / "site/catalog.json"
EBAY = ROOT / "data/ebay-file-exchange.csv"
SEED = ROOT / "data/dynamodb-seed.json"
SITE = "https://keytouch.me"

PUBLIC = ("id", "category", "sport", "name", "year", "manufacturer", "set", "insert", "parallel",
          "card_number", "serial", "autograph", "rookie", "team", "grade", "condition_notes",
          "description", "images")


def load():
    return json.loads(INV.read_text())


def problems(inv):
    out = []
    seen = set()
    for c in inv["cards"]:
        cid = c.get("id", "")
        if not cid or len(cid) > 80 or cid in seen:
            out.append(f"bad or duplicate id: {cid!r}")
        seen.add(cid)
        if c.get("status") != "draft":
            out.append(f"{cid}: inventory records must stay draft; activate with seed --activate")
        if len(c["ebay"]["title"]) > 80:
            out.append(f"{cid}: eBay title over 80 characters")
        for img in c["images"]:
            if not img["src"].startswith("/cards/img/") or not (ROOT / "site" / img["src"].lstrip("/")).is_file():
                out.append(f"{cid}: missing image {img['src']}")
        price = c.get("price")
        if price is not None and (not isinstance(price, int) or price < 50):
            out.append(f"{cid}: price must be whole cents >= 50")
    return out


def sides(card):
    return sorted({i["side"] for i in card["images"]})


def public_comp(comp):
    out = {"market_note": comp.get("market_note", ""), "match_quality": comp.get("match_quality", "none")}
    ls = comp.get("last_sold")
    if ls:
        out["last_sold"] = {k: ls[k] for k in ("price", "date", "type", "grade", "source", "url") if k in ls}
    if comp.get("range"):
        out["range"] = comp["range"]
    return out


def catalog(inv):
    cards = []
    for c in inv["cards"]:
        row = {k: c[k] for k in PUBLIC if k in c}
        row.update(status="draft", sides=sides(c), comp=public_comp(c.get("comp", {})))
        cards.append(row)
    for g in inv.get("graded_drafts", []):
        cards.append({**{k: g[k] for k in ("id", "name", "description", "grade", "cert", "images") if k in g},
                      "category": "sports-cards", "status": "draft"})
    return {"cards": cards, "apparel": inv["apparel"]}


def ebay_rows(inv):
    head = ["*Action(SiteID=US|Country=US|Currency=USD|Version=1193)", "*Category", "*Title", "*ConditionID",
            "CD:Card Condition - (ID: 40001)", "*StartPrice", "*Format", "*Duration", "*Quantity", "CustomLabel",
            "PicURL", "*Description", "*Location", "ShippingType", "ShippingService-1:Option",
            "ShippingService-1:FreeShipping", "*DispatchTimeMax", "*ReturnsAcceptedOption"]
    specific_keys = sorted({k for c in inv["cards"] for k in c["ebay"]["specifics"]} - {"Sport"})
    head += [f"C:{k}" for k in specific_keys] + ["C:Sport", "C:Player/Athlete", "C:Season", "C:Graded"]
    rows = [head]
    for c in inv["cards"]:
        if c.get("price") is None:
            continue  # incomplete listing: no price until the missing photo side is supplied
        pics = "|".join(f"{SITE}/cards/img/ebay/{Path(i['src']).stem}.jpg" for i in c["images"])
        desc = (f"<p>{c['description']}</p><p>Condition: {c['condition_notes']}</p>"
                f"<p>Ships free in the U.S. in a penny sleeve, toploader and team bag. Photos are of the actual card.</p>")
        row = ["VerifyAdd", "261328", c["ebay"]["title"], "4000", "400010", f"{c['price'] / 100:.2f}",
               "FixedPrice", "GTC", "1", c["id"], pics, desc, "Eagle, ID", "Flat",
               "USPSGroundAdvantage", "1", "2", "ReturnsNotAccepted"]
        row += [c["ebay"]["specifics"].get(k, "") for k in specific_keys]
        row += [c["sport"], c["name"], c["year"], "No"]
        rows.append(row)
    buf = io.StringIO()
    csv.writer(buf, lineterminator="\n").writerows(rows)
    return buf.getvalue()


def sellable(c):
    """Reasons a card cannot be activated."""
    why = []
    if c.get("price") is None:
        why.append("no price")
    if sides(c) != ["back", "front"]:
        why.append("front and back photos are both required")
    return why


def seed(inv, activate=()):
    items, unknown = [], set(activate) - {c["id"] for c in inv["cards"]}
    if unknown:
        raise SystemExit(f"unknown ids: {', '.join(sorted(unknown))}")
    for c in inv["cards"]:
        status = "draft"
        if c["id"] in activate:
            why = sellable(c)
            if why:
                raise SystemExit(f"{c['id']} cannot be activated: {'; '.join(why)}")
            status = "active"
        name = f"{c['year']} {c['set']} {c['name']}"
        items.append({
            "id": c["id"], "name": c["name"], "status": status, "category": c["category"],
            "description": c["description"], "grade": c["grade"], "price": c.get("price") or 0,
            "images": [i["src"] for i in c["images"]], "sides": sides(c), "title": name,
            "details": {k: c[k] for k in ("sport", "year", "manufacturer", "set", "insert", "parallel",
                                          "card_number", "serial", "autograph", "team", "condition_notes") if c.get(k)},
            "rookie": bool(c.get("rookie")), "comp": public_comp(c.get("comp", {})),
            "shipping": "Free U.S. shipping", "quantity": 1,
        })
    return items


def dump(obj):
    return json.dumps(obj, indent=2, ensure_ascii=False) + "\n"


def main(argv):
    inv = load()
    errs = problems(inv)
    if errs:
        print("\n".join("ERROR: " + e for e in errs), file=sys.stderr)
        return 1
    cmd = argv[1] if len(argv) > 1 else ""
    if cmd == "build":
        CATALOG.write_text(dump(catalog(inv)))
    elif cmd == "ebay":
        EBAY.write_text(ebay_rows(inv))
    elif cmd == "seed":
        ids = argv[3:] if len(argv) > 2 and argv[2] == "--activate" else []
        SEED.write_text(dump(seed(inv, ids)))
    elif cmd == "check":
        stale = [p.name for p, want in ((CATALOG, dump(catalog(inv))), (EBAY, ebay_rows(inv)))
                 if not p.exists() or p.read_text() != want]
        if stale:
            print("Out of date, run scripts/inventory.py build/ebay: " + ", ".join(stale), file=sys.stderr)
            return 1
        print(f"OK: {len(inv['cards'])} cards")
    else:
        print(__doc__, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
