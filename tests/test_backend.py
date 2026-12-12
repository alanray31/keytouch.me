"""Runs both API handlers with fake AWS clients. Nothing contacts AWS or Stripe."""
import hashlib
import hmac
import importlib.util
import json
import os
import sys
import time
import types
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent


class ClientError(Exception):
    pass


def load(env):
    boto3 = types.SimpleNamespace(resource=mock.MagicMock(), client=mock.MagicMock())
    fakes = {"boto3": boto3, "botocore": types.ModuleType("botocore"),
             "botocore.exceptions": types.SimpleNamespace(ClientError=ClientError)}
    spec = importlib.util.spec_from_file_location(f"{env}_handler", ROOT / f"backend/{env}/handler.py")
    module = importlib.util.module_from_spec(spec)
    with mock.patch.dict(sys.modules, fakes), mock.patch.dict(os.environ, {"TABLE_NAME": "test"}), \
            mock.patch.object(sys, "path", [str(ROOT / f"backend/{env}"), *sys.path]):
        sys.modules.pop("maggie", None); sys.modules.pop("knowledge_data", None)
        spec.loader.exec_module(module)
    return module


def request(path, body="", method="POST"):
    return {"rawPath": path, "body": body, "headers": {}, "requestContext": {"http": {"method": method}}}


class Api(unittest.TestCase):
    def test_both_handlers_reject_bad_requests(self):
        for env in ("prod", "staging"):
            with self.subTest(env):
                api = load(env)
                self.assertEqual(api.handler(request("/checkout", "not json"), None)["statusCode"], 400)
                self.assertEqual(api.handler(request("/unknown", "{}"), None)["statusCode"], 404)
                self.assertEqual(api.handler(request("/checkout", "x" * 16001), None)["statusCode"], 413)

    def test_webhook_signature(self):
        api = load("prod")
        now, raw, key = int(time.time()), '{"id":"evt"}', "test-key"
        sig = hmac.new(key.encode(), f"{now}.{raw}".encode(), hashlib.sha256).hexdigest()
        self.assertTrue(api.verify_signature(f"t={now},v1={sig}", raw, key))
        self.assertFalse(api.verify_signature(f"t={now},v1={sig}", raw + " ", key))
        self.assertFalse(api.verify_signature(f"t={now},v1={sig}", raw, key, now=now + 301))
        self.assertFalse(api.verify_signature("", raw, key))

    def test_unsigned_webhook_is_rejected(self):
        api = load("prod")
        with mock.patch.object(api, "secret", return_value="test-key"), \
                mock.patch.object(api, "handle_event") as handle, self.assertLogs(level="WARNING"):
            result = api.handler(request("/stripe/webhook", "{}"), None)
        self.assertEqual(result["statusCode"], 400)
        handle.assert_not_called()

    def test_catalog_hides_drafts_and_private_fields(self):
        api = load("prod")
        rows = [{"id": "1", "name": "Draft", "status": "draft"},
                {"id": "2", "name": "Held", "status": "reserved", "reservation": "private"}]
        with mock.patch.object(api, "_scan_all", return_value=rows):
            items = json.loads(api.handler(request("/catalog", method="GET"), None)["body"])["items"]
        self.assertEqual(items, [{"id": "2", "name": "Held", "status": "on_hold"}])


class Cart(unittest.TestCase):
    """Cart checkout and webhook paths of the production handler, with a fake table and Stripe."""

    def setUp(self):
        self.api = load("prod")
        self.api.D = mock.MagicMock()
        self.rows = {"a": {"id": "a", "name": "A", "status": "active", "price": 2499, "grade": "Raw"},
                     "b": {"id": "b", "name": "B", "status": "active", "price": 18900, "grade": "Raw"},
                     "d": {"id": "d", "name": "D", "status": "draft", "price": 100}}
        self.api.D.get_item.side_effect = lambda Key, **kw: {"Item": self.rows.get(Key["id"])}
        env = mock.patch.dict(os.environ, {"SITE_ORIGIN": "https://keytouch.me"})
        env.start()
        self.addCleanup(env.stop)

    def post(self, body):
        return self.api.handler(request("/checkout", json.dumps(body)), None)

    def test_rejects_bad_carts(self):
        for body in ({}, {"ids": []}, {"ids": ["a"] * 6 + ["b"]}, {"ids": "a"}, {"ids": ["a,b"]}, {"id": 5}):
            with self.subTest(body):
                self.assertEqual(self.post(body)["statusCode"], 400)

    def test_draft_cards_cannot_be_bought(self):
        with mock.patch.object(self.api, "stripe") as stripe:
            self.assertEqual(self.post({"id": "d"})["statusCode"], 409)
            self.assertEqual(self.post({"ids": ["missing"]})["statusCode"], 409)
        stripe.assert_not_called()

    def test_unavailable_card_releases_the_rest_of_the_cart(self):
        with mock.patch.object(self.api, "stripe") as stripe, mock.patch.object(self.api, "_release") as release:
            result = self.post({"ids": ["a", "b", "d"]})
        self.assertEqual(result["statusCode"], 409)
        self.assertEqual(json.loads(result["body"])["unavailable"], "d")
        self.assertEqual([c.args[0] for c in release.call_args_list], ["a", "b"])
        stripe.assert_not_called()

    def test_session_uses_table_prices_and_free_us_shipping(self):
        session = {"id": "cs_test_1", "url": "https://checkout.stripe.com/c/pay/cs_test_1"}
        with mock.patch.object(self.api, "stripe", return_value=session) as stripe:
            result = self.post({"ids": ["a", "b", "a"], "price": 1})
        self.assertEqual(result["statusCode"], 200)
        params = stripe.call_args.args[2]
        self.assertEqual(params["line_items[0][price_data][unit_amount]"], "2499")
        self.assertEqual(params["line_items[1][price_data][unit_amount]"], "18900")
        self.assertNotIn("line_items[2][quantity]", params)
        self.assertEqual(params["metadata[card_ids]"], "a,b")
        self.assertEqual(params["shipping_options[0][shipping_rate_data][fixed_amount][amount]"], "0")
        self.assertEqual(params["shipping_options[0][shipping_rate_data][display_name]"], "Free U.S. shipping (USPS)")
        self.assertEqual(params["shipping_address_collection[allowed_countries][0]"], "US")
        self.assertEqual(params["allowed_payment_method_types[0]"], "card")
        self.assertIn("No returns", params["custom_text[submit][message]"])
        self.assertEqual(params["automatic_tax[enabled]"], "true")
        self.assertEqual(params["line_items[0][price_data][tax_behavior]"], "exclusive")
        self.assertEqual(params["line_items[0][price_data][product_data][tax_code]"], "txcd_99999999")
        self.assertFalse(any(k.startswith("payment_method_types") for k in params), "removed by Stripe 2026-09-30")

    def test_stripe_failure_releases_every_card(self):
        with mock.patch.object(self.api, "stripe", side_effect=OSError), \
                mock.patch.object(self.api, "_release") as release, self.assertLogs(level="ERROR"):
            self.assertEqual(self.post({"ids": ["a", "b"]})["statusCode"], 503)
        self.assertEqual(sorted(c.args[0] for c in release.call_args_list), ["a", "b"])

    def test_paid_session_marks_each_card_sold_and_unpaid_does_not(self):
        obj = {"id": "cs_1", "payment_status": "paid", "metadata": {"card_ids": "a,b"}, "amount_total": 21399}
        with mock.patch.object(self.api, "_mark_sold") as sold:
            self.api.handle_event("checkout.session.completed", obj)
            self.api.handle_event("checkout.session.completed", obj)  # duplicate delivery
            self.api.handle_event("checkout.session.completed", {**obj, "payment_status": "unpaid"})
        self.assertEqual([c.args[0] for c in sold.call_args_list], ["a", "b", "a", "b"])

    def test_duplicate_paid_event_is_a_no_op(self):
        err = ClientError()
        err.response = {"Error": {"Code": "ConditionalCheckFailedException"}}
        self.api.ClientError = ClientError
        self.api.D.update_item.side_effect = err
        with self.assertLogs(level="ERROR"):
            self.api._mark_sold("a", {"id": "cs_1"})  # logged for review, no exception, so Stripe gets 200

    def test_expired_session_releases_cards_and_old_single_card_metadata_still_works(self):
        with mock.patch.object(self.api, "_release") as release:
            self.api.handle_event("checkout.session.expired", {"id": "cs_2", "metadata": {"card_ids": "a,b"}})
            self.api.handle_event("checkout.session.expired", {"id": "cs_3", "metadata": {"card_id": "a"}})
        self.assertEqual([c.args[0] for c in release.call_args_list], ["a", "b", "a"])

    def test_catalog_returns_listing_details(self):
        from decimal import Decimal
        rows = [{"id": "a", "name": "A", "status": "active", "price": Decimal(2499),
                 "comp": {"last_sold": {"price": Decimal(23550)}}, "reservation": "secret"}]
        with mock.patch.object(self.api, "_scan_all", return_value=rows):
            items = json.loads(self.api.handler(request("/catalog", method="GET"), None)["body"])["items"]
        self.assertEqual(items, [{"id": "a", "name": "A", "status": "active", "price": 2499,
                                  "comp": {"last_sold": {"price": 23550}}}])

    def test_expired_hold_is_shown_for_sale(self):
        now = int(time.time())
        rows = [{"id": "x", "name": "X", "status": "reserved", "reserved_until": now - 5},
                {"id": "y", "name": "Y", "status": "reserved", "reserved_until": now + 600}]
        with mock.patch.object(self.api, "_scan_all", return_value=rows):
            items = json.loads(self.api.handler(request("/catalog", method="GET"), None)["body"])["items"]
        self.assertEqual({i["id"]: i["status"] for i in items}, {"x": "active", "y": "on_hold"})
        self.assertFalse(any("reserved_until" in i for i in items))


if __name__ == "__main__":
    unittest.main()
