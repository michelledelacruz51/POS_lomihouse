import hashlib
import hmac
import json
import unittest
import uuid
from unittest.mock import call, patch

import app as application


class FakeResponse:
    def __init__(self, data=None, status_code=200):
        self.data = data
        self.status_code = status_code
        self.ok = status_code < 400
        self.text = ""
        self.reason = "OK"

    def json(self):
        return self.data


class StaffIdentityRegistrationTests(unittest.TestCase):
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
        self.manager_authorization = patch.object(
            application,
            "require_manager_authorization",
            return_value=None,
        )
        self.manager_authorization.start()
        self.addCleanup(self.manager_authorization.stop)

    def test_staff_creation_rejects_client_claimed_verification(self):
        with patch.object(application, "supabase_request") as supabase_request:
            response = self.client.post(
                "/api/staff",
                json={
                    "staff_name": "Jordan Lee",
                    "role": "Cashier",
                    "contact_information": "jordan@example.com",
                    "employment_status": "Active",
                    "face_verification_status": "Verified",
                    "face_verification_date": "2026-11-28T12:00:00+00:00",
                },
            )

        self.assertEqual(response.status_code, 400)
        self.assertIn("provider verification", response.json["detail"])
        supabase_request.assert_not_called()

    def test_staff_creation_requires_server_confirmed_and_reviewed_result(self):
        external_id = str(uuid.uuid4())
        pending = {
            "external_user_id": external_id,
            "status": "Pending Review",
            "sumsub_applicant_id": "sumsub-applicant",
            "detected_id_type": None,
            "verified_at": None,
            "manager_reviewed_at": None,
        }
        with patch.object(
            application,
            "supabase_request",
            return_value=FakeResponse([pending]),
        ) as supabase_request:
            response = self.client.post(
                "/api/staff",
                json=self.staff_payload(external_id),
            )

        self.assertEqual(response.status_code, 409)
        self.assertIn("provider verification", response.json["detail"])
        self.assertEqual(supabase_request.call_count, 1)

    def test_verified_staff_is_created_using_provider_document_type(self):
        external_id = str(uuid.uuid4())
        verification = {
            "external_user_id": external_id,
            "status": "Verified",
            "sumsub_applicant_id": "sumsub-applicant",
            "detected_id_type": "PHL_ID_CARD",
            "verified_at": "2026-12-04T01:00:00+00:00",
            "manager_reviewed_at": "2026-12-04T01:01:00+00:00",
        }
        saved = {"id": 14, "name": "Jordan Lee"}
        with patch.object(
            application,
            "supabase_request",
            side_effect=[
                FakeResponse([verification]),
                FakeResponse([]),
                FakeResponse([saved], status_code=201),
            ],
        ) as supabase_request:
            response = self.client.post(
                "/api/staff",
                json=self.staff_payload(external_id),
            )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json, [saved])
        request = supabase_request.call_args_list[2]
        self.assertEqual(request.args[:2], ("POST", "staff"))
        saved_staff = request.kwargs["json_data"]
        self.assertEqual(saved_staff["valid_id_type"], "PHL_ID_CARD")
        self.assertIsNone(saved_staff["valid_id_reference"])
        self.assertEqual(saved_staff["identity_provider_reference"], external_id)
        self.assertEqual(saved_staff["face_verification_status"], "Verified")
        self.assertEqual(saved_staff["face_verification_date"], verification["verified_at"])

    def test_staff_creation_does_not_reuse_an_identity_session(self):
        external_id = str(uuid.uuid4())
        verification = {
            "external_user_id": external_id,
            "status": "Verified",
            "sumsub_applicant_id": "sumsubapplicant",
            "detected_id_type": "PHL_ID_CARD",
            "verified_at": "2026-12-04T01:00:00+00:00",
            "manager_reviewed_at": "2026-12-04T01:01:00+00:00",
        }
        with patch.object(
            application,
            "supabase_request",
            side_effect=[
                FakeResponse([verification]),
                FakeResponse([{"id": 14}]),
            ],
        ) as supabase_request:
            response = self.client.post(
                "/api/staff",
                json=self.staff_payload(external_id),
            )

        self.assertEqual(response.status_code, 409)
        self.assertEqual(
            response.json["code"],
            "identity_verification_already_used",
        )
        self.assertEqual(supabase_request.call_count, 2)

    def test_session_requires_affirmative_consent(self):
        with patch.object(application, "sumsub_api_request") as sumsub_request, \
                patch.object(application, "supabase_request") as supabase_request:
            response = self.client.post(
                "/api/staff/identity/sessions",
                json={"privacy_consent": False},
            )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json["code"], "identity_consent_required")
        sumsub_request.assert_not_called()
        supabase_request.assert_not_called()

    def test_session_returns_only_short_lived_provider_access_token(self):
        with patch.multiple(
            application,
            SUMSUB_APP_TOKEN="server-app-token",
            SUMSUB_SECRET_KEY="server-secret",
            SUMSUB_LEVEL_NAME="staff-phl",
            SUMSUB_API_BASE_URL="https://api.sumsub.com",
        ), patch.object(
            application,
            "sumsub_api_request",
            return_value=FakeResponse({"token": "short-lived-sdk-token"}),
        ) as sumsub_request, patch.object(
            application,
            "supabase_request",
            return_value=FakeResponse([], status_code=201),
        ) as supabase_request:
            response = self.client.post(
                "/api/staff/identity/sessions",
                json={"privacy_consent": True},
            )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json["access_token"], "short-lived-sdk-token")
        self.assertNotIn("server-app-token", response.get_data(as_text=True))
        self.assertNotIn("server-secret", response.get_data(as_text=True))
        request_args = sumsub_request.call_args
        self.assertEqual(request_args.args[:2], ("POST", "/resources/accessTokens/sdk"))
        self.assertEqual(request_args.kwargs["body"]["levelName"], "staff-phl")
        self.assertEqual(request_args.kwargs["body"]["ttlInSecs"], 600)
        self.assertEqual(supabase_request.call_args.args[:2], (
            "POST",
            "staff_identity_verifications",
        ))

    def test_webhook_rejects_invalid_signature(self):
        with patch.multiple(
            application,
            SUMSUB_APP_TOKEN="server-app-token",
            SUMSUB_SECRET_KEY="server-secret",
            SUMSUB_LEVEL_NAME="staff-phl",
            SUMSUB_WEBHOOK_SECRET="webhook-secret",
            SUMSUB_API_BASE_URL="https://api.sumsub.com",
        ), patch.object(application, "supabase_request") as supabase_request:
            response = self.client.post(
                "/api/sumsub/webhook",
                data=b'{"type":"applicantReviewed"}',
                content_type="application/json",
                headers={
                    "X-Payload-Digest-Alg": "HMAC_SHA256_HEX",
                    "X-Payload-Digest": "invalid",
                },
            )

        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json["code"], "sumsub_webhook_signature_invalid")
        supabase_request.assert_not_called()

    def test_signed_green_webhook_is_the_only_approval_source(self):
        external_id = str(uuid.uuid4())
        payload = {
            "externalUserId": external_id,
            "applicantId": "sumsub-applicant",
            "levelName": "staff-phl",
            "type": "applicantReviewed",
            "reviewStatus": "completed",
            "reviewResult": {"reviewAnswer": "GREEN"},
            "createdAtMs": 1796347782500,
        }
        raw_body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        signature = hmac.new(
            b"webhook-secret",
            raw_body,
            hashlib.sha256,
        ).hexdigest()
        with patch.multiple(
            application,
            SUMSUB_APP_TOKEN="server-app-token",
            SUMSUB_SECRET_KEY="server-secret",
            SUMSUB_LEVEL_NAME="staff-phl",
            SUMSUB_WEBHOOK_SECRET="webhook-secret",
            SUMSUB_API_BASE_URL="https://api.sumsub.com",
        ), patch.object(
            application,
            "supabase_request",
            side_effect=[
                FakeResponse([{
                    "external_user_id": external_id,
                    "status": "Pending Review",
                }]),
                FakeResponse([]),
            ],
        ) as supabase_request:
            response = self.client.post(
                "/api/sumsub/webhook",
                data=raw_body,
                content_type="application/json",
                headers={
                    "X-Payload-Digest-Alg": "HMAC_SHA256_HEX",
                    "X-Payload-Digest": signature,
                },
            )

        self.assertEqual(response.status_code, 200)
        update = supabase_request.call_args_list[1]
        self.assertEqual(update.args[:2], ("PATCH", "staff_identity_verifications"))
        self.assertEqual(update.kwargs["json_data"]["status"], "Verified")
        self.assertEqual(
            update.kwargs["json_data"]["sumsub_applicant_id"],
            "sumsub-applicant",
        )
        self.assertIsNotNone(update.kwargs["json_data"]["provider_event_at"])

    def test_staff_deletion_removes_provider_and_database_records(self):
        external_id = str(uuid.uuid4())
        with patch.multiple(
            application,
            SUMSUB_APP_TOKEN="server-app-token",
            SUMSUB_SECRET_KEY="server-secret",
            SUMSUB_LEVEL_NAME="staff-phl",
            SUMSUB_API_BASE_URL="https://api.sumsub.com",
        ), patch.object(
            application,
            "supabase_request",
            side_effect=[
                FakeResponse([{"identity_provider_reference": external_id}]),
                FakeResponse([{
                    "external_user_id": external_id,
                    "sumsub_applicant_id": "sumsub-applicant",
                }]),
                FakeResponse(status_code=204),
                FakeResponse(status_code=204),
            ],
        ) as supabase_request, patch.object(
            application,
            "sumsub_api_request",
            return_value=FakeResponse(status_code=204),
        ) as sumsub_request:
            response = self.client.delete("/api/staff/14")

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json["success"])
        sumsub_request.assert_called_once_with(
            "DELETE",
            "/resources/applicants/sumsub-applicant",
        )
        self.assertEqual(
            [call.args[:2] for call in supabase_request.call_args_list],
            [
                ("GET", "staff"),
                ("GET", "staff_identity_verifications"),
                ("DELETE", "staff_identity_verifications"),
                ("DELETE", "staff"),
            ],
        )

    def test_staff_deletion_does_not_remove_database_record_if_sumsub_fails(self):
        external_id = str(uuid.uuid4())
        with patch.multiple(
            application,
            SUMSUB_APP_TOKEN="server-app-token",
            SUMSUB_SECRET_KEY="server-secret",
            SUMSUB_LEVEL_NAME="staff-phl",
            SUMSUB_API_BASE_URL="https://api.sumsub.com",
        ), patch.object(
            application,
            "supabase_request",
            side_effect=[
                FakeResponse([{"identity_provider_reference": external_id}]),
                FakeResponse([{
                    "external_user_id": external_id,
                    "sumsub_applicant_id": "sumsub-applicant",
                }]),
            ],
        ) as supabase_request, patch.object(
            application,
            "sumsub_api_request",
            return_value=FakeResponse(status_code=403),
        ):
            response = self.client.delete("/api/staff/14")

        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json["code"], "sumsub_deletion_failed")
        self.assertEqual(supabase_request.call_count, 2)

    def test_provider_details_are_minimized_for_manager_review(self):
        external_id = str(uuid.uuid4())
        verification = {
            "external_user_id": external_id,
            "status": "Verified",
            "sumsub_applicant_id": "sumsub-applicant",
            "detected_id_type": None,
            "verified_at": "2026-12-04T01:00:00+00:00",
            "manager_reviewed_at": None,
        }
        applicant = {
            "info": {
                "firstName": "Jordan",
                "lastName": "Lee",
                "dob": "1998-05-01",
            },
            "idDocs": [{
                "idDocType": "PHL_ID_CARD",
                "country": "PHL",
                "number": "DO-NOT-RETURN",
            }],
        }
        with patch.multiple(
            application,
            SUMSUB_APP_TOKEN="server-app-token",
            SUMSUB_SECRET_KEY="server-secret",
            SUMSUB_LEVEL_NAME="staff-phl",
            SUMSUB_API_BASE_URL="https://api.sumsub.com",
        ), patch.object(
            application,
            "supabase_request",
            side_effect=[
                FakeResponse([verification]),
                FakeResponse([]),
            ],
        ), patch.object(
            application,
            "sumsub_api_request",
            return_value=FakeResponse(applicant),
        ):
            response = self.client.get(
                f"/api/staff/identity/sessions/{external_id}"
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["detected_id_type"], "PHL_ID_CARD")
        self.assertEqual(
            response.json["extracted_information"]["name"],
            "Jordan Lee",
        )
        self.assertNotIn("DO-NOT-RETURN", response.get_data(as_text=True))

    def staff_payload(self, external_id):
        return {
            "staff_name": "Jordan Lee",
            "role": "Cashier",
            "contact_information": "jordan@example.com",
            "employment_status": "Active",
            "identity_verification_id": external_id,
        }


if __name__ == "__main__":
    unittest.main()
