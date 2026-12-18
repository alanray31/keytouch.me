import json
import re
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
PRODUCTION = "https://x95spjuk36.execute-api.us-east-1.amazonaws.com"
PAGES = ("index.html", "cards/index.html")


def text(name):
    return (SITE / name).read_text()


class Site(unittest.TestCase):
    def test_pages_load_settings_before_the_app(self):
        self.assertEqual(re.findall(r'<script src="([^"?]+)', text("index.html")), ["/config.js", "/app.js"])
        self.assertEqual(re.findall(r'<script src="([^"?]+)', text("cards/index.html")), ["/cards/config.js", "/cards/app.js"])

    def test_every_page_uses_the_production_api(self):
        for name in ("config.js", "cards/config.js"):
            self.assertIn(PRODUCTION, text(name), name)

    def test_shop_pages_share_one_script_and_stylesheet(self):
        objects = {o["key"]: o["file"] for o in json.loads((ROOT / "deploy.json").read_text())["objects"]}
        self.assertEqual(objects["cards/app.js"], "app.js")
        self.assertEqual(objects["cards/style.css"], "style.css")

    def test_only_active_cards_show_a_price_or_can_be_bought(self):
        app = text("app.js")
        self.assertIn("status: live ? c.status : 'preview', price: live ? Number(c.price) : null", app)
        self.assertEqual(app.count("if (c.status === 'active') {"), 2)  # grid card and detail view
        self.assertIn("cart = cart.filter(id => items.some(c => c.id === id && c.status === 'active'))", app)

    def test_checkout_sends_only_ids_and_trusts_only_stripe_urls(self):
        app = text("app.js")
        self.assertIn("JSON.stringify({ids: cart})", app)
        self.assertIn("/^https:\\/\\/checkout\\.stripe\\.com\\//.test(j.url)", app)
        self.assertNotIn("innerHTML", app)

    def test_preview_catalog_is_drafts_only(self):
        # Before selling, set real prices and seed the production table (scripts/inventory.py seed --activate).
        cat = json.loads(text("catalog.json"))
        self.assertEqual({c["status"] for c in cat["cards"]}, {"draft"})
        self.assertFalse(any("price" in c for c in cat["cards"]), "preview cards must not carry prices")
        self.assertFalse(any("review" in c or "ebay" in c for c in cat["cards"]), "private notes leaked")

    def test_apparel_is_coming_soon_only(self):
        cat = json.loads(text("catalog.json"))
        self.assertEqual(cat["apparel"]["label"], "Im A Daisy")
        self.assertEqual({c["status"] for c in cat["apparel"]["categories"]}, {"coming_soon"})
        for page in PAGES:
            self.assertNotRegex(text(page), r"Im A Daisy[^<]{0,80}\$\d", page)

    def test_contact_details_are_as_supplied(self):
        home = text("index.html")
        self.assertIn('href="tel:+17078182526">707-818-2526', home)
        self.assertIn("P.O. Box 51<br>Eagle, Idaho", home)
        self.assertNotRegex(home, r"Eagle, Idaho\s*\d{5}")

    def test_shipping_claims_are_us_only(self):
        for page in PAGES + ("app.js",):
            body = text(page)
            self.assertNotRegex(body, r"(?i)free (international|worldwide|express|expedited)", page)
            self.assertNotRegex(body, r"(?i)insured|insurance", page)

    def test_card_images_exist_for_every_catalog_entry(self):
        for c in json.loads(text("catalog.json"))["cards"]:
            for img in c["images"]:
                src = img["src"] if isinstance(img, dict) else img
                key = src.lstrip("/")
                objects = {o["key"]: o["file"] for o in json.loads((ROOT / "deploy.json").read_text())["objects"]}
                self.assertIn(key, objects, src)
                self.assertTrue((SITE / objects[key]).is_file(), src)

    def test_generated_files_are_current(self):
        result = subprocess.run([sys.executable, str(ROOT / "scripts/inventory.py"), "check"], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_polly_and_piper_game_is_built_and_linked(self):
        page = text("polly/index.html")
        self.assertIn("Polly &amp; Piper", page)
        self.assertNotIn("be-fierce.com", page)
        self.assertIn('data-btn="kick"', page)
        game = text("polly/assets/game.js")
        for needle in ("Snowy Slopes", "Piper", "KeyF"):
            self.assertIn(needle, game + text("polly/assets/polly.js"), needle)
        self.assertIn('href="/polly/"', text("index.html"))
        objects = {o["key"] for o in json.loads((ROOT / "deploy.json").read_text())["objects"]}
        for key in ("polly", "polly/", "polly/index.html", "polly/assets/game.js", "polly/assets/three.js", "polly/assets/polly.css"):
            self.assertIn(key, objects)

    def test_piper_sandwich_feature_card_links_to_the_storefront(self):
        page = text("index.html")
        self.assertIn('id="piper-sandwich"', page)
        self.assertIn('href="https://be-fierce.com/piper-sandwich/shop/"', page)
        self.assertIn('src="/img/piper-sandwich.svg"', page)
        self.assertTrue((SITE / "img/piper-sandwich.svg").is_file())
        objects = {o["key"] for o in json.loads((ROOT / "deploy.json").read_text())["objects"]}
        self.assertIn("img/piper-sandwich.svg", objects)

    def test_penny_and_pigpool_game_is_built_and_linked(self):
        page = text("penny/index.html")
        self.assertIn("Penny &amp; Pigpool", page)
        self.assertIn('data-btn="fire"', page)
        self.assertIn("local storage", page)
        game = text("penny/assets/game.js")
        for needle in ("Oinkbot", "Pigpool", "Six-Shot Popper", "AR-14 Rapid Popper", "Scope", "One-Shot"):
            self.assertIn(needle, game + text("penny/assets/penny.js"), needle)
        self.assertNotIn("stripe", (page + game).lower())
        self.assertIn('href="/penny/"', text("index.html"))
        objects = {o["key"] for o in json.loads((ROOT / "deploy.json").read_text())["objects"]}
        for key in ("penny", "penny/", "penny/index.html", "penny/assets/game.js", "penny/assets/three.js",
                    "penny/assets/penny.js", "penny/assets/penny.css"):
            self.assertIn(key, objects)

    def test_games_load_nothing_from_other_sites(self):
        for page in ("polly/index.html", "penny/index.html"):
            self.assertNotRegex(text(page), r'(src|href)="https?://(?!keytouch\.me)', page)


if __name__ == "__main__":
    unittest.main()
