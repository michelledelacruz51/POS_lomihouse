import getpass
import sys
from datetime import datetime, timezone

import requests
from werkzeug.security import generate_password_hash

from app import (
    MANAGER_PIN_HASH_METHOD,
    MANAGER_PIN_MAX_LENGTH,
    MANAGER_PIN_MIN_LENGTH,
    SUPABASE_OWNER_ID,
    SUPABASE_SERVICE_ROLE_KEY,
    SUPABASE_URL,
)


def main():
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY or not SUPABASE_OWNER_ID:
        print(
            "Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and "
            "SUPABASE_OWNER_ID before initializing the Manager PIN.",
            file=sys.stderr,
        )
        return 1

    pin = getpass.getpass("Create Manager PIN (8-12 digits): ")
    confirmation = getpass.getpass("Confirm Manager PIN: ")
    if (
        len(pin) < MANAGER_PIN_MIN_LENGTH
        or len(pin) > MANAGER_PIN_MAX_LENGTH
        or not pin.isdigit()
        or pin != confirmation
    ):
        print("PINs must match and contain 8 to 12 digits.", file=sys.stderr)
        return 1

    headers = {
        "apikey": SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
        "Content-Type": "application/json",
    }
    url = f"{SUPABASE_URL}/rest/v1/manager_pin_config"
    try:
        existing = requests.get(
            url,
            headers=headers,
            params={
                "select": "user_id",
                "user_id": f"eq.{SUPABASE_OWNER_ID}",
                "limit": "1",
            },
            timeout=15,
        )
    except requests.RequestException as error:
        print(f"Could not contact Supabase: {error}", file=sys.stderr)
        return 1

    if not existing.ok:
        print(
            "Could not check Manager PIN configuration: "
            f"{existing.status_code} {existing.text}",
            file=sys.stderr,
        )
        return 1
    if existing.json():
        print(
            "A Manager PIN is already initialized. Change it in the "
            "protected Settings section.",
            file=sys.stderr,
        )
        return 1

    try:
        created = requests.post(
            url,
            headers={**headers, "Prefer": "return=minimal"},
            json={
                "user_id": SUPABASE_OWNER_ID,
                "pin_hash": generate_password_hash(
                    pin,
                    method=MANAGER_PIN_HASH_METHOD,
                ),
                "updated_at": datetime.now(timezone.utc).isoformat(),
            },
            timeout=15,
        )
    except requests.RequestException as error:
        print(f"Could not initialize the Manager PIN: {error}", file=sys.stderr)
        return 1

    if not created.ok:
        print(
            "Could not initialize the Manager PIN: "
            f"{created.status_code} {created.text}",
            file=sys.stderr,
        )
        return 1

    print("Manager PIN initialized. The PIN itself was not stored in plaintext.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
