from flask import (
    Flask,
    abort,
    jsonify,
    request,
    send_from_directory,
    session,
)
from werkzeug.exceptions import HTTPException
from dotenv import load_dotenv
from werkzeug.security import check_password_hash, generate_password_hash
import requests
import os
import secrets
import hashlib
import hmac
import json
import time
import uuid
import re
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

load_dotenv()

app = Flask(__name__, static_folder=None)
app.secret_key = os.getenv("FLASK_SECRET_KEY", "").strip() or None
app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Strict",
    SESSION_COOKIE_SECURE=os.getenv(
        "SESSION_COOKIE_SECURE", "true"
    ).strip().lower() in ("1", "true", "yes"),
    PERMANENT_SESSION_LIFETIME=timedelta(hours=12),
)


@app.after_request
def prevent_sensitive_response_caching(response):
    sensitive_paths = (
        "/admin",
        "/api/admin/",
        "/api/orders",
        "/api/inventory",
        "/api/manager/",
        "/api/staff/identity/",
    )
    if any(
        request.path == path or request.path.startswith(path)
        for path in sensitive_paths
    ):
        response.headers["Cache-Control"] = "no-store"
    return response


PROJECT_ROOT = os.path.dirname(os.path.abspath(__file__))
# Statuses the POS frontend can send. Anything else is rejected so a
# tampered client cannot write arbitrary strings into the orders table.
ALLOWED_ORDER_STATUSES = {
    "New",
    "Preparing",
    "Ready for Pickup",
    "Ready for Dispatch",
    "Out for Delivery",
    "Completed",
    "Delivered",
}

ALLOWED_ORDER_TYPES = {
    "Dine-In",
    "Take-Out",
    "Delivery",
}

PUBLIC_FILE_EXTENSIONS = {
    ".css",
    ".gif",
    ".html",
    ".ico",
    ".jpeg",
    ".jpg",
    ".js",
    ".png",
    ".svg",
    ".webp",
    ".woff",
    ".woff2",
}

SUPABASE_URL = os.getenv("SUPABASE_URL", "").strip()
SUPABASE_SERVICE_ROLE_KEY = os.getenv(
    "SUPABASE_SERVICE_ROLE_KEY", ""
).strip()
SUPABASE_OWNER_ID = os.getenv("SUPABASE_OWNER_ID", "").strip()
RECAPTCHA_SITE_KEY = os.getenv("RECAPTCHA_SITE_KEY", "").strip()
RECAPTCHA_SECRET_KEY = os.getenv("RECAPTCHA_SECRET_KEY", "").strip()
RECAPTCHA_ALLOWED_HOSTNAME = os.getenv(
    "RECAPTCHA_ALLOWED_HOSTNAME", ""
).strip().lower()
SUMSUB_APP_TOKEN = os.getenv("SUMSUB_APP_TOKEN", "").strip()
SUMSUB_SECRET_KEY = os.getenv("SUMSUB_SECRET_KEY", "").strip()
SUMSUB_LEVEL_NAME = os.getenv("SUMSUB_LEVEL_NAME", "").strip()
SUMSUB_WEBHOOK_SECRET = os.getenv("SUMSUB_WEBHOOK_SECRET", "").strip()
SUMSUB_API_BASE_URL = os.getenv(
    "SUMSUB_API_BASE_URL", "https://api.sumsub.com"
).strip().rstrip("/")
SUMSUB_WEBHOOK_DIGESTS = {
    "HMAC_SHA256_HEX": "sha256",
    "HMAC_SHA512_HEX": "sha512",
}
STAFF_IDENTITY_CONSENT_VERSION = "v2"
MANAGER_PIN_HASH_METHOD = "pbkdf2:sha256:600000"
MANAGER_PIN_MIN_LENGTH = 8
MANAGER_PIN_MAX_LENGTH = 12
MANAGER_AUTH_OPERATIONS = {
    "admin_dashboard",
    "staff_clock_in",
    "staff_clock_out",
    "order_void",
    "restricted_discount",
    "inventory_adjustment",
    "staff_management",
    "manager_pin_change",
}
MANAGER_AUTH_ATTEMPT_LIMIT = 5
MANAGER_AUTH_ATTEMPT_WINDOW = timedelta(minutes=15)
MANAGER_AUTH_GRANT_LIFETIME = timedelta(minutes=15)

def supabase_headers(token):
    return {
        "apikey": SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
    }


def supabase_request(
    method,
    path,
    token,
    params=None,
    json_data=None,
    headers=None,
):
    url = f"{SUPABASE_URL}/rest/v1/{path}"

    request_headers = supabase_headers(token)

    if headers:
        request_headers.update(headers)

    return requests.request(
        method=method,
        url=url,
        headers=request_headers,
        params=params,
        json=json_data,
        timeout=15,
    )


def sumsub_configuration_error(webhook=False):
    missing = [
        name for name, value in (
            ("SUMSUB_APP_TOKEN", SUMSUB_APP_TOKEN),
            ("SUMSUB_SECRET_KEY", SUMSUB_SECRET_KEY),
            ("SUMSUB_LEVEL_NAME", SUMSUB_LEVEL_NAME),
        )
        if not value
    ]
    if webhook and not SUMSUB_WEBHOOK_SECRET:
        missing.append("SUMSUB_WEBHOOK_SECRET")
    if not SUMSUB_API_BASE_URL.startswith("https://"):
        missing.append("SUMSUB_API_BASE_URL (must use HTTPS)")
    if missing:
        return jsonify({
            "detail": (
                "Sumsub identity verification is not configured on the server. "
                f"Configure: {', '.join(missing)}."
            ),
            "code": "sumsub_unavailable",
        }), 503
    return None


def sumsub_api_request(method, path, body=None):
    body_text = (
        json.dumps(body, separators=(",", ":"), ensure_ascii=False)
        if body is not None
        else ""
    )
    timestamp = str(int(time.time()))
    signature_payload = (
        timestamp + method.upper() + path + body_text
    ).encode("utf-8")
    signature = hmac.new(
        SUMSUB_SECRET_KEY.encode("utf-8"),
        signature_payload,
        hashlib.sha256,
    ).hexdigest()
    headers = {
        "X-App-Token": SUMSUB_APP_TOKEN,
        "X-App-Access-Ts": timestamp,
        "X-App-Access-Sig": signature,
        "Accept": "application/json",
    }
    if body is not None:
        headers["Content-Type"] = "application/json"
    return requests.request(
        method=method.upper(),
        url=f"{SUMSUB_API_BASE_URL}{path}",
        headers=headers,
        data=body_text if body is not None else None,
        timeout=20,
    )


def verify_sumsub_webhook_digest(raw_body):
    if not SUMSUB_WEBHOOK_SECRET:
        return False
    algorithm = request.headers.get("X-Payload-Digest-Alg", "").upper()
    digest_name = SUMSUB_WEBHOOK_DIGESTS.get(algorithm)
    supplied_digest = request.headers.get("X-Payload-Digest", "").lower()
    if not digest_name or not supplied_digest:
        return False
    expected_digest = hmac.new(
        SUMSUB_WEBHOOK_SECRET.encode("utf-8"),
        raw_body,
        getattr(hashlib, digest_name),
    ).hexdigest()
    return hmac.compare_digest(supplied_digest, expected_digest)


def parse_non_negative_number(value):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None

    if number < 0 or number != number:
        return None

    return number


MONEY_CENT = Decimal("0.01")
VAT_RATE = Decimal("0.12")
STATUTORY_DISCOUNT_RATE = Decimal("0.20")


def money_amount(value):
    return Decimal(str(value)).quantize(MONEY_CENT, rounding=ROUND_HALF_UP)


def calculate_statutory_discounts(items, beneficiaries, products_by_id, delivery_fee):
    if not isinstance(items, list) or not items:
        raise ValueError("Add at least one product before applying a discount.")
    if not isinstance(beneficiaries, list) or not beneficiaries:
        raise ValueError("Add at least one eligible cardholder.")

    normalized_items = []
    item_by_product_id = {}
    subtotal = Decimal("0.00")
    for item in items:
        if not isinstance(item, dict):
            raise ValueError("The order contains an invalid product.")
        product_id = item.get("product_id")
        if isinstance(product_id, bool):
            raise ValueError("Refresh the menu and select the products again.")
        try:
            product_id = int(product_id)
        except (TypeError, ValueError):
            raise ValueError(
                "Refresh the menu before applying a statutory discount."
            ) from None
        if product_id < 1:
            raise ValueError("Refresh the menu and select the products again.")
        product = products_by_id.get(product_id)
        if not product:
            raise ValueError(
                "A product in this order is unavailable. Refresh the menu and try again."
            )
        try:
            quantity = int(item.get("quantity"))
        except (TypeError, ValueError):
            raise ValueError("The order contains an invalid product quantity.") from None
        if quantity < 1 or str(quantity) != str(item.get("quantity")):
            raise ValueError("The order contains an invalid product quantity.")
        if product_id in item_by_product_id:
            raise ValueError("Remove duplicate product lines before applying a discount.")
        try:
            price = money_amount(product["price"])
        except (InvalidOperation, TypeError, ValueError, KeyError):
            raise ValueError("A product has an invalid database price.") from None
        if price < 0:
            raise ValueError("A product has an invalid database price.")

        normalized = {
            **item,
            "product_id": product_id,
            "product_name": str(product.get("name") or ""),
            "price": str(price),
            "quantity": quantity,
        }
        normalized_items.append(normalized)
        item_by_product_id[product_id] = {
            "product": product,
            "quantity": quantity,
            "price": price,
            "allocated": 0,
        }
        subtotal += price * quantity

    details = []
    seen_references = set()
    beneficiary_types = set()
    type_totals = {"SC": Decimal("0.00"), "PWD": Decimal("0.00")}
    qualified_gross = Decimal("0.00")
    vat_exempt_sales = Decimal("0.00")
    vat_removed = Decimal("0.00")

    for beneficiary in beneficiaries:
        if not isinstance(beneficiary, dict):
            raise ValueError("Enter valid details for each eligible cardholder.")
        discount_type = str(beneficiary.get("type") or "").upper()
        if discount_type not in type_totals:
            raise ValueError("Choose Senior Citizen or PWD for each cardholder.")
        beneficiary_types.add(discount_type)

        name = str(beneficiary.get("name") or "").strip()
        id_type = str(beneficiary.get("id_type") or "").strip()
        reference = str(beneficiary.get("id_reference") or "").strip()
        if not name or len(name) > 120:
            raise ValueError("Enter the cardholder's name (up to 120 characters).")
        if not id_type or len(id_type) > 60:
            raise ValueError("Enter the type of eligibility ID (up to 60 characters).")
        if len(reference) > 80:
            raise ValueError("The ID/reference number is too long.")

        normalized_reference = re.sub(r"[^A-Z0-9]", "", reference.upper())
        if len(normalized_reference) < 4:
            raise ValueError("Enter a valid ID/reference number.")
        reference_digest = hashlib.sha256(
            normalized_reference.encode("utf-8")
        ).hexdigest()
        if reference_digest in seen_references:
            raise ValueError(
                "The same eligibility ID cannot be applied more than once to one order."
            )
        seen_references.add(reference_digest)

        allocations = beneficiary.get("allocations")
        if not isinstance(allocations, list) or not allocations:
            raise ValueError(
                f"Select the eligible items consumed by {name}."
            )

        beneficiary_gross = Decimal("0.00")
        beneficiary_items = []
        seen_allocations = set()
        for allocation in allocations:
            if not isinstance(allocation, dict):
                raise ValueError("An eligible item allocation is invalid.")
            try:
                product_id = int(allocation.get("product_id"))
                quantity = int(allocation.get("quantity"))
            except (TypeError, ValueError):
                raise ValueError("An eligible item allocation is invalid.") from None
            if (
                isinstance(allocation.get("product_id"), bool)
                or isinstance(allocation.get("quantity"), bool)
                or quantity < 1
                or str(quantity) != str(allocation.get("quantity"))
            ):
                raise ValueError("An eligible item allocation is invalid.")
            if product_id < 1:
                raise ValueError("An eligible item allocation is invalid.")
            if product_id in seen_allocations:
                raise ValueError("An item may be allocated only once per cardholder.")
            seen_allocations.add(product_id)

            order_item = item_by_product_id.get(product_id)
            if not order_item:
                raise ValueError(
                    "A discounted item must be part of the current order."
                )
            if order_item["product"].get("discount_eligible") is not True:
                raise ValueError(
                    "A selected product is not configured as eligible for statutory discounts."
                )
            if order_item["allocated"] + quantity > order_item["quantity"]:
                raise ValueError(
                    "Discounted quantities cannot exceed the quantities ordered."
                )

            order_item["allocated"] += quantity
            gross = order_item["price"] * quantity
            beneficiary_gross += gross
            beneficiary_items.append({
                "product_id": product_id,
                "product_name": str(order_item["product"].get("name") or ""),
                "quantity": quantity,
                "gross_amount": str(money_amount(gross)),
            })

        exempt_sales = money_amount(
            beneficiary_gross / (Decimal("1.00") + VAT_RATE)
        )
        discount = money_amount(exempt_sales * STATUTORY_DISCOUNT_RATE)
        removed_vat = money_amount(beneficiary_gross - exempt_sales)
        qualified_gross += beneficiary_gross
        vat_exempt_sales += exempt_sales
        vat_removed += removed_vat
        type_totals[discount_type] += discount
        details.append({
            "type": discount_type,
            "beneficiary_name": name,
            "id_type": id_type,
            "reference_masked": f"****{normalized_reference[-4:]}",
            "items": beneficiary_items,
            "vat_exempt_sales": str(exempt_sales),
            "vat_removed": str(removed_vat),
            "discount_amount": str(discount),
        })

    discount_total = money_amount(sum(type_totals.values()))
    vat_amount = money_amount(
        (subtotal - qualified_gross)
        * VAT_RATE
        / (Decimal("1.00") + VAT_RATE)
    )
    fee = money_amount(delivery_fee)
    total = money_amount(subtotal - vat_removed - discount_total + fee)
    if total < 0:
        raise ValueError("The calculated order total is invalid.")

    return {
        "items": normalized_items,
        "subtotal_before_discount": str(money_amount(subtotal)),
        "discount_type": (
            "Mixed" if len(beneficiary_types) > 1
            else next(iter(beneficiary_types))
        ),
        "discount_amount": str(discount_total),
        "senior_discount_amount": str(money_amount(type_totals["SC"])),
        "pwd_discount_amount": str(money_amount(type_totals["PWD"])),
        "vat_exempt_sales": str(money_amount(vat_exempt_sales)),
        "vat_removed": str(money_amount(vat_removed)),
        "vat_amount": str(vat_amount),
        "total": str(total),
        "discount_details": details,
        "discount_reference_fingerprint": hashlib.sha256(
            "|".join(sorted(seen_references)).encode("ascii")
        ).hexdigest(),
    }


def require_backend_access():
    if not SUPABASE_URL:
        detail = "Supabase URL is not configured."
    elif not SUPABASE_SERVICE_ROLE_KEY:
        detail = (
            "Set SUPABASE_SERVICE_ROLE_KEY in the server environment "
            "to enable the shared restaurant database."
        )
    elif not SUPABASE_OWNER_ID:
        detail = (
            "Set SUPABASE_OWNER_ID to the UUID that owns the existing "
            "restaurant data."
        )
    else:
        return SUPABASE_OWNER_ID, SUPABASE_SERVICE_ROLE_KEY, None

    return None, None, (
        jsonify({"detail": detail}),
        503,
    )


def manager_request_ip_hash():
    if not app.secret_key:
        return "unavailable"
    return hmac.new(
        app.secret_key.encode("utf-8"),
        (request.remote_addr or "unknown").encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def record_manager_authorization(
    user_id,
    token,
    audit_operation,
    result,
    data=None,
):
    data = data if isinstance(data, dict) else {}
    view_args = request.view_args or {}
    context = data.get("context")
    context = context if isinstance(context, dict) else {}
    active_staff = session.get("active_staff")
    active_staff = active_staff if isinstance(active_staff, dict) else {}
    order_id = data.get("order_id") or view_args.get("order_id")
    record_id = (
        view_args.get("movement_id")
        or view_args.get("staff_id")
        or view_args.get("inventory_id")
        or context.get("staff_id")
        or context.get("inventory_id")
    )
    record_type = (
        "staff_movement" if view_args.get("movement_id") is not None
        else "staff" if view_args.get("staff_id") is not None
        else "staff" if context.get("staff_id") is not None
        else "inventory" if (
            view_args.get("inventory_id") is not None
            or context.get("inventory_id") is not None
        )
        else None
    )
    if order_id is None:
        order_id = context.get("order_id")
    try:
        order_id = int(order_id) if order_id is not None else None
    except (TypeError, ValueError):
        order_id = None
    try:
        record_id = int(record_id) if record_id is not None else None
    except (TypeError, ValueError):
        record_id = None

    response = supabase_request(
        "POST",
        "manager_authorization_audit",
        token,
        json_data={
            "user_id": user_id,
            "operation": audit_operation,
            "result": result,
            "related_order_id": order_id,
            "related_record_id": record_id,
            "related_record_type": record_type,
            "requesting_staff_id": (
                data.get("requesting_staff_id")
                or active_staff.get("staff_id")
            ),
            "requesting_staff_name": str(
                data.get("requesting_staff_name")
                or active_staff.get("staff_name")
                or ""
            )[:120] or None,
            "manager_identity": None,
            "request_ip_hash": manager_request_ip_hash(),
        },
    )
    if not response.ok:
        return supabase_error(response)
    return None


def normalize_manager_context(operation, raw_context):
    if not isinstance(raw_context, dict):
        raw_context = {}

    def positive_id(value):
        try:
            result = int(value)
        except (TypeError, ValueError):
            return None
        return result if result > 0 else None

    if operation in ("staff_clock_in", "staff_clock_out"):
        staff_id = positive_id(raw_context.get("staff_id"))
        if staff_id is None:
            return None, (jsonify({
                "detail": "Select an active staff member for clock authorization."
            }), 400)
        return {"staff_id": staff_id}, None

    if operation == "order_void":
        action = str(raw_context.get("action") or "status")
        if action == "delete_all":
            return {"action": action}, None
        order_id = positive_id(raw_context.get("order_id"))
        if action == "void" and order_id is not None:
            reason = str(raw_context.get("reason") or "").strip()
            if not 3 <= len(reason) <= 500:
                return None, (jsonify({
                    "detail": "Enter a void reason between 3 and 500 characters."
                }), 400)
            return {
                "action": action,
                "order_id": order_id,
                "reason": reason,
            }, None
        if action == "delete" and order_id is not None:
            return {"action": action, "order_id": order_id}, None
        return None, (jsonify({
            "detail": "A valid order void action is required."
        }), 400)

    if operation == "inventory_adjustment":
        action = str(raw_context.get("action") or "")
        if action not in ("create", "update", "delete", "delete_all", "prep_batch"):
            return None, (jsonify({
                "detail": "A valid inventory adjustment action is required."
            }), 400)
        context = {"action": action}
        if action in ("update", "delete"):
            inventory_id = positive_id(raw_context.get("inventory_id"))
            if inventory_id is None:
                return None, (jsonify({
                    "detail": "A valid inventory item is required."
                }), 400)
            context["inventory_id"] = inventory_id
        return context, None

    return {}, None


def get_manager_pin_record(user_id, token):
    response = supabase_request(
        "GET",
        "manager_pin_config",
        token,
        params={
            "select": "pin_hash,updated_at",
            "user_id": f"eq.{user_id}",
            "limit": "1",
        },
    )
    if not response.ok:
        return None, supabase_error(response)
    rows = response.json()
    if not isinstance(rows, list) or not rows:
        return None, (
            jsonify({
                "detail": "The Manager PIN has not been initialized."
            }),
            503,
        )
    return rows[0], None


def staff_browser_session_hash(create=False):
    if not app.secret_key:
        return None

    browser_key = session.get("staff_browser_key")
    if not isinstance(browser_key, str) or not browser_key:
        if not create:
            return None
        browser_key = secrets.token_urlsafe(32)
        session["staff_browser_key"] = browser_key

    return hmac.new(
        app.secret_key.encode("utf-8"),
        browser_key.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def get_active_staff_record(user_id, token):
    browser_hash = staff_browser_session_hash()
    if not browser_hash:
        return None, None

    response = supabase_request(
        "GET",
        "staff_clock_sessions",
        token,
        params={
            "select": "id,staff_id,staff_name,clock_in_at,clock_out_at",
            "user_id": f"eq.{user_id}",
            "browser_session_hash": f"eq.{browser_hash}",
            "clock_out_at": "is.null",
            "limit": "1",
        },
    )
    if not response.ok:
        return None, supabase_error(response)

    rows = response.json()
    if not isinstance(rows, list) or not rows:
        session.pop("active_staff", None)
        return None, None

    active = rows[0]
    session["active_staff"] = {
        "staff_id": active["staff_id"],
        "staff_name": active["staff_name"],
        "clock_session_id": active["id"],
    }
    return active, None


def require_active_staff(user_id, token):
    active, error = get_active_staff_record(user_id, token)
    if error:
        return None, error
    if not active:
        return None, (jsonify({
            "detail": "Clock in with manager approval before performing this operation.",
            "code": "staff_clock_required",
        }), 403)
    return active, None


def get_active_staff_member(user_id, token, staff_id):
    response = supabase_request(
        "GET",
        "staff",
        token,
        params={
            "select": "id,name,active",
            "id": f"eq.{staff_id}",
            "user_id": f"eq.{user_id}",
            "limit": "1",
        },
    )
    if not response.ok:
        return None, supabase_error(response)

    rows = response.json()
    if not isinstance(rows, list) or not rows:
        return None, (jsonify({
            "detail": "Staff member was not found."
        }), 404)
    if rows[0].get("active") is False:
        return None, (jsonify({
            "detail": "Inactive staff cannot clock in."
        }), 409)
    return rows[0], None


def manager_attempt_rate_limit_error(user_id, token, operation, data):
    cutoff = (
        datetime.now(timezone.utc) - MANAGER_AUTH_ATTEMPT_WINDOW
    ).isoformat()
    attempts_response = supabase_request(
        "GET",
        "manager_authorization_audit",
        token,
        params={
            "select": "id",
            "user_id": f"eq.{user_id}",
            "request_ip_hash": f"eq.{manager_request_ip_hash()}",
            "result": "eq.rejected",
            "created_at": f"gte.{cutoff}",
            "limit": str(MANAGER_AUTH_ATTEMPT_LIMIT),
        },
    )
    if not attempts_response.ok:
        return supabase_error(attempts_response)

    if len(attempts_response.json()) < MANAGER_AUTH_ATTEMPT_LIMIT:
        return None

    audit_error = record_manager_authorization(
        user_id,
        token,
        operation,
        "rate_limited",
        data,
    )
    if audit_error:
        return audit_error
    return jsonify({
        "detail": (
            "Too many unsuccessful Manager PIN attempts. "
            "Try again after 15 minutes."
        ),
        "code": "manager_rate_limited",
    }), 429


def verify_recaptcha(token):
    if not RECAPTCHA_SITE_KEY or not RECAPTCHA_SECRET_KEY:
        return None, (
            jsonify({
                "detail": "Google reCAPTCHA is not configured on the server.",
                "code": "recaptcha_unavailable",
            }),
            503,
        )
    if not RECAPTCHA_ALLOWED_HOSTNAME:
        return None, (
            jsonify({
                "detail": "The allowed reCAPTCHA hostname is not configured.",
                "code": "recaptcha_unavailable",
            }),
            503,
        )
    if not token:
        return False, None

    try:
        response = requests.post(
            "https://www.google.com/recaptcha/api/siteverify",
            data={
                "secret": RECAPTCHA_SECRET_KEY,
                "response": token,
                "remoteip": request.remote_addr or "",
            },
            timeout=5,
        )
    except requests.RequestException:
        return None, (
            jsonify({
                "detail": "Google reCAPTCHA verification is unavailable.",
                "code": "recaptcha_unavailable",
            }),
            503,
        )

    if not response.ok:
        return None, (
            jsonify({
                "detail": "Google reCAPTCHA verification is unavailable.",
                "code": "recaptcha_unavailable",
            }),
            503,
        )
    try:
        result = response.json()
    except ValueError:
        return None, (
            jsonify({
                "detail": "Google reCAPTCHA returned an invalid response.",
                "code": "recaptcha_unavailable",
            }),
            502,
        )

    return (
        bool(
            isinstance(result, dict)
            and result.get("success") is True
            and str(result.get("hostname") or "").lower()
            == RECAPTCHA_ALLOWED_HOSTNAME
        ),
        None,
    )


def require_manager_authorization(
    user_id,
    token,
    operation,
    consume=False,
    expected_context=None,
):
    if not app.secret_key:
        return jsonify({
            "detail": "Manager authorization is not configured on the server.",
            "code": "manager_auth_unavailable",
        }), 503

    grants = session.get("manager_authorizations", {})
    operations = (
        tuple(operation)
        if isinstance(operation, (tuple, list))
        else (operation,)
    )
    audit_operation = operations[-1]
    now = datetime.now(timezone.utc).timestamp()
    grant = None
    if isinstance(grants, dict):
        for granted_operation in operations:
            candidate = grants.get(granted_operation)
            if (
                isinstance(candidate, dict)
                and isinstance(candidate.get("expires_at"), (int, float))
                and candidate["expires_at"] > now
            ):
                grant = candidate
                break
    if not isinstance(grant, dict):
        audit_error = record_manager_authorization(
            user_id,
            token,
            audit_operation,
            "rejected",
        )
        if audit_error:
            return audit_error
        return jsonify({
            "detail": "Manager verification is required for this operation.",
            "code": "manager_auth_required",
        }), 403

    if (
        expected_context is not None
        and grant.get("context") != expected_context
    ):
        audit_error = record_manager_authorization(
            user_id,
            token,
            audit_operation,
            "rejected",
        )
        if audit_error:
            return audit_error
        return jsonify({
            "detail": "Manager approval does not match the requested operation.",
            "code": "manager_auth_required",
        }), 403

    manager_record, manager_error = get_manager_pin_record(user_id, token)
    if manager_error:
        return manager_error
    if grant.get("pin_version") != manager_record.get("updated_at"):
        for granted_operation in operations:
            grants.pop(granted_operation, None)
        session["manager_authorizations"] = grants
        audit_error = record_manager_authorization(
            user_id,
            token,
            audit_operation,
            "rejected",
        )
        if audit_error:
            return audit_error
        return jsonify({
            "detail": "The Manager PIN changed. Verify again to continue.",
            "code": "manager_auth_required",
        }), 403
    if consume:
        grants.pop(audit_operation, None)
        if grants:
            session["manager_authorizations"] = grants
        else:
            session.pop("manager_authorizations", None)
    return None


def insert_movement_audit(
    user_id,
    token,
    action,
    outcome,
    movement_id=None,
    staff_id=None,
    staff_name=None,
    movement_type=None,
    verification_status="not_checked",
    actor_name=None,
):
    payload = {
        "user_id": user_id,
        "movement_id": movement_id,
        "staff_id": staff_id,
        "staff_name": staff_name or "Unknown",
        "actor_name": actor_name or staff_name or "Unknown",
        "movement_type": movement_type or "unknown",
        "action": action,
        "outcome": outcome,
        "verification_status": verification_status,
    }

    response = supabase_request(
        "POST",
        "staff_movement_audit",
        token,
        json_data=payload,
    )
    return response


def supabase_error(response):
    try:
        body = response.json()
    except ValueError:
        body = {}

    if isinstance(body, dict):
        message = (
            body.get("message")
            or body.get("error_description")
            or body.get("detail")
            or response.text
            or response.reason
        )
        error = {
            "detail": str(message),
        }

        for field in ("code", "details", "hint"):
            if body.get(field):
                error[field] = body[field]
    else:
        error = {
            "detail": str(body)
            if body
            else response.text or response.reason,
        }

    return jsonify(error), response.status_code


def update_restaurant_order_status(user_id, token, order_id, status):
    response = supabase_request(
        "POST",
        "rpc/update_restaurant_order_status",
        token,
        json_data={
            "p_user_id": user_id,
            "p_order_id": order_id,
            "p_status": status,
        },
    )
    if not response.ok:
        return None, supabase_error(response)

    result = response.json()
    if not isinstance(result, dict):
        return None, (jsonify({
            "detail": "The database returned an invalid order status result."
        }), 502)
    if result.get("success") is not True:
        detail = result.get("detail") or "The order status could not be updated."
        shortages = result.get("shortages")
        if shortages:
            detail += " " + "; ".join(
                f"{item.get('item_name') or item.get('item_key')}: "
                f"need {item.get('required')} {item.get('unit') or ''}, "
                f"have {item.get('available')} {item.get('unit') or ''}"
                for item in shortages
            )
        return None, (jsonify({
            "detail": detail,
            "shortages": shortages or [],
        }), 409)

    return result, None


# =========================================================
# HEALTH
# =========================================================

@app.get("/health")
def health():
    return jsonify({
        "status": "ok",
        "backend": "Flask",
        "database": "Supabase",
    })


@app.get("/api/connection")
def check_database_connection():
    user_id, token, error = require_backend_access()

    if error:
        return error

    required_tables = {
        "products": "id,name,category,price,recipe,image,active,discount_eligible",
        "inventory": "id,item_name,category,stock,unit,reorder_level",
        "inventory_movements": "id,inventory_id,order_id,staff_id,staff_name,reason,movement_type,movement_quantity,unit,prep_batch_id,item_name,quantity_change,previous_stock,new_stock,created_at",
        "orders": "id,order_number,status,total,subtotal_before_discount,discount_type,discount_amount,senior_discount_amount,pwd_discount_amount,vat_exempt_sales,vat_removed,vat_amount,discount_details,staff_id,staff_name,created_at,confirmation_key,confirmation_payload_hash,confirmed_at,inventory_deducted,inventory_restored,void_reason,voided_at,voided_by_staff_id,voided_by_staff_name",
        "order_items": "id,order_id,product_id,order_number,product_name,quantity,price,total",
        "payments": "id,order_id,payment_method,amount,status,paid_at,staff_id,staff_name",
        "kitchen_orders": "id,order_id,status",
        "staff": "id,name,role,email,active",
        "staff_movements": "id,staff_id,staff_name,movement_type,status,verification_status,requested_at,reviewed_at,reviewed_by,response_token_hash,response_token_expires_at",
        "staff_movement_audit": "id,movement_id,staff_id,staff_name,actor_name,movement_type,action,outcome,verification_status,created_at",
        "staff_clock_sessions": "id,staff_id,staff_name,browser_session_hash,clock_in_at,clock_out_at",
        "order_inventory_deductions": "id,order_id,item_key,quantity,unit,restored,wasted,staff_id,staff_name",
        "order_void_audit": "id,order_id,order_number,requesting_staff_id,requesting_staff_name,reason,original_amount,payment_status,inventory_restored,inventory_adjustments,created_at",
        "prep_batches": "id,request_key,request_payload_hash,output_inventory_id,output_quantity,output_unit,staff_id,staff_name,created_at",
        "prep_batch_inputs": "id,prep_batch_id,inventory_id,quantity,unit",
        "manager_pin_config": "user_id,pin_hash,updated_at",
        "manager_authorization_audit": "id,user_id,operation,result,related_order_id,related_record_id,related_record_type,requesting_staff_id,requesting_staff_name,manager_identity,request_ip_hash,created_at",
    }

    for table, columns in required_tables.items():
        response = supabase_request(
            "GET",
            table,
            token,
            params={
                "select": columns,
                "user_id": f"eq.{user_id}",
                "limit": "1",
            },
        )

        if not response.ok:
            return supabase_error(response)

    return jsonify({
        "status": "ready",
        "owner_id": user_id,
    })


@app.get("/api/manager/config")
def get_manager_authorization_config():
    if not RECAPTCHA_SITE_KEY or not RECAPTCHA_SECRET_KEY:
        return jsonify({
            "detail": "Google reCAPTCHA is not configured on the server.",
            "code": "recaptcha_unavailable",
        }), 503
    if not RECAPTCHA_ALLOWED_HOSTNAME:
        return jsonify({
            "detail": "The allowed reCAPTCHA hostname is not configured.",
            "code": "recaptcha_unavailable",
        }), 503
    return jsonify({
        "recaptcha_site_key": RECAPTCHA_SITE_KEY,
        "recaptcha_mode": "v2_checkbox",
    })


@app.post("/api/manager/verify")
def verify_manager_authorization():
    user_id, token, error = require_backend_access()
    if error:
        return error
    if not app.secret_key:
        return jsonify({
            "detail": "Manager authorization is not configured on the server.",
            "code": "manager_auth_unavailable",
        }), 503

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        data = {}
    operation = str(data.get("operation") or "")[:64]
    if operation not in MANAGER_AUTH_OPERATIONS:
        audit_error = record_manager_authorization(
            user_id,
            token,
            operation or "invalid_operation",
            "rejected",
            data,
        )
        if audit_error:
            return audit_error
        return jsonify({
            "detail": "The requested manager operation is not supported.",
            "code": "manager_operation_invalid",
        }), 400

    context, context_error = normalize_manager_context(
        operation,
        data.get("context"),
    )
    if context_error:
        audit_error = record_manager_authorization(
            user_id,
            token,
            operation,
            "rejected",
            data,
        )
        return audit_error or context_error
    data["context"] = context

    if operation == "staff_clock_in":
        staff_member, staff_error = get_active_staff_member(
            user_id,
            token,
            context["staff_id"],
        )
        if staff_error:
            audit_error = record_manager_authorization(
                user_id,
                token,
                operation,
                "rejected",
                data,
            )
            return audit_error or staff_error
        data["requesting_staff_id"] = staff_member["id"]
        data["requesting_staff_name"] = staff_member["name"]
    elif operation == "staff_clock_out":
        active_staff, staff_error = get_active_staff_record(user_id, token)
        if staff_error:
            return staff_error
        if (
            not active_staff
            or int(active_staff["staff_id"]) != context["staff_id"]
        ):
            audit_error = record_manager_authorization(
                user_id,
                token,
                operation,
                "rejected",
                data,
            )
            return audit_error or (jsonify({
                "detail": "The selected staff member is not clocked in on this station."
            }), 409)
        data["requesting_staff_id"] = active_staff["staff_id"]
        data["requesting_staff_name"] = active_staff["staff_name"]
    else:
        active_staff = session.get("active_staff")
        if isinstance(active_staff, dict):
            data["requesting_staff_id"] = active_staff.get("staff_id")
            data["requesting_staff_name"] = active_staff.get("staff_name")

    rate_limit_error = manager_attempt_rate_limit_error(
        user_id,
        token,
        operation,
        data,
    )
    if rate_limit_error:
        return rate_limit_error

    manager_record, manager_error = get_manager_pin_record(user_id, token)
    if manager_error:
        audit_error = record_manager_authorization(
            user_id,
            token,
            operation,
            "rejected",
            data,
        )
        return audit_error or manager_error

    if operation == "admin_dashboard":
        captcha_valid, captcha_error = verify_recaptcha(
            str(data.get("captcha_token") or "")
        )
        if captcha_error:
            audit_error = record_manager_authorization(
                user_id,
                token,
                operation,
                "rejected",
                data,
            )
            return audit_error or captcha_error
        if not captcha_valid:
            audit_error = record_manager_authorization(
                user_id,
                token,
                operation,
                "rejected",
                data,
            )
            if audit_error:
                return audit_error
            return jsonify({
                "detail": "CAPTCHA verification failed. Please try again.",
                "code": "captcha_failed",
            }), 403

    pin_value = data.get("pin")
    provided_pin = pin_value if isinstance(pin_value, str) else ""
    if (
        len(provided_pin) < MANAGER_PIN_MIN_LENGTH
        or len(provided_pin) > MANAGER_PIN_MAX_LENGTH
        or not provided_pin.isdigit()
    ):
        audit_error = record_manager_authorization(
            user_id,
            token,
            operation,
            "rejected",
            data,
        )
        if audit_error:
            return audit_error
        return jsonify({
            "detail": "Manager PIN must contain 8 to 12 digits.",
            "code": "manager_pin_invalid_format",
        }), 400

    try:
        pin_is_valid = check_password_hash(
            manager_record.get("pin_hash", ""),
            provided_pin,
        )
    except (TypeError, ValueError):
        audit_error = record_manager_authorization(
            user_id,
            token,
            operation,
            "rejected",
            data,
        )
        if audit_error:
            return audit_error
        return jsonify({
            "detail": "Manager PIN configuration is invalid.",
            "code": "manager_auth_unavailable",
        }), 503

    if not pin_is_valid:
        audit_error = record_manager_authorization(
            user_id,
            token,
            operation,
            "rejected",
            data,
        )
        if audit_error:
            return audit_error
        return jsonify({
            "detail": "Incorrect Manager PIN.",
            "code": "manager_pin_invalid",
        }), 403

    audit_error = record_manager_authorization(
        user_id,
        token,
        operation,
        "approved",
        data,
    )
    if audit_error:
        return audit_error

    expires_at = (
        datetime.now(timezone.utc) + MANAGER_AUTH_GRANT_LIFETIME
    ).timestamp()
    grants = session.get("manager_authorizations", {})
    if not isinstance(grants, dict):
        grants = {}
    grants[operation] = {
        "expires_at": expires_at,
        "pin_version": manager_record.get("updated_at"),
        "context": context,
    }
    session["manager_authorizations"] = grants
    session.permanent = True
    return jsonify({
        "authorized": True,
        "operation": operation,
        "expires_at": expires_at,
    })


@app.post("/api/manager/revoke")
def revoke_manager_authorization():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        data = {}
    operation = str(data.get("operation") or "")
    grants = session.get("manager_authorizations", {})
    if isinstance(grants, dict) and operation in MANAGER_AUTH_OPERATIONS:
        grants.pop(operation, None)
        if grants:
            session["manager_authorizations"] = grants
        else:
            session.pop("manager_authorizations", None)
    else:
        session.pop("manager_authorizations", None)
    return jsonify({"revoked": True})


@app.put("/api/manager/pin")
def change_manager_pin():
    user_id, token, error = require_backend_access()
    if error:
        return error

    authorization_error = require_manager_authorization(
        user_id,
        token,
        "manager_pin_change",
    )
    if authorization_error:
        return authorization_error

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        data = {}
    new_pin = str(data.get("new_pin") or "")
    confirmation = str(data.get("confirm_pin") or "")
    if (
        len(new_pin) < MANAGER_PIN_MIN_LENGTH
        or len(new_pin) > MANAGER_PIN_MAX_LENGTH
        or not new_pin.isdigit()
        or not secrets.compare_digest(new_pin, confirmation)
    ):
        audit_error = record_manager_authorization(
            user_id,
            token,
            "manager_pin_change",
            "rejected",
            data,
        )
        if audit_error:
            return audit_error
        return jsonify({
            "detail": (
                "Manager PINs must match and contain 8 to 12 digits."
            ),
            "code": "manager_pin_invalid_format",
        }), 400

    response = supabase_request(
        "PATCH",
        "manager_pin_config",
        token,
        params={"user_id": f"eq.{user_id}"},
        json_data={
            "pin_hash": generate_password_hash(
                new_pin,
                method=MANAGER_PIN_HASH_METHOD,
            ),
            "updated_at": datetime.now(timezone.utc).isoformat(),
        },
        headers={"Prefer": "return=minimal"},
    )
    if not response.ok:
        return supabase_error(response)

    audit_error = record_manager_authorization(
        user_id,
        token,
        "manager_pin_change",
        "approved",
        data,
    )
    if audit_error:
        return audit_error
    session.pop("manager_authorizations", None)
    return jsonify({"updated": True})


# =========================================================
# FRONTEND
# =========================================================

@app.get("/")
def home():
    return send_from_directory(
        PROJECT_ROOT,
        "index.html",
    )


@app.get("/admin")
def admin_dashboard_url():
    user_id, token, error = require_backend_access()
    if error:
        return error
    authorization_error = require_manager_authorization(
        user_id,
        token,
        "admin_dashboard",
    )
    if authorization_error:
        return authorization_error
    return send_from_directory(PROJECT_ROOT, "index.html")


@app.get("/<path:filename>")
def serve_frontend(filename):
    if (
        any(part.startswith(".") for part in filename.split("/"))
        or os.path.splitext(filename)[1].lower() not in PUBLIC_FILE_EXTENSIONS
    ):
        abort(404)

    return send_from_directory(PROJECT_ROOT, filename)


# =========================================================
# PRODUCTS
# =========================================================

@app.get("/api/products")
def get_products():
    user_id, token, error = require_backend_access()

    if error:
        return error

    response = supabase_request(
        "GET",
        "products",
        token,
        params={
            "select": "id,name,category,description,price,recipe,image,active,discount_eligible",
            "user_id": f"eq.{user_id}",
            "order": "id.asc",
        },
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify(response.json())


@app.post("/api/products")
def create_product():
    user_id, token, error = require_backend_access()

    if error:
        return error

    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        return jsonify({"detail": "Product details must be an object."}), 400

    discount_eligible = data.get("discount_eligible", False)
    if not isinstance(discount_eligible, bool):
        return jsonify({
            "detail": "Discount eligibility must be true or false."
        }), 400
    if discount_eligible:
        authorization_error = require_manager_authorization(
            user_id,
            token,
            "restricted_discount",
            consume=True,
        )
        if authorization_error:
            return authorization_error

    product = {
        "user_id": user_id,
        "name": data.get("name"),
        "category": data.get("category"),
        "description": data.get("description", ""),
        "price": data.get("price", 0),
        "recipe": data.get("recipe", {}),
        "image": data.get("image", ""),
        "active": data.get("active", True),
        "discount_eligible": discount_eligible,
    }

    response = supabase_request(
        "POST",
        "products",
        token,
        json_data=product,
        headers={"Prefer": "return=representation"},
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify(response.json()), 201


@app.put("/api/products/<int:product_id>")
def update_product(product_id):
    user_id, token, error = require_backend_access()

    if error:
        return error

    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        return jsonify({"detail": "Product changes must be an object."}), 400

    if "discount_eligible" in data:
        if not isinstance(data["discount_eligible"], bool):
            return jsonify({
                "detail": "Discount eligibility must be true or false."
            }), 400
        existing = supabase_request(
            "GET",
            "products",
            token,
            params={
                "select": "id,discount_eligible",
                "id": f"eq.{product_id}",
                "user_id": f"eq.{user_id}",
                "limit": "1",
            },
        )
        if not existing.ok:
            return supabase_error(existing)
        existing_products = existing.json()
        if not existing_products:
            return jsonify({"detail": "Product not found."}), 404
        if existing_products[0].get("discount_eligible") is not data["discount_eligible"]:
            authorization_error = require_manager_authorization(
                user_id,
                token,
                "restricted_discount",
                consume=True,
            )
            if authorization_error:
                return authorization_error

    allowed_fields = [
        "name",
        "category",
        "description",
        "price",
        "recipe",
        "image",
        "active",
        "discount_eligible",
    ]

    update_data = {
        key: data[key]
        for key in allowed_fields
        if key in data
    }

    if not update_data:
        return jsonify({
            "detail": "No product fields to update."
        }), 400

    response = supabase_request(
        "PATCH",
        "products",
        token,
        params={
            "id": f"eq.{product_id}",
            "user_id": f"eq.{user_id}",
        },
        json_data=update_data,
        headers={"Prefer": "return=representation"},
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify(response.json())


@app.delete("/api/products/<int:product_id>")
def delete_product(product_id):
    user_id, token, error = require_backend_access()

    if error:
        return error

    response = supabase_request(
        "DELETE",
        "products",
        token,
        params={
            "id": f"eq.{product_id}",
            "user_id": f"eq.{user_id}",
        },
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify({"success": True})


# =========================================================
# INVENTORY
# =========================================================

@app.get("/api/inventory")
def get_inventory():
    user_id, token, error = require_backend_access()

    if error:
        return error

    authorization_error = require_manager_authorization(
        user_id,
        token,
        "admin_dashboard",
    )
    if authorization_error:
        return authorization_error

    response = supabase_request(
        "GET",
        "inventory",
        token,
        params={
            "select": "id,item_name,category,stock,unit,reorder_level",
            "user_id": f"eq.{user_id}",
            "order": "id.asc",
        },
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify(response.json())


@app.get("/api/inventory/movements")
def get_inventory_movements():
    user_id, token, error = require_backend_access()

    if error:
        return error

    authorization_error = require_manager_authorization(
        user_id,
        token,
        "admin_dashboard",
    )
    if authorization_error:
        return authorization_error

    response = supabase_request(
        "GET",
        "inventory_movements",
        token,
        params={
            "select": "id,inventory_id,order_id,staff_id,staff_name,reason,movement_type,movement_quantity,unit,prep_batch_id,item_name,quantity_change,previous_stock,new_stock,created_at",
            "user_id": f"eq.{user_id}",
            "order": "created_at.desc,id.desc",
            "limit": "100",
        },
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify(response.json())


@app.post("/api/inventory")
def create_inventory():
    user_id, token, error = require_backend_access()

    if error:
        return error

    data = request.get_json(silent=True) or {}
    authorization_error = require_manager_authorization(
        user_id,
        token,
        "inventory_adjustment",
        consume=True,
        expected_context={"action": "create"},
    )
    if authorization_error:
        return authorization_error

    active_staff, staff_error = require_active_staff(user_id, token)
    if staff_error:
        return staff_error

    item_name = str(data.get("item_name") or data.get("name") or "").strip()

    if not item_name:
        return jsonify({
            "detail": "Inventory item name is required."
        }), 400

    inventory = {
        "user_id": user_id,
        "item_name": item_name,
        "category": data.get("category") or "Other",
        "stock": data.get("stock", 0),
        "unit": data.get("unit") or "",
        "reorder_level": data.get("reorder_level", 0),
    }

    response = supabase_request(
        "POST",
        "inventory",
        token,
        json_data=inventory,
        headers={"Prefer": "return=representation"},
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify(response.json()), 201


@app.put("/api/inventory/<int:inventory_id>")
def update_inventory(inventory_id):
    user_id, token, error = require_backend_access()

    if error:
        return error

    data = request.get_json(silent=True) or {}
    authorization_error = require_manager_authorization(
        user_id,
        token,
        "inventory_adjustment",
        consume=True,
        expected_context={
            "action": "update",
            "inventory_id": inventory_id,
        },
    )
    if authorization_error:
        return authorization_error

    active_staff, staff_error = require_active_staff(user_id, token)
    if staff_error:
        return staff_error

    allowed_fields = [
        "item_name",
        "category",
        "stock",
        "unit",
        "reorder_level",
    ]

    update_data = {
        key: data[key]
        for key in allowed_fields
        if key in data
    }

    if not update_data:
        return jsonify({
            "detail": "No inventory fields to update."
        }), 400

    response = supabase_request(
        "PATCH",
        "inventory",
        token,
        params={
            "id": f"eq.{inventory_id}",
            "user_id": f"eq.{user_id}",
        },
        json_data=update_data,
        headers={"Prefer": "return=representation"},
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify(response.json())


@app.delete("/api/inventory/<int:inventory_id>")
def delete_inventory(inventory_id):
    user_id, token, error = require_backend_access()

    if error:
        return error

    authorization_error = require_manager_authorization(
        user_id,
        token,
        "inventory_adjustment",
        consume=True,
        expected_context={
            "action": "delete",
            "inventory_id": inventory_id,
        },
    )
    if authorization_error:
        return authorization_error

    active_staff, staff_error = require_active_staff(user_id, token)
    if staff_error:
        return staff_error

    active_deductions = supabase_request(
        "GET",
        "order_inventory_deductions",
        token,
        params={
            "select": "id",
            "user_id": f"eq.{user_id}",
            "inventory_id": f"eq.{inventory_id}",
            "restored": "eq.false",
            "wasted": "eq.false",
            "limit": "1",
        },
    )
    if not active_deductions.ok:
        return supabase_error(active_deductions)
    if active_deductions.json():
        return jsonify({
            "detail": "This ingredient is reserved by an active order and cannot be removed until that order is completed or cancelled."
        }), 409

    response = supabase_request(
        "DELETE",
        "inventory",
        token,
        params={
            "id": f"eq.{inventory_id}",
            "user_id": f"eq.{user_id}",
        },
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify({"success": True})


@app.delete("/api/inventory")
def delete_all_inventory():
    user_id, token, error = require_backend_access()
    if error:
        return error

    authorization_error = require_manager_authorization(
        user_id,
        token,
        "inventory_adjustment",
        consume=True,
        expected_context={"action": "delete_all"},
    )
    if authorization_error:
        return authorization_error

    _, staff_error = require_active_staff(user_id, token)
    if staff_error:
        return staff_error

    active_deductions = supabase_request(
        "GET",
        "order_inventory_deductions",
        token,
        params={
            "select": "id",
            "user_id": f"eq.{user_id}",
            "restored": "eq.false",
            "wasted": "eq.false",
            "limit": "1",
        },
    )
    if not active_deductions.ok:
        return supabase_error(active_deductions)
    if active_deductions.json():
        return jsonify({
            "detail": (
                "Inventory used by an active order cannot be removed. "
                "Complete or cancel the order first."
            )
        }), 409

    response = supabase_request(
        "DELETE",
        "inventory",
        token,
        params={"user_id": f"eq.{user_id}"},
    )
    if not response.ok:
        return supabase_error(response)
    return jsonify({"success": True})


# =========================================================
# ORDERS
# =========================================================

@app.get("/api/orders")
def get_orders():
    user_id, token, error = require_backend_access()

    if error:
        return error

    return load_order_history(user_id, token, operational_only=True)


@app.get("/api/admin/orders")
def get_admin_orders():
    user_id, token, error = require_backend_access()
    if error:
        return error

    authorization_error = require_manager_authorization(
        user_id,
        token,
        "admin_dashboard",
    )
    if authorization_error:
        return authorization_error
    return load_order_history(user_id, token)


def load_order_history(user_id, token, operational_only=False):
    orders = []
    offset = 0
    discount_fields = (
        "subtotal_before_discount,discount_type,discount_amount,"
        "senior_discount_amount,pwd_discount_amount,vat_exempt_sales,"
        "vat_removed,vat_amount"
    )
    if not operational_only:
        discount_fields += ",discount_details"
    query = {
        "select": f"id,order_number,order_type,status,total,{discount_fields},delivery_fee,table_number,delivery_channel,delivery_order_number,payment_method,staff_id,staff_name,created_at,confirmation_key,confirmed_at,inventory_deducted,inventory_restored,void_reason,voided_at,voided_by_staff_id,voided_by_staff_name,order_items(id,product_id,product_name,category,price,quantity,total),payments(id,payment_method,amount,status,paid_at,staff_id,staff_name),kitchen_orders(status,started_at,ready_at,completed_at)",
        "user_id": f"eq.{user_id}",
        "order": "id.desc",
        "limit": "500",
    }
    if operational_only:
        today_start = datetime.now(timezone.utc).replace(
            hour=0,
            minute=0,
            second=0,
            microsecond=0,
        ).isoformat()
        active_statuses = (
            "New",
            "Preparing",
            "Ready for Pickup",
            "Ready for Dispatch",
            "Out for Delivery",
        )
        status_filter = ",".join(
            f'status.eq."{status}"' if " " in status
            else f"status.eq.{status}"
            for status in active_statuses
        )
        query["or"] = f"(created_at.gte.{today_start},{status_filter})"

    while True:
        response = supabase_request(
            "GET", "orders", token,
            params={
                **query,
                "offset": str(offset),
            },
            headers={"Prefer": "count=exact"},
        )
        if not response.ok:
            return supabase_error(response)
        page = response.json()
        if not isinstance(page, list):
            return jsonify({"detail": "Invalid order history response."}), 502
        orders.extend(page)
        total = response.headers.get("Content-Range", "").split("/")[-1]
        if not page or (total.isdigit() and len(orders) >= int(total)):
            break
        offset += len(page)

    return jsonify(orders)


@app.get("/api/admin/orders/<int:order_id>/audit")
def get_admin_order_audit(order_id):
    """Return the full accountability record for one transaction.

    Combines the saved order (with items and payments), the attributed staff
    record, manager authorization history, and any void audit so an
    administrator can trace exactly who processed the transaction.
    """
    user_id, token, error = require_backend_access()
    if error:
        return error

    authorization_error = require_manager_authorization(
        user_id,
        token,
        "admin_dashboard",
    )
    if authorization_error:
        return authorization_error

    order_response = supabase_request(
        "GET",
        "orders",
        token,
        params={
            "select": (
                "id,order_number,order_type,status,total,"
                "subtotal_before_discount,discount_type,discount_amount,"
                "senior_discount_amount,pwd_discount_amount,vat_exempt_sales,"
                "vat_removed,vat_amount,discount_details,delivery_fee,"
                "table_number,delivery_channel,delivery_order_number,"
                "payment_method,staff_id,staff_name,created_at,confirmed_at,"
                "void_reason,voided_at,voided_by_staff_id,voided_by_staff_name,"
                "confirmation_key,"
                "order_items(id,product_id,product_name,category,price,"
                "quantity,total),"
                "payments(id,payment_method,amount,status,paid_at,staff_id,"
                "staff_name)"
            ),
            "id": f"eq.{order_id}",
            "user_id": f"eq.{user_id}",
            "limit": "1",
        },
    )
    if not order_response.ok:
        return supabase_error(order_response)

    order_rows = order_response.json()
    if not isinstance(order_rows, list) or not order_rows:
        return jsonify({"detail": "Transaction not found."}), 404
    order = order_rows[0]

    # Historical attribution: read the staff record even if it is now inactive.
    staff = None
    if order.get("staff_id") is not None:
        staff_response = supabase_request(
            "GET",
            "staff",
            token,
            params={
                "select": "id,name,role,email,active,employment_status",
                "id": f"eq.{order['staff_id']}",
                "user_id": f"eq.{user_id}",
                "limit": "1",
            },
        )
        if staff_response.ok:
            staff_rows = staff_response.json()
            if isinstance(staff_rows, list) and staff_rows:
                staff = staff_rows[0]

    def fetch_audit_rows(path, params):
        response = supabase_request("GET", path, token, params=params)
        if not response.ok:
            return []
        body = response.json()
        return body if isinstance(body, list) else []

    void_audit = fetch_audit_rows(
        "order_void_audit",
        {
            "select": (
                "order_number,requesting_staff_id,requesting_staff_name,"
                "reason,original_amount,payment_status,inventory_restored,"
                "inventory_adjustments,created_at"
            ),
            "order_id": f"eq.{order_id}",
            "user_id": f"eq.{user_id}",
            "order": "created_at.desc",
        },
    )
    manager_authorizations = fetch_audit_rows(
        "manager_authorization_audit",
        {
            "select": (
                "operation,result,requesting_staff_id,"
                "requesting_staff_name,created_at"
            ),
            "related_order_id": f"eq.{order_id}",
            "user_id": f"eq.{user_id}",
            "order": "created_at.desc",
            "limit": "100",
        },
    )

    return jsonify({
        "order": order,
        "staff": staff,
        "void_audit": void_audit,
        "manager_authorizations": manager_authorizations,
    })


@app.post("/api/orders/confirm")
def confirm_order():
    user_id, token, error = require_backend_access()

    if error:
        return error

    active_staff, staff_error = require_active_staff(user_id, token)
    if staff_error:
        return staff_error

    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        return jsonify({"detail": "Order details must be an object."}), 400

    client_beneficiaries = data.pop("discount_beneficiaries", [])
    for field in (
        "subtotal_before_discount",
        "discount_type",
        "discount_amount",
        "senior_discount_amount",
        "pwd_discount_amount",
        "vat_exempt_sales",
        "vat_removed",
        "vat_amount",
        "discount_details",
        "discount_reference_fingerprint",
    ):
        data.pop(field, None)

    if client_beneficiaries:
        items = data.get("items")
        if not isinstance(items, list):
            return jsonify({
                "detail": "Add order items before applying a statutory discount."
            }), 400
        product_ids = []
        for item in items:
            if not isinstance(item, dict):
                return jsonify({"detail": "The order contains an invalid product."}), 400
            try:
                product_id = int(item.get("product_id"))
            except (TypeError, ValueError):
                return jsonify({
                    "detail": "Refresh the menu before applying a statutory discount."
                }), 400
            product_ids.append(product_id)
        if len(set(product_ids)) != len(product_ids):
            return jsonify({
                "detail": "Remove duplicate product lines before applying a discount."
            }), 400

        product_response = supabase_request(
            "GET",
            "products",
            token,
            params={
                "select": "id,name,price,active,discount_eligible",
                "user_id": f"eq.{user_id}",
                "id": f"in.({','.join(str(product_id) for product_id in product_ids)})",
            },
        )
        if not product_response.ok:
            return supabase_error(product_response)
        product_rows = product_response.json()
        if not isinstance(product_rows, list):
            return jsonify({
                "detail": "The database returned invalid product details."
            }), 502
        products_by_id = {int(product["id"]): product for product in product_rows}
        if len(products_by_id) != len(set(product_ids)):
            return jsonify({
                "detail": "A product in this order is unavailable. Refresh the menu and try again."
            }), 409
        if any(product.get("active") is not True for product in product_rows):
            return jsonify({
                "detail": "A product in this order is no longer available."
            }), 409

        try:
            order_type = str(data.get("order_type") or "")
            fee = money_amount(
                data.get("delivery_fee", 0)
                if "delivery" in order_type.lower()
                else 0
            )
            if fee < 0:
                raise ValueError("The delivery fee must be non-negative.")
            discount_result = calculate_statutory_discounts(
                items,
                client_beneficiaries,
                products_by_id,
                fee,
            )
        except (InvalidOperation, TypeError, ValueError) as error:
            return jsonify({"detail": str(error)}), 400

        data["items"] = discount_result["items"]
        data["total"] = discount_result["total"]
        data.update({
            key: value
            for key, value in discount_result.items()
            if key != "items"
        })

    data["staff_id"] = active_staff["staff_id"]
    data["staff_name"] = active_staff["staff_name"]
    response = supabase_request(
        "POST",
        "rpc/confirm_restaurant_order",
        token,
        json_data={
            "p_user_id": user_id,
            "p_order": data,
        },
    )
    if not response.ok:
        return supabase_error(response)

    result = response.json()
    if not isinstance(result, dict):
        return jsonify({
            "detail": "The database returned an invalid order confirmation result."
        }), 502
    if result.get("success") is not True:
        return jsonify(result), 409

    return jsonify(result)


@app.post("/api/orders")
def create_order():
    user_id, token, error = require_backend_access()

    if error:
        return error

    active_staff, staff_error = require_active_staff(user_id, token)
    if staff_error:
        return staff_error

    data = request.get_json(silent=True) or {}

    order_type = str(data.get("order_type") or "Dine-In")
    if order_type not in ALLOWED_ORDER_TYPES:
        return jsonify({
            "detail": "Order type must be Dine-In, Take-Out or Delivery."
        }), 400

    total = parse_non_negative_number(data.get("total", 0))
    if total is None:
        return jsonify({
            "detail": "Order total must be a non-negative number."
        }), 400

    delivery_fee = data.get("delivery_fee", 0)
    if "delivery" in order_type.lower():
        delivery_fee = parse_non_negative_number(delivery_fee)
        if delivery_fee is None:
            return jsonify({
                "detail": "Delivery fee must be a non-negative number."
            }), 400
    else:
        delivery_fee = None

    order = {
        "user_id": user_id,
        "order_number": str(data.get("order_number", "")),
        "order_type": order_type,
        "table_number": data.get("table_number", data.get("table")),
        "delivery_fee": delivery_fee,
        "total": total,
        "status": "New",
        "payment_method": data.get("payment_method"),
        "delivery_channel": data.get("delivery_channel"),
        "delivery_order_number": data.get("delivery_order_number"),
        "staff_id": active_staff["staff_id"],
        "staff_name": active_staff["staff_name"],
        "inventory_deducted": False,
    }

    order = {
        key: value
        for key, value in order.items()
        if value is not None
    }

    response = supabase_request(
        "POST",
        "orders",
        token,
        json_data=order,
        headers={"Prefer": "return=representation"},
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify(response.json()), 201


def require_editable_order(user_id, token, order_id):
    _, staff_error = require_active_staff(user_id, token)
    if staff_error:
        return None, staff_error

    response = supabase_request(
        "GET",
        "orders",
        token,
        params={
            "select": "id,order_number,status,inventory_deducted",
            "id": f"eq.{order_id}",
            "user_id": f"eq.{user_id}",
            "limit": "1",
        },
    )
    if not response.ok:
        return None, supabase_error(response)

    orders = response.json()
    if not orders:
        return None, (jsonify({"detail": "Order not found."}), 404)
    if orders[0].get("inventory_deducted") or orders[0].get("status") not in (
        "New",
        "Pending",
    ):
        return None, (jsonify({
            "detail": "Items cannot be changed after an order has been accepted."
        }), 409)

    return orders[0], None


@app.delete("/api/orders")
def delete_orders():
    user_id, token, error = require_backend_access()

    if error:
        return error

    authorization_error = require_manager_authorization(
        user_id,
        token,
        "order_void",
        consume=True,
        expected_context={"action": "delete_all"},
    )
    if authorization_error:
        return authorization_error

    _, staff_error = require_active_staff(user_id, token)
    if staff_error:
        return staff_error

    for order_filter in (
        {"inventory_deducted": "eq.true"},
        {"confirmation_key": "not.is.null"},
        {"status": "eq.VOIDED"},
    ):
        confirmed_orders = supabase_request(
            "GET",
            "orders",
            token,
            params={
                "select": "id",
                "user_id": f"eq.{user_id}",
                **order_filter,
                "limit": "1",
            },
        )
        if not confirmed_orders.ok:
            return supabase_error(confirmed_orders)
        if confirmed_orders.json():
            return jsonify({
                "detail": "Confirmed and voided order history is retained for sales and inventory audit."
            }), 409

    response = supabase_request(
        "DELETE",
        "orders",
        token,
        params={
            "user_id": f"eq.{user_id}",
            "inventory_deducted": "eq.false",
            "confirmation_key": "is.null",
            "status": "neq.VOIDED",
        },
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify({"success": True})


@app.delete("/api/orders/<int:order_id>")
def delete_order(order_id):
    user_id, token, error = require_backend_access()

    if error:
        return error

    authorization_error = require_manager_authorization(
        user_id,
        token,
        "order_void",
        consume=True,
        expected_context={
            "action": "delete",
            "order_id": order_id,
        },
    )
    if authorization_error:
        return authorization_error

    _, staff_error = require_active_staff(user_id, token)
    if staff_error:
        return staff_error

    existing = supabase_request(
        "GET",
        "orders",
        token,
        params={
            "select": "id,inventory_deducted,confirmation_key,status",
            "id": f"eq.{order_id}",
            "user_id": f"eq.{user_id}",
            "limit": "1",
        },
    )
    if not existing.ok:
        return supabase_error(existing)

    orders = existing.json()
    if not orders:
        return jsonify({"detail": "Order not found."}), 404
    if (
        orders[0].get("inventory_deducted")
        or orders[0].get("confirmation_key")
        or orders[0].get("status") == "VOIDED"
    ):
        return jsonify({
            "detail": "Confirmed and voided order history is retained for sales and inventory audit."
        }), 409

    response = supabase_request(
        "DELETE",
        "orders",
        token,
        params={
            "id": f"eq.{order_id}",
            "user_id": f"eq.{user_id}",
            "inventory_deducted": "eq.false",
            "confirmation_key": "is.null",
            "status": "neq.VOIDED",
        },
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify({"success": True})


@app.post("/api/orders/<int:order_id>/void")
def void_order(order_id):
    user_id, token, error = require_backend_access()
    if error:
        return error

    active_staff, staff_error = require_active_staff(user_id, token)
    if staff_error:
        return staff_error

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"detail": "A void reason is required."}), 400
    reason = str(data.get("reason") or "").strip()
    if not 3 <= len(reason) <= 500:
        return jsonify({
            "detail": "Enter a void reason between 3 and 500 characters."
        }), 400

    authorization_error = require_manager_authorization(
        user_id,
        token,
        "order_void",
        consume=True,
        expected_context={
            "action": "void",
            "order_id": order_id,
            "reason": reason,
        },
    )
    if authorization_error:
        return authorization_error

    response = supabase_request(
        "POST",
        "rpc/void_restaurant_order",
        token,
        json_data={
            "p_user_id": user_id,
            "p_order_id": order_id,
            "p_reason": reason,
            "p_staff_id": active_staff["staff_id"],
            "p_staff_name": active_staff["staff_name"],
        },
    )
    if not response.ok:
        return supabase_error(response)

    result = response.json()
    if not isinstance(result, dict):
        return jsonify({
            "detail": "The database returned an invalid order void result."
        }), 502
    if result.get("success") is not True:
        return jsonify(result), 409
    return jsonify(result)


@app.put("/api/orders/<int:order_id>")
def update_order(order_id):
    user_id, token, error = require_backend_access()

    if error:
        return error

    _, staff_error = require_active_staff(user_id, token)
    if staff_error:
        return staff_error

    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        data = {}

    allowed_fields = [
        "order_number",
        "order_type",
        "table_number",
        "delivery_fee",
        "total",
        "status",
        "payment_method",
        "delivery_channel",
        "delivery_order_number",
    ]

    update_data = {
        key: data[key]
        for key in allowed_fields
        if key in data
    }

    if "delivery_fee" in update_data and "delivery" not in str(
        data.get("order_type", "")
    ).lower():
        update_data["delivery_fee"] = None

    requested_status = update_data.pop("status", None)
    if requested_status in ("Cancelled", "Rejected", "Refunded", "VOIDED"):
        return jsonify({
            "detail": "Use the Manager-authorized Void Order action and provide a reason."
        }), 409
    if requested_status is not None and str(requested_status) not in ALLOWED_ORDER_STATUSES:
        return jsonify({
            "detail": "That order status is not recognised."
        }), 400
    if update_data:
        existing_order = supabase_request(
            "GET",
            "orders",
            token,
            params={
                "select": "id,inventory_deducted,status,confirmation_key",
                "id": f"eq.{order_id}",
                "user_id": f"eq.{user_id}",
                "limit": "1",
            },
        )
        if not existing_order.ok:
            return supabase_error(existing_order)
        existing_rows = existing_order.json()
        if not existing_rows:
            return jsonify({"detail": "Order not found."}), 404
        if (
            existing_rows[0].get("inventory_deducted")
            or existing_rows[0].get("confirmation_key")
            or existing_rows[0].get("status") == "VOIDED"
        ):
            return jsonify({
                "detail": "Confirmed and voided orders cannot be edited; use the proper payment or void workflow."
            }), 409

    if not update_data and requested_status is None:
        return jsonify({
            "detail": "No order fields to update."
        }), 400

    if update_data:
        response = supabase_request(
            "PATCH",
            "orders",
            token,
            params={
                "id": f"eq.{order_id}",
                "user_id": f"eq.{user_id}",
            },
            json_data=update_data,
            headers={"Prefer": "return=representation"},
        )

        if not response.ok:
            return supabase_error(response)

    if requested_status is not None:
        result, error = update_restaurant_order_status(
            user_id,
            token,
            order_id,
            str(requested_status),
        )
        if error:
            return error
        return jsonify(result)

    return jsonify(response.json())


# =========================================================
# ORDER ITEMS
# =========================================================

def require_operational_order_access(user_id, token, order_id):
    response = supabase_request(
        "GET",
        "orders",
        token,
        params={
            "select": "id,status,created_at",
            "id": f"eq.{order_id}",
            "user_id": f"eq.{user_id}",
            "limit": "1",
        },
    )
    if not response.ok:
        return supabase_error(response)

    orders = response.json()
    if not orders:
        return jsonify({"detail": "Order not found."}), 404

    order = orders[0]
    operational_statuses = {
        "New",
        "Preparing",
        "Ready for Pickup",
        "Ready for Dispatch",
        "Out for Delivery",
    }
    created_at = order.get("created_at")
    try:
        order_date = datetime.fromisoformat(
            str(created_at).replace("Z", "+00:00")
        ).astimezone(timezone.utc).date()
    except (TypeError, ValueError):
        order_date = None

    if (
        order.get("status") in operational_statuses
        or order_date == datetime.now(timezone.utc).date()
    ):
        return None

    return require_manager_authorization(
        user_id,
        token,
        "admin_dashboard",
    )


@app.get("/api/orders/<int:order_id>/items")
def get_order_items(order_id):
    user_id, token, error = require_backend_access()

    if error:
        return error

    authorization_error = require_operational_order_access(
        user_id,
        token,
        order_id,
    )
    if authorization_error:
        return authorization_error

    response = supabase_request(
        "GET",
        "order_items",
        token,
        params={
            "select": "id,product_id,product_name,category,price,quantity,total",
            "order_id": f"eq.{order_id}",
            "user_id": f"eq.{user_id}",
            "order": "id.asc",
        },
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify(response.json())


@app.post("/api/orders/<int:order_id>/items")
def add_order_item(order_id):
    user_id, token, error = require_backend_access()

    if error:
        return error

    order, order_error = require_editable_order(user_id, token, order_id)
    if order_error:
        return order_error

    data = request.get_json(silent=True) or {}

    product_name = str(data.get("product_name") or "").strip()
    if not product_name:
        return jsonify({
            "detail": "A product name is required."
        }), 400

    quantity = data.get("quantity", 1)
    try:
        quantity = int(quantity)
    except (TypeError, ValueError):
        quantity = 0
    if quantity < 1 or quantity > 999:
        return jsonify({
            "detail": "Quantity must be a whole number between 1 and 999."
        }), 400

    # Price is always computed on the server from the price the client
    # looked up for this product, never from a client-supplied total.
    price = parse_non_negative_number(
        data.get("price", data.get("unit_price", 0))
    )
    if price is None:
        return jsonify({
            "detail": "Item price must be a non-negative number."
        }), 400

    item = {
        "user_id": user_id,
        "order_id": order_id,
        "order_number": order["order_number"],
        "product_name": product_name,
        "category": data.get("category") or "Other",
        "quantity": quantity,
        "price": price,
        "total": round(price * quantity, 2),
    }

    response = supabase_request(
        "POST",
        "order_items",
        token,
        json_data=item,
        headers={"Prefer": "return=representation"},
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify(response.json()), 201


@app.delete("/api/orders/<int:order_id>/items")
def delete_order_items(order_id):
    user_id, token, error = require_backend_access()

    if error:
        return error

    _, order_error = require_editable_order(user_id, token, order_id)
    if order_error:
        return order_error

    response = supabase_request(
        "DELETE",
        "order_items",
        token,
        params={
            "order_id": f"eq.{order_id}",
            "user_id": f"eq.{user_id}",
        },
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify({"success": True})


@app.put("/api/orders/<int:order_id>/items")
def replace_order_items(order_id):
    user_id, token, error = require_backend_access()

    if error:
        return error

    active_staff, staff_error = require_active_staff(user_id, token)
    if staff_error:
        return staff_error

    data = request.get_json(silent=True) or {}
    response = supabase_request(
        "POST",
        "rpc/replace_restaurant_order_items",
        token,
        json_data={
            "p_user_id": user_id,
            "p_order_id": order_id,
            "p_items": data.get("items"),
            "p_staff_id": active_staff["staff_id"],
        },
    )
    if not response.ok:
        return supabase_error(response)

    result = response.json()
    if not isinstance(result, dict):
        return jsonify({
            "detail": "The database returned an invalid order edit result."
        }), 502
    if result.get("success") is not True:
        return jsonify(result), 409

    return jsonify(result)


# =========================================================
# PAYMENTS
# =========================================================

@app.get("/api/orders/<int:order_id>/payments")
def get_payments(order_id):
    user_id, token, error = require_backend_access()

    if error:
        return error

    authorization_error = require_operational_order_access(
        user_id,
        token,
        order_id,
    )
    if authorization_error:
        return authorization_error

    response = supabase_request(
        "GET",
        "payments",
        token,
        params={
            "select": "id,payment_method,amount,status,paid_at,staff_id,staff_name",
            "order_id": f"eq.{order_id}",
            "user_id": f"eq.{user_id}",
            "order": "id.asc",
        },
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify(response.json())


@app.post("/api/orders/<int:order_id>/payments")
def create_payment(order_id):
    user_id, token, error = require_backend_access()

    if error:
        return error

    order_access_error = require_operational_order_access(
        user_id,
        token,
        order_id,
    )
    if order_access_error:
        return order_access_error

    active_staff, staff_error = require_active_staff(user_id, token)
    if staff_error:
        return staff_error

    data = request.get_json(silent=True) or {}

    amount = parse_non_negative_number(data.get("amount", 0))
    if amount is None:
        return jsonify({
            "detail": "Payment amount must be a non-negative number."
        }), 400

    payment_status = str(data.get("status") or "Paid")
    if payment_status == "Refunded":
        return jsonify({
            "detail": "Record refunds only after a refund or reversal has actually been processed through the payment provider."
        }), 409
    if payment_status not in ("Paid", "Pending"):
        return jsonify({
            "detail": "Payment status must be Paid or Pending."
        }), 400

    payment = {
        "user_id": user_id,
        "order_id": order_id,
        "payment_method": data.get(
            "payment_method",
            "Cash",
        ),
        "amount": amount,
        "status": payment_status,
        "paid_at": data.get("paid_at"),
        "staff_id": active_staff["staff_id"],
        "staff_name": active_staff["staff_name"],
    }

    payment = {
        key: value
        for key, value in payment.items()
        if value is not None
    }

    response = supabase_request(
        "POST",
        "payments",
        token,
        json_data=payment,
        headers={"Prefer": "return=representation"},
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify(response.json()), 201


# =========================================================
# KITCHEN
# =========================================================

@app.get("/api/kitchen")
def get_kitchen():
    user_id, token, error = require_backend_access()

    if error:
        return error

    response = supabase_request(
        "GET",
        "kitchen_orders",
        token,
        params={
            "select": "id,order_id,status,started_at,ready_at,completed_at",
            "user_id": f"eq.{user_id}",
            "order": "id.desc",
        },
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify(response.json())


@app.post("/api/kitchen")
def create_kitchen():
    user_id, token, error = require_backend_access()

    if error:
        return error

    _, staff_error = require_active_staff(user_id, token)
    if staff_error:
        return staff_error

    data = request.get_json(silent=True) or {}
    try:
        order_id = int(data.get("order_id"))
    except (TypeError, ValueError):
        return jsonify({"detail": "A valid order ID is required."}), 400

    requested_status = str(data.get("status") or "New")
    if requested_status in ("Cancelled", "Rejected", "Refunded", "VOIDED"):
        return jsonify({
            "detail": "Use the Manager-authorized Void Order action and provide a reason."
        }), 409
    if requested_status not in ALLOWED_ORDER_STATUSES:
        return jsonify({
            "detail": "That kitchen status is not recognised."
        }), 400
    result, status_error = update_restaurant_order_status(
        user_id,
        token,
        order_id,
        requested_status,
    )
    if status_error:
        return status_error

    return jsonify(result), 201


@app.put("/api/kitchen/<int:kitchen_id>")
def update_kitchen(kitchen_id):
    user_id, token, error = require_backend_access()

    if error:
        return error

    _, staff_error = require_active_staff(user_id, token)
    if staff_error:
        return staff_error

    data = request.get_json(silent=True) or {}
    if "status" not in data:
        return jsonify({
            "detail": "A kitchen status is required."
        }), 400

    kitchen_response = supabase_request(
        "GET",
        "kitchen_orders",
        token,
        params={
            "select": "id,order_id",
            "id": f"eq.{kitchen_id}",
            "user_id": f"eq.{user_id}",
            "limit": "1",
        },
    )
    if not kitchen_response.ok:
        return supabase_error(kitchen_response)

    kitchen_orders = kitchen_response.json()
    if not kitchen_orders:
        return jsonify({"detail": "Kitchen order not found."}), 404

    order_id = kitchen_orders[0]["order_id"]
    if "order_id" in data and str(data["order_id"]) != str(order_id):
        return jsonify({
            "detail": "A kitchen order cannot be reassigned to another order."
        }), 409

    requested_status = str(data["status"])
    if requested_status in ("Cancelled", "Rejected", "Refunded", "VOIDED"):
        return jsonify({
            "detail": "Use the Manager-authorized Void Order action and provide a reason."
        }), 409
    if requested_status not in ALLOWED_ORDER_STATUSES:
        return jsonify({
            "detail": "That kitchen status is not recognised."
        }), 400
    result, status_error = update_restaurant_order_status(
        user_id,
        token,
        order_id,
        requested_status,
    )
    if status_error:
        return status_error
    return jsonify(result)


# =========================================================
# INVENTORY DEDUCTION
# =========================================================

@app.post("/api/orders/<int:order_id>/deduct-inventory")
def deduct_order_inventory(order_id):
    user_id, token, error = require_backend_access()

    if error:
        return error

    _, staff_error = require_active_staff(user_id, token)
    if staff_error:
        return staff_error

    result, status_error = update_restaurant_order_status(
        user_id,
        token,
        order_id,
        "Preparing",
    )
    if status_error:
        return status_error
    return jsonify(result)


@app.post("/api/inventory/prep-batches")
def record_prep_batch():
    user_id, token, error = require_backend_access()

    if error:
        return error

    active_staff, staff_error = require_active_staff(user_id, token)
    if staff_error:
        return staff_error

    authorization_error = require_manager_authorization(
        user_id,
        token,
        "inventory_adjustment",
        consume=True,
        expected_context={"action": "prep_batch"},
    )
    if authorization_error:
        return authorization_error

    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        data = {}
    data["staff_id"] = active_staff["staff_id"]
    data["staff_name"] = active_staff["staff_name"]
    response = supabase_request(
        "POST",
        "rpc/record_restaurant_prep_batch",
        token,
        json_data={
            "p_user_id": user_id,
            "p_batch": data,
        },
    )
    if not response.ok:
        return supabase_error(response)

    result = response.json()
    if not isinstance(result, dict):
        return jsonify({
            "detail": "The database returned an invalid prep batch result."
        }), 502
    if result.get("success") is not True:
        return jsonify(result), 409

    return jsonify(result), 201


# =========================================================
# STAFF
# =========================================================

@app.get("/api/staff/session")
def get_staff_session():
    user_id, token, error = require_backend_access()
    if error:
        return error

    active, active_error = get_active_staff_record(user_id, token)
    if active_error:
        return active_error
    return jsonify({"active_staff": active})


@app.post("/api/staff/clock-in")
def clock_in_staff():
    user_id, token, error = require_backend_access()
    if error:
        return error

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        data = {}
    try:
        staff_id = int(data.get("staff_id"))
    except (TypeError, ValueError):
        staff_id = 0
    context = {"staff_id": staff_id} if staff_id > 0 else {}

    active, active_error = get_active_staff_record(user_id, token)
    if active_error:
        return active_error
    if active:
        return jsonify({
            "detail": (
                f"{active['staff_name']} is already clocked in on this station. "
                "Clock out before changing staff."
            ),
            "code": "staff_already_clocked_in",
        }), 409

    authorization_error = require_manager_authorization(
        user_id,
        token,
        "staff_clock_in",
        consume=True,
        expected_context=context,
    )
    if authorization_error:
        return authorization_error

    staff_member, staff_error = get_active_staff_member(
        user_id,
        token,
        staff_id,
    )
    if staff_error:
        return staff_error

    browser_hash = staff_browser_session_hash(create=True)
    if not browser_hash:
        return jsonify({
            "detail": "Staff sessions are not configured on the server.",
            "code": "manager_auth_unavailable",
        }), 503

    response = supabase_request(
        "POST",
        "staff_clock_sessions",
        token,
        json_data={
            "user_id": user_id,
            "staff_id": staff_member["id"],
            "staff_name": staff_member["name"],
            "browser_session_hash": browser_hash,
        },
        headers={"Prefer": "return=representation"},
    )
    if not response.ok:
        if response.status_code == 409:
            audit_error = record_manager_authorization(
                user_id,
                token,
                "staff_clock_in",
                "rejected",
                {
                    "context": context,
                    "requesting_staff_id": staff_member["id"],
                    "requesting_staff_name": staff_member["name"],
                },
            )
            if audit_error:
                return audit_error
            return jsonify({
                "detail": (
                    "This staff member already has an open clock-in. "
                    "Resolve the existing shift before clocking in again."
                ),
                "code": "staff_already_clocked_in",
            }), 409
        return supabase_error(response)

    rows = response.json()
    if not isinstance(rows, list) or not rows:
        return jsonify({
            "detail": "The clock-in was not confirmed by the database."
        }), 502

    clock_session = rows[0]
    session["active_staff"] = {
        "staff_id": clock_session["staff_id"],
        "staff_name": clock_session["staff_name"],
        "clock_session_id": clock_session["id"],
    }
    session.permanent = True
    return jsonify({"active_staff": clock_session}), 201


@app.post("/api/staff/clock-out")
def clock_out_staff():
    user_id, token, error = require_backend_access()
    if error:
        return error

    active, active_error = get_active_staff_record(user_id, token)
    if active_error:
        return active_error
    if not active:
        return jsonify({
            "detail": "There is no staff member clocked in on this station.",
            "code": "staff_clock_required",
        }), 409

    context = {"staff_id": int(active["staff_id"])}
    authorization_error = require_manager_authorization(
        user_id,
        token,
        "staff_clock_out",
        consume=True,
        expected_context=context,
    )
    if authorization_error:
        return authorization_error

    browser_hash = staff_browser_session_hash()
    response = supabase_request(
        "PATCH",
        "staff_clock_sessions",
        token,
        params={
            "id": f"eq.{active['id']}",
            "user_id": f"eq.{user_id}",
            "staff_id": f"eq.{active['staff_id']}",
            "browser_session_hash": f"eq.{browser_hash}",
            "clock_out_at": "is.null",
        },
        json_data={"clock_out_at": datetime.now(timezone.utc).isoformat()},
        headers={"Prefer": "return=representation"},
    )
    if not response.ok:
        return supabase_error(response)

    rows = response.json()
    if not isinstance(rows, list) or not rows:
        return jsonify({
            "detail": "The active shift changed before clock-out completed."
        }), 409

    session.pop("active_staff", None)
    return jsonify({"clocked_out": True, "clock_session": rows[0]})


@app.get("/api/staff")
def get_staff():
    user_id, token, error = require_backend_access()

    if error:
        return error

    return load_staff_records(
        user_id,
        token,
        "id,name,staff_name,role,active",
    )


@app.get("/api/admin/staff")
def get_admin_staff():
    user_id, token, error = require_backend_access()
    if error:
        return error

    authorization_error = require_manager_authorization(
        user_id,
        token,
        "admin_dashboard",
    )
    if authorization_error:
        return authorization_error

    return load_staff_records(
        user_id,
        token,
        "id,name,staff_name,role,email,contact_information,active,employment_status,valid_id_type,face_verification_status,face_verification_date,identity_provider_reference",
    )


def load_staff_records(user_id, token, columns):
    response = supabase_request(
        "GET",
        "staff",
        token,
        params={
            "select": columns,
            "user_id": f"eq.{user_id}",
            "order": "id.asc",
        },
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify(response.json())


def get_staff_identity_verification(user_id, token, external_user_id):
    response = supabase_request(
        "GET",
        "staff_identity_verifications",
        token,
        params={
            "select": (
                "external_user_id,status,sumsub_applicant_id,"
                "detected_id_type,verified_at,manager_reviewed_at,"
                "provider_event_at"
            ),
            "user_id": f"eq.{user_id}",
            "external_user_id": f"eq.{external_user_id}",
            "limit": "1",
        },
    )
    if not response.ok:
        return None, supabase_error(response)
    rows = response.json()
    if not isinstance(rows, list) or not rows:
        return None, (jsonify({
            "detail": "The verification session was not found.",
            "code": "identity_session_not_found",
        }), 404)
    return rows[0], None


def parse_sumsub_event_timestamp(payload):
    value = payload.get("createdAtMs")
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        try:
            return datetime.fromtimestamp(
                value / 1000,
                tz=timezone.utc,
            )
        except (OverflowError, OSError, ValueError):
            return None
    if isinstance(value, str) and value.strip().isdigit():
        try:
            return datetime.fromtimestamp(
                int(value.strip()) / 1000,
                tz=timezone.utc,
            )
        except (OverflowError, OSError, ValueError):
            return None
    value = payload.get("createdAt")
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def is_valid_sumsub_applicant_id(applicant_id):
    return bool(applicant_id) and all(
        (character.isascii() and character.isalnum())
        or character in "-_"
        for character in applicant_id
    )


def get_sumsub_applicant_summary(applicant_id):
    if not is_valid_sumsub_applicant_id(applicant_id):
        return None, None, "Sumsub did not return a valid applicant reference."

    path = (
        "/resources/applicants/"
        f"{quote(applicant_id, safe='')}/one"
    )
    response = sumsub_api_request("GET", path)
    if not response.ok:
        app.logger.warning(
            "Sumsub applicant details request failed with HTTP %s",
            response.status_code,
        )
        return None, None, (
            "Sumsub approved the verification, but extracted details "
            "could not be loaded. Check the app token's applicant-view permissions."
        )

    try:
        applicant = response.json()
    except ValueError:
        return None, None, "Sumsub returned an unreadable applicant response."
    if not isinstance(applicant, dict):
        return None, None, "Sumsub returned an unreadable applicant response."

    info = applicant.get("info")
    info = info if isinstance(info, dict) else {}
    full_name = " ".join(
        str(info.get(field) or "").strip()
        for field in ("firstName", "middleName", "lastName")
        if str(info.get(field) or "").strip()
    )
    extracted = {
        "name": full_name or None,
        "date_of_birth": str(info.get("dob") or "").strip() or None,
    }

    documents = applicant.get("idDocs")
    documents = documents if isinstance(documents, list) else []
    document = next(
        (
            item for item in documents
            if isinstance(item, dict) and item.get("idDocType")
        ),
        {},
    )
    document_type = str(document.get("idDocType") or "").strip() or None
    extracted["country"] = str(document.get("country") or "").strip() or None
    return extracted, document_type, None


def remove_sumsub_applicant(external_user_id, applicant_id=None):
    configuration_error = sumsub_configuration_error()
    if configuration_error:
        return configuration_error

    if not applicant_id:
        lookup_path = (
            "/resources/applicants/-;externalUserId="
            f"{quote(external_user_id, safe='')}/one"
        )
        lookup_response = sumsub_api_request("GET", lookup_path)
        if lookup_response.status_code == 404:
            return None
        if not lookup_response.ok:
            app.logger.warning(
                "Sumsub applicant lookup for deletion failed with HTTP %s",
                lookup_response.status_code,
            )
            return jsonify({
                "detail": (
                    "Sumsub could not locate the applicant for deletion. "
                    "Check the app token's applicant-view permissions."
                ),
                "code": "sumsub_deletion_failed",
            }), 502
        try:
            applicant = lookup_response.json()
        except ValueError:
            applicant = {}
        applicant_id = (
            applicant.get("id") if isinstance(applicant, dict) else None
        )
        if not applicant_id:
            return jsonify({
                "detail": "Sumsub did not return an applicant ID for deletion.",
                "code": "sumsub_deletion_failed",
            }), 502

    applicant_id = str(applicant_id)
    if not is_valid_sumsub_applicant_id(applicant_id):
        return jsonify({
            "detail": "The stored Sumsub applicant reference is invalid.",
            "code": "sumsub_deletion_failed",
        }), 409

    delete_response = sumsub_api_request(
        "DELETE",
        f"/resources/applicants/{quote(applicant_id, safe='')}",
    )
    if delete_response.status_code == 404:
        return None
    if not delete_response.ok:
        app.logger.warning(
            "Sumsub applicant removal failed with HTTP %s",
            delete_response.status_code,
        )
        return jsonify({
            "detail": (
                "Sumsub did not delete the identity data. Enable the "
                "Remove applicants or Perform sensitive actions permission "
                "for the server app token, then retry."
            ),
            "code": "sumsub_deletion_failed",
        }), 502
    return None


@app.post("/api/staff/identity/sessions")
def create_staff_identity_session():
    user_id, token, error = require_backend_access()
    if error:
        return error

    authorization_error = require_manager_authorization(
        user_id,
        token,
        ("admin_dashboard", "staff_management"),
    )
    if authorization_error:
        return authorization_error

    data = request.get_json(silent=True)
    if not isinstance(data, dict) or data.get("privacy_consent") is not True:
        return jsonify({
            "detail": "Review and accept the identity verification privacy notice first.",
            "code": "identity_consent_required",
        }), 400

    configuration_error = sumsub_configuration_error()
    if configuration_error:
        return configuration_error

    external_user_id = str(uuid.uuid4())
    access_path = "/resources/accessTokens/sdk"
    access_body = {
        "userId": external_user_id,
        "levelName": SUMSUB_LEVEL_NAME,
        "ttlInSecs": 600,
    }
    sumsub_response = sumsub_api_request(
        "POST",
        access_path,
        body=access_body,
    )
    if not sumsub_response.ok:
        app.logger.warning(
            "Sumsub SDK access token request failed with HTTP %s",
            sumsub_response.status_code,
        )
        return jsonify({
            "detail": (
                "Sumsub could not start identity verification. "
                "Check the server credentials and configured verification level."
            ),
            "code": "sumsub_session_failed",
        }), 502

    try:
        provider_result = sumsub_response.json()
    except ValueError:
        provider_result = {}
    access_token = (
        provider_result.get("token")
        if isinstance(provider_result, dict)
        else None
    )
    if not isinstance(access_token, str) or not access_token:
        return jsonify({
            "detail": "Sumsub did not return an SDK access token.",
            "code": "sumsub_session_failed",
        }), 502

    verification = {
        "user_id": user_id,
        "external_user_id": external_user_id,
        "status": "Pending Review",
        "consent_accepted_at": datetime.now(timezone.utc).isoformat(),
        "consent_notice_version": STAFF_IDENTITY_CONSENT_VERSION,
    }
    save_response = supabase_request(
        "POST",
        "staff_identity_verifications",
        token,
        json_data=verification,
        headers={"Prefer": "return=minimal"},
    )
    if not save_response.ok:
        return supabase_error(save_response)

    return jsonify({
        "external_user_id": external_user_id,
        "access_token": access_token,
        "status": "Pending Review",
    }), 201


@app.post("/api/staff/identity/sessions/<external_user_id>/token")
def refresh_staff_identity_access_token(external_user_id):
    user_id, token, error = require_backend_access()
    if error:
        return error

    authorization_error = require_manager_authorization(
        user_id,
        token,
        ("admin_dashboard", "staff_management"),
    )
    if authorization_error:
        return authorization_error
    configuration_error = sumsub_configuration_error()
    if configuration_error:
        return configuration_error

    try:
        external_user_id = str(uuid.UUID(external_user_id))
    except (ValueError, AttributeError):
        return jsonify({
            "detail": "The verification session reference is invalid.",
            "code": "identity_session_not_found",
        }), 404

    verification, verification_error = get_staff_identity_verification(
        user_id,
        token,
        external_user_id,
    )
    if verification_error:
        return verification_error
    if verification.get("status") != "Pending Review":
        return jsonify({
            "detail": "A new SDK token is available only while review is pending.",
            "code": "identity_session_not_pending",
        }), 409

    access_path = "/resources/accessTokens/sdk"
    access_body = {
        "userId": external_user_id,
        "levelName": SUMSUB_LEVEL_NAME,
        "ttlInSecs": 600,
    }
    response = sumsub_api_request("POST", access_path, body=access_body)
    if not response.ok:
        app.logger.warning(
            "Sumsub SDK token refresh failed with HTTP %s",
            response.status_code,
        )
        return jsonify({
            "detail": "Sumsub could not refresh the verification session.",
            "code": "sumsub_session_failed",
        }), 502
    try:
        result = response.json()
    except ValueError:
        result = {}
    if not isinstance(result, dict) or not result.get("token"):
        return jsonify({
            "detail": "Sumsub did not return an SDK access token.",
            "code": "sumsub_session_failed",
        }), 502
    return jsonify({"access_token": result["token"]})


@app.get("/api/staff/identity/sessions/<external_user_id>")
def get_staff_identity_session_status(external_user_id):
    user_id, token, error = require_backend_access()
    if error:
        return error

    authorization_error = require_manager_authorization(
        user_id,
        token,
        "admin_dashboard",
    )
    if authorization_error:
        return authorization_error
    configuration_error = sumsub_configuration_error()
    if configuration_error:
        return configuration_error

    try:
        external_user_id = str(uuid.UUID(external_user_id))
    except (ValueError, AttributeError):
        return jsonify({
            "detail": "The verification session reference is invalid.",
            "code": "identity_session_not_found",
        }), 404

    verification, verification_error = get_staff_identity_verification(
        user_id,
        token,
        external_user_id,
    )
    if verification_error:
        return verification_error

    result = {
        "external_user_id": external_user_id,
        "status": verification.get("status"),
    }
    if verification.get("status") != "Verified":
        return jsonify(result)

    extracted, document_type, details_error = get_sumsub_applicant_summary(
        verification.get("sumsub_applicant_id")
    )
    if details_error:
        result["details_error"] = details_error
        return jsonify(result)
    if not document_type:
        result["details_error"] = (
            "Sumsub approved the session, but no recognized ID type was returned."
        )
        return jsonify(result)

    if verification.get("detected_id_type") != document_type:
        update_response = supabase_request(
            "PATCH",
            "staff_identity_verifications",
            token,
            params={
                "user_id": f"eq.{user_id}",
                "external_user_id": f"eq.{external_user_id}",
                "status": "eq.Verified",
            },
            json_data={"detected_id_type": document_type},
        )
        if not update_response.ok:
            return supabase_error(update_response)

    result["detected_id_type"] = document_type
    result["extracted_information"] = extracted
    return jsonify(result)


@app.post("/api/staff/identity/sessions/<external_user_id>/review")
def confirm_staff_identity_review(external_user_id):
    user_id, token, error = require_backend_access()
    if error:
        return error

    authorization_error = require_manager_authorization(
        user_id,
        token,
        ("admin_dashboard", "staff_management"),
    )
    if authorization_error:
        return authorization_error

    data = request.get_json(silent=True)
    if not isinstance(data, dict) or data.get("reviewed") is not True:
        return jsonify({
            "detail": "Confirm that you reviewed the extracted identity details.",
            "code": "identity_review_required",
        }), 400
    try:
        external_user_id = str(uuid.UUID(external_user_id))
    except (ValueError, AttributeError):
        return jsonify({
            "detail": "The verification session reference is invalid.",
            "code": "identity_session_not_found",
        }), 404

    verification, verification_error = get_staff_identity_verification(
        user_id,
        token,
        external_user_id,
    )
    if verification_error:
        return verification_error
    if verification.get("status") != "Verified":
        return jsonify({
            "detail": "Only a provider-verified identity can be reviewed.",
            "code": "identity_verification_incomplete",
        }), 409

    extracted, document_type, details_error = get_sumsub_applicant_summary(
        verification.get("sumsub_applicant_id")
    )
    if details_error:
        return jsonify({
            "detail": details_error,
            "code": "identity_details_unavailable",
        }), 502
    if not document_type:
        return jsonify({
            "detail": (
                "Sumsub approved the session, but no recognized ID type "
                "was returned. Staff registration cannot continue."
            ),
            "code": "identity_document_unrecognized",
        }), 409

    reviewed_at = datetime.now(timezone.utc).isoformat()
    update_response = supabase_request(
        "PATCH",
        "staff_identity_verifications",
        token,
        params={
            "user_id": f"eq.{user_id}",
            "external_user_id": f"eq.{external_user_id}",
            "status": "eq.Verified",
        },
        json_data={
            "detected_id_type": document_type,
            "manager_reviewed_at": reviewed_at,
        },
    )
    if not update_response.ok:
        return supabase_error(update_response)

    return jsonify({
        "reviewed": True,
        "reviewed_at": reviewed_at,
        "detected_id_type": document_type,
        "extracted_information": extracted,
    })


@app.delete("/api/staff/identity/sessions/<external_user_id>")
def delete_staff_identity_session(external_user_id):
    user_id, token, error = require_backend_access()
    if error:
        return error

    authorization_error = require_manager_authorization(
        user_id,
        token,
        ("admin_dashboard", "staff_management"),
    )
    if authorization_error:
        return authorization_error

    try:
        external_user_id = str(uuid.UUID(external_user_id))
    except (ValueError, AttributeError):
        return jsonify({
            "detail": "The verification session reference is invalid.",
            "code": "identity_session_not_found",
        }), 404

    verification, verification_error = get_staff_identity_verification(
        user_id,
        token,
        external_user_id,
    )
    if verification_error:
        return verification_error
    remove_error = remove_sumsub_applicant(
        external_user_id,
        verification.get("sumsub_applicant_id"),
    )
    if remove_error:
        return remove_error

    delete_response = supabase_request(
        "DELETE",
        "staff_identity_verifications",
        token,
        params={
            "user_id": f"eq.{user_id}",
            "external_user_id": f"eq.{external_user_id}",
        },
    )
    if not delete_response.ok:
        return supabase_error(delete_response)
    return jsonify({"deleted": True})


@app.post("/api/sumsub/webhook")
def receive_sumsub_webhook():
    configuration_error = sumsub_configuration_error(webhook=True)
    if configuration_error:
        return configuration_error

    raw_body = request.get_data(cache=False)
    if not verify_sumsub_webhook_digest(raw_body):
        return jsonify({
            "detail": "The Sumsub webhook signature is invalid.",
            "code": "sumsub_webhook_signature_invalid",
        }), 401

    try:
        payload = json.loads(raw_body)
    except (ValueError, UnicodeDecodeError):
        return jsonify({
            "detail": "The Sumsub webhook payload is invalid.",
            "code": "sumsub_webhook_invalid",
        }), 400
    if not isinstance(payload, dict):
        return jsonify({
            "detail": "The Sumsub webhook payload is invalid.",
            "code": "sumsub_webhook_invalid",
        }), 400

    if payload.get("testMode") is True:
        return jsonify({"received": True, "test_mode": True})

    if payload.get("levelName") != SUMSUB_LEVEL_NAME:
        return jsonify({"received": True, "ignored": True})

    external_user_id = payload.get("externalUserId")
    try:
        external_user_id = str(uuid.UUID(str(external_user_id)))
    except (ValueError, AttributeError):
        return jsonify({"received": True, "ignored": True})

    user_id, token, error = require_backend_access()
    if error:
        return error

    verification, verification_error = get_staff_identity_verification(
        user_id,
        token,
        external_user_id,
    )
    if verification_error:
        if verification_error[1] == 404:
            return jsonify({"received": True, "ignored": True})
        return verification_error

    event_type = payload.get("type")
    if (
        event_type != "applicantReviewed"
        or payload.get("reviewStatus") != "completed"
    ):
        return jsonify({"received": True, "pending_review": True})
    provider_event_at = parse_sumsub_event_timestamp(payload)
    if provider_event_at is None:
        return jsonify({"received": True, "ignored": True})
    previous_event_at = verification.get("provider_event_at")
    if previous_event_at:
        try:
            previous_event_at = datetime.fromisoformat(
                str(previous_event_at).replace("Z", "+00:00")
            )
            if previous_event_at.tzinfo is None:
                previous_event_at = previous_event_at.replace(
                    tzinfo=timezone.utc
                )
            if provider_event_at <= previous_event_at:
                return jsonify({"received": True, "duplicate": True})
        except ValueError:
            app.logger.warning(
                "Ignoring invalid stored Sumsub event timestamp"
            )

    review_result = payload.get("reviewResult")
    review_result = review_result if isinstance(review_result, dict) else {}
    review_answer = review_result.get("reviewAnswer")
    status = "Pending Review"
    if review_answer == "GREEN":
        status = "Verified"
    elif review_answer == "RED":
        status = "Failed"
    else:
        return jsonify({"received": True, "pending_review": True})

    update_data = {
        "status": status,
        "sumsub_applicant_id": str(payload.get("applicantId") or "") or None,
        "review_result": str(review_answer or "") or None,
        "provider_event_at": provider_event_at.isoformat(),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    if status == "Verified":
        update_data["verified_at"] = datetime.now(timezone.utc).isoformat()
    elif verification.get("status") != status:
        update_data["manager_reviewed_at"] = None
        update_data["verified_at"] = None
    update_response = supabase_request(
        "PATCH",
        "staff_identity_verifications",
        token,
        params={
            "user_id": f"eq.{user_id}",
            "external_user_id": f"eq.{external_user_id}",
        },
        json_data=update_data,
    )
    if not update_response.ok:
        return supabase_error(update_response)
    return jsonify({"received": True})


@app.post("/api/staff")
def create_staff():
    user_id, token, error = require_backend_access()

    if error:
        return error
    authorization_error = require_manager_authorization(
        user_id,
        token,
        ("admin_dashboard", "staff_management"),
    )
    if authorization_error:
        return authorization_error

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({
            "detail": "Submit staff registration details as a JSON object."
        }), 400
    staff_name = str(data.get("staff_name") or data.get("name") or "").strip()
    role = str(data.get("role") or "").strip()
    contact_information = str(
        data.get("contact_information") or data.get("email") or ""
    ).strip()
    employment_status = str(data.get("employment_status") or "").strip()
    external_user_id = str(data.get("identity_verification_id") or "").strip()

    if not all((
        staff_name,
        role,
        contact_information,
        external_user_id,
    )):
        return jsonify({
            "detail": "Complete the staff details and provider verification."
        }), 400

    if employment_status not in ("Active", "Inactive", "On Leave"):
        return jsonify({
            "detail": "Choose a valid employment status."
        }), 400

    try:
        external_user_id = str(uuid.UUID(external_user_id))
    except ValueError:
        return jsonify({
            "detail": "The verification session reference is invalid.",
            "code": "identity_session_not_found",
        }), 400

    verification, verification_error = get_staff_identity_verification(
        user_id,
        token,
        external_user_id,
    )
    if verification_error:
        return verification_error
    if (
        verification.get("status") != "Verified"
        or not verification.get("detected_id_type")
        or not verification.get("verified_at")
        or not verification.get("manager_reviewed_at")
    ):
        return jsonify({
            "detail": (
                "Staff registration requires provider verification and "
                "manager review of the extracted identity details."
            ),
            "code": "identity_verification_incomplete",
        }), 409

    existing_staff = supabase_request(
        "GET",
        "staff",
        token,
        params={
            "select": "id",
            "user_id": f"eq.{user_id}",
            "identity_provider_reference": f"eq.{external_user_id}",
            "limit": "1",
        },
    )
    if not existing_staff.ok:
        return supabase_error(existing_staff)
    if existing_staff.json():
        return jsonify({
            "detail": "This identity verification has already been used for a staff record.",
            "code": "identity_verification_already_used",
        }), 409

    staff = {
        "user_id": user_id,
        "name": staff_name,
        "staff_name": staff_name,
        "role": role,
        "email": contact_information,
        "contact_information": contact_information,
        "active": employment_status == "Active",
        "employment_status": employment_status,
        "valid_id_type": verification["detected_id_type"],
        "valid_id_reference": None,
        "face_verification_status": "Verified",
        "face_verification_date": verification["verified_at"],
        "identity_provider_reference": external_user_id,
    }

    response = supabase_request(
        "POST",
        "staff",
        token,
        json_data=staff,
        headers={"Prefer": "return=representation"},
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify(response.json()), 201


@app.put("/api/staff/<int:staff_id>")
def update_staff(staff_id):
    user_id, token, error = require_backend_access()

    if error:
        return error
    authorization_error = require_manager_authorization(
        user_id,
        token,
        ("admin_dashboard", "staff_management"),
    )
    if authorization_error:
        return authorization_error

    data = request.get_json(silent=True) or {}
    update_data = {
        key: data[key]
        for key in ("name", "role", "email", "active")
        if key in data
    }

    if not update_data:
        return jsonify({"detail": "No staff fields to update."}), 400

    response = supabase_request(
        "PATCH",
        "staff",
        token,
        params={
            "id": f"eq.{staff_id}",
            "user_id": f"eq.{user_id}",
        },
        json_data=update_data,
        headers={"Prefer": "return=representation"},
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify(response.json())


@app.delete("/api/staff/<int:staff_id>")
def delete_staff(staff_id):
    user_id, token, error = require_backend_access()

    if error:
        return error
    authorization_error = require_manager_authorization(
        user_id,
        token,
        ("admin_dashboard", "staff_management"),
    )
    if authorization_error:
        return authorization_error

    staff_response = supabase_request(
        "GET",
        "staff",
        token,
        params={
            "select": "identity_provider_reference",
            "id": f"eq.{staff_id}",
            "user_id": f"eq.{user_id}",
            "limit": "1",
        },
    )
    if not staff_response.ok:
        return supabase_error(staff_response)
    staff_rows = staff_response.json()
    if not isinstance(staff_rows, list) or not staff_rows:
        return jsonify({"detail": "The staff member was not found."}), 404

    external_user_id = staff_rows[0].get("identity_provider_reference")
    if external_user_id:
        try:
            external_user_id = str(uuid.UUID(str(external_user_id)))
        except ValueError:
            return jsonify({
                "detail": (
                    "The stored identity reference is invalid. "
                    "The staff record was not removed."
                ),
                "code": "identity_reference_invalid",
            }), 409
        verification, verification_error = get_staff_identity_verification(
            user_id,
            token,
            external_user_id,
        )
        if verification_error and verification_error[1] != 404:
            return verification_error
        applicant_id = (
            verification.get("sumsub_applicant_id")
            if verification
            else None
        )
        remove_error = remove_sumsub_applicant(
            external_user_id,
            applicant_id,
        )
        if remove_error:
            return remove_error
        if verification:
            verification_delete = supabase_request(
                "DELETE",
                "staff_identity_verifications",
                token,
                params={
                    "user_id": f"eq.{user_id}",
                    "external_user_id": f"eq.{external_user_id}",
                },
            )
            if not verification_delete.ok:
                return supabase_error(verification_delete)

    response = supabase_request(
        "DELETE",
        "staff",
        token,
        params={
            "id": f"eq.{staff_id}",
            "user_id": f"eq.{user_id}",
        },
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify({"success": True})


@app.errorhandler(Exception)
def handle_unexpected_error(error):
    # Let Flask's own HTTP errors (404, 405, ...) pass through untouched.
    if isinstance(error, HTTPException):
        return error

    # Keep unexpected failures as JSON so the frontend can always read
    # the error message instead of falling back to statusText.
    return jsonify({
        "detail": "An unexpected server error occurred."
    }), 500


if __name__ == "__main__":
    app.run(
        host="127.0.0.1",
        port=5000,
        debug=os.getenv("FLASK_DEBUG", "").lower() in ("1", "true", "yes"),
    )
