import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import inventory  # noqa: E402


class Inventory(unittest.TestCase):
    def setUp(self):
        self.inv = inventory.load()

    def test_records_are_valid(self):
        self.assertEqual(inventory.problems(self.inv), [])

    def test_seed_is_all_draft_unless_activated(self):
        self.assertEqual({i["status"] for i in inventory.seed(self.inv)}, {"draft"})

    def test_only_complete_priced_cards_can_be_activated(self):
        ok = "jsn-2023-mosaic-331-green-swirl-auto-12-15"
        items = {i["id"]: i for i in inventory.seed(self.inv, [ok])}
        self.assertEqual(items[ok]["status"], "active")
        self.assertEqual(items[ok]["price"], 18900)
        for one_side in ("romagnoli-2017-18-select-220-25", "suarez-2025-prizm-cwc-global-graphs"):
            with self.assertRaises(SystemExit):
                inventory.seed(self.inv, [one_side])
        with self.assertRaises(SystemExit):
            inventory.seed(self.inv, ["not-a-card"])

    def test_ebay_csv_skips_unpriced_cards_and_validates_only(self):
        rows = inventory.ebay_rows(self.inv).splitlines()
        self.assertEqual(len(rows), 1 + sum(1 for c in self.inv["cards"] if c.get("price")))
        self.assertTrue(all(r.startswith("VerifyAdd,") for r in rows[1:]))

    def test_titles_fit_ebay(self):
        for c in self.inv["cards"]:
            self.assertLessEqual(len(c["ebay"]["title"]), 80, c["id"])


if __name__ == "__main__":
    unittest.main()
