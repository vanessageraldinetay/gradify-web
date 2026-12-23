"""Gradify: academic management system (Flask + TiDB)."""

import hashlib
import hmac
import os
import secrets
from datetime import date
from decimal import Decimal, InvalidOperation
from functools import wraps

import mysql.connector
from flask import (Flask, abort, jsonify, redirect, render_template,
                   request, session)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

app = Flask(__name__, static_folder="public", static_url_path="")
app.json.sort_keys = False
app.jinja_env.policies["json.dumps_kwargs"] = {"sort_keys": False}
app.secret_key = os.environ.get("SECRET_KEY")
app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=bool(os.environ.get("VERCEL")),
    MAX_CONTENT_LENGTH=64 * 1024,
)

REQUIRED_ENV = ["SECRET_KEY", "TIDB_HOST", "TIDB_USER", "TIDB_PASSWORD"]


# =====================================================
# DATABASE
# =====================================================

def get_connection():
    host = os.environ["TIDB_HOST"].strip()
    options = {
        "host": host,
        "port": int(os.environ.get("TIDB_PORT", "4000")),
        "user": os.environ["TIDB_USER"].strip(),
        "password": os.environ["TIDB_PASSWORD"].strip(),
        "database": os.environ.get("TIDB_DATABASE", "gradify").strip(),
        "autocommit": True,
        "connection_timeout": 10,
    }
    if host not in ("127.0.0.1", "localhost"):
        options.update(
            ssl_ca=os.path.join(BASE_DIR, "isrgrootx1.pem"),
            ssl_verify_cert=True,
            ssl_verify_identity=True,
        )
    return mysql.connector.connect(**options)


def query(sql, params=(), write=False):
    """Run one statement. Returns rows, or the affected row count."""
    conn = get_connection()
    try:
        cursor = conn.cursor(dictionary=True)
        cursor.execute(sql, params)
        result = cursor.rowcount if write else cursor.fetchall()
        cursor.close()
        return result
    finally:
        conn.close()


def clean(rows):
    """Make database values safe to send as JSON."""
    def convert(value):
        if isinstance(value, Decimal):
            return float(value)
        if isinstance(value, date):
            return value.isoformat()
        return value
    return [{k: convert(v) for k, v in row.items()} for row in rows]


# =====================================================
# TABLES AND VALIDATION
# =====================================================

EDUCATION = ["HE Qualification", "A Level or Equivalent",
             "Lower Than A Level", "Post Graduate Qualification",
             "No Formal quals"]
RESULTS = ["Pass", "Fail", "Withdrawn", "Distinction"]


def text(label, size, key=False):
    return {"label": label, "type": "text", "max": size,
            "required": True, "key": key}


def number(label, low, high, key=False, decimal=False, required=True):
    return {"label": label, "type": "decimal" if decimal else "int",
            "min": low, "max": high, "required": required, "key": key}


def choice(label, options):
    return {"label": label, "type": "choice", "options": options,
            "required": True, "key": False}


COURSE_KEY = {
    "code_module": text("Module", 10, key=True),
    "code_presentation": text("Presentation", 10, key=True),
}
SCORE = dict(low=0, high=100, decimal=True, required=False)

TABLES = {
    "student": {
        "id_student": number("Student ID", 1, 2147483647, key=True),
        "gender": choice("Gender", ["M", "F"]),
        "highest_education": choice("Highest education", EDUCATION),
        "age": number("Age", 15, 100),
    },
    "lecturer": {
        "lecturer_id": text("Lecturer ID", 10, key=True),
        "lecturer_name": text("Name", 100),
        "lecturer_email": text("Email", 150),
        "department": text("Department", 100),
    },
    "course_presentation": {
        **COURSE_KEY,
        "n_assessments_available": number("Assessments available", 0, 100),
    },
    "enrollment": {
        **COURSE_KEY,
        "id_student": number("Student ID", 1, 2147483647, key=True),
        "lecturer_id": text("Lecturer ID", 10),
        "studied_credits": number("Studied credits", 0, 1000),
        "final_result": choice("Final result", RESULTS),
        "date_registration": {"label": "Registered on", "type": "date",
                              "required": True, "key": False},
        "date_unregistration": {"label": "Withdrawn on", "type": "date",
                                "required": False, "key": False},
    },
    "assessment_result": {
        **COURSE_KEY,
        "id_student": number("Student ID", 1, 2147483647, key=True),
        "avg_score": number("Average score", **SCORE),
        "weighted_score_sum": number("Weighted score sum", 0, 1000,
                                     decimal=True, required=False),
        "n_tma": number("TMA count", 0, 100),
        "avg_score_tma": number("TMA average", **SCORE),
        "n_cma": number("CMA count", 0, 100),
        "avg_score_cma": number("CMA average", **SCORE),
        "n_exam": number("Exam count", 0, 100),
        "avg_score_exam": number("Exam average", **SCORE),
    },
}


class InputError(Exception):
    """A problem the person filling in the form can fix."""


def parse(field, raw):
    label, kind = field["label"], field["type"]
    value = "" if raw is None else str(raw).strip()

    if value == "":
        if field["required"]:
            raise InputError(f"{label} is required.")
        return None

    if kind == "text":
        if len(value) > field["max"]:
            raise InputError(
                f"{label} can have at most {field['max']} characters.")
        return value

    if kind == "choice":
        if value not in field["options"]:
            raise InputError(f"Choose a valid option for {label}.")
        return value

    if kind == "date":
        try:
            return date.fromisoformat(value)
        except ValueError:
            raise InputError(f"{label} must be a valid date.")

    try:
        parsed = Decimal(value) if kind == "decimal" else int(value)
    except (InvalidOperation, ValueError):
        raise InputError(f"{label} must be a number.")
    if kind == "decimal" and not parsed.is_finite():
        raise InputError(f"{label} must be a number.")
    if not field["min"] <= parsed <= field["max"]:
        raise InputError(
            f"{label} must be between {field['min']} and {field['max']}.")
    return parsed


def check_rules(table, row):
    """Rules that involve more than one field."""
    if table == "enrollment":
        left = row["date_unregistration"]
        if row["final_result"] == "Withdrawn" and left is None:
            raise InputError("Withdrawn enrollments need a withdrawal date.")
        if row["final_result"] != "Withdrawn" and left is not None:
            raise InputError(
                "Only withdrawn enrollments can have a withdrawal date.")
        if left is not None and left < row["date_registration"]:
            raise InputError(
                "The withdrawal date can't be before the registration date.")

    if table == "assessment_result":
        course = query(
            "SELECT n_assessments_available AS n FROM course_presentation "
            "WHERE code_module = %s AND code_presentation = %s",
            (row["code_module"], row["code_presentation"]))
        done = row["n_tma"] + row["n_cma"] + row["n_exam"]
        if course and course[0]["n"] is not None and done > course[0]["n"]:
            raise InputError(
                f"This course has {course[0]['n']} assessments, "
                f"but the counts add up to {done}.")


def table_fields(table):
    if table not in TABLES:
        abort(404)
    fields = TABLES[table]
    return fields, [name for name, f in fields.items() if f["key"]]


def key_filter(fields, keys, data):
    where = " AND ".join(f"{k} = %s" for k in keys)
    return where, [parse(fields[k], data.get(k)) for k in keys]


# =====================================================
# LOGIN AND ACCESS
# =====================================================

@app.before_request
def check_setup():
    missing = [name for name in REQUIRED_ENV if not os.environ.get(name)]
    if missing:
        return ("Setup is not finished. Missing environment variables: "
                + ", ".join(missing), 500)


@app.before_request
def check_csrf():
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return None
    if not os.environ.get("SECRET_KEY"):
        return None
    sent = request.headers.get("X-CSRF-Token") or request.form.get("csrf", "")
    if not hmac.compare_digest(sent, session.get("csrf", "")) or not sent:
        if request.path.startswith("/api/"):
            return jsonify(error="Your session expired. Reload the page."), 403
        return redirect("/login")


@app.context_processor
def inject_csrf():
    if "csrf" not in session:
        session["csrf"] = secrets.token_urlsafe(32)
    return {"csrf": session["csrf"]}


@app.after_request
def security_headers(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    if session.get("role"):
        response.headers["Cache-Control"] = "no-store"
    return response


def require(role):
    def decorator(view):
        @wraps(view)
        def wrapper(*args, **kwargs):
            if session.get("role") != role:
                if request.path.startswith("/api/"):
                    return jsonify(error="Log in to continue."), 401
                return redirect("/")
            return view(*args, **kwargs)
        return wrapper
    return decorator


@app.get("/")
def home():
    pages = {"Admin": "/admin", "Student": "/student"}
    return redirect(pages.get(session.get("role"), "/login"))


@app.route("/login", methods=["GET", "POST"])
def login():
    if request.method == "GET":
        return render_template("login.html", error=None, username="")

    username = request.form.get("username", "").strip()
    password = request.form.get("password", "")
    password_hash = hashlib.sha256(password.encode()).hexdigest()

    try:
        users = query(
            "SELECT username, password_hash, role, id_student "
            "FROM users WHERE username = %s", (username,))
    except mysql.connector.Error as err:
        app.logger.error("Login failed: %s", err)
        return render_template(
            "login.html", username=username,
            error="The database can't be reached. Try again in a moment."), 503

    if not users or not hmac.compare_digest(
            users[0]["password_hash"].lower(), password_hash):
        return render_template(
            "login.html", username=username,
            error="Username or password is incorrect."), 401

    session.clear()
    session.update(username=users[0]["username"], role=users[0]["role"],
                   id_student=users[0]["id_student"])
    return redirect("/")


@app.post("/logout")
def logout():
    session.clear()
    return redirect("/login")


# =====================================================
# PAGES
# =====================================================

@app.get("/admin")
@require("Admin")
def admin():
    return render_template("admin.html", username=session["username"],
                           tables=TABLES)


@app.get("/student")
@require("Student")
def student():
    return render_template("student.html", username=session["username"])


# =====================================================
# API
# =====================================================

@app.get("/api/me")
@require("Student")
def api_me():
    student_id = session.get("id_student")
    profile = query("SELECT * FROM student WHERE id_student = %s",
                    (student_id,))
    if not profile:
        return jsonify(error="This account has no student record."), 404
    courses = query("""
        SELECT e.code_module, e.code_presentation, e.studied_credits,
               e.final_result, e.date_registration, e.date_unregistration,
               l.lecturer_name, l.lecturer_email,
               c.n_assessments_available,
               a.avg_score, a.weighted_score_sum, a.n_tma, a.avg_score_tma,
               a.n_cma, a.avg_score_cma, a.n_exam, a.avg_score_exam
        FROM enrollment e
        JOIN lecturer l ON l.lecturer_id = e.lecturer_id
        JOIN course_presentation c
          ON c.code_module = e.code_module
         AND c.code_presentation = e.code_presentation
        LEFT JOIN assessment_result a
          ON a.code_module = e.code_module
         AND a.code_presentation = e.code_presentation
         AND a.id_student = e.id_student
        WHERE e.id_student = %s
        ORDER BY e.date_registration, e.code_module
    """, (student_id,))
    return jsonify(profile=clean(profile)[0], courses=clean(courses))


@app.get("/api/all")
@require("Admin")
def api_all():
    """Every table at once, so the dashboard can filter instantly."""
    conn = get_connection()
    try:
        cursor = conn.cursor(dictionary=True)
        data = {}
        for table, fields in TABLES.items():
            keys = [k for k, f in fields.items() if f["key"]]
            cursor.execute(
                f"SELECT {', '.join(fields)} FROM {table} "
                f"ORDER BY {', '.join(keys)}")
            data[table] = clean(cursor.fetchall())
        cursor.close()
    finally:
        conn.close()
    return jsonify(data)


@app.post("/api/<table>")
@require("Admin")
def api_create(table):
    fields, _ = table_fields(table)
    data = request.get_json(silent=True) or {}
    row = {name: parse(field, data.get(name))
           for name, field in fields.items()}
    check_rules(table, row)
    marks = ", ".join(["%s"] * len(row))
    query(f"INSERT INTO {table} ({', '.join(row)}) VALUES ({marks})",
          tuple(row.values()), write=True)
    return jsonify(ok=True), 201


@app.put("/api/<table>")
@require("Admin")
def api_update(table):
    fields, keys = table_fields(table)
    data = request.get_json(silent=True) or {}
    row = {name: parse(field, data.get(name))
           for name, field in fields.items()}
    check_rules(table, row)
    where, key_values = key_filter(fields, keys, data)
    if not query(f"SELECT 1 FROM {table} WHERE {where}", tuple(key_values)):
        raise InputError("This record no longer exists. Reload the page.")
    changes = [name for name in fields if name not in keys]
    query(f"UPDATE {table} SET {', '.join(f'{c} = %s' for c in changes)} "
          f"WHERE {where}",
          tuple([row[c] for c in changes] + key_values), write=True)
    return jsonify(ok=True)


@app.delete("/api/<table>")
@require("Admin")
def api_delete(table):
    fields, keys = table_fields(table)
    data = request.get_json(silent=True) or {}
    where, key_values = key_filter(fields, keys, data)
    query(f"DELETE FROM {table} WHERE {where}", tuple(key_values), write=True)
    return jsonify(ok=True)


# =====================================================
# ERRORS
# =====================================================

@app.errorhandler(InputError)
def input_error(err):
    return jsonify(error=str(err)), 400


@app.errorhandler(mysql.connector.Error)
def database_error(err):
    messages = {
        1062: "A record with this ID already exists.",
        1451: "Other records still use this one. Delete those first.",
        1452: "The student, course, lecturer or enrollment you picked "
              "doesn't exist.",
    }
    if err.errno in messages:
        return jsonify(error=messages[err.errno]), 409
    app.logger.error("Database error: %s", err)
    return jsonify(
        error="The database can't be reached. Try again in a moment."), 503


if __name__ == "__main__":
    app.run(debug=False, port=5000)
