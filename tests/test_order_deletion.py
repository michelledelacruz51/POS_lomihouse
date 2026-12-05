import unittest
from unittest.mock import Mock, patch

import app as application


class OrderDeletionTests(unittest.TestCase):
    def setUp(self):
        application.app.config["TESTING"] = True
        self.client = application.app.test_client()
        self.manager_authorization = patch.object(
            application,
            "require_manager_authorization",
            return_value=None,
        )
        self.manager_authorization.start()
        self.addCleanup(self.manager_authorization.stop)
        self.active_staff = patch.object(
            application,
            "require_active_staff",
            return_value=({"staff_id": 7, "staff_name": "Casey"}, None),
        )
        self.active_staff.start()
        self.addCleanup(self.active_staff.stop)

    @patch.object(application, 'require_backend_access', return_value=('owner', 'token', None))
    @patch.object(application, 'supabase_request')
    def test_unconfirmed_order_is_deleted_for_the_owner(self, database, access):
        lookup = Mock(ok=True)
        lookup.json.return_value = [{'id': 7, 'inventory_deducted': False}]
        deletion = Mock(ok=True)
        database.side_effect = [lookup, deletion]

        response = self.client.delete('/api/orders/7')

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json['success'])
        delete_kwargs = database.call_args_list[1].kwargs
        self.assertEqual(database.call_args_list[1].args[:2], ('DELETE', 'orders'))
        self.assertEqual(delete_kwargs['params']['id'], 'eq.7')
        self.assertEqual(delete_kwargs['params']['user_id'], 'eq.owner')
        self.assertEqual(delete_kwargs['params']['inventory_deducted'], 'eq.false')

    @patch.object(application, 'require_backend_access', return_value=('owner', 'token', None))
    @patch.object(application, 'supabase_request')
    def test_confirmed_order_is_kept_for_audit(self, database, access):
        lookup = Mock(ok=True)
        lookup.json.return_value = [{'id': 7, 'inventory_deducted': True}]
        database.return_value = lookup

        response = self.client.delete('/api/orders/7')

        self.assertEqual(response.status_code, 409)
        self.assertIn('audit', response.json['detail'])
        self.assertEqual(database.call_count, 1)

    @patch.object(application, 'require_backend_access', return_value=('owner', 'token', None))
    @patch.object(application, 'supabase_request')
    def test_missing_order_returns_not_found(self, database, access):
        lookup = Mock(ok=True)
        lookup.json.return_value = []
        database.return_value = lookup

        response = self.client.delete('/api/orders/7')

        self.assertEqual(response.status_code, 404)
        self.assertEqual(database.call_count, 1)

    @patch.object(application, 'require_backend_access', return_value=('owner', 'token', None))
    @patch.object(application, 'supabase_request')
    def test_database_error_is_surfaced(self, database, access):
        lookup = Mock(ok=False, status_code=400)
        lookup.json.return_value = {'message': 'Order lookup failed'}
        database.return_value = lookup

        response = self.client.delete('/api/orders/7')

        self.assertEqual(response.status_code, 400)
        self.assertIn('Order lookup failed', str(response.json))


if __name__ == '__main__':
    unittest.main()
