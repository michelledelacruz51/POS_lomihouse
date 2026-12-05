import unittest
from unittest.mock import Mock, patch

import app as application


class StatutoryDiscountTests(unittest.TestCase):
    def setUp(self):
        self.products = {
            1: {
                "id": 1,
                "name": "Lomi",
                "price": "112.00",
                "active": True,
                "discount_eligible": True,
            },
            2: {
                "id": 2,
                "name": "Soft drink",
                "price": "112.00",
                "active": True,
                "discount_eligible": False,
            },
        }

    def beneficiary(self, discount_type, reference, allocations):
        return {
            "type": discount_type,
            "name": "Cardholder",
            "id_type": "Government ID",
            "id_reference": reference,
            "allocations": allocations,
        }

    def test_vat_inclusive_prices_are_allocated_per_cardholder(self):
        result = application.calculate_statutory_discounts(
            [
                {"product_id": 1, "price": "1.00", "quantity": 2},
                {"product_id": 2, "price": "1.00", "quantity": 1},
            ],
            [
                self.beneficiary(
                    "SC",
                    "SC-1234",
                    [{"product_id": 1, "quantity": 1}],
                ),
                self.beneficiary(
                    "PWD",
                    "PWD-5678",
                    [{"product_id": 1, "quantity": 1}],
                ),
            ],
            self.products,
            "25.00",
        )

        self.assertEqual(result["subtotal_before_discount"], "336.00")
        self.assertEqual(result["vat_exempt_sales"], "200.00")
        self.assertEqual(result["vat_removed"], "24.00")
        self.assertEqual(result["vat_amount"], "12.00")
        self.assertEqual(result["senior_discount_amount"], "20.00")
        self.assertEqual(result["pwd_discount_amount"], "20.00")
        self.assertEqual(result["discount_type"], "Mixed")
        self.assertEqual(result["total"], "297.00")
        self.assertEqual(result["items"][0]["price"], "112.00")
        self.assertEqual(result["discount_details"][0]["reference_masked"], "****1234")

    def test_duplicate_card_reference_is_rejected(self):
        beneficiaries = [
            self.beneficiary("SC", "SC-1234", [{"product_id": 1, "quantity": 1}]),
            self.beneficiary("SC", "sc 1234", [{"product_id": 1, "quantity": 1}]),
        ]

        with self.assertRaisesRegex(ValueError, "cannot be applied more than once"):
            application.calculate_statutory_discounts(
                [{"product_id": 1, "price": "112.00", "quantity": 2}],
                beneficiaries,
                self.products,
                0,
            )

    def test_allocations_cannot_exceed_quantity_or_use_ineligible_products(self):
        beneficiaries = [
            self.beneficiary("SC", "SC-1234", [{"product_id": 1, "quantity": 1}]),
            self.beneficiary("PWD", "PWD-5678", [{"product_id": 1, "quantity": 1}]),
        ]
        with self.assertRaisesRegex(ValueError, "cannot exceed"):
            application.calculate_statutory_discounts(
                [{"product_id": 1, "price": "112.00", "quantity": 1}],
                beneficiaries,
                self.products,
                0,
            )

        ineligible_beneficiary = self.beneficiary(
            "SC",
            "SC-9999",
            [{"product_id": 2, "quantity": 1}],
        )
        with self.assertRaisesRegex(ValueError, "not configured as eligible"):
            application.calculate_statutory_discounts(
                [{"product_id": 2, "price": "112.00", "quantity": 1}],
                [ineligible_beneficiary],
                self.products,
                0,
            )

    @patch.object(
        application,
        "require_active_staff",
        return_value=({"staff_id": 7, "staff_name": "Casey"}, None),
    )
    @patch.object(
        application,
        "require_backend_access",
        return_value=("owner", "token", None),
    )
    @patch.object(application, "supabase_request")
    def test_confirmation_reprices_items_and_sends_only_masked_reference(
        self,
        database,
        access,
        staff,
    ):
        product_response = Mock(ok=True)
        product_response.json.return_value = [self.products[1]]
        confirmation_response = Mock(ok=True)
        confirmation_response.json.return_value = {
            "success": True,
            "order_id": 81,
        }
        database.side_effect = [product_response, confirmation_response]
        client = application.app.test_client()

        response = client.post(
            "/api/orders/confirm",
            json={
                "items": [
                    {
                        "product_id": 1,
                        "product_name": "Untrusted name",
                        "price": "1.00",
                        "quantity": 1,
                    }
                ],
                "order_type": "Dine-in",
                "delivery_fee": 100,
                "total": "1.00",
                "discount_beneficiaries": [
                    self.beneficiary(
                        "SC",
                        "SC-1234",
                        [{"product_id": 1, "quantity": 1}],
                    )
                ],
            },
        )

        self.assertEqual(response.status_code, 200)
        sent_order = database.call_args_list[1].kwargs["json_data"]["p_order"]
        self.assertEqual(sent_order["items"][0]["price"], "112.00")
        self.assertEqual(sent_order["items"][0]["product_name"], "Lomi")
        self.assertEqual(sent_order["total"], "80.00")
        self.assertEqual(sent_order["discount_details"][0]["reference_masked"], "****1234")
        self.assertNotIn("id_reference", sent_order["discount_details"][0])
        self.assertNotIn("SC-1234", str(sent_order))
        self.assertEqual(sent_order["staff_id"], 7)
        self.assertEqual(sent_order["staff_name"], "Casey")


if __name__ == "__main__":
    unittest.main()
