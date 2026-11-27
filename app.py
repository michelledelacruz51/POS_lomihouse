from flask import Flask, jsonify, request, send_from_directory
from dotenv import load_dotenv
from werkzeug.security import check_password_hash, generate_password_hash
import requests
import os
import re
import secrets
import hashlib
from datetime import datetime, timedelta, timezone

load_dotenv()

app = Flask(__name__, static_folder=".", static_url_path="")

SUPABASE_URL = os.getenv("SUPABASE_URL", "").strip()
SUPABASE_ANON_KEY = os.getenv("SUPABASE_ANON_KEY", "").strip()
SUPABASE_SERVICE_ROLE_KEY = os.getenv(
    "SUPABASE_SERVICE_ROLE_KEY", ""
).strip()
SUPABASE_OWNER_ID = os.getenv("SUPABASE_OWNER_ID", "").strip()
STAFF_MOVEMENT_ADMIN_PIN = os.getenv(
    "STAFF_MOVEMENT_ADMIN_PIN", ""
).strip()
STAFF_MOVEMENT_ADMIN_NAME = os.getenv(
    "STAFF_MOVEMENT_ADMIN_NAME", "Administrator"
).strip() or "Administrator"


def load_supabase_config():
    global SUPABASE_URL, SUPABASE_ANON_KEY

    if SUPABASE_URL and SUPABASE_ANON_KEY:
        return

    config_path = os.path.join(
        os.path.dirname(os.path.abspath(__file__)),
        "supabase-config.js"
    )

    if not os.path.exists(config_path):
        return

    try:
        content = open(config_path, "r", encoding="utf-8").read()

        url_match = re.search(
            r'url\s*:\s*["\']([^"\']+)["\']',
            content
        )
        key_match = re.search(
            r'anonKey\s*:\s*["\']([^"\']+)["\']',
            content
        )

        if url_match and not SUPABASE_URL:
            SUPABASE_URL = url_match.group(1)

        if key_match and not SUPABASE_ANON_KEY:
            SUPABASE_ANON_KEY = key_match.group(1)

    except OSError:
        pass


load_supabase_config()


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


def require_admin_movement_access(user_id, token, action):
    if not STAFF_MOVEMENT_ADMIN_PIN:
        return jsonify({
            "detail": (
                "Set STAFF_MOVEMENT_ADMIN_PIN in the server environment "
                "before managing staff movements."
            )
        }), 503

    if len(STAFF_MOVEMENT_ADMIN_PIN) < 12:
        return jsonify({
            "detail": (
                "STAFF_MOVEMENT_ADMIN_PIN must be at least 12 characters."
            )
        }), 503

    cutoff = (
        datetime.now(timezone.utc) - timedelta(minutes=15)
    ).isoformat()
    attempts_response = supabase_request(
        "GET",
        "staff_movement_audit",
        token,
        params={
            "select": "id",
            "user_id": f"eq.{user_id}",
            "actor_name": "eq.Unverified admin",
            "outcome": "eq.unauthorized",
            "created_at": f"gte.{cutoff}",
            "limit": "5",
        },
    )
    if not attempts_response.ok:
        return supabase_error(attempts_response)

    if len(attempts_response.json()) >= 5:
        audit_response = insert_movement_audit(
            user_id,
            token,
            action,
            "rate_limited",
            actor_name="Unverified admin",
        )
        if not audit_response.ok:
            return supabase_error(audit_response)
        return jsonify({
            "detail": (
                "Too many unsuccessful admin PIN attempts. "
                "Try again after 15 minutes."
            )
        }), 429

    provided_pin = request.headers.get("X-Admin-Pin", "")
    if not secrets.compare_digest(
        provided_pin,
        STAFF_MOVEMENT_ADMIN_PIN,
    ):
        audit_response = insert_movement_audit(
            user_id,
            token,
            action,
            "unauthorized",
            actor_name="Unverified admin",
        )
        if not audit_response.ok:
            return supabase_error(audit_response)
        return jsonify({
            "detail": "Admin verification failed."
        }), 403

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
        "products": "id,name,category,price,recipe,active",
        "inventory": "id,item_name,category,stock,unit,reorder_level",
        "inventory_movements": "id,inventory_id,order_id,staff_id,staff_name,reason,movement_type,movement_quantity,unit,prep_batch_id,item_name,quantity_change,previous_stock,new_stock,created_at",
        "orders": "id,order_number,status,total,staff_id,staff_name,confirmation_key,confirmation_payload_hash,confirmed_at,inventory_deducted,inventory_restored",
        "order_items": "id,order_id,product_id,order_number,product_name,quantity,price,total",
        "payments": "id,order_id,payment_method,amount,status,paid_at",
        "kitchen_orders": "id,order_id,status",
        "staff": "id,name,role,email,active",
        "staff_movement_credentials": "user_id,staff_id,pin_hash",
        "staff_movements": "id,staff_id,staff_name,movement_type,status,verification_status,requested_at,reviewed_at,reviewed_by,response_token_hash,response_token_expires_at",
        "staff_movement_audit": "id,movement_id,staff_id,staff_name,actor_name,movement_type,action,outcome,verification_status,created_at",
        "order_inventory_deductions": "id,order_id,item_key,quantity,unit,restored,wasted,staff_id,staff_name",
        "prep_batches": "id,request_key,request_payload_hash,output_inventory_id,output_quantity,output_unit,staff_id,staff_name,created_at",
        "prep_batch_inputs": "id,prep_batch_id,inventory_id,quantity,unit",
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


# =========================================================
# FRONTEND
# =========================================================

@app.get("/")
def home():
    return send_from_directory(
        os.path.dirname(os.path.abspath(__file__)),
        "index.html",
    )


@app.get("/<path:filename>")
def serve_frontend(filename):
    base_directory = os.path.dirname(
        os.path.abspath(__file__)
    )

    file_path = os.path.join(base_directory, filename)

    if os.path.isfile(file_path):
        return send_from_directory(
            base_directory,
            filename,
        )

    return jsonify({"detail": "File not found."}), 404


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
            "select": "id,name,category,description,price,recipe,active",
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

    product = {
        "user_id": user_id,
        "name": data.get("name"),
        "category": data.get("category"),
        "description": data.get("description", ""),
        "price": data.get("price", 0),
        "recipe": data.get("recipe", {}),
        "active": data.get("active", True),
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

    allowed_fields = [
        "name",
        "category",
        "description",
        "price",
        "recipe",
        "active",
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


# =========================================================
# ORDERS
# =========================================================

@app.get("/api/orders")
def get_orders():
    user_id, token, error = require_backend_access()

    if error:
        return error

    response = supabase_request(
        "GET",
        "orders",
        token,
        params={
            "select": "id,order_number,order_type,status,total,delivery_fee,table_number,delivery_channel,delivery_order_number,payment_method,staff_id,staff_name,inventory_deducted,inventory_restored",
            "user_id": f"eq.{user_id}",
            "order": "id.desc",
        },
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify(response.json())


@app.post("/api/orders/confirm")
def confirm_order():
    user_id, token, error = require_backend_access()

    if error:
        return error

    data = request.get_json(silent=True) or {}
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

    data = request.get_json(silent=True) or {}

    order = {
        "user_id": user_id,
        "order_number": str(data.get("order_number", "")),
        "order_type": data.get("order_type", "Dine-In"),
        "table_number": data.get("table_number", data.get("table")),
        "delivery_fee": (
            data.get("delivery_fee", 0)
            if "delivery" in str(data.get("order_type", "")).lower()
            else None
        ),
        "total": data.get("total", 0),
        "status": "New",
        "payment_method": data.get("payment_method"),
        "delivery_channel": data.get("delivery_channel"),
        "delivery_order_number": data.get("delivery_order_number"),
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

    confirmed_orders = supabase_request(
        "GET",
        "orders",
        token,
        params={
            "select": "id",
            "user_id": f"eq.{user_id}",
            "inventory_deducted": "eq.true",
            "limit": "1",
        },
    )
    if not confirmed_orders.ok:
        return supabase_error(confirmed_orders)
    if confirmed_orders.json():
        return jsonify({
            "detail": "Confirmed order history is retained for inventory and sales audit. Individual confirmed orders cannot be deleted."
        }), 409

    response = supabase_request(
        "DELETE",
        "orders",
        token,
        params={
            "user_id": f"eq.{user_id}",
            "inventory_deducted": "eq.false",
        },
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify({"success": True})


@app.put("/api/orders/<int:order_id>")
def update_order(order_id):
    user_id, token, error = require_backend_access()

    if error:
        return error

    data = request.get_json(silent=True) or {}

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
    if update_data:
        existing_order = supabase_request(
            "GET",
            "orders",
            token,
            params={
                "select": "id,inventory_deducted",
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
        if existing_rows[0].get("inventory_deducted"):
            return jsonify({
                "detail": "Confirmed orders must be edited through the POS so ingredient stock and sales totals stay synchronized."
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

@app.get("/api/orders/<int:order_id>/items")
def get_order_items(order_id):
    user_id, token, error = require_backend_access()

    if error:
        return error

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

    item = {
        "user_id": user_id,
        "order_id": order_id,
        "order_number": order["order_number"],
        "product_name": data.get("product_name"),
        "category": data.get("category") or "Other",
        "quantity": data.get("quantity", 1),
        "price": data.get("price", data.get("unit_price", 0)),
        "total": data.get(
            "total",
            data.get("price", data.get("unit_price", 0))
            * data.get("quantity", 1),
        ),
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

    data = request.get_json(silent=True) or {}
    response = supabase_request(
        "POST",
        "rpc/replace_restaurant_order_items",
        token,
        json_data={
            "p_user_id": user_id,
            "p_order_id": order_id,
            "p_items": data.get("items"),
            "p_staff_id": data.get("staff_id"),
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

    response = supabase_request(
        "GET",
        "payments",
        token,
        params={
            "select": "id,payment_method,amount,status,paid_at",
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

    data = request.get_json(silent=True) or {}

    payment = {
        "user_id": user_id,
        "order_id": order_id,
        "payment_method": data.get(
            "payment_method",
            "Cash",
        ),
        "amount": data.get("amount", 0),
        "status": data.get("status", "Paid"),
        "paid_at": data.get("paid_at"),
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

    data = request.get_json(silent=True) or {}
    try:
        order_id = int(data.get("order_id"))
    except (TypeError, ValueError):
        return jsonify({"detail": "A valid order ID is required."}), 400

    result, status_error = update_restaurant_order_status(
        user_id,
        token,
        order_id,
        str(data.get("status") or "New"),
    )
    if status_error:
        return status_error

    return jsonify(result), 201


@app.put("/api/kitchen/<int:kitchen_id>")
def update_kitchen(kitchen_id):
    user_id, token, error = require_backend_access()

    if error:
        return error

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

    result, status_error = update_restaurant_order_status(
        user_id,
        token,
        order_id,
        str(data["status"]),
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

    data = request.get_json(silent=True) or {}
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

def record_unauthorized_movement(
    user_id,
    token,
    staff_id,
    staff_name,
    movement_type,
):
    response = supabase_request(
        "POST",
        "staff_movements",
        token,
        json_data={
            "user_id": user_id,
            "staff_id": staff_id,
            "staff_name": staff_name,
            "movement_type": movement_type,
            "status": "unauthorized",
            "verification_status": "not_checked",
        },
        headers={"Prefer": "return=representation"},
    )
    return response


def staff_movement_pin_is_rate_limited(user_id, token, staff_id):
    cutoff = (
        datetime.now(timezone.utc) - timedelta(minutes=15)
    ).isoformat()
    response = supabase_request(
        "GET",
        "staff_movement_audit",
        token,
        params={
            "select": "id",
            "user_id": f"eq.{user_id}",
            "staff_id": f"eq.{staff_id}",
            "action": "eq.movement_attempt",
            "outcome": "eq.unauthorized",
            "created_at": f"gte.{cutoff}",
            "limit": "5",
        },
    )
    if not response.ok:
        return None, response

    return len(response.json()) >= 5, None


@app.post("/api/staff/movements")
def request_staff_movement():
    user_id, token, error = require_backend_access()

    if error:
        return error

    data = request.get_json(silent=True) or {}
    movement_type = str(data.get("movement_type") or "")
    try:
        staff_id = int(data.get("staff_id"))
    except (TypeError, ValueError):
        staff_id = None

    if movement_type not in ("entry", "exit"):
        return jsonify({
            "detail": "Movement must be an entry or exit request."
        }), 400

    if staff_id is None or staff_id < 1:
        attempted = record_unauthorized_movement(
            user_id,
            token,
            None,
            "Unverified staff",
            movement_type,
        )
        if not attempted.ok:
            return supabase_error(attempted)
        return jsonify({"detail": "Staff PIN verification failed."}), 403

    staff_response = supabase_request(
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
    if not staff_response.ok:
        return supabase_error(staff_response)

    staff_rows = staff_response.json()
    staff_member = staff_rows[0] if staff_rows else None
    staff_name = (
        staff_member.get("name", "Unverified staff")
        if staff_member
        else "Unverified staff"
    )

    if staff_member:
        is_rate_limited, rate_limit_error = staff_movement_pin_is_rate_limited(
            user_id,
            token,
            staff_id,
        )
        if rate_limit_error:
            return supabase_error(rate_limit_error)
        if is_rate_limited:
            audit_response = insert_movement_audit(
                user_id,
                token,
                "movement_attempt",
                "rate_limited",
                staff_id=staff_id,
                staff_name=staff_name,
                movement_type=movement_type,
            )
            if not audit_response.ok:
                return supabase_error(audit_response)
            return jsonify({
                "detail": (
                    "Too many unsuccessful staff PIN attempts. "
                    "Try again after 15 minutes."
                )
            }), 429

    credential_response = supabase_request(
        "GET",
        "staff_movement_credentials",
        token,
        params={
            "select": "pin_hash",
            "staff_id": f"eq.{staff_id}",
            "user_id": f"eq.{user_id}",
            "limit": "1",
        },
    )
    if not credential_response.ok:
        return supabase_error(credential_response)

    credential_rows = credential_response.json()
    provided_pin = str(data.get("pin") or "")
    pin_is_valid = bool(
        staff_member
        and staff_member.get("active", True)
        and credential_rows
        and len(provided_pin) >= 8
        and len(provided_pin) <= 12
        and provided_pin.isdigit()
        and check_password_hash(
            credential_rows[0]["pin_hash"],
            provided_pin,
        )
    )

    if not pin_is_valid:
        attempted = record_unauthorized_movement(
            user_id,
            token,
            staff_member.get("id") if staff_member else None,
            staff_name,
            movement_type,
        )
        if not attempted.ok:
            return supabase_error(attempted)
        return jsonify({"detail": "Staff PIN verification failed."}), 403

    previous_response = supabase_request(
        "GET",
        "staff_movements",
        token,
        params={
            "select": "movement_type",
            "user_id": f"eq.{user_id}",
            "staff_id": f"eq.{staff_id}",
            "status": "eq.approved",
            "order": "requested_at.desc,id.desc",
            "limit": "1",
        },
    )
    if not previous_response.ok:
        return supabase_error(previous_response)

    previous_rows = previous_response.json()
    previous_type = (
        previous_rows[0].get("movement_type")
        if previous_rows
        else None
    )
    movement_follows_sequence = (
        movement_type == "entry" and previous_type != "entry"
    ) or (
        movement_type == "exit" and previous_type == "entry"
    )

    if not movement_follows_sequence:
        attempted = record_unauthorized_movement(
            user_id,
            token,
            staff_id,
            staff_name,
            movement_type,
        )
        if not attempted.ok:
            return supabase_error(attempted)
        return jsonify({
            "detail": (
                "The requested entry/exit does not match the "
                "staff member's last approved movement."
            )
        }), 409

    status_token = secrets.token_urlsafe(32)
    response = supabase_request(
        "POST",
        "staff_movements",
        token,
        json_data={
            "user_id": user_id,
            "staff_id": staff_id,
            "staff_name": staff_name,
            "movement_type": movement_type,
            "status": "pending",
            "verification_status": "pending",
            "response_token_hash": hashlib.sha256(
                status_token.encode("utf-8")
            ).hexdigest(),
            "response_token_expires_at": None,
        },
        headers={"Prefer": "return=representation"},
    )
    if not response.ok:
        if response.status_code == 409:
            attempted = record_unauthorized_movement(
                user_id,
                token,
                staff_id,
                staff_name,
                movement_type,
            )
            if not attempted.ok:
                return supabase_error(attempted)
        return supabase_error(response)

    movements = response.json()
    if not isinstance(movements, list) or not movements:
        return jsonify({
            "detail": "The movement request was created without a status record."
        }), 502

    movement = movements[0]
    movement.pop("response_token_hash", None)
    movement.pop("response_token_expires_at", None)
    return jsonify({
        "movement": movement,
        "status_token": status_token,
    }), 201


@app.get("/api/staff/movements/status")
def get_staff_movement_status():
    user_id, token, error = require_backend_access()

    if error:
        return error

    status_token = request.headers.get("X-Request-Token", "").strip()
    if not status_token or len(status_token) > 256:
        return jsonify({
            "detail": "A valid movement status token is required."
        }), 400

    token_hash = hashlib.sha256(status_token.encode("utf-8")).hexdigest()
    response = supabase_request(
        "GET",
        "staff_movements",
        token,
        params={
            "select": "id,staff_name,movement_type,status,verification_status,requested_at,reviewed_at,response_token_expires_at",
            "user_id": f"eq.{user_id}",
            "response_token_hash": f"eq.{token_hash}",
            "limit": "1",
        },
    )
    if not response.ok:
        return supabase_error(response)

    movements = response.json()
    if not movements:
        return jsonify({
            "detail": "Movement status request was not found or has expired."
        }), 404

    movement = movements[0]
    expires_at = movement.get("response_token_expires_at")
    if expires_at and datetime.fromisoformat(
        expires_at.replace("Z", "+00:00")
    ) <= datetime.now(timezone.utc):
        return jsonify({
            "detail": "Movement status request was not found or has expired."
        }), 404

    movement.pop("response_token_expires_at", None)
    return jsonify(movement)


@app.get("/api/staff/movements")
def get_staff_movements():
    user_id, token, error = require_backend_access()

    if error:
        return error

    admin_error = require_admin_movement_access(
        user_id,
        token,
        "view_movements",
    )
    if admin_error:
        return admin_error

    movements_response = supabase_request(
        "GET",
        "staff_movements",
        token,
        params={
            "select": "id,staff_id,staff_name,movement_type,status,verification_status,requested_at,reviewed_at,reviewed_by",
            "user_id": f"eq.{user_id}",
            "order": "requested_at.desc,id.desc",
            "limit": "100",
        },
    )
    if not movements_response.ok:
        return supabase_error(movements_response)

    audit_response = supabase_request(
        "GET",
        "staff_movement_audit",
        token,
        params={
            "select": "id,movement_id,staff_id,staff_name,actor_name,movement_type,action,outcome,verification_status,created_at",
            "user_id": f"eq.{user_id}",
            "order": "created_at.desc,id.desc",
            "limit": "100",
        },
    )
    if not audit_response.ok:
        return supabase_error(audit_response)

    return jsonify({
        "movements": movements_response.json(),
        "audit": audit_response.json(),
    })


@app.post("/api/staff/<int:staff_id>/movement-pin")
def set_staff_movement_pin(staff_id):
    user_id, token, error = require_backend_access()

    if error:
        return error

    admin_error = require_admin_movement_access(
        user_id,
        token,
        "set_staff_pin",
    )
    data = request.get_json(silent=True) or {}
    if admin_error:
        return admin_error

    pin = str(data.get("pin") or "")
    if len(pin) < 8 or len(pin) > 12 or not pin.isdigit():
        return jsonify({
            "detail": "Staff PIN must contain 8 to 12 digits."
        }), 400

    staff_response = supabase_request(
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
    if not staff_response.ok:
        return supabase_error(staff_response)

    staff_rows = staff_response.json()
    if not staff_rows:
        return jsonify({"detail": "Staff member was not found."}), 404

    staff_member = staff_rows[0]
    if not staff_member.get("active", True):
        return jsonify({
            "detail": "Inactive staff cannot be assigned a movement PIN."
        }), 409

    credential_response = supabase_request(
        "POST",
        "staff_movement_credentials",
        token,
        params={"on_conflict": "user_id,staff_id"},
        json_data={
            "user_id": user_id,
            "staff_id": staff_id,
            "pin_hash": generate_password_hash(
                pin,
                method="pbkdf2:sha256:600000",
            ),
            "updated_at": datetime.now(timezone.utc).isoformat(),
        },
        headers={
            "Prefer": "resolution=merge-duplicates,return=minimal"
        },
    )
    if not credential_response.ok:
        return supabase_error(credential_response)

    audit_response = insert_movement_audit(
        user_id,
        token,
        "set_staff_pin",
        "success",
        staff_id=staff_id,
        staff_name=staff_member.get("name"),
        actor_name=STAFF_MOVEMENT_ADMIN_NAME,
    )
    if not audit_response.ok:
        return supabase_error(audit_response)

    return jsonify({"success": True})


@app.put("/api/staff/movements/<int:movement_id>")
def review_staff_movement(movement_id):
    user_id, token, error = require_backend_access()

    if error:
        return error

    admin_error = require_admin_movement_access(
        user_id,
        token,
        "review_movement",
    )
    data = request.get_json(silent=True) or {}
    if admin_error:
        return admin_error

    status = str(data.get("status") or "")
    verification_status = str(
        data.get("verification_status") or ""
    )
    if status not in ("approved", "rejected"):
        return jsonify({
            "detail": "Movement decision must be approved or rejected."
        }), 400

    if verification_status not in (
        "verified",
        "failed",
        "not_checked",
    ):
        return jsonify({
            "detail": "Select a valid in-person ID verification result."
        }), 400

    if status == "approved" and verification_status != "verified":
        return jsonify({
            "detail": (
                "Approve only after checking the staff member's valid "
                "physical ID in person."
            )
        }), 409

    existing_response = supabase_request(
        "GET",
        "staff_movements",
        token,
        params={
            "select": "id,staff_id,staff_name,movement_type,status",
            "id": f"eq.{movement_id}",
            "user_id": f"eq.{user_id}",
            "limit": "1",
        },
    )
    if not existing_response.ok:
        return supabase_error(existing_response)

    existing_rows = existing_response.json()
    if not existing_rows or existing_rows[0].get("status") != "pending":
        return jsonify({
            "detail": "This request is no longer awaiting authorization."
        }), 409

    existing = existing_rows[0]
    if status == "approved":
        previous_response = supabase_request(
            "GET",
            "staff_movements",
            token,
            params={
                "select": "movement_type",
                "user_id": f"eq.{user_id}",
                "staff_id": f"eq.{existing.get('staff_id')}",
                "status": "eq.approved",
                "order": "requested_at.desc,id.desc",
                "limit": "1",
            },
        )
        if not previous_response.ok:
            return supabase_error(previous_response)

        previous_rows = previous_response.json()
        previous_type = (
            previous_rows[0].get("movement_type")
            if previous_rows
            else None
        )
        if not (
            (
                existing.get("movement_type") == "entry"
                and previous_type != "entry"
            )
            or (
                existing.get("movement_type") == "exit"
                and previous_type == "entry"
            )
        ):
            return jsonify({
                "detail": (
                    "This movement no longer follows the staff member's "
                    "last approved entry/exit. Reject the stale request."
                )
            }), 409

    response = supabase_request(
        "PATCH",
        "staff_movements",
        token,
        params={
            "id": f"eq.{movement_id}",
            "user_id": f"eq.{user_id}",
            "status": "eq.pending",
        },
        json_data={
            "status": status,
            "verification_status": verification_status,
            "reviewed_at": datetime.now(timezone.utc).isoformat(),
            "reviewed_by": STAFF_MOVEMENT_ADMIN_NAME,
            "response_token_expires_at": (
                datetime.now(timezone.utc) + timedelta(hours=24)
            ).isoformat(),
        },
        headers={"Prefer": "return=representation"},
    )
    if not response.ok:
        return supabase_error(response)

    updated_rows = response.json()
    if not updated_rows:
        return jsonify({
            "detail": "Another admin has already reviewed this request."
        }), 409

    return jsonify(updated_rows[0])


@app.get("/api/staff")
def get_staff():
    user_id, token, error = require_backend_access()

    if error:
        return error

    response = supabase_request(
        "GET",
        "staff",
        token,
        params={
            "select": "id,name,role,email,active",
            "user_id": f"eq.{user_id}",
            "order": "id.asc",
        },
    )

    if not response.ok:
        return supabase_error(response)

    return jsonify(response.json())


@app.post("/api/staff")
def create_staff():
    user_id, token, error = require_backend_access()

    if error:
        return error

    data = request.get_json(silent=True) or {}

    staff = {
        "user_id": user_id,
        "name": data.get("name"),
        "role": data.get("role"),
        "email": data.get("email"),
        "active": data.get("active", True),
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


if __name__ == "__main__":
    app.run(
        host="127.0.0.1",
        port=5000,
        debug=True,
    )
