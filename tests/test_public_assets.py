import unittest

import app as application


class PublicAssetTests(unittest.TestCase):
    def setUp(self):
        application.app.config["TESTING"] = True
        self.client = application.app.test_client()

    def test_frontend_assets_are_served(self):
        for path in (
            "/",
            "/style.css",
            "/manager-auth.css",
            "/manager-auth.js",
            "/staff-verification-demo.html",
        ):
            with self.subTest(path=path):
                response = self.client.get(path)
                self.assertEqual(response.status_code, 200)
                response.close()

    def test_homepage_links_to_workspaces_and_keeps_admin_locked(self):
        response = self.client.get("/")
        self.assertEqual(response.status_code, 200)
        homepage = response.get_data(as_text=True)
        response.close()

        for marker in (
            'id="home"',
            'data-launch-interface="staff"',
            'data-launch-interface="kitchen"',
            'id="adminDashboardEntry"',
            'id="staffWorkspaceNav"',
            'id="kitchenWorkspaceNav"',
            'id="adminWorkspaceNav"',
            'id="managerAccessMessage"',
            'id="managerAuthModal"',
            'id="managerAuthCaptcha"',
            'id="managerPinChangeForm"',
        ):
            with self.subTest(marker=marker):
                self.assertIn(marker, homepage)

        self.assertNotIn('id="interfaceRoleSelect"', homepage)

        for page_id in (
            "pos",
            "orders",
            "products",
            "kitchen",
            "dashboard",
            "inventory",
            "reports",
            "settings",
        ):
            with self.subTest(page_id=page_id):
                self.assertIn(f'id="{page_id}"', homepage)

        self.assertIn('href="/staff-verification-demo.html"', homepage)
        self.assertIn("Open staff verification", homepage)
        self.assertNotIn('id="movementAdminPin"', homepage)
        demo_response = self.client.get("/staff-verification-demo.html")
        self.assertIn(
            'src="manager-auth.js"',
            demo_response.get_data(as_text=True),
        )
        demo_response.close()

    def test_statutory_discount_controls_are_inside_payment_checkout(self):
        response = self.client.get("/")
        self.assertEqual(response.status_code, 200)
        homepage = response.get_data(as_text=True)
        response.close()

        payment_start = homepage.index('id="paymentModal"')
        payment_end = homepage.index('id="receiptModal"', payment_start)
        inventory_start = homepage.index('id="inventoryEditorModal"')
        inventory_end = homepage.index('id="settingsSavedToast"', inventory_start)

        self.assertIn('id="checkoutDiscountTitle"', homepage[payment_start:payment_end])
        self.assertIn('id="checkoutOriginalSubtotal"', homepage[payment_start:payment_end])
        self.assertIn('id="checkoutVatAmount"', homepage[payment_start:payment_end])
        self.assertNotIn('id="checkoutDiscountTitle"', homepage[inventory_start:inventory_end])

    def test_order_void_flow_has_reason_and_manager_pin_entry_point(self):
        response = self.client.get("/")
        homepage = response.get_data(as_text=True)
        response.close()

        self.assertIn('id="voidOrderModal"', homepage)
        self.assertIn('id="voidOrderReason"', homepage)
        self.assertIn('id="voidOrderForm"', homepage)
        self.assertIn("Continue to Manager PIN", homepage)
        self.assertIn("paid orders must be refunded or reversed separately first", homepage.lower())

    def test_server_and_private_files_are_not_served(self):
        for path in ("/app.py", "/requirements.txt", "/.env", "/.git/config"):
            with self.subTest(path=path):
                response = self.client.get(path)
                self.assertEqual(response.status_code, 404)
                response.close()


if __name__ == "__main__":
    unittest.main()
