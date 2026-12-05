import unittest
from unittest.mock import Mock, patch
import app as application
class OrderHistoryTests(unittest.TestCase):
    def setUp(self):
        application.app.config["SESSION_COOKIE_SECURE"] = False
        application.app.secret_key = "test-manager-session-secret"
        self.client = application.app.test_client()

    def authorize_dashboard(self):
        with self.client.session_transaction() as session:
            session["manager_authorizations"] = {
                "admin_dashboard": {
                    "expires_at": 4_102_444_800,
                    "pin_version": "version-1",
                }
            }

    @patch.object(application, 'require_backend_access', return_value=('owner', 'token', None))
    @patch.object(application, 'supabase_request')
    def test_history_includes_saved_relationships_and_all_pages(self, database, access):
        self.authorize_dashboard()
        manager_record = Mock(ok=True)
        manager_record.json.return_value = [{
            "pin_hash": "unused",
            "updated_at": "version-1",
        }]
        first = Mock(ok=True, headers={'Content-Range': '0-0/2'})
        first.json.return_value = [{'id': 2, 'order_items': [{'product_name': 'Lomi'}], 'payments': []}]
        second = Mock(ok=True, headers={'Content-Range': '1-1/2'})
        second.json.return_value = [{'id': 1, 'order_items': [], 'payments': []}]
        database.side_effect = [manager_record, first, second]
        response = self.client.get('/api/admin/orders')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json), 2)
        query = database.call_args_list[1].kwargs['params']
        self.assertIn('order_items(', query['select'])
        self.assertIn('payments(', query['select'])
        self.assertIn('created_at', query['select'])
        self.assertIn('confirmed_at', query['select'])
        self.assertEqual(query['user_id'], 'eq.owner')
        self.assertEqual(database.call_args_list[2].kwargs['params']['offset'], '1')

    @patch.object(application, 'require_backend_access', return_value=('owner', 'token', None))
    @patch.object(application, 'supabase_request')
    def test_operational_order_history_filters_by_created_at(self, database, access):
        response_data = Mock(ok=True, headers={'Content-Range': '0-0/1'})
        response_data.json.return_value = [{
            'id': 7,
            'order_number': '1029',
            'status': 'New',
            'created_at': '2026-12-05T00:00:00+00:00',
            'confirmed_at': '2026-12-05T00:00:00+00:00',
            'order_items': [{'product_name': 'Lomi'}],
            'payments': [],
            'kitchen_orders': [{'status': 'New'}],
        }]
        database.return_value = response_data

        response = self.client.get('/api/orders')

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json), 1)
        query = database.call_args.kwargs['params']
        self.assertIn('created_at', query['select'])
        self.assertIn('confirmed_at', query['select'])
        self.assertIn('created_at.gte.', query['or'])

    @patch.object(application, 'require_backend_access', return_value=('owner', 'token', None))
    @patch.object(application, 'supabase_request')
    def test_database_error_is_not_empty_history(self, database, access):
        self.authorize_dashboard()
        manager_record = Mock(ok=True)
        manager_record.json.return_value = [{
            "pin_hash": "unused",
            "updated_at": "version-1",
        }]
        database_error = Mock(ok=False, status_code=400)
        database_error.json.return_value = {
            'message': 'Relationship missing',
            'code': 'PGRST200',
        }
        database.side_effect = [manager_record, database_error]
        response = self.client.get('/api/admin/orders')
        self.assertGreaterEqual(response.status_code, 400)
        self.assertIn('Relationship missing', str(response.json))

if __name__ == '__main__':
    unittest.main()
