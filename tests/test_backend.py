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
    with mock.patch.dict(sys.modules, fakes), mock.patch.dict(os.environ, {"TABLE_NAME": "test"}):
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


if __name__ == "__main__":
    unittest.main()
