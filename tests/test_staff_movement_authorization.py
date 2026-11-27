import unittest
import hashlib
from unittest.mock import patch

from werkzeug.security import check_password_hash, generate_password_hash

import app as application


class FakeResponse:
    def __init__(self, data=None, status_code=200):
        self.data = data if data is not None else []
        self.status_code = status_code
        self.ok = status_code < 400
        self.text = ""
        self.reason = "OK"

    def json(self):
        return self.data


class StaffMovementAuthorizationTests(unittest.TestCase):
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
        self.admin_pin = patch.object(
            application,
            "STAFF_MOVEMENT_ADMIN_PIN",
            "a-secure-admin-passphrase",
        )
        self.admin_pin.start()
        self.addCleanup(self.admin_pin.stop)

    def test_staff_pin_failure_is_recorded_as_unauthorized(self):
        stored_hash = generate_password_hash("87654321")
        calls = []

        def supabase_request(method, path, token, **kwargs):
            calls.append((method, path, kwargs))
            if path == "staff":
                return FakeResponse([{
                    "id": 7,
                    "name": "Casey",
                    "active": True,
                }])
            if path == "staff_movement_audit" and method == "GET":
                return FakeResponse([])
            if path == "staff_movement_credentials":
                return FakeResponse([{"pin_hash": stored_hash}])
            if path == "staff_movements":
                return FakeResponse([{"status": "unauthorized"}], 201)
            self.fail(f"Unexpected Supabase request to {path}")

        with patch.object(application, "supabase_request", side_effect=supabase_request):
            response = self.client.post(
                "/api/staff/movements",
                json={
                    "staff_id": 7,
                    "movement_type": "entry",
                    "pin": "12345678",
                },
            )

        self.assertEqual(response.status_code, 403)
        movement_insert = next(
            call for call in calls if call[1] == "staff_movements"
        )
        self.assertEqual(
            movement_insert[2]["json_data"]["status"],
            "unauthorized",
        )

    def test_staff_pin_creates_only_a_pending_request(self):
        stored_hash = generate_password_hash("12345678")
        inserted_token_hashes = []

        def supabase_request(method, path, token, **kwargs):
            if path == "staff":
                return FakeResponse([{
                    "id": 7,
                    "name": "Casey",
                    "active": True,
                }])
            if path == "staff_movement_audit" and method == "GET":
                return FakeResponse([])
            if path == "staff_movement_credentials":
                return FakeResponse([{"pin_hash": stored_hash}])
            if path == "staff_movements" and method == "GET":
                return FakeResponse([])
            if path == "staff_movements" and method == "POST":
                inserted_token_hashes.append(
                    kwargs["json_data"]["response_token_hash"]
                )
                return FakeResponse([{
                    "id": 15,
                    "status": kwargs["json_data"]["status"],
                    "response_token_hash": kwargs["json_data"]["response_token_hash"],
                }], 201)
            self.fail(f"Unexpected Supabase request to {path}")

        with patch.object(application, "supabase_request", side_effect=supabase_request):
            response = self.client.post(
                "/api/staff/movements",
                json={
                    "staff_id": 7,
                    "movement_type": "entry",
                    "pin": "12345678",
                },
            )

        self.assertEqual(response.status_code, 201)
        result = response.get_json()
        self.assertEqual(result["movement"]["status"], "pending")
        self.assertNotIn("response_token_hash", result["movement"])
        self.assertEqual(len(result["status_token"]), 43)
        self.assertEqual(
            inserted_token_hashes[0],
            hashlib.sha256(result["status_token"].encode("utf-8")).hexdigest(),
        )

    def test_staff_can_poll_only_their_request_with_the_scoped_token(self):
        status_token = "request-scoped-secret"
        token_hash = hashlib.sha256(status_token.encode("utf-8")).hexdigest()
        calls = []

        def supabase_request(method, path, token, **kwargs):
            calls.append((method, path, kwargs))
            return FakeResponse([{
                "id": 15,
                "staff_name": "Casey",
                "movement_type": "entry",
                "status": "approved",
                "verification_status": "verified",
                "requested_at": "2025-01-01T10:00:00+00:00",
                "reviewed_at": "2025-01-01T10:01:00+00:00",
                "response_token_expires_at": "2099-01-01T00:00:00+00:00",
            }])

        with patch.object(application, "supabase_request", side_effect=supabase_request):
            response = self.client.get(
                "/api/staff/movements/status",
                headers={"X-Request-Token": status_token},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["status"], "approved")
        self.assertNotIn("response_token_hash", response.get_json())
        self.assertEqual(
            calls[0][2]["params"]["response_token_hash"],
            f"eq.{token_hash}",
        )

    def test_order_acceptance_shortage_returns_conflict_without_direct_inventory_patches(self):
        calls = []

        def supabase_request(method, path, token, **kwargs):
            calls.append((method, path))
            if path == "rpc/update_restaurant_order_status":
                return FakeResponse({
                    "success": False,
                    "detail": "Inventory is insufficient.",
                    "shortages": [{
                        "item_key": "noodles",
                        "item_name": "Noodles",
                        "required": 2,
                        "available": 1,
                    }],
                })
            self.fail(f"Unexpected Supabase request to {path}")

        with patch.object(application, "supabase_request", side_effect=supabase_request):
            response = self.client.put(
                "/api/orders/42",
                json={"status": "Preparing"},
            )

        self.assertEqual(response.status_code, 409)
        self.assertIn("Noodles", response.get_json()["detail"])
        self.assertEqual(calls, [
            ("POST", "rpc/update_restaurant_order_status"),
        ])

    def test_cancellation_and_kitchen_bump_use_atomic_order_status_rpc(self):
        calls = []

        def supabase_request(method, path, token, **kwargs):
            calls.append((method, path, kwargs))
            if method == "GET" and path == "kitchen_orders":
                return FakeResponse([{"id": 8, "order_id": 42}])
            if method == "POST" and path == "rpc/update_restaurant_order_status":
                return FakeResponse({
                    "success": True,
                    "order_id": kwargs["json_data"]["p_order_id"],
                    "status": kwargs["json_data"]["p_status"],
                })
            self.fail(f"Unexpected Supabase request to {path}")

        with patch.object(application, "supabase_request", side_effect=supabase_request):
            rejected = self.client.put(
                "/api/orders/42",
                json={"status": "Rejected"},
            )
            bumped = self.client.put(
                "/api/kitchen/8",
                json={"status": "Ready for Pickup"},
            )

        self.assertEqual(rejected.status_code, 200)
        self.assertEqual(bumped.status_code, 200)
        rpc_calls = [
            call for call in calls
            if call[1] == "rpc/update_restaurant_order_status"
        ]
        self.assertEqual(
            [call[2]["json_data"]["p_status"] for call in rpc_calls],
            ["Rejected", "Ready for Pickup"],
        )
        self.assertFalse(any(
            method == "PATCH" and path in ("orders", "kitchen_orders")
            for method, path, _ in calls
        ))

    def test_staff_pin_attempts_are_rate_limited(self):
        calls = []

        def supabase_request(method, path, token, **kwargs):
            calls.append((method, path, kwargs))
            if path == "staff":
                return FakeResponse([{
                    "id": 7,
                    "name": "Casey",
                    "active": True,
                }])
            if path == "staff_movement_audit" and method == "GET":
                return FakeResponse([{"id": index} for index in range(5)])
            if path == "staff_movement_audit" and method == "POST":
                return FakeResponse([], 201)
            self.fail(f"Unexpected Supabase request to {path}")

        with patch.object(application, "supabase_request", side_effect=supabase_request):
            response = self.client.post(
                "/api/staff/movements",
                json={
                    "staff_id": 7,
                    "movement_type": "entry",
                    "pin": "12345678",
                },
            )

        self.assertEqual(response.status_code, 429)
        self.assertFalse(any(
            method == "GET" and path == "staff_movement_credentials"
            for method, path, _ in calls
        ))

    def test_approval_requires_admin_pin_and_verified_identity(self):
        calls = []

        def supabase_request(method, path, token, **kwargs):
            calls.append((method, path))
            if path == "staff_movement_audit" and method == "GET":
                return FakeResponse([])
            return FakeResponse([])

        with patch.object(application, "supabase_request", side_effect=supabase_request):
            unauthorized = self.client.put(
                "/api/staff/movements/15",
                json={
                    "status": "approved",
                    "verification_status": "verified",
                },
            )
            unverified = self.client.put(
                "/api/staff/movements/15",
                headers={"X-Admin-Pin": "a-secure-admin-passphrase"},
                json={
                    "status": "approved",
                    "verification_status": "not_checked",
                },
            )

        self.assertEqual(unauthorized.status_code, 403)
        self.assertEqual(unverified.status_code, 409)
        self.assertEqual(calls, [
            ("GET", "staff_movement_audit"),
            ("POST", "staff_movement_audit"),
            ("GET", "staff_movement_audit"),
        ])

    def test_admin_pin_attempts_are_rate_limited(self):
        calls = []

        def supabase_request(method, path, token, **kwargs):
            calls.append((method, path, kwargs))
            if method == "GET":
                return FakeResponse([{"id": index} for index in range(5)])
            return FakeResponse([], 201)

        with patch.object(application, "supabase_request", side_effect=supabase_request):
            response = self.client.get(
                "/api/staff/movements",
                headers={"X-Admin-Pin": "a-secure-admin-passphrase"},
            )

        self.assertEqual(response.status_code, 429)
        self.assertFalse(any(
            method == "GET" and path == "staff_movements"
            for method, path, _ in calls
        ))
        audit_insert = next(
            call for call in calls
            if call[0] == "POST" and call[1] == "staff_movement_audit"
        )
        self.assertEqual(
            audit_insert[2]["json_data"]["outcome"],
            "rate_limited",
        )

    def test_staff_pin_is_hashed_and_requires_admin(self):
        stored_hashes = []

        def supabase_request(method, path, token, **kwargs):
            if path == "staff_movement_audit" and method == "GET":
                return FakeResponse([])
            if path == "staff" and method == "GET":
                return FakeResponse([{
                    "id": 7,
                    "name": "Casey",
                    "active": True,
                }])
            if path == "staff_movement_credentials":
                stored_hashes.append(kwargs["json_data"]["pin_hash"])
                return FakeResponse([], 201)
            if path == "staff_movement_audit" and method == "POST":
                return FakeResponse([], 201)
            self.fail(f"Unexpected Supabase request to {path}")

        with patch.object(application, "supabase_request", side_effect=supabase_request):
            response = self.client.post(
                "/api/staff/7/movement-pin",
                headers={"X-Admin-Pin": "a-secure-admin-passphrase"},
                json={"pin": "12345678"},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(stored_hashes), 1)
        self.assertNotEqual(stored_hashes[0], "12345678")
        self.assertTrue(check_password_hash(stored_hashes[0], "12345678"))

    def test_admin_can_approve_only_after_verified_id_check(self):
        def supabase_request(method, path, token, **kwargs):
            if path == "staff_movement_audit" and method == "GET":
                return FakeResponse([])
            if method == "GET" and kwargs["params"].get("id") == "eq.15":
                return FakeResponse([{
                    "id": 15,
                    "staff_id": 7,
                    "staff_name": "Casey",
                    "movement_type": "entry",
                    "status": "pending",
                }])
            if method == "GET" and kwargs["params"].get("status") == "eq.approved":
                return FakeResponse([])
            if method == "PATCH":
                self.assertEqual(kwargs["json_data"]["status"], "approved")
                self.assertEqual(
                    kwargs["json_data"]["verification_status"],
                    "verified",
                )
                return FakeResponse([{
                    "id": 15,
                    "status": "approved",
                    "verification_status": "verified",
                }])
            self.fail(f"Unexpected Supabase request to {path}")

        with patch.object(application, "supabase_request", side_effect=supabase_request):
            response = self.client.put(
                "/api/staff/movements/15",
                headers={"X-Admin-Pin": "a-secure-admin-passphrase"},
                json={
                    "status": "approved",
                    "verification_status": "verified",
                },
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["status"], "approved")


class RestaurantInventoryConfirmationTests(unittest.TestCase):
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

    def test_order_confirmation_uses_the_atomic_database_rpc(self):
        calls = []

        def supabase_request(method, path, token, **kwargs):
            calls.append((method, path, kwargs))
            return FakeResponse({
                "success": True,
                "order_id": 45,
                "order_number": "1029",
                "total": 180,
                "inventory_deducted": True,
            })

        order_payload = {
            "confirmation_key": "stable-confirmation-key",
            "staff_id": 7,
            "payment_method": "Cash",
            "items": [{
                "product_name": "Lomi Regular",
                "quantity": 2,
                "price": 90,
            }],
        }
        with patch.object(application, "supabase_request", side_effect=supabase_request):
            response = self.client.post("/api/orders/confirm", json=order_payload)

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.get_json()["inventory_deducted"])
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0][1], "rpc/confirm_restaurant_order")
        self.assertEqual(
            calls[0][2]["json_data"],
            {"p_user_id": "owner-id", "p_order": order_payload},
        )

    def test_order_shortages_are_returned_to_the_pos_without_creating_an_order(self):
        calls = []

        def supabase_request(method, path, token, **kwargs):
            calls.append((method, path))
            return FakeResponse({
                "success": False,
                "detail": "The order was not confirmed because inventory is insufficient.",
                "shortages": [{
                    "item_name": "Fresh lomi noodles",
                    "required": 0.24,
                    "available": 0.1,
                    "unit": "kg",
                }],
            })

        with patch.object(application, "supabase_request", side_effect=supabase_request):
            response = self.client.post(
                "/api/orders/confirm",
                json={"confirmation_key": "stock-shortage", "items": []},
            )

        self.assertEqual(response.status_code, 409)
        self.assertEqual(
            response.get_json()["shortages"][0]["item_name"],
            "Fresh lomi noodles",
        )
        self.assertEqual(calls, [("POST", "rpc/confirm_restaurant_order")])

    def test_confirmed_order_edits_and_prep_batches_use_their_atomic_rpcs(self):
        calls = []

        def supabase_request(method, path, token, **kwargs):
            calls.append((method, path, kwargs))
            return FakeResponse({
                "success": True,
                "order_id": 45,
                "total": 200,
                "inventory_deducted": True,
            })

        with patch.object(application, "supabase_request", side_effect=supabase_request):
            edit = self.client.put(
                "/api/orders/45/items",
                json={
                    "staff_id": 7,
                    "items": [{
                        "product_name": "Lomi Special",
                        "quantity": 1,
                        "price": 110,
                    }],
                },
            )
            prep = self.client.post(
                "/api/inventory/prep-batches",
                json={
                    "staff_id": 7,
                    "output_inventory_id": 63,
                    "output_quantity": 2,
                    "inputs": [{"inventory_id": 64, "quantity": 1, "unit": "kg"}],
                },
            )

        self.assertEqual(edit.status_code, 200)
        self.assertEqual(prep.status_code, 201)
        self.assertEqual(
            [call[1] for call in calls],
            [
                "rpc/replace_restaurant_order_items",
                "rpc/record_restaurant_prep_batch",
            ],
        )

    def test_confirmed_order_history_cannot_be_deleted(self):
        calls = []

        def supabase_request(method, path, token, **kwargs):
            calls.append((method, path))
            return FakeResponse([{"id": 45}])

        with patch.object(application, "supabase_request", side_effect=supabase_request):
            response = self.client.delete("/api/orders")

        self.assertEqual(response.status_code, 409)
        self.assertIn("retained", response.get_json()["detail"])
        self.assertEqual(calls, [("GET", "orders")])

    def test_confirmed_order_fields_cannot_bypass_inventory_aware_editing(self):
        calls = []

        def supabase_request(method, path, token, **kwargs):
            calls.append((method, path))
            return FakeResponse([{"id": 45, "inventory_deducted": True}])

        with patch.object(application, "supabase_request", side_effect=supabase_request):
            response = self.client.put(
                "/api/orders/45",
                json={"total": 500},
            )

        self.assertEqual(response.status_code, 409)
        self.assertEqual(calls, [("GET", "orders")])

    def test_legacy_order_item_write_includes_parent_order_number(self):
        calls = []

        def supabase_request(method, path, token, **kwargs):
            calls.append((method, path, kwargs))
            if method == "GET" and path == "orders":
                return FakeResponse([{
                    "id": 42,
                    "order_number": "1042",
                    "status": "New",
                    "inventory_deducted": False,
                }])
            if method == "POST" and path == "order_items":
                return FakeResponse([kwargs["json_data"]], 201)
            self.fail(f"Unexpected Supabase request to {path}")

        with patch.object(application, "supabase_request", side_effect=supabase_request):
            response = self.client.post(
                "/api/orders/42/items",
                json={
                    "product_name": "Lomi Regular",
                    "quantity": 1,
                    "price": 100,
                },
            )

        self.assertEqual(response.status_code, 201)
        insert_call = next(call for call in calls if call[1] == "order_items")
        self.assertEqual(insert_call[2]["json_data"]["order_number"], "1042")


if __name__ == "__main__":
    unittest.main()
