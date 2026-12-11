"""Regression tests for global residual-capacity CP-SAT model.

OR-Tools is mandatory in CI. These tests never connect to IMED/Cloudflare.
"""
from __future__ import annotations
import unittest

from tools.mihan_cpsat_optimizer import prepare, optimize, SEVEN_CHECKS


def clean_checks():
    return {k: "pass" for k in SEVEN_CHECKS}


def fixture(stock=100, docs=(100,), receipts=(100,), sales=(100,)):
    st = [{"id": "s", "inventory_code": "1407439", "remaining": stock}]
    ds = [{"id": f"d{i}", "qty": q, "approved": True,
           "distribution_date": "1403/09/20"} for i, q in enumerate(docs)]
    rs = [{"id": f"r{i}", "original_qty": q, "source": "STORE"} for i, q in enumerate(receipts)]
    ss = [{"id": f"a{i}", "qty": q, "invoice_no": f"1405_{i}",
           "invoice_date": "1403/09/20"} for i, q in enumerate(sales)]
    return {"snapshot_id": "unit", "stock": st, "imed": ds,
            "receipt": rs, "sale": ss, "candidates": []}


def link(snapshot, d, r, a, s="s", checks=None, score=100):
    snapshot["candidates"].append({
        "stock_id": s, "imed_id": d, "receipt_id": r, "sale_id": a,
        "evidence": {"stock_imed": True, "imed_receipt": True, "receipt_sale": True},
        "checks": clean_checks() if checks is None else checks,
        "score": score,
    })


class SourceAndCapacityTests(unittest.TestCase):
    def test_equal_four_with_one_sale_gets_perfect(self):
        data = fixture()
        link(data, "d0", "r0", "a0")
        result = optimize(data)
        self.assertTrue(result["optimality_certified"])
        self.assertEqual(result["summary"]["exact_four"], 1)
        self.assertEqual(result["summary"]["proposed_reduction"], 100)
        self.assertEqual(result["stocks"][0]["status"], "perfect")
        self.assertEqual(result["nodes"]["imed:d0"]["residual_qty"], 0)
        self.assertEqual(result["nodes"]["receipt:r0"]["residual_qty"], 0)
        self.assertTrue(result["summary"]["operational_xml_ready"])

    def test_multiple_sales_same_receipt_20_30_50(self):
        data = fixture(sales=(20, 30, 50))
        for i in range(3):
            link(data, "d0", "r0", f"a{i}")
        result = optimize(data)
        self.assertEqual(result["summary"]["exact_four"], 1)
        self.assertEqual(len(result["selected"]), 3)
        self.assertEqual(result["stocks"][0]["residual"], 0)

    def test_two_receipts_four_sales_one_doc(self):
        data = fixture(receipts=(60, 40), sales=(20, 40, 15, 25))
        for a in range(2):
            link(data, "d0", "r0", f"a{a}")
        for a in range(2, 4):
            link(data, "d0", "r1", f"a{a}")
        result = optimize(data)
        self.assertEqual(result["summary"]["exact_four"], 1)
        self.assertEqual(len(result["selected"]), 4)
        self.assertEqual(result["stocks"][0]["receipt_original_total"], 100)

    def test_two_docs_and_two_receipts_sum_to_stock(self):
        data = fixture(docs=(60, 40), receipts=(60, 40), sales=(20, 40, 15, 25))
        for a in range(2):
            link(data, "d0", "r0", f"a{a}")
        for a in range(2, 4):
            link(data, "d1", "r1", f"a{a}")
        result = optimize(data)
        self.assertEqual(result["summary"]["exact_four"], 1)
        self.assertEqual(len(result["selected"]), 4)
        self.assertEqual(result["stocks"][0]["imed_source_total"], 100)

    def test_smaller_but_balanced_is_not_perfect(self):
        data = fixture(stock=100, docs=(60,), receipts=(60,), sales=(20, 40))
        for i in range(2):
            link(data, "d0", "r0", f"a{i}")
        result = optimize(data)
        self.assertEqual(result["summary"]["exact_four"], 0)
        self.assertEqual(result["stocks"][0]["status"], "best")
        self.assertEqual(result["stocks"][0]["proposed_reduction"], 60)
        self.assertEqual(result["stocks"][0]["residual"], 40)

    def test_same_source_sale_cannot_be_used_twice(self):
        data = fixture(stock=100, docs=(100, 100), receipts=(100, 100), sales=(100,))
        link(data, "d0", "r0", "a0")
        link(data, "d1", "r1", "a0")
        result = optimize(data)
        self.assertEqual(result["summary"]["proposed_reduction"], 100)
        self.assertEqual(len(result["selected"]), 1)
        self.assertEqual(result["nodes"]["sale:a0"]["residual_qty"], 0)

    def test_shared_doc_capacity_can_be_partially_consumed_across_stocks(self):
        data = fixture(stock=100, docs=(180,), receipts=(100, 80), sales=(100, 80))
        data["stock"].append({"id": "s2", "inventory_code": "1400002", "remaining": 80})
        link(data, "d0", "r0", "a0", s="s")
        link(data, "d0", "r1", "a1", s="s2")
        result = optimize(data)
        self.assertEqual(result["summary"]["proposed_reduction"], 180)
        self.assertEqual(result["nodes"]["imed:d0"]["residual_qty"], 0)
        self.assertEqual(result["summary"]["exact_four"], 0)

    def test_shared_receipt_capacity_cannot_be_exceeded(self):
        data = fixture(stock=100, docs=(100, 100), receipts=(100,), sales=(60, 60))
        data["stock"].append({"id": "s2", "remaining": 100})
        link(data, "d0", "r0", "a0", s="s")
        link(data, "d1", "r0", "a1", s="s2")
        result = optimize(data)
        self.assertEqual(result["summary"]["proposed_reduction"], 60)
        self.assertGreaterEqual(result["nodes"]["receipt:r0"]["residual_qty"], 0)

    def test_full_equality_outweighs_more_covered_units(self):
        data = fixture(stock=60, docs=(60, 80), receipts=(60, 80), sales=(60, 20))
        data["stock"].append({"id": "s2", "remaining": 100})
        link(data, "d0", "r0", "a0", s="s")
        link(data, "d1", "r1", "a0", s="s2")
        link(data, "d1", "r1", "a1", s="s2")
        result = optimize(data)
        self.assertEqual(result["summary"]["exact_four"], 1)
        self.assertEqual(next(s for s in result["stocks"] if s["id"] == "s")["status"], "perfect")

    def test_minimize_complexity_after_same_coverage(self):
        data = fixture(docs=(100, 100), receipts=(100, 100), sales=(100, 20, 80))
        link(data, "d0", "r0", "a0")
        link(data, "d1", "r1", "a1")
        link(data, "d1", "r1", "a2")
        result = optimize(data)
        self.assertEqual(result["summary"]["exact_four"], 1)
        self.assertEqual([p["sale_id"] for p in result["selected"]], ["a0"])

    def test_known_legal_fail_is_excluded(self):
        data = fixture()
        checks = clean_checks()
        checks["receiver_code_valid"] = "fail"
        link(data, "d0", "r0", "a0", checks=checks)
        result = optimize(data)
        self.assertEqual(result["summary"]["proposed_reduction"], 0)
        self.assertEqual(result["selected"], [])

    def test_unknown_live_checks_never_count_as_operational_approval(self):
        data = fixture()
        link(data, "d0", "r0", "a0", checks={})
        preview = optimize(data)
        self.assertEqual(preview["summary"]["exact_four"], 1)
        self.assertFalse(preview["summary"]["operational_xml_ready"])
        self.assertTrue(preview["stocks"][0]["pending_checks"])
        strict = optimize(data, strict_seven=True)
        self.assertEqual(strict["summary"]["proposed_reduction"], 0)

    def test_missing_source_evidence_not_selected(self):
        data = fixture()
        link(data, "d0", "r0", "a0")
        data["candidates"][0]["evidence"]["imed_receipt"] = False
        self.assertEqual(optimize(data)["summary"]["proposed_reduction"], 0)

    def test_duplicate_receipt_or_stock_ids_rejected(self):
        data = fixture()
        data["receipt"].append(dict(data["receipt"][0]))
        with self.assertRaises(ValueError):
            prepare(data)

    def test_input_missing_original_receipt_quantity_rejected(self):
        data = fixture()
        data["receipt"][0].pop("original_qty")
        with self.assertRaises(ValueError):
            prepare(data)


    def test_sale_two_days_before_distribution_allowed(self):
        data = fixture()
        data["sale"][0]["invoice_date"] = "1403/09/18"
        link(data, "d0", "r0", "a0")
        result = optimize(data)
        self.assertEqual(result["summary"]["proposed_reduction"], 100)
        self.assertEqual(result["stocks"][0]["status"], "perfect")
        self.assertEqual(result["selected"][0]["date_lag_days"], -2)

    def test_sale_three_days_before_distribution_rejected(self):
        data = fixture()
        data["sale"][0]["invoice_date"] = "1403/09/17"
        link(data, "d0", "r0", "a0")
        self.assertEqual(optimize(data)["summary"]["proposed_reduction"], 0)

    def test_missing_sale_date_must_not_be_xml_ready(self):
        data = fixture()
        data["sale"][0].pop("invoice_date")
        link(data, "d0", "r0", "a0")
        result = optimize(data)
        self.assertEqual(result["summary"]["proposed_reduction"], 100)
        self.assertFalse(result["summary"]["operational_xml_ready"])
        self.assertIn("sale_distribution_date_unverified",
                      result["selected"][0]["pending_checks"])
        self.assertEqual(optimize(data, strict_seven=True)["summary"]["proposed_reduction"], 0)

    def test_cross_jalali_leap_day_and_persian_digits(self):
        from tools.mihan_cpsat_optimizer import sale_distribution_lag
        self.assertEqual(sale_distribution_lag("1404/01/01","1403/12/30"),1)
        self.assertEqual(sale_distribution_lag("۱۴۰۳/۱۲/۳۰","۱۴۰۴/۰۱/۰۱"),-1)
        self.assertEqual(sale_distribution_lag("1403/12/29","1404/01/01"),-2)



    def test_every_virtual_inventory_has_one_factual_outcome_even_without_sale(self):
        data = fixture()
        data["stock"] += [{"id": f"empty{i}", "inventory_code": f"IC{i}",
                           "remaining": 100} for i in range(296)]
        link(data, "d0", "r0", "a0")
        result = optimize(data)
        self.assertEqual(result["summary"]["stock_count"], 297)
        self.assertEqual(result["summary"]["outcome_count"], 297)
        self.assertEqual(result["summary"]["stock_with_sale"], 1)
        self.assertEqual(result["summary"]["stock_needs_review"], 296)
        self.assertEqual(len({x["id"] for x in result["stocks"]}), 297)
        for entry in result["stocks"][1:]:
            self.assertEqual(entry["outcome"], "needs-review")
            self.assertEqual(entry["proposed_reduction"], 0)
            self.assertTrue(entry["outcome_reason"])

    def test_cover_more_stocks_before_increasing_quantity_if_no_exact_four(self):
        # Exact four-way equality is impossible (source imed/receipt=150;
        # stock=100). A 60+40 split across TWO stocks must outrank allocating
        # 100 to one stock, even though both reduce the same total quantity.
        data = fixture(stock=100, docs=(150,), receipts=(150,), sales=(60, 40))
        data["stock"].append({"id": "second", "remaining": 100})
        for a in ("a0", "a1"):
            link(data, "d0", "r0", a, "s")
            link(data, "d0", "r0", a, "second")
        result = optimize(data)
        self.assertEqual(result["summary"]["exact_four"], 0)
        self.assertEqual(result["summary"]["stock_with_sale"], 2)
        self.assertEqual(result["summary"]["proposed_reduction"], 100)
        self.assertEqual(result["summary"]["outcome_count"], 2)
        self.assertEqual(result["nodes"]["sale:a0"]["residual_qty"], 0)
        self.assertEqual(result["nodes"]["sale:a1"]["residual_qty"], 0)
        self.assertEqual({x["objective"] for x in result["phases"]},
                         {"full_four_level", "inventories_with_real_sales",
                          "valid_reduction", "balanced_paths",
                          "simple_sources", "evidence"})



if __name__ == "__main__":
    unittest.main()
