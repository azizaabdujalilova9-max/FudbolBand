import sqlite3
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import patch

from werkzeug.security import generate_password_hash

import app as app_module
from app import create_app


class AppAccessTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        database = Path(self.temp_dir.name) / "test.sqlite3"
        self.app = create_app(
            {
                "TESTING": True,
                "SECRET_KEY": "test-key",
                "DATABASE": str(database),
            }
        )
        self.client = self.app.test_client()

    def tearDown(self):
        self.temp_dir.cleanup()

    def create_admin(self):
        with self.app.app_context():
            db = sqlite3.connect(self.app.config["DATABASE"])
            db.execute(
                """
                INSERT INTO users (name, login, password_hash, role, created_at)
                VALUES (?, ?, ?, 'admin', ?)
                """,
                ("Site owner", "owner-login", generate_password_hash("owner-secret-pass"), "2026-11-30"),
            )
            db.commit()
            db.close()

    def test_guest_can_enter_and_only_see_own_bookings(self):
        first_client = self.app.test_client()
        second_client = self.app.test_client()
        future_date = (date.today() + timedelta(days=10)).isoformat()
        self.assertEqual(first_client.post("/api/auth/guest").status_code, 200)

        fields = first_client.get("/api/fields").get_json()["fields"]
        response = first_client.post(
            "/api/bookings",
            json={
                "name": "Mehmon",
                "phone": "+998 90 555 11 22",
                "team": "Test FC",
                "field": fields[0]["name"],
                "date": future_date,
                "time": "14:00–15:00",
            },
        )
        self.assertEqual(response.status_code, 201)
        first_booking = first_client.get("/api/bookings/mine").get_json()["bookings"][0]

        second_client.post("/api/auth/guest")
        self.assertEqual(second_client.get("/api/bookings/mine").get_json()["bookings"], [])
        self.assertEqual(
            second_client.post(f"/api/bookings/{first_booking['id']}/cancel").status_code,
            404,
        )
        self.assertEqual(len(first_client.get("/api/bookings/mine").get_json()["bookings"]), 1)
        self.assertEqual(second_client.get("/api/admin/summary").status_code, 403)

    def test_registered_accounts_are_guests_and_cannot_access_admin_api(self):
        response = self.client.post(
            "/api/auth/register",
            json={
                "name": "Guest User",
                "phone": "+998 90 555 11 23",
                "team": "Guest FC",
                "password": "guest-password",
            },
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.get_json()["user"]["role"], "guest")
        self.assertEqual(self.client.get("/api/admin/bookings").status_code, 403)
        self.assertEqual(
            self.client.post(
                "/api/auth/login",
                json={"login": "+998 90 555 11 23", "password": "wrong-password"},
            ).status_code,
            401,
        )

    def test_registration_rejects_malformed_phone_numbers(self):
        response = self.client.post(
            "/api/auth/register",
            json={
                "name": "Guest User",
                "phone": "12345",
                "team": "Guest FC",
                "password": "guest-password",
            },
        )
        self.assertEqual(response.status_code, 400)

    def test_only_server_created_admin_can_access_admin_api(self):
        self.assertEqual(self.client.get("/api/admin/summary").status_code, 403)
        self.create_admin()
        response = self.client.post(
            "/api/auth/login",
            json={"login": "owner-login", "password": "owner-secret-pass"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["user"]["role"], "admin")
        self.assertEqual(self.client.get("/api/admin/summary").status_code, 200)

    def test_admin_can_create_bookings_and_cannot_use_guest_booking_list(self):
        future_date = (date.today() + timedelta(days=10)).isoformat()
        self.create_admin()
        self.client.post(
            "/api/auth/login",
            json={"login": "owner-login", "password": "owner-secret-pass"},
        )
        field = self.client.get("/api/fields").get_json()["fields"][0]["name"]
        response = self.client.post(
            "/api/bookings",
            json={
                "name": "Site owner",
                "phone": "+998 90 555 11 25",
                "team": "Owner FC",
                "field": field,
                "date": future_date,
                "time": "14:00–15:00",
            },
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(self.client.get("/api/bookings/mine").status_code, 403)

    def test_admin_can_manage_fields_while_guests_cannot(self):
        guest_client = self.app.test_client()
        guest_client.post("/api/auth/guest")
        self.assertEqual(guest_client.post("/api/admin/fields", json={}).status_code, 403)

        self.create_admin()
        self.client.post(
            "/api/auth/login",
            json={"login": "owner-login", "password": "owner-secret-pass"},
        )
        response = self.client.post(
            "/api/admin/fields",
            json={
                "name": "Maydon test",
                "field_type": "Ochiq maydon",
                "day_price": 200000,
                "night_price": 300000,
            },
        )
        self.assertEqual(response.status_code, 201)
        field_id = response.get_json()["id"]
        self.assertEqual(
            self.client.put(
                f"/api/admin/fields/{field_id}",
                json={
                    "name": "Maydon yangilangan",
                    "field_type": "Qoplangan maydon",
                    "day_price": 210000,
                    "night_price": 310000,
                },
            ).status_code,
            200,
        )
        self.assertEqual(self.client.delete(f"/api/admin/fields/{field_id}").status_code, 200)

    def test_booking_rejects_past_dates_and_duplicate_slots(self):
        future_date = (date.today() + timedelta(days=10)).isoformat()
        self.client.post("/api/auth/guest")
        field = self.client.get("/api/fields").get_json()["fields"][0]["name"]
        base = {
            "name": "Guest User",
            "phone": "+998 90 555 11 24",
            "team": "Guest FC",
            "field": field,
            "date": future_date,
            "time": "14:00–15:00",
        }
        self.assertEqual(
            self.client.post("/api/bookings", json={**base, "date": "2020-01-01"}).status_code,
            400,
        )
        self.assertEqual(self.client.post("/api/bookings", json=base).status_code, 201)
        self.assertEqual(self.client.post("/api/bookings", json=base).status_code, 409)

    def test_public_availability_shows_pending_bookings_and_hides_maintenance_fields(self):
        guest_client = self.app.test_client()
        guest_client.post("/api/auth/guest")
        future_date = (date.today() + timedelta(days=10)).isoformat()
        field = guest_client.get("/api/fields").get_json()["fields"][0]
        booking = {
            "name": "Guest User",
            "phone": "+998 90 555 11 26",
            "team": "Guest FC",
            "field": field["name"],
            "date": future_date,
            "time": "14:00–15:00",
        }
        created = guest_client.post("/api/bookings", json=booking)
        self.assertEqual(created.status_code, 201)
        self.assertEqual(created.get_json()["booking"]["amount"], 250000)
        availability = guest_client.get(f"/api/availability?date={future_date}").get_json()
        field_slots = next(item for item in availability["fields"] if item["id"] == field["id"])["slots"]
        self.assertEqual(next(slot for slot in field_slots if slot["time"] == booking["time"])["status"], "pending")

        self.create_admin()
        self.client.post(
            "/api/auth/login",
            json={"login": "owner-login", "password": "owner-secret-pass"},
        )
        self.assertEqual(
            self.client.patch(
                f"/api/admin/bookings/{created.get_json()['booking']['id']}",
                json={"status": "confirmed"},
            ).status_code,
            200,
        )
        self.assertEqual(
            self.client.put(
                f"/api/admin/fields/{field['id']}",
                json={
                    "name": field["name"],
                    "field_type": field["field_type"],
                    "day_price": field["day_price"],
                    "night_price": field["night_price"],
                    "address": "Test address",
                    "active": False,
                },
            ).status_code,
            200,
        )
        self.assertNotIn(
            field["id"],
            [item["id"] for item in guest_client.get("/api/fields").get_json()["fields"]],
        )

    def test_booking_sends_telegram_notification_when_configured(self):
        self.app.config.update(
            TELEGRAM_BOT_TOKEN="test-token",
            TELEGRAM_CHAT_ID="test-chat",
        )
        self.client.post("/api/auth/guest")
        future_date = (date.today() + timedelta(days=10)).isoformat()
        field = self.client.get("/api/fields").get_json()["fields"][0]["name"]
        with patch.object(app_module.requests, "post") as send:
            response = self.client.post(
                "/api/bookings",
                json={
                    "name": "Guest User",
                    "phone": "+998 90 555 11 27",
                    "team": "Telegram FC",
                    "field": field,
                    "date": future_date,
                    "time": "14:00–15:00",
                },
            )
        self.assertEqual(response.status_code, 201)
        send.assert_called_once()
        self.assertIn("Telegram FC", send.call_args.kwargs["json"]["text"])


if __name__ == "__main__":
    unittest.main()
