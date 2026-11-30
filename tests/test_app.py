import sqlite3
import tempfile
import unittest
from pathlib import Path

from werkzeug.security import generate_password_hash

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
        self.assertEqual(first_client.post("/api/auth/guest").status_code, 200)

        fields = first_client.get("/api/fields").get_json()["fields"]
        response = first_client.post(
            "/api/bookings",
            json={
                "name": "Mehmon",
                "phone": "+998 90 555 11 22",
                "team": "Test FC",
                "field": fields[0]["name"],
                "date": "2027-01-15",
                "time": "15:00–16:00",
            },
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(len(first_client.get("/api/bookings/mine").get_json()["bookings"]), 1)

        second_client.post("/api/auth/guest")
        self.assertEqual(second_client.get("/api/bookings/mine").get_json()["bookings"], [])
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
                "date": "2027-01-15",
                "time": "15:00–16:00",
            },
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(self.client.get("/api/bookings/mine").status_code, 403)

    def test_booking_rejects_past_dates_and_duplicate_slots(self):
        self.client.post("/api/auth/guest")
        field = self.client.get("/api/fields").get_json()["fields"][0]["name"]
        base = {
            "name": "Guest User",
            "phone": "+998 90 555 11 24",
            "team": "Guest FC",
            "field": field,
            "date": "2027-01-15",
            "time": "15:00–16:00",
        }
        self.assertEqual(
            self.client.post("/api/bookings", json={**base, "date": "2020-01-01"}).status_code,
            400,
        )
        self.assertEqual(self.client.post("/api/bookings", json=base).status_code, 201)
        self.assertEqual(self.client.post("/api/bookings", json=base).status_code, 409)


if __name__ == "__main__":
    unittest.main()
