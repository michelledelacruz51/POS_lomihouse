import unittest
from unittest.mock import patch

import app as application


class FakeResponse:
    def __init__(self, data=None, status_code=200):
        self.data = [] if data is None else data
        self.status_code = status_code
        self.ok = status_code < 400
        self.text = ""
        self.reason = "OK"

    def json(self):
        return self.data


class StaffClockAuthorizationTests(unittest.TestCase):
    def setUp(self):
        application.app.config["TESTING"] = True
        self.client = application.app.test_client()
        self.backend_access = patch.object(
            application,
            "require_backend_access",
            return_value=("owner-id", "service-key", None),
        )
        self.backend_access.start()
        self.addCleanup(self.backend_access.stop)

    def test_clock_in_uses_one_time_manager_approval_and_persists_staff_identity(self):
        authorization_calls = []
        inserted_sessions = []

        def authorize(*args, **kwargs):
            authorization_calls.append((args, kwargs))
            return None

        def supabase_request(method, path, token, **kwargs):
            if method == "POST" and path == "staff_clock_sessions":
                inserted_sessions.append(kwargs["json_data"])
                return FakeResponse([{
                    "id": 91,
                    "staff_id": 7,
                    "staff_name": "Casey",
                    "browser_session_hash": "hashed-browser",
                    "clock_in_at": "2025-01-01T10:00:00+00:00",
                    "clock_out_at": None,
                }], 201)
            self.fail(f"Unexpected Supabase request to {path}")

        with (
            patch.object(application, "get_active_staff_record", return_value=(None, None)),
            patch.object(
                application,
                "get_active_staff_member",
                return_value=({"id": 7, "name": "Casey"}, None),
            ),
            patch.object(
                application,
                "staff_browser_session_hash",
                return_value="hashed-browser",
            ),
            patch.object(
                application,
                "require_manager_authorization",
                side_effect=authorize,
            ),
            patch.object(application, "supabase_request", side_effect=supabase_request),
        ):
            response = self.client.post(
                "/api/staff/clock-in",
                json={"staff_id": 7, "staff_name": "Forged"},
            )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(inserted_sessions[0]["staff_id"], 7)
        self.assertEqual(inserted_sessions[0]["staff_name"], "Casey")
        self.assertEqual(
            authorization_calls[0][0][2:],
            ("staff_clock_in",),
        )
        self.assertEqual(
            authorization_calls[0][1]["expected_context"],
            {"staff_id": 7},
        )
        with self.client.session_transaction() as session:
            self.assertEqual(session["active_staff"]["staff_id"], 7)

    def test_duplicate_clock_in_is_blocked_before_manager_approval(self):
        active = {
            "id": 91,
            "staff_id": 7,
            "staff_name": "Casey",
        }
        with (
            patch.object(
                application,
                "get_active_staff_record",
                return_value=(active, None),
            ),
            patch.object(application, "require_manager_authorization") as authorize,
            patch.object(application, "supabase_request") as supabase,
        ):
            response = self.client.post(
                "/api/staff/clock-in",
                json={"staff_id": 8},
            )

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.get_json()["code"], "staff_already_clocked_in")
        authorize.assert_not_called()
        supabase.assert_not_called()

    def test_clock_out_updates_only_the_active_station_shift(self):
        active = {
            "id": 91,
            "staff_id": 7,
            "staff_name": "Casey",
        }
        calls = []

        def supabase_request(method, path, token, **kwargs):
            calls.append((method, path, kwargs))
            return FakeResponse([{
                "id": 91,
                "staff_id": 7,
                "staff_name": "Casey",
                "clock_out_at": "2025-01-01T18:00:00+00:00",
            }])

        with (
            patch.object(
                application,
                "get_active_staff_record",
                return_value=(active, None),
            ),
            patch.object(
                application,
                "staff_browser_session_hash",
                return_value="hashed-browser",
            ),
            patch.object(application, "require_manager_authorization") as authorize,
            patch.object(application, "supabase_request", side_effect=supabase_request),
        ):
            authorize.return_value = None
            response = self.client.post("/api/staff/clock-out", json={})

        self.assertEqual(response.status_code, 200)
        authorize.assert_called_once_with(
            "owner-id",
            "service-key",
            "staff_clock_out",
            consume=True,
            expected_context={"staff_id": 7},
        )
        self.assertEqual(calls[0][2]["params"]["browser_session_hash"], "eq.hashed-browser")
        with self.client.session_transaction() as session:
            self.assertNotIn("active_staff", session)

    def test_order_creation_uses_server_active_staff_not_client_identity(self):
        inserted_orders = []

        def supabase_request(method, path, token, **kwargs):
            self.assertEqual((method, path), ("POST", "orders"))
            inserted_orders.append(kwargs["json_data"])
            return FakeResponse([{"id": 44, **kwargs["json_data"]}], 201)

        with (
            patch.object(
                application,
                "require_active_staff",
                return_value=({
                    "staff_id": 7,
                    "staff_name": "Casey",
                }, None),
            ),
            patch.object(application, "supabase_request", side_effect=supabase_request),
        ):
            response = self.client.post(
                "/api/orders",
                json={
                    "order_number": "A-44",
                    "order_type": "Take-Out",
                    "total": 120,
                    "staff_id": 999,
                    "staff_name": "Forged",
                },
            )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(inserted_orders[0]["staff_id"], 7)
        self.assertEqual(inserted_orders[0]["staff_name"], "Casey")

    def test_order_confirmation_uses_server_active_staff_not_client_identity(self):
        requests = []

        def supabase_request(method, path, token, **kwargs):
            requests.append((method, path, kwargs))
            return FakeResponse({
                "success": True,
                "order_id": 44,
                "staff_id": kwargs["json_data"]["p_order"]["staff_id"],
                "staff_name": kwargs["json_data"]["p_order"]["staff_name"],
            })

        with (
            patch.object(
                application,
                "require_active_staff",
                return_value=({"staff_id": 7, "staff_name": "Casey"}, None),
            ),
            patch.object(application, "supabase_request", side_effect=supabase_request),
        ):
            response = self.client.post(
                "/api/orders/confirm",
                json={
                    "staff_id": 999,
                    "staff_name": "Forged",
                    "confirmation_key": "safe-confirm-key",
                    "items": [],
                },
            )

        self.assertEqual(response.status_code, 200)
        confirmed_order = requests[0][2]["json_data"]["p_order"]
        self.assertEqual(confirmed_order["staff_id"], 7)
        self.assertEqual(confirmed_order["staff_name"], "Casey")

    def test_kitchen_create_endpoint_cannot_bypass_void_authorization(self):
        with (
            patch.object(
                application,
                "require_active_staff",
                return_value=({"staff_id": 7, "staff_name": "Casey"}, None),
            ),
            patch.object(application, "supabase_request") as supabase,
        ):
            response = self.client.post(
                "/api/kitchen",
                json={"order_id": 44, "status": "Cancelled"},
            )

        self.assertEqual(response.status_code, 409)
        supabase.assert_not_called()

    def test_kitchen_preparing_transition_uses_shared_order_status_rpc(self):
        requests = []

        def supabase_request(method, path, token, **kwargs):
            requests.append((method, path, kwargs))
            if method == "GET" and path == "kitchen_orders":
                return FakeResponse([{"id": 8, "order_id": 44}])
            if method == "POST" and path == "rpc/update_restaurant_order_status":
                return FakeResponse({
                    "success": True,
                    "order_id": 44,
                    "status": "Preparing",
                    "inventory_deducted": True,
                })
            self.fail(f"Unexpected Supabase request to {path}")

        with (
            patch.object(
                application,
                "require_active_staff",
                return_value=({"staff_id": 7, "staff_name": "Casey"}, None),
            ),
            patch.object(application, "supabase_request", side_effect=supabase_request),
        ):
            response = self.client.put(
                "/api/kitchen/8",
                json={"status": "Preparing"},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["status"], "Preparing")
        self.assertEqual(
            requests[1][2]["json_data"],
            {
                "p_user_id": "owner-id",
                "p_order_id": 44,
                "p_status": "Preparing",
            },
        )

    def test_kitchen_update_endpoint_cannot_bypass_void_authorization(self):
        calls = []

        def supabase_request(method, path, token, **kwargs):
            calls.append((method, path, kwargs))
            return FakeResponse([{"id": 8, "order_id": 44}])

        with (
            patch.object(
                application,
                "require_active_staff",
                return_value=({"staff_id": 7, "staff_name": "Casey"}, None),
            ),
            patch.object(application, "supabase_request", side_effect=supabase_request),
        ):
            response = self.client.put(
                "/api/kitchen/8",
                json={"status": "Rejected"},
            )

        self.assertEqual(response.status_code, 409)
        self.assertEqual(
            calls[0][2]["params"]["id"],
            "eq.8",
        )
        self.assertEqual(len(calls), 1)

    def test_void_status_cannot_be_set_through_generic_order_update(self):
        with (
            patch.object(
                application,
                "require_active_staff",
                return_value=({"staff_id": 7, "staff_name": "Casey"}, None),
            ),
            patch.object(application, "supabase_request") as supabase,
        ):
            response = self.client.put(
                "/api/orders/44",
                json={"status": "VOIDED"},
            )

        self.assertEqual(response.status_code, 409)
        self.assertIn("Void Order", response.json["detail"])
        supabase.assert_not_called()

    def test_prep_batch_requires_scoped_manager_approval_and_uses_active_staff(self):
        calls = []

        def supabase_request(method, path, token, **kwargs):
            calls.append((method, path, kwargs))
            return FakeResponse({
                "success": True,
                "prep_batch_id": 12,
            })

        with (
            patch.object(
                application,
                "require_active_staff",
                return_value=({"staff_id": 7, "staff_name": "Casey"}, None),
            ),
            patch.object(application, "require_manager_authorization") as authorize,
            patch.object(application, "supabase_request", side_effect=supabase_request),
        ):
            authorize.return_value = None
            response = self.client.post(
                "/api/inventory/prep-batches",
                json={
                    "staff_id": 999,
                    "output_inventory_id": 5,
                    "output_quantity": 2,
                    "inputs": [],
                },
            )

        self.assertEqual(response.status_code, 201)
        authorize.assert_called_once_with(
            "owner-id",
            "service-key",
            "inventory_adjustment",
            consume=True,
            expected_context={"action": "prep_batch"},
        )
        self.assertEqual(
            calls[0][2]["json_data"]["p_batch"]["staff_id"],
            7,
        )
        self.assertEqual(
            calls[0][2]["json_data"]["p_batch"]["staff_name"],
            "Casey",
        )

    def test_inventory_adjustment_requires_matching_manager_approval(self):
        authorization_calls = []

        def authorize(*args, **kwargs):
            authorization_calls.append((args, kwargs))
            return (
                application.jsonify({
                    "detail": "Manager verification is required.",
                    "code": "manager_auth_required",
                }),
                403,
            )

        with (
            patch.object(
                application,
                "require_manager_authorization",
                side_effect=authorize,
            ),
            patch.object(application, "supabase_request") as supabase,
        ):
            response = self.client.put(
                "/api/inventory/33",
                json={"stock": 2},
            )

        self.assertEqual(response.status_code, 403)
        self.assertEqual(
            authorization_calls[0][1]["expected_context"],
            {"action": "update", "inventory_id": 33},
        )
        supabase.assert_not_called()

    def test_payment_creation_uses_server_active_staff(self):
        inserted_payments = []

        def supabase_request(method, path, token, **kwargs):
            self.assertEqual((method, path), ("POST", "payments"))
            inserted_payments.append(kwargs["json_data"])
            return FakeResponse([{"id": 15, **kwargs["json_data"]}], 201)

        with (
            patch.object(
                application,
                "require_operational_order_access",
                return_value=None,
            ),
            patch.object(
                application,
                "require_active_staff",
                return_value=({"staff_id": 7, "staff_name": "Casey"}, None),
            ),
            patch.object(application, "supabase_request", side_effect=supabase_request),
        ):
            response = self.client.post(
                "/api/orders/44/payments",
                json={
                    "amount": 120,
                    "payment_method": "Cash",
                    "staff_id": 999,
                },
            )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(inserted_payments[0]["staff_id"], 7)
        self.assertEqual(inserted_payments[0]["staff_name"], "Casey")


if __name__ == "__main__":
    unittest.main()
