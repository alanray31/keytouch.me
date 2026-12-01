import json
import re
import unittest
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent / "site"
PRODUCTION = "https://x95spjuk36.execute-api.us-east-1.amazonaws.com"


class Site(unittest.TestCase):
    def test_home_page_loads_settings_before_the_app(self):
        scripts = re.findall(r'<script src="([^"?]+)', (SITE / "index.html").read_text())
        self.assertEqual(scripts, ["/config.js", "/app.js"])

    def test_every_page_uses_the_production_api(self):
        for name in ("config.js", "cards/config.js"):
            self.assertIn(PRODUCTION, (SITE / name).read_text(), name)

    def test_only_active_cards_show_a_price_or_can_be_bought(self):
        app = (SITE / "app.js").read_text()
        self.assertIn("c.status==='active'?`$${(c.price/100).toFixed(2)}`:'Price coming soon'", app)
        self.assertIn("b.disabled=c.status!=='active'", app)

    def test_preview_cards_are_drafts(self):
        # Before turning on sales, add real prices and matching cards in the production table.
        cards = json.loads((SITE / "catalog.json").read_text())
        self.assertEqual({c["status"] for c in cards}, {"draft"})


if __name__ == "__main__":
    unittest.main()
