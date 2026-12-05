import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from werkzeug.security import check_password_hash, generate_password_hash

import app as application


class FakeResponse:
    def __init__(self, data=None, status_code=200):
        self.data = [] if data is None else data
        self.status_code = status_code
        self.ok = status_code < 400
        self.headers = {}
        self.text = ""
        self.reason = "OK"

    def json(self):
        return self.data


class ManagerAuthorizationTests(unittest.TestCase):
    def setUp(self):
        application.app.config["TESTING"] = True
        application.app.config["SESSION_COOKIE_SECURE"] = False
        self.original_secret = application.app.secret_key
        application.app.secret_key = "manager-auth-test-secret"
        self.client = application.app.test_client()
        self.backend_access = patch.object(
            application,
            "require_backend_access",
            return_value=("owner-id", "service-key", None),
        )
        self.backend_access.start()
        self.addCleanup(self.backend_access.stop)
        self.addCleanup(
            lambda: setattr(application.app, "secret_key", self.original_secret)
        )

    def pin_record(self):
        return {
            "pin_hash": generate_password_hash(
                "12345678",
                method=application.MANAGER_PIN_HASH_METHOD,
            ),
            "updated_at": "version-1",
        }

    def set_authorization(self, operation="admin_dashboard"):
        expires_at = (
            datetime.now(timezone.utc) + timedelta(minutes=10)
        ).timestamp()
        with self.client.session_transaction() as session:
            session["manager_authorizations"] = {
                operation: {
                    "expires_at": expires_at,
                    "pin_version": "version-1",
                }
            }

    def test_incorrect_pin_is_rejected_and_audited_without_logging_the_pin(self):
        audit_records = []

        def supabase_request(method, path, token, **kwargs):
            if path == "manager_authorization_audit" and method == "GET":
                return FakeResponse([])
            if path == "manager_pin_config":
                return FakeResponse([self.pin_record()])
            if path == "manager_authorization_audit" and method == "POST":
                audit_records.append(kwargs["json_data"])
                return FakeResponse([], 201)
            self.fail(f"Unexpected Supabase request to {path}")

        with patch.object(
            application,
            "supabase_request",
            side_effect=supabase_request,
        ):
            response = self.client.post(
                "/api/manager/verify",
                json={
                    "operation": "staff_management",
                    "pin": "87654321",
                },
            )

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json["code"], "manager_pin_invalid")
        self.assertEqual(audit_records[0]["result"], "rejected")
        self.assertNotIn("pin", audit_records[0])
        self.assertIsNone(audit_records[0]["manager_identity"])
        with self.client.session_transaction() as session:
            self.assertNotIn("manager_authorizations", session)

    def test_recaptcha_configuration_exposes_only_the_public_site_key(self):
        with (
            patch.object(application, "RECAPTCHA_SITE_KEY", "public-site-key"),
            patch.object(application, "RECAPTCHA_SECRET_KEY", "server-secret"),
            patch.object(
                application,
                "RECAPTCHA_ALLOWED_HOSTNAME",
                "restaurant.example",
            ),
        ):
            response = self.client.get("/api/manager/config")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json["recaptcha_site_key"],
            "public-site-key",
        )
        self.assertNotIn("server-secret", response.get_data(as_text=True))
        self.assertEqual(response.json["recaptcha_mode"], "v2_checkbox")

    def test_admin_requires_successful_captcha_before_checking_the_pin(self):
        audit_records = []

        def supabase_request(method, path, token, **kwargs):
            if path == "manager_authorization_audit" and method == "GET":
                return FakeResponse([])
            if path == "manager_pin_config":
                return FakeResponse([self.pin_record()])
            if path == "manager_authorization_audit" and method == "POST":
                audit_records.append(kwargs["json_data"])
                return FakeResponse([], 201)
            self.fail(f"Unexpected Supabase request to {path}")

        with (
            patch.object(
                application,
                "supabase_request",
                side_effect=supabase_request,
            ),
            patch.object(
                application,
                "verify_recaptcha",
                return_value=(False, None),
            ),
            patch.object(application, "check_password_hash") as check_pin,
        ):
            response = self.client.post(
                "/api/manager/verify",
                json={
                    "operation": "admin_dashboard",
                    "pin": "12345678",
                    "captcha_token": "failed-captcha",
                },
            )

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json["code"], "captcha_failed")
        check_pin.assert_not_called()
        self.assertEqual(audit_records[0]["result"], "rejected")

    def test_valid_pin_grants_only_the_requested_manager_operation(self):
        audit_records = []

        def supabase_request(method, path, token, **kwargs):
            if path == "manager_authorization_audit" and method == "GET":
                return FakeResponse([])
            if path == "manager_pin_config":
                return FakeResponse([self.pin_record()])
            if path == "manager_authorization_audit" and method == "POST":
                audit_records.append(kwargs["json_data"])
                return FakeResponse([], 201)
            self.fail(f"Unexpected Supabase request to {path}")

        with patch.object(
            application,
            "supabase_request",
            side_effect=supabase_request,
        ):
            response = self.client.post(
                "/api/manager/verify",
                json={
                    "operation": "staff_management",
                    "pin": "12345678",
                },
            )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json["authorized"])
        self.assertNotIn("pin_hash", response.json)
        self.assertEqual(audit_records[0]["result"], "approved")
        self.assertIsNone(audit_records[0]["manager_identity"])
        with self.client.session_transaction() as session:
            self.assertEqual(
                set(session["manager_authorizations"]),
                {"staff_management"},
            )

    def test_repeated_failures_are_rate_limited(self):
        audit_records = []

        def supabase_request(method, path, token, **kwargs):
            if path == "manager_authorization_audit" and method == "GET":
                return FakeResponse([{"id": index} for index in range(5)])
            if path == "manager_authorization_audit" and method == "POST":
                audit_records.append(kwargs["json_data"])
                return FakeResponse([], 201)
            self.fail(f"Unexpected Supabase request to {path}")

        with patch.object(
            application,
            "supabase_request",
            side_effect=supabase_request,
        ):
            response = self.client.post(
                "/api/manager/verify",
                json={
                    "operation": "staff_management",
                    "pin": "87654321",
                },
            )

        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.json["code"], "manager_rate_limited")
        self.assertEqual(audit_records[0]["result"], "rate_limited")

    def test_admin_orders_are_denied_without_a_manager_grant(self):
        audit_records = []

        def supabase_request(method, path, token, **kwargs):
            if path == "manager_authorization_audit" and method == "POST":
                audit_records.append(kwargs["json_data"])
                return FakeResponse([], 201)
            self.fail(f"Unexpected Supabase request to {path}")

        with patch.object(
            application,
            "supabase_request",
            side_effect=supabase_request,
        ):
            response = self.client.get("/api/admin/orders")

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json["code"], "manager_auth_required")
        self.assertEqual(audit_records[0]["operation"], "admin_dashboard")
        self.assertEqual(audit_records[0]["result"], "rejected")

    def test_direct_admin_url_and_legacy_header_cannot_bypass_verification(self):
        audit_records = []

        def supabase_request(method, path, token, **kwargs):
            if path == "manager_authorization_audit" and method == "POST":
                audit_records.append(kwargs["json_data"])
                return FakeResponse([], 201)
            self.fail(f"Unexpected Supabase request to {path}")

        with patch.object(
            application,
            "supabase_request",
            side_effect=supabase_request,
        ):
            response = self.client.get(
                "/admin",
                headers={"X-Admin-Pin": "12345678"},
            )

        self.assertEqual(response.status_code, 403)
        self.assertEqual(audit_records[0]["operation"], "admin_dashboard")
        self.assertEqual(audit_records[0]["result"], "rejected")

    def test_pin_rotation_invalidates_previously_issued_grants(self):
        self.set_authorization("admin_dashboard")
        audit_records = []

        def supabase_request(method, path, token, **kwargs):
            if path == "manager_pin_config" and method == "GET":
                record = self.pin_record()
                record["updated_at"] = "version-2"
                return FakeResponse([record])
            if path == "manager_authorization_audit" and method == "POST":
                audit_records.append(kwargs["json_data"])
                return FakeResponse([], 201)
            self.fail(f"Unexpected Supabase request to {path}")

        with patch.object(
            application,
            "supabase_request",
            side_effect=supabase_request,
        ):
            response = self.client.get("/api/admin/orders")

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json["code"], "manager_auth_required")
        self.assertEqual(audit_records[0]["result"], "rejected")

    def test_pin_rotation_stores_only_a_hash_and_revokes_existing_grants(self):
        self.set_authorization("manager_pin_change")
        audit_records = []
        updates = []

        def supabase_request(method, path, token, **kwargs):
            if path == "manager_pin_config" and method == "GET":
                return FakeResponse([self.pin_record()])
            if path == "manager_pin_config" and method == "PATCH":
                updates.append(kwargs["json_data"])
                return FakeResponse([], 204)
            if path == "manager_authorization_audit" and method == "POST":
                audit_records.append(kwargs["json_data"])
                return FakeResponse([], 201)
            self.fail(f"Unexpected Supabase request to {path}")

        with patch.object(
            application,
            "supabase_request",
            side_effect=supabase_request,
        ):
            response = self.client.put(
                "/api/manager/pin",
                json={
                    "new_pin": "24681357",
                    "confirm_pin": "24681357",
                },
            )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(check_password_hash(updates[0]["pin_hash"], "24681357"))
        self.assertNotEqual(updates[0]["pin_hash"], "24681357")
        self.assertEqual(audit_records[0]["result"], "approved")
        with self.client.session_transaction() as session:
            self.assertNotIn("manager_authorizations", session)


if __name__ == "__main__":
    unittest.main()
