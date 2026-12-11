"""Source-evidenced, read-only global IMED matching with OR-Tools CP-SAT.

Run only on explicit snapshots, never from a public Worker request.
All quantities are indivisible sale-line quantities (integer units).
No automatic IMED registration or inventory update is performed.
"""
from __future__ import annotations

from collections import defaultdict
import json
from pathlib import Path

SEVEN_CHECKS = (
    "stock_positive",
    "within_remaining",
    "invoice_number_date",
    "receiver_code_valid",
    "receiver_in_supplier_list",
    "product_in_supply_list",
    "patient_supply_authorized",
)
EVIDENCE_LINKS = ("stock_imed", "imed_receipt", "receipt_sale")


def _quantity(value: object, label: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
        raise ValueError(f"{label} must be a positive integer")
    return value


def _unique_index(rows: list[dict], name: str) -> dict[str, dict]:
    result: dict[str, dict] = {}
    for row in rows:
        key = str(row.get("id", "")).strip()
        if not key or key in result:
            raise ValueError(f"{name}: missing/duplicate source identifier {key!r}")
        result[key] = row
    return result




# Exact Jalali day differences for the inventory's 1390–1413 operating range.
# Unknown/unparseable dates stay pending rather than silently passing.
def jalali_day_number(value: object) -> int | None:
    import re
    if value is None:
        return None
    digits = str(value).translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩",
                                             "01234567890123456789"))
    m = re.fullmatch(r"(\d{4})[/-](\d{1,2})[/-](\d{1,2})", digits)
    if m is None:
        return None
    y, mon, day = (int(x) for x in m.groups())
    if not 1390 <= y <= 1413 or not 1 <= mon <= 12:
        return None
    is_leap = lambda year: year % 33 in (1, 5, 9, 13, 17, 22, 26, 30)
    last = 31 if mon <= 6 else 30 if mon <= 11 else 30 if is_leap(y) else 29
    if not 1 <= day <= last:
        return None
    previous = sum(366 if is_leap(year) else 365 for year in range(1390, y))
    offset = (mon - 1) * 31 if mon <= 6 else 186 + (mon - 7) * 30
    return previous + offset + day - 1


def sale_distribution_lag(sale_date: object, distribution_date: object) -> int | None:
    sale = jalali_day_number(sale_date)
    distribution = jalali_day_number(distribution_date)
    return None if sale is None or distribution is None else sale - distribution


def sale_date_preference(lag: int | None) -> int:
    """Priority 0: same/up to 2 after, 1: 1–2 before, 2: 3–7 after."""
    if lag is None:
        return 4
    if 0 <= lag <= 2:
        return 0
    if -2 <= lag < 0:
        return 1
    if 3 <= lag <= 7:
        return 2
    return 3

def _check_value(value: object) -> str:
    if value is True or value == "pass":
        return "pass"
    if value is False or value == "fail":
        return "fail"
    return "unknown"


def prepare(snapshot: dict, strict_seven: bool = False) -> tuple[dict, list[dict]]:
    """Only source-proven candidate paths are eligible for optimization."""
    tables = {
        "stock": _unique_index(snapshot.get("stock", []), "stock"),
        "imed": _unique_index(snapshot.get("imed", []), "imed"),
        "receipt": _unique_index(snapshot.get("receipt", []), "receipt"),
        "sale": _unique_index(snapshot.get("sale", []), "sale"),
    }
    for name, rows in tables.items():
        field = {"stock": "remaining", "imed": "qty", "receipt": "original_qty", "sale": "qty"}[name]
        for key, row in rows.items():
            _quantity(row.get(field), f"{name}:{key}.{field}")
    candidates: dict[tuple[str, str, str, str], dict] = {}
    for raw in snapshot.get("candidates", []):
        keys = tuple(str(raw.get(field, "")).strip() for field in
                     ("stock_id", "imed_id", "receipt_id", "sale_id"))
        if any(not k or k not in tables[name] for k, name in zip(
                keys, ("stock", "imed", "receipt", "sale"))):
            continue
        s, d, r, a = keys
        evidence = raw.get("evidence") or {}
        if any(evidence.get(link) is not True for link in EVIDENCE_LINKS):
            continue
        if tables["imed"][d].get("approved") is not True:
            continue
        if tables["receipt"][r].get("source") != "STORE":
            continue
        sale = tables["sale"][a]
        qty = sale["qty"]
        if qty > min(tables["stock"][s]["remaining"],
                     tables["imed"][d]["qty"], tables["receipt"][r]["original_qty"]):
            continue
        distribution_date = (tables["imed"][d].get("distribution_date")
                             or tables["imed"][d].get("issue_date"))
        lag = sale_distribution_lag(sale.get("invoice_date"), distribution_date)
        # Hard rule: sales more than TWO days before IMED distribution
        # cannot be selected, even if the quantities are all identical.
        if lag is not None and lag < -2:
            continue
        checks = {name: _check_value((raw.get("checks") or {}).get(name))
                  for name in SEVEN_CHECKS}
        pending_date = [] if lag is not None else ["sale_distribution_date_unverified"]
        # Unknown dates may be displayed in a tentative preview, never in
        # strict-seven XML-ready output.
        if "fail" in checks.values() or (strict_seven and
           ("unknown" in checks.values() or pending_date)):
            continue
        entry = {
            "stock_id": s, "imed_id": d, "receipt_id": r, "sale_id": a,
            "qty": qty, "score": int(max(-1000, min(1000, raw.get("score", 0)))) +
                    (30 if sale_date_preference(lag) == 0 else
                     20 if sale_date_preference(lag) == 1 else
                     10 if sale_date_preference(lag) == 2 else 0),
            "date_lag_days": lag,
            "checks": checks, "pending_checks": [k for k, v in checks.items()
                                                   if v != "pass"] + pending_date,
        }
        prior = candidates.get(keys)
        if prior is None or (len(entry["pending_checks"]), -entry["score"]) < (
                len(prior["pending_checks"]), -prior["score"]):
            candidates[keys] = entry
    return tables, sorted(candidates.values(), key=lambda p: (
        p["stock_id"], p["imed_id"], p["receipt_id"], p["sale_id"]))


def optimize(snapshot: dict, strict_seven: bool = False,
             time_limit_seconds: float = 60) -> dict:
    """Lexicographic: most four-way-exact stocks, most reduction, most balanced
    stocks, best evidence, then fewest source documents/receipts/sale lines.

    FEASIBLE is never falsely reported as a proved optimum.
    """
    try:
        from ortools.sat.python import cp_model
    except ImportError as exc:
        raise RuntimeError("OR-Tools CP-SAT is required: pip install -r requirements-optimizer.txt") from exc

    tables, paths = prepare(snapshot, strict_seven)
    model = cp_model.CpModel()
    pick = [model.new_bool_var(f"path_{i}") for i in range(len(paths))]
    groups: dict[str, dict[str, list[int]]] = {
        name: defaultdict(list) for name in tables
    }
    for i, item in enumerate(paths):
        for name, col in (("stock", "stock_id"), ("imed", "imed_id"),
                          ("receipt", "receipt_id"), ("sale", "sale_id")):
            groups[name][item[col]].append(i)

    def used_source(name: str, key: str):
        return sum(paths[i]["qty"] * pick[i] for i in groups[name][key])

    for name, field in (("stock", "remaining"), ("imed", "qty"),
                        ("receipt", "original_qty")):
        for key, row in tables[name].items():
            model.add(used_source(name, key) <= row[field])
    for key in tables["sale"]:
        model.add(sum(pick[i] for i in groups["sale"][key]) <= 1)

    # One presence variable per distinct stock/source combination, regardless
    # of how many invoices use the same document or receipt.
    doc_used: dict[tuple[str, str], object] = {}
    receipt_used: dict[tuple[str, str], object] = {}
    for kind, lookup in (("imed", doc_used), ("receipt", receipt_used)):
        combinations = sorted({(p["stock_id"], p[f"{kind}_id"]) for p in paths})
        for stock_id, item_id in combinations:
            indices = [i for i, p in enumerate(paths)
                       if p["stock_id"] == stock_id and p[f"{kind}_id"] == item_id]
            var = model.new_bool_var(f"use_{kind}_{stock_id}_{item_id}")
            model.add(sum(pick[i] for i in indices) >= var)
            for i in indices:
                model.add(pick[i] <= var)
            lookup[stock_id, item_id] = var

    exact, balanced, covered, reachable = {}, {}, {}, {}
    for sid, stock in tables["stock"].items():
        count = used_source("stock", sid)
        covered[sid] = count
        # Enforce an outcome for each inventory: maximize how many have at
        # least one REAL eligible sale before spending the same quantity in
        # only a few inventories. This boolean cannot be set optimistically.
        reached = model.new_bool_var(f"covered_by_sales_{sid}")
        model.add(count >= 1).only_enforce_if(reached)
        model.add(count == 0).only_enforce_if(reached.Not())
        reachable[sid] = reached
        doc_total = sum(tables["imed"][d]["qty"] * v for (s, d), v in doc_used.items()
                        if s == sid)
        receipt_total = sum(tables["receipt"][r]["original_qty"] * v
                            for (s, r), v in receipt_used.items() if s == sid)
        full = model.new_bool_var(f"exact_four_{sid}")
        model.add(count == stock["remaining"]).only_enforce_if(full)
        model.add(doc_total == stock["remaining"]).only_enforce_if(full)
        model.add(receipt_total == stock["remaining"]).only_enforce_if(full)
        exact[sid] = full
        equal = model.new_bool_var(f"balanced_{sid}")
        model.add(count >= 1).only_enforce_if(equal)
        model.add(doc_total == count).only_enforce_if(equal)
        model.add(receipt_total == count).only_enforce_if(equal)
        balanced[sid] = equal
        model.add(equal >= full)

    objectives = [
        ("full_four_level", sum(exact.values())),
        ("inventories_with_real_sales", sum(reachable.values())),
        ("valid_reduction", sum(covered.values())),
        ("balanced_paths", sum(balanced.values())),
        # Once coverage is equal, a single complete source route is preferable
        # to several weaker branches. Evidence score breaks complexity ties.
        ("simple_sources", -(sum(doc_used.values()) +
                              sum(receipt_used.values()) + sum(pick))),
        ("evidence", sum(p["score"] * pick[i] for i, p in enumerate(paths))),
    ]
    solver = None
    phases = []
    certified = True
    for name, expr in objectives:
        model.maximize(expr)
        solver = cp_model.CpSolver()
        solver.parameters.max_time_in_seconds = float(time_limit_seconds)
        solver.parameters.num_search_workers = 1
        solver.parameters.random_seed = 0
        status = solver.solve(model)
        status_name = solver.status_name(status)
        if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            return {"snapshot_id": snapshot.get("snapshot_id"),
                    "status": status_name, "selected": [], "nodes": {},
                    "phases": phases, "optimality_certified": False}
        value = int(solver.value(expr))
        phases.append({"objective": name, "value": value, "status": status_name})
        if status != cp_model.OPTIMAL:
            certified = False
            break
        model.add(expr == value)

    chosen = [path for i, path in enumerate(paths) if solver.value(pick[i])]
    consumed = {kind: {key: sum(p["qty"] for p in chosen if p[f"{kind}_id"] == key)
                        for key in rows} for kind, rows in tables.items()}
    nodes = {}
    fields = {"stock": "remaining", "imed": "qty",
              "receipt": "original_qty", "sale": "qty"}
    for kind, data in tables.items():
        for key, row in data.items():
            cap = row[fields[kind]]
            qty = consumed[kind][key]
            nodes[f"{kind}:{key}"] = {
                "kind": kind, "source_id": key, "original_qty": cap,
                "consumed_qty": qty, "residual_qty": cap - qty,
            }
    stocks = []
    for key, stock in tables["stock"].items():
        stock_paths = [p for p in chosen if p["stock_id"] == key]
        doc_ids = {p["imed_id"] for p in stock_paths}
        receipt_ids = {p["receipt_id"] for p in stock_paths}
        assigned = consumed["stock"][key]
        doc_total = sum(tables["imed"][d]["qty"] for d in doc_ids)
        receipt_total = sum(tables["receipt"][r]["original_qty"] for r in receipt_ids)
        all_equal = assigned == stock["remaining"] == doc_total == receipt_total and assigned > 0
        is_balanced = assigned > 0 and assigned == doc_total == receipt_total
        pending = sorted({k for p in stock_paths for k in p["pending_checks"]})
        stocks.append({"id": key, "inventory_code": stock.get("inventory_code"),
                       "original_remaining": stock["remaining"], "proposed_reduction": assigned,
                       "residual": stock["remaining"] - assigned,
                       "imed_source_total": doc_total, "receipt_original_total": receipt_total,
                       "sale_total": assigned, "exact_four": all_equal,
                       "balanced_below_remaining": is_balanced and not all_equal,
                       "pending_checks": pending,
                       "seven_checks_confirmed": bool(stock_paths) and not pending,
                       "status": ("perfect" if all_equal else
                                  "best" if is_balanced else
                                  "provisional" if stock_paths else "unmatched"),
                       "outcome": ("matched" if stock_paths else "needs-review"),
                       "outcome_reason": (None if stock_paths else
                           "No eligible source-backed sale path for this inventory; "
                           "check documents, receiver, dates and TypeID manually"),
                       "candidate_path_count": sum(1 for p in paths if p["stock_id"] == key)})
    return {
        "snapshot_id": snapshot.get("snapshot_id"),
        "status": "OPTIMAL" if certified else "FEASIBLE",
        "optimality_certified": certified, "phases": phases,
        "summary": {"stock_count": len(tables["stock"]),
                    "exact_four": sum(s["exact_four"] for s in stocks),
                    "stock_with_sale": sum(bool(s["proposed_reduction"]) for s in stocks),
                    "stock_needs_review": sum(not s["proposed_reduction"] for s in stocks),
                    "outcome_count": len(stocks),
                    "proposed_reduction": sum(s["proposed_reduction"] for s in stocks),
                    "pending_live_checks": sum(bool(s["pending_checks"]) for s in stocks),
                    "operational_xml_ready": bool(chosen) and
                        all(not p["pending_checks"] for p in chosen)},
        "selected": chosen, "stocks": stocks, "nodes": nodes,
        "disclaimer": "Preview only; IMED seven live validations and approval are separate.",
    }


def main() -> None:
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input_json", type=Path, help="Explicit, source-evidenced snapshot")
    parser.add_argument("output_json", type=Path)
    parser.add_argument("--strict-seven", action="store_true",
                        help="Select only paths with all seven checks confirmed")
    parser.add_argument("--time-limit", type=float, default=60)
    args = parser.parse_args()
    snapshot = json.loads(args.input_json.read_text(encoding="utf-8"))
    output = optimize(snapshot, args.strict_seven, args.time_limit)
    args.output_json.write_text(json.dumps(output, ensure_ascii=False, indent=2),
                                encoding="utf-8")
    print(json.dumps({k: output.get(k) for k in
                      ("status", "optimality_certified", "summary")},
                     ensure_ascii=False))


if __name__ == "__main__":
    main()
