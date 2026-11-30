import os
import re
import secrets
import sqlite3
import uuid
from datetime import date, datetime
from functools import wraps
from getpass import getpass
from pathlib import Path
from urllib.parse import urlparse

from flask import Flask, current_app, g, jsonify, request, send_from_directory, session
import requests
from werkzeug.security import check_password_hash, generate_password_hash


ROOT = Path(__file__).resolve().parent
DEFAULT_FIELDS = (
    ("Maydon 1", "Ochiq maydon", 250000, 350000, ["Ichimlik suvi", "Dush", "Kiyinish xonasi"]),
    ("Maydon 2", "Qoplangan maydon", 300000, 400000, ["Ichimlik suvi", "Dush", "Kiyinish xonasi", "Konditsioner"]),
    ("Maydon 3", "Ochiq maydon", 280000, 380000, ["Ichimlik suvi", "Dush", "Kiyinish xonasi"]),
)
BOOKING_SLOTS = tuple(
    f"{hour:02d}:00–{hour + 1:02d}:00" for hour in (*range(8, 15), 20)
)


def get_db():
    if "db" not in g:
        database_path = Path(current_app.config["DATABASE"])
        database_path.parent.mkdir(parents=True, exist_ok=True)
        g.db = sqlite3.connect(database_path)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
    return g.db


def init_db():
    db = get_db()
    db.executescript(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            login TEXT NOT NULL UNIQUE,
            phone TEXT,
            team TEXT NOT NULL DEFAULT '',
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL CHECK (role IN ('admin', 'guest')),
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS fields (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL UNIQUE,
            field_type TEXT NOT NULL,
            day_price INTEGER NOT NULL CHECK (day_price >= 0),
            night_price INTEGER NOT NULL CHECK (night_price >= 0),
            amenities TEXT NOT NULL DEFAULT '[]',
            active INTEGER NOT NULL DEFAULT 1,
            address TEXT NOT NULL DEFAULT '',
            image_url TEXT NOT NULL DEFAULT ''
        );
        CREATE TABLE IF NOT EXISTS customers (
            id INTEGER PRIMARY KEY,
            user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
            name TEXT NOT NULL,
            phone TEXT NOT NULL UNIQUE,
            team TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS bookings (
            id INTEGER PRIMARY KEY,
            reference TEXT NOT NULL UNIQUE,
            user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
            guest_session_id TEXT,
            customer_id INTEGER NOT NULL REFERENCES customers(id),
            field_id INTEGER NOT NULL REFERENCES fields(id),
            booking_date TEXT NOT NULL,
            booking_time TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'confirmed', 'cancelled')),
            recurring INTEGER NOT NULL DEFAULT 0,
            premium INTEGER NOT NULL DEFAULT 0,
            amount INTEGER NOT NULL DEFAULT 0 CHECK (amount >= 0),
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS payments (
            id INTEGER PRIMARY KEY,
            booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
            amount INTEGER NOT NULL CHECK (amount >= 0),
            payment_type TEXT NOT NULL,
            method TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'paid',
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS feedback (
            id INTEGER PRIMARY KEY,
            user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
            guest_session_id TEXT,
            name TEXT NOT NULL DEFAULT '',
            phone TEXT NOT NULL DEFAULT '',
            category TEXT NOT NULL,
            message TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'Kutilmoqda',
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_bookings_owner ON bookings(user_id, guest_session_id);
        CREATE INDEX IF NOT EXISTS idx_bookings_slot ON bookings(field_id, booking_date, booking_time);
        """
    )
    field_columns = {
        row["name"] for row in db.execute("PRAGMA table_info(fields)").fetchall()
    }
    for column, definition in (
        ("address", "TEXT NOT NULL DEFAULT ''"),
        ("image_url", "TEXT NOT NULL DEFAULT ''"),
    ):
        if column not in field_columns:
            db.execute(f"ALTER TABLE fields ADD COLUMN {column} {definition}")
    booking_columns = {
        row["name"] for row in db.execute("PRAGMA table_info(bookings)").fetchall()
    }
    if "amount" not in booking_columns:
        db.execute("ALTER TABLE bookings ADD COLUMN amount INTEGER NOT NULL DEFAULT 0")
    db.execute(
        """
        CREATE UNIQUE INDEX IF NOT EXISTS idx_bookings_unique_active_slot
        ON bookings(field_id, booking_date, booking_time)
        WHERE status != 'cancelled'
        """
    )
    db.executemany(
        """
        INSERT OR IGNORE INTO fields (name, field_type, day_price, night_price, amenities)
        VALUES (?, ?, ?, ?, ?)
        """,
        [
            (name, field_type, day_price, night_price, _json(amenities))
            for name, field_type, day_price, night_price, amenities in DEFAULT_FIELDS
        ],
    )
    db.commit()


def _json(value):
    import json

    return json.dumps(value, ensure_ascii=False)


def _now():
    return datetime.now().astimezone().isoformat(timespec="seconds")


def _public_user(row):
    return {
        "id": row["id"],
        "name": row["name"],
        "login": row["login"],
        "phone": row["phone"] or "",
        "team": row["team"],
        "role": row["role"],
    }


def _normalise_phone(value):
    digits = re.sub(r"\D", "", str(value or ""))
    if len(digits) == 12 and digits.startswith("998"):
        return digits
    return digits if len(digits) == 9 else ""


def _valid_image_url(value):
    if not value:
        return True
    parsed = urlparse(value)
    return parsed.scheme == "https" and bool(parsed.hostname) and not parsed.username


def _request_data():
    return request.get_json(silent=True) or {}


def _current_user():
    user_id = session.get("user_id")
    if not user_id:
        return None
    return get_db().execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()


def _admin_required(handler):
    @wraps(handler)
    def wrapped(*args, **kwargs):
        user = _current_user()
        if not user or user["role"] != "admin":
            return jsonify(error="Bu amal faqat administrator uchun."), 403
        return handler(*args, **kwargs)

    return wrapped


def _json_rows(rows):
    return [dict(row) for row in rows]


def _field_payload(row):
    import json

    field = dict(row)
    field["amenities"] = json.loads(field["amenities"])
    return field


def _notify_telegram(message):
    token = current_app.config.get("TELEGRAM_BOT_TOKEN")
    chat_id = current_app.config.get("TELEGRAM_CHAT_ID")
    if not token or not chat_id:
        return
    try:
        response = requests.post(
            f"https://api.telegram.org/bot{token}/sendMessage",
            json={"chat_id": chat_id, "text": message},
            timeout=4,
        )
        response.raise_for_status()
    except requests.RequestException:
        current_app.logger.exception("Telegram booking notification failed")


def create_app(test_config=None):
    app = Flask(__name__, static_folder=None)
    app.config.from_mapping(
        SECRET_KEY=os.environ.get("FLASK_SECRET_KEY") or secrets.token_urlsafe(32),
        DATABASE=str(ROOT / "instance" / "maydonband.sqlite3"),
        TELEGRAM_BOT_TOKEN=os.environ.get("TELEGRAM_BOT_TOKEN", ""),
        TELEGRAM_CHAT_ID=os.environ.get("TELEGRAM_CHAT_ID", ""),
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
        SESSION_COOKIE_SECURE=os.environ.get("FLASK_HTTPS") == "1",
        MAX_CONTENT_LENGTH=64 * 1024,
    )
    if test_config:
        app.config.update(test_config)

    @app.teardown_appcontext
    def close_db(_error=None):
        db = g.pop("db", None)
        if db is not None:
            db.close()

    with app.app_context():
        init_db()

    @app.after_request
    def add_security_headers(response):
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "same-origin")
        return response

    @app.get("/")
    def index():
        return send_from_directory(ROOT, "index.html")

    @app.get("/<path:filename>")
    def project_file(filename):
        if filename not in {"script.js", "styles.css"}:
            return jsonify(error="Sahifa topilmadi."), 404
        return send_from_directory(ROOT, filename)

    @app.get("/api/health")
    def health():
        return jsonify(status="ok")

    @app.get("/api/auth/session")
    def auth_session():
        user = _current_user()
        if user:
            return jsonify(authenticated=True, user=_public_user(user))
        guest_id = session.get("guest_session_id")
        return jsonify(
            authenticated=bool(guest_id),
            user={"role": "guest", "name": "Mehmon", "team": "", "phone": ""} if guest_id else None,
        )

    @app.post("/api/auth/guest")
    def guest_session():
        session.clear()
        session["guest_session_id"] = uuid.uuid4().hex
        return jsonify(
            authenticated=True,
            user={"role": "guest", "name": "Mehmon", "team": "", "phone": ""},
        )

    @app.post("/api/auth/register")
    def register():
        data = _request_data()
        name = str(data.get("name", "")).strip()
        phone = _normalise_phone(data.get("phone"))
        team = str(data.get("team", "")).strip()
        password = str(data.get("password", ""))
        if not name or not phone or not team:
            return jsonify(error="Ism, telefon va jamoa nomini kiriting."), 400
        if len(password) < 6:
            return jsonify(error="Parol kamida 6 ta belgidan iborat bo‘lsin."), 400
        db = get_db()
        try:
            cursor = db.execute(
                """
                INSERT INTO users (name, login, phone, team, password_hash, role, created_at)
                VALUES (?, ?, ?, ?, ?, 'guest', ?)
                """,
                (name, phone, phone, team, generate_password_hash(password), _now()),
            )
            db.commit()
        except sqlite3.IntegrityError:
            db.rollback()
            return jsonify(error="Bu telefon raqam bilan hisob mavjud. Kirish bo‘limidan foydalaning."), 409
        session.clear()
        session["user_id"] = cursor.lastrowid
        user = db.execute("SELECT * FROM users WHERE id = ?", (cursor.lastrowid,)).fetchone()
        return jsonify(authenticated=True, user=_public_user(user)), 201

    @app.post("/api/auth/login")
    def login():
        data = _request_data()
        identifier = str(data.get("login", data.get("phone", ""))).strip()
        password = str(data.get("password", ""))
        if not identifier or not password:
            return jsonify(error="Login va parolni kiriting."), 400
        phone_login = _normalise_phone(identifier)
        login_name = phone_login or identifier.casefold()
        user = get_db().execute("SELECT * FROM users WHERE login = ?", (login_name,)).fetchone()
        if not user or not check_password_hash(user["password_hash"], password):
            return jsonify(error="Login yoki parol noto‘g‘ri."), 401
        session.clear()
        session["user_id"] = user["id"]
        return jsonify(authenticated=True, user=_public_user(user))

    @app.post("/api/auth/logout")
    def logout():
        session.clear()
        return jsonify(authenticated=False)

    @app.get("/api/fields")
    def list_public_fields():
        rows = get_db().execute(
            """
            SELECT id, name, field_type, day_price, night_price, amenities,
                   address, image_url, active
            FROM fields WHERE active = 1 ORDER BY id
            """
        ).fetchall()
        return jsonify(fields=[_field_payload(row) for row in rows])

    @app.get("/api/availability")
    def field_availability():
        requested_date = request.args.get("date", date.today().isoformat())
        try:
            selected_date = date.fromisoformat(requested_date)
        except ValueError:
            return jsonify(error="Sana formati noto‘g‘ri."), 400
        db = get_db()
        fields = db.execute(
            """
            SELECT id, name, field_type, day_price, night_price, amenities,
                   address, image_url, active
            FROM fields WHERE active = 1 ORDER BY id
            """
        ).fetchall()
        booked = db.execute(
            """
            SELECT field_id, booking_time, status
            FROM bookings
            WHERE booking_date = ? AND status != 'cancelled'
            """,
            (selected_date.isoformat(),),
        ).fetchall()
        booking_by_slot = {
            (row["field_id"], row["booking_time"]): row["status"] for row in booked
        }
        return jsonify(
            date=selected_date.isoformat(),
            slots=list(BOOKING_SLOTS),
            fields=[
                {
                    **_field_payload(field),
                    "slots": [
                        {
                            "time": slot,
                            "status": booking_by_slot.get((field["id"], slot), "available"),
                        }
                        for slot in BOOKING_SLOTS
                    ],
                }
                for field in fields
            ],
        )

    @app.post("/api/bookings")
    def create_booking():
        user = _current_user()
        guest_session_id = session.get("guest_session_id")
        if (not user or user["role"] not in {"guest", "admin"}) and not guest_session_id:
            return jsonify(error="Bron yuborish uchun tizimga kiring."), 401

        data = _request_data()
        name = str(data.get("name", user["name"] if user else "")).strip()
        phone = _normalise_phone(data.get("phone", user["phone"] if user else ""))
        team = str(data.get("team", user["team"] if user else "")).strip()
        field_name = str(data.get("field", "")).strip()
        booking_time = str(data.get("time", "")).strip()
        booking_date = str(data.get("date", "")).strip()
        if not name or not phone or not team or not field_name or not booking_date or not booking_time:
            return jsonify(error="Bron uchun barcha majburiy ma’lumotlarni to‘ldiring."), 400
        try:
            selected_date = date.fromisoformat(booking_date)
        except ValueError:
            return jsonify(error="Sana formati noto‘g‘ri."), 400
        if selected_date < date.today():
            return jsonify(error="O‘tgan sanaga bron qilib bo‘lmaydi."), 400
        start_time = booking_time.split("–", 1)[0].strip()
        if booking_time not in BOOKING_SLOTS or not re.fullmatch(
            r"(?:[01]\d|2[0-3]):[0-5]\d", start_time
        ):
            return jsonify(error="Vaqt formati noto‘g‘ri."), 400

        db = get_db()
        db.execute("BEGIN IMMEDIATE")
        try:
            field = db.execute(
                """
                SELECT id, day_price, night_price FROM fields
                WHERE name = ? AND active = 1
                """,
                (field_name,),
            ).fetchone()
            if not field:
                db.rollback()
                return jsonify(error="Tanlangan maydon topilmadi yoki vaqtincha yopiq."), 404
            conflict = db.execute(
                """
                SELECT 1 FROM bookings
                WHERE field_id = ? AND booking_date = ? AND booking_time = ?
                  AND status != 'cancelled'
                """,
                (field["id"], booking_date, booking_time),
            ).fetchone()
            if conflict:
                db.rollback()
                return jsonify(error="Bu maydon va vaqt band."), 409

            base_amount = field["night_price"] if int(start_time[:2]) >= 18 else field["day_price"]
            amount = 550000 if data.get("premium") else base_amount
            customer = db.execute(
                "SELECT id FROM customers WHERE phone = ?", (phone,)
            ).fetchone()
            if customer:
                customer_id = customer["id"]
                db.execute(
                    "UPDATE customers SET name = ?, team = ?, user_id = COALESCE(?, user_id) WHERE id = ?",
                    (name, team, user["id"] if user else None, customer_id),
                )
            else:
                cursor = db.execute(
                    "INSERT INTO customers (user_id, name, phone, team, created_at) VALUES (?, ?, ?, ?, ?)",
                    (user["id"] if user else None, name, phone, team, _now()),
                )
                customer_id = cursor.lastrowid
            reference = f"MB-{uuid.uuid4().hex[:8].upper()}"
            cursor = db.execute(
                """
                INSERT INTO bookings (
                    reference, user_id, guest_session_id, customer_id, field_id,
                    booking_date, booking_time, recurring, premium, amount, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    reference,
                    user["id"] if user else None,
                    guest_session_id,
                    customer_id,
                    field["id"],
                    booking_date,
                    booking_time,
                    int(bool(data.get("recurring"))),
                    int(bool(data.get("premium"))),
                    amount,
                    _now(),
                ),
            )
            db.commit()
        except sqlite3.IntegrityError:
            db.rollback()
            return jsonify(error="Bu maydon va vaqt boshqa mijoz tomonidan band qilindi."), 409

        _notify_telegram(
            f"Yangi bron so‘rovi: {team}, {field_name}, {booking_date}, "
            f"{booking_time}, tel: +{phone}, summa: {amount:,} so‘m, kod: {reference}"
        )
        return jsonify(
            booking={
                "id": cursor.lastrowid,
                "reference": reference,
                "status": "pending",
                "field": field_name,
                "date": booking_date,
                "time": booking_time,
                "team": team,
                "customer": name,
                "phone": f"+{phone}",
                "amount": amount,
            }
        ), 201

    @app.get("/api/bookings/mine")
    def list_own_bookings():
        user = _current_user()
        guest_session_id = session.get("guest_session_id")
        if not user and not guest_session_id:
            return jsonify(error="Mehmon sifatida kiring."), 401
        if user and user["role"] == "admin":
            return jsonify(error="Administrator bu sahifadan foydalanmaydi."), 403
        owner_clause = "b.user_id = ?" if user else "b.guest_session_id = ?"
        owner_value = user["id"] if user else guest_session_id
        rows = get_db().execute(
            f"""
            SELECT b.id, b.reference, b.booking_date, b.booking_time, b.status,
                   f.name AS field, c.name AS customer_name, c.phone
            FROM bookings b
            JOIN fields f ON f.id = b.field_id
            JOIN customers c ON c.id = b.customer_id
            WHERE {owner_clause}
            ORDER BY b.created_at DESC
            """,
            (owner_value,),
        ).fetchall()
        return jsonify(bookings=_json_rows(rows))

    @app.post("/api/bookings/<int:booking_id>/cancel")
    def cancel_own_booking(booking_id):
        user = _current_user()
        guest_session_id = session.get("guest_session_id")
        if (not user or user["role"] != "guest") and not guest_session_id:
            return jsonify(error="Mehmon sifatida kiring."), 401
        if user:
            result = get_db().execute(
                """
                UPDATE bookings SET status = 'cancelled'
                WHERE id = ? AND user_id = ? AND status = 'pending'
                """,
                (booking_id, user["id"]),
            )
        else:
            result = get_db().execute(
                """
                UPDATE bookings SET status = 'cancelled'
                WHERE id = ? AND guest_session_id = ? AND status = 'pending'
                """,
                (booking_id, guest_session_id),
            )
        get_db().commit()
        if result.rowcount != 1:
            return jsonify(error="Bron topilmadi yoki bekor qilib bo‘lmaydi."), 404
        return jsonify(cancelled=True)

    @app.post("/api/feedback")
    def create_feedback():
        user = _current_user()
        guest_session_id = session.get("guest_session_id")
        if not user and not guest_session_id:
            return jsonify(error="Xabar yuborish uchun mehmon sifatida kiring."), 401
        data = _request_data()
        category = str(data.get("category", "")).strip()
        message = str(data.get("message", "")).strip()
        if category not in {"Shikoyat", "Taklif", "Rahmat"} or not message:
            return jsonify(error="Xabar turi va matnini to‘ldiring."), 400
        cursor = get_db().execute(
            """
            INSERT INTO feedback (user_id, guest_session_id, name, phone, category, message, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                user["id"] if user else None,
                guest_session_id,
                str(data.get("name", user["name"] if user else "")).strip(),
                _normalise_phone(data.get("phone", user["phone"] if user else "")),
                category,
                message,
                _now(),
            ),
        )
        get_db().commit()
        return jsonify(id=cursor.lastrowid), 201

    @app.get("/api/admin/summary")
    @_admin_required
    def admin_summary():
        db = get_db()
        today = date.today().isoformat()
        return jsonify(
            users=db.execute("SELECT COUNT(*) FROM users WHERE role = 'guest'").fetchone()[0],
            bookings=db.execute("SELECT COUNT(*) FROM bookings").fetchone()[0],
            pending=db.execute("SELECT COUNT(*) FROM bookings WHERE status = 'pending'").fetchone()[0],
            fields=db.execute("SELECT COUNT(*) FROM fields WHERE active = 1").fetchone()[0],
            payments=db.execute("SELECT COALESCE(SUM(amount), 0) FROM payments WHERE status = 'paid'").fetchone()[0],
            today_bookings=db.execute(
                "SELECT COUNT(*) FROM bookings WHERE booking_date = ? AND status != 'cancelled'",
                (today,),
            ).fetchone()[0],
            today_estimated_revenue=db.execute(
                "SELECT COALESCE(SUM(amount), 0) FROM bookings WHERE booking_date = ? AND status = 'confirmed'",
                (today,),
            ).fetchone()[0],
            today_payments=db.execute(
                """
                SELECT COALESCE(SUM(amount), 0) FROM payments
                WHERE status = 'paid' AND substr(created_at, 1, 10) = ?
                """,
                (today,),
            ).fetchone()[0],
        )

    @app.get("/api/admin/bookings")
    @_admin_required
    def admin_bookings():
        rows = get_db().execute(
            """
            SELECT b.id, b.reference, b.booking_date, b.booking_time, b.status, b.amount,
                   f.name AS field, c.name AS customer_name, c.phone, c.team
            FROM bookings b
            JOIN fields f ON f.id = b.field_id
            JOIN customers c ON c.id = b.customer_id
            ORDER BY b.created_at DESC
            """
        ).fetchall()
        return jsonify(bookings=_json_rows(rows))

    @app.patch("/api/admin/bookings/<int:booking_id>")
    @_admin_required
    def update_booking(booking_id):
        status = str(_request_data().get("status", ""))
        if status not in {"confirmed", "cancelled"}:
            return jsonify(error="Bron holati noto‘g‘ri."), 400
        result = get_db().execute(
            "UPDATE bookings SET status = ? WHERE id = ?", (status, booking_id)
        )
        get_db().commit()
        if result.rowcount != 1:
            return jsonify(error="Bron topilmadi."), 404
        return jsonify(updated=True)

    @app.get("/api/admin/fields")
    @_admin_required
    def admin_fields():
        rows = get_db().execute(
            """
            SELECT id, name, field_type, day_price, night_price, amenities,
                   address, image_url, active
            FROM fields ORDER BY id
            """
        ).fetchall()
        return jsonify(fields=[_field_payload(row) for row in rows])

    @app.post("/api/admin/fields")
    @_admin_required
    def create_field():
        data = _request_data()
        name = str(data.get("name", "")).strip()
        field_type = str(data.get("field_type", "")).strip()
        day_price = data.get("day_price")
        night_price = data.get("night_price")
        address = str(data.get("address", "")).strip()
        image_url = str(data.get("image_url", "")).strip()
        active = data.get("active", True)
        if not name or not field_type:
            return jsonify(error="Maydon nomi va turini kiriting."), 400
        if not isinstance(active, bool):
            return jsonify(error="Maydon holati noto‘g‘ri."), 400
        if not _valid_image_url(image_url):
            return jsonify(error="Rasm havolasi https:// bilan boshlanishi kerak."), 400
        try:
            day_price = int(day_price)
            night_price = int(night_price)
            if day_price < 0 or night_price < 0:
                raise ValueError
        except (TypeError, ValueError):
            return jsonify(error="Narx manfiy bo‘lmasin va butun son bo‘lsin."), 400
        try:
            cursor = get_db().execute(
                """
                INSERT INTO fields (
                    name, field_type, day_price, night_price, amenities, address, image_url, active
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    name,
                    field_type,
                    day_price,
                    night_price,
                    _json(data.get("amenities", [])),
                    address,
                    image_url,
                    int(active),
                ),
            )
            get_db().commit()
        except sqlite3.IntegrityError:
            get_db().rollback()
            return jsonify(error="Bunday maydon nomi mavjud."), 409
        return jsonify(id=cursor.lastrowid), 201

    @app.put("/api/admin/fields/<int:field_id>")
    @_admin_required
    def edit_field(field_id):
        data = _request_data()
        name = str(data.get("name", "")).strip()
        field_type = str(data.get("field_type", "")).strip()
        address = str(data.get("address", "")).strip()
        image_url = str(data.get("image_url", "")).strip()
        if not name or not field_type:
            return jsonify(error="Maydon nomi va turini kiriting."), 400
        if not _valid_image_url(image_url):
            return jsonify(error="Rasm havolasi https:// bilan boshlanishi kerak."), 400
        try:
            day_price = int(data.get("day_price"))
            night_price = int(data.get("night_price"))
            if day_price < 0 or night_price < 0:
                raise ValueError
        except (TypeError, ValueError):
            return jsonify(error="Narx manfiy bo‘lmasin va butun son bo‘lsin."), 400
        try:
            result = get_db().execute(
                """
                UPDATE fields
                SET name = ?, field_type = ?, day_price = ?, night_price = ?,
                    active = ?, address = ?, image_url = ?
                WHERE id = ?
                """,
                (
                    name,
                    field_type,
                    day_price,
                    night_price,
                    int(bool(data.get("active", True))),
                    address,
                    image_url,
                    field_id,
                ),
            )
            get_db().commit()
        except sqlite3.IntegrityError:
            get_db().rollback()
            return jsonify(error="Bunday maydon nomi mavjud."), 409
        if result.rowcount != 1:
            return jsonify(error="Maydon topilmadi."), 404
        return jsonify(updated=True)

    @app.delete("/api/admin/fields/<int:field_id>")
    @_admin_required
    def delete_field(field_id):
        db = get_db()
        if db.execute("SELECT 1 FROM bookings WHERE field_id = ?", (field_id,)).fetchone():
            return jsonify(error="Bronlari mavjud maydonni o‘chirib bo‘lmaydi; uni nofaol qiling."), 409
        result = db.execute("DELETE FROM fields WHERE id = ?", (field_id,))
        db.commit()
        if result.rowcount != 1:
            return jsonify(error="Maydon topilmadi."), 404
        return jsonify(deleted=True)

    @app.get("/api/admin/customers")
    @_admin_required
    def admin_customers():
        rows = get_db().execute(
            """
            SELECT c.id, c.name, c.phone, c.team, COUNT(b.id) AS bookings
            FROM customers c LEFT JOIN bookings b ON b.customer_id = c.id
            GROUP BY c.id ORDER BY c.name
            """
        ).fetchall()
        return jsonify(customers=_json_rows(rows))

    @app.post("/api/admin/customers")
    @_admin_required
    def create_customer():
        data = _request_data()
        name = str(data.get("name", "")).strip()
        phone = _normalise_phone(data.get("phone"))
        team = str(data.get("team", "")).strip()
        if not name or not phone:
            return jsonify(error="Mijoz ismi va to‘g‘ri telefon raqamini kiriting."), 400
        try:
            cursor = get_db().execute(
                """
                INSERT INTO customers (name, phone, team, created_at)
                VALUES (?, ?, ?, ?)
                """,
                (name, phone, team, _now()),
            )
            get_db().commit()
        except sqlite3.IntegrityError:
            get_db().rollback()
            return jsonify(error="Bu telefon raqamli mijoz mavjud."), 409
        return jsonify(id=cursor.lastrowid), 201

    @app.put("/api/admin/customers/<int:customer_id>")
    @_admin_required
    def edit_customer(customer_id):
        data = _request_data()
        name = str(data.get("name", "")).strip()
        phone = _normalise_phone(data.get("phone"))
        team = str(data.get("team", "")).strip()
        if not name or not phone:
            return jsonify(error="Mijoz ismi va to‘g‘ri telefon raqamini kiriting."), 400
        try:
            result = get_db().execute(
                "UPDATE customers SET name = ?, phone = ?, team = ? WHERE id = ?",
                (name, phone, team, customer_id),
            )
            get_db().commit()
        except sqlite3.IntegrityError:
            get_db().rollback()
            return jsonify(error="Bu telefon raqamli mijoz mavjud."), 409
        if result.rowcount != 1:
            return jsonify(error="Mijoz topilmadi."), 404
        return jsonify(updated=True)

    @app.delete("/api/admin/customers/<int:customer_id>")
    @_admin_required
    def delete_customer(customer_id):
        db = get_db()
        if db.execute(
            "SELECT 1 FROM bookings WHERE customer_id = ?", (customer_id,)
        ).fetchone():
            return jsonify(error="Bronlari mavjud mijozni o‘chirib bo‘lmaydi."), 409
        result = db.execute("DELETE FROM customers WHERE id = ?", (customer_id,))
        db.commit()
        if result.rowcount != 1:
            return jsonify(error="Mijoz topilmadi."), 404
        return jsonify(deleted=True)

    @app.get("/api/admin/payments")
    @_admin_required
    def admin_payments():
        rows = get_db().execute(
            """
            SELECT p.id, p.amount, p.payment_type, p.method, p.status,
                   b.reference, c.name AS customer_name, p.created_at
            FROM payments p
            JOIN bookings b ON b.id = p.booking_id
            JOIN customers c ON c.id = b.customer_id
            ORDER BY p.created_at DESC
            """
        ).fetchall()
        return jsonify(payments=_json_rows(rows))

    @app.post("/api/admin/payments")
    @_admin_required
    def create_payment():
        data = _request_data()
        try:
            amount = int(data.get("amount"))
            if amount <= 0:
                raise ValueError
        except (TypeError, ValueError):
            return jsonify(error="Bron va ijobiy to‘lov summasini tekshiring."), 400
        booking_id = data.get("booking_id")
        if booking_id is None:
            reference = str(data.get("reference", "")).strip().lstrip("#")
            booking = get_db().execute(
                "SELECT id FROM bookings WHERE reference = ?", (reference,)
            ).fetchone()
            booking_id = booking["id"] if booking else None
        try:
            booking_id = int(booking_id)
        except (TypeError, ValueError):
            return jsonify(error="Bron raqami noto‘g‘ri."), 400
        if not get_db().execute("SELECT 1 FROM bookings WHERE id = ?", (booking_id,)).fetchone():
            return jsonify(error="Bron topilmadi."), 404
        payment_type = str(data.get("payment_type", "paid"))
        method = str(data.get("method", "offline"))
        if payment_type not in {"paid", "advance"} or method not in {"offline", "online"}:
            return jsonify(error="To‘lov turi yoki usuli noto‘g‘ri."), 400
        cursor = get_db().execute(
            """
            INSERT INTO payments (booking_id, amount, payment_type, method, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (
                booking_id,
                amount,
                payment_type,
                method,
                _now(),
            ),
        )
        get_db().commit()
        return jsonify(id=cursor.lastrowid), 201

    @app.get("/api/admin/feedback")
    @_admin_required
    def admin_feedback():
        rows = get_db().execute(
            "SELECT id, name, phone, category, message, status, created_at FROM feedback ORDER BY created_at DESC"
        ).fetchall()
        return jsonify(feedback=_json_rows(rows))

    @app.cli.command("create-admin")
    def create_admin_command():
        """Create the single administrator account interactively."""
        db = get_db()
        if db.execute("SELECT 1 FROM users WHERE role = 'admin'").fetchone():
            raise SystemExit("Administrator allaqachon yaratilgan.")
        name = input("Administrator ismi: ").strip()
        login_name = input("Admin login nomi: ").strip().casefold()
        password = getpass("Admin paroli: ")
        confirmation = getpass("Parolni qayta kiriting: ")
        if not name or not login_name or len(password) < 10:
            raise SystemExit("Ism/login kerak; admin paroli kamida 10 ta belgi bo‘lsin.")
        if password != confirmation:
            raise SystemExit("Parollar mos kelmadi.")
        try:
            db.execute(
                """
                INSERT INTO users (name, login, team, password_hash, role, created_at)
                VALUES (?, ?, '', ?, 'admin', ?)
                """,
                (name, login_name, generate_password_hash(password), _now()),
            )
            db.commit()
        except sqlite3.IntegrityError as error:
            db.rollback()
            raise SystemExit("Bu admin login nomi allaqachon ishlatilgan.") from error
        print("Yagona administrator hisobi yaratildi.")

    return app


app = create_app()


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=int(os.environ.get("PORT", "5000")), debug=False)
