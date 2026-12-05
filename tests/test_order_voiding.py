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


class OrderVoidingTests(unittest.TestCase):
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
        self.active_staff = patch.object(
            application,
            "require_active_staff",
            return_value=({"staff_id": 7, "staff_name": "Casey"}, None),
        )
        self.active_staff.start()
        self.addCleanup(self.active_staff.stop)

    @patch.object(application, "supabase_request")
    @patch.object(application, "require_manager_authorization", return_value=None)
    def test_void_requires_scoped_manager_approval_and_calls_atomic_rpc(
        self,
        authorize,
        database,
    ):
        database.return_value = FakeResponse({
            "success": True,
            "order_id": 44,
            "transaction_id": 44,
            "status": "VOIDED",
            "inventory_restored": True,
        })

        response = self.client.post(
            "/api/orders/44/void",
            json={"reason": "Duplicate order"},
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["status"], "VOIDED")
        authorize.assert_called_once_with(
            "owner-id",
            "service-key",
            "order_void",
            consume=True,
            expected_context={
                "action": "void",
                "order_id": 44,
                "reason": "Duplicate order",
            },
        )
        self.assertEqual(database.call_args.args[:2], (
            "POST",
            "rpc/void_restaurant_order",
        ))
        self.assertEqual(database.call_args.kwargs["json_data"], {
            "p_user_id": "owner-id",
            "p_order_id": 44,
            "p_reason": "Duplicate order",
            "p_staff_id": 7,
            "p_staff_name": "Casey",
        })

    @patch.object(application, "supabase_request")
    @patch.object(application, "require_manager_authorization")
    def test_failed_manager_authorization_does_not_call_database(
        self,
        authorize,
        database,
    ):
        authorize.return_value = (
            {
                "detail": "Manager verification is required.",
                "code": "manager_auth_required",
            },
            403,
        )

        response = self.client.post(
            "/api/orders/44/void",
            json={"reason": "Duplicate order"},
        )

        self.assertEqual(response.status_code, 403)
        database.assert_not_called()
        self.assertEqual(
            authorize.call_args.kwargs["expected_context"]["order_id"],
            44,
        )

    @patch.object(application, "supabase_request")
    @patch.object(application, "require_manager_authorization")
    def test_reason_is_validated_before_authorization_or_database(
        self,
        authorize,
        database,
    ):
        response = self.client.post(
            "/api/orders/44/void",
            json={"reason": "  "},
        )

        self.assertEqual(response.status_code, 400)
        authorize.assert_not_called()
        database.assert_not_called()

    @patch.object(application, "supabase_request")
    @patch.object(application, "require_manager_authorization", return_value=None)
    def test_paid_order_refund_requirement_is_returned_without_success_shape(
        self,
        authorize,
        database,
    ):
        database.return_value = FakeResponse({
            "success": False,
            "code": "refund_required",
            "detail": "Process and record the refund or reversal first.",
        })

        response = self.client.post(
            "/api/orders/44/void",
            json={"reason": "Customer cancelled"},
        )

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json["code"], "refund_required")
        self.assertFalse(response.json["success"])


if __name__ == "__main__":
    unittest.main()
