"""Serve the roulette and its shared SQLite API with Python 3.10+."""
import hmac
import json
import os
import re
import secrets
import sqlite3
import unicodedata
from contextlib import closing
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit


ROOT = Path(__file__).resolve().parent
DATABASE = os.environ.get("ROULETTE_DB", ROOT / "roulette.sqlite3")
ADMIN = os.environ.get("ROULETTE_ADMIN_PASSWORD", "")
ORIGIN = os.environ.get("ROULETTE_ALLOWED_ORIGIN", "https://gnote-7080.github.io")
KST = timezone(timedelta(hours=9))
EXAMPLES = [
    ("바람이 불어오는 곳", "김광석"), ("사랑으로", "해바라기"),
    ("젊은 그대", "김수철"), ("그대 그리고 나", "소리새"),
    ("꿈의 대화", "이범용·한명훈"), ("나 어떡해", "샌드페블즈"),
]
ASSETS = {"/": ("index.html", "text/html"), "/index.html": ("index.html", "text/html"),
          "/style.css": ("style.css", "text/css"), "/app.js": ("app.js", "text/javascript"),
          "/config.js": ("config.js", "text/javascript"),
          "/firebase-backend.js": ("firebase-backend.js", "text/javascript")}


def current_month():
    return datetime.now(KST).strftime("%Y-%m")


def songs_for(db, month):
    row = db.execute("SELECT songs FROM months WHERE month = ?", (month,)).fetchone()
    if row:
        return json.loads(row[0]), False
    return [
        {"title": title, "artist": artist,
         "url": "https://www.youtube.com/results?" + urlencode({"search_query": f"{artist} {title} 기타 연주"})}
        for title, artist in EXAMPLES
    ], True


def field(value, size, required=True):
    if not isinstance(value, str):
        raise ValueError("입력값을 확인해 주세요.")
    value = unicodedata.normalize("NFKC", value).strip()
    if len(value) > size or (required and not value) or any(ord(c) < 32 for c in value):
        raise ValueError("입력값의 길이와 내용을 확인해 주세요.")
    return value


def validate_songs(data):
    if not isinstance(data, list) or len(data) != 6:
        raise ValueError("곡을 여섯 개 입력해 주세요.")
    songs = []
    for item in data:
        if not isinstance(item, dict):
            raise ValueError("곡 정보를 확인해 주세요.")
        url = field(item.get("url"), 500)
        parsed = urlsplit(url)
        if parsed.scheme != "https" or parsed.netloc.lower() not in {
            "youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"
        } or parsed.path in {"", "/"}:
            raise ValueError("HTTPS 유튜브 영상 링크를 입력해 주세요.")
        songs.append({"title": field(item.get("title"), 60),
                      "artist": field(item.get("artist", ""), 60, False), "url": url})
    if len({(item["title"].casefold(), item["artist"].casefold()) for item in songs}) != 6:
        raise ValueError("서로 다른 여섯 곡을 입력해 주세요.")
    return songs


class Handler(BaseHTTPRequestHandler):
    def send_payload(self, status, payload, kind="application/json"):
        self.send_response(status)
        self.send_header("Content-Type", f"{kind}; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Vary", "Origin")
        if self.headers.get("Origin") == ORIGIN:
            self.send_header("Access-Control-Allow-Origin", ORIGIN)
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.end_headers()
        self.wfile.write(payload)

    def reply(self, status, data):
        self.send_payload(status, json.dumps(data, ensure_ascii=False).encode())

    def do_OPTIONS(self):
        self.send_payload(204, b"")

    def do_GET(self):
        path = urlsplit(self.path)
        if path.path in ASSETS:
            name, kind = ASSETS[path.path]
            self.send_payload(200, (ROOT / name).read_bytes(), kind)
            return
        if path.path != "/api/state":
            self.reply(404, {"error": "페이지를 찾을 수 없습니다."})
            return
        month = current_month()
        period = parse_qs(path.query).get("month", [month])[0]
        if not re.fullmatch(r"[0-9]{4}-(0[1-9]|1[0-2])", period):
            self.reply(400, {"error": "조회 월을 확인해 주세요."})
            return
        with closing(sqlite3.connect(DATABASE)) as db:
            db.execute("BEGIN")
            songs, sample = songs_for(db, month)
            def records_for(selected):
                return [
                    {"key": key, "nickname": name, "slot": slot, "order": order, **json.loads(song)}
                    for key, name, slot, order, song in db.execute(
                        "SELECT member, nickname, slot, sequence, song FROM draws WHERE month=? ORDER BY sequence",
                        (selected,))
                ]
            records = records_for(period)
            current_records = records if period == month else records_for(month)
            months = [row[0] for row in db.execute("SELECT DISTINCT month FROM draws")]
        self.reply(200, {"month": month, "period": period, "songs": songs, "sample": sample,
                         "records": records, "currentRecords": current_records,
                         "months": sorted({month, *months}, reverse=True)})

    def do_POST(self):
        try:
            size = int(self.headers.get("Content-Length", 0))
            if not 0 < size <= 16000 or self.headers.get_content_type() != "application/json":
                raise ValueError("요청 형식을 확인해 주세요.")
            data = json.loads(self.rfile.read(size))
            if not isinstance(data, dict):
                raise ValueError("요청 형식을 확인해 주세요.")
            month = current_month()
            with closing(sqlite3.connect(DATABASE, timeout=10)) as db, db:
                db.execute("BEGIN IMMEDIATE")
                if data.get("month") != month:
                    raise ValueError("새 달의 곡이 준비되었습니다. 화면을 새로고침해 주세요.")
                if self.path == "/api/draw":
                    result = self.draw(db, month, data)
                elif self.path == "/api/songs":
                    if not ADMIN:
                        self.reply(503, {"error": "서버에 관리자 비밀번호가 설정되어 있지 않습니다. 비밀번호를 설정한 뒤 서버를 다시 실행해 주세요."})
                        return
                    password = data.get("password")
                    if not isinstance(password, str) or not hmac.compare_digest(
                        ADMIN.encode(), password.encode()
                    ):
                        self.reply(403, {"error": "관리자 비밀번호를 확인해 주세요."})
                        return
                    songs = validate_songs(data.get("songs"))
                    db.execute("INSERT OR REPLACE INTO months VALUES (?, ?)", (month, json.dumps(songs)))
                    result = {"saved": True}
                else:
                    self.reply(404, {"error": "요청을 찾을 수 없습니다."})
                    return
            self.reply(200, result)
        except (ValueError, UnicodeError) as exc:
            message = str(exc) if type(exc) is ValueError else "요청 형식을 확인해 주세요."
            self.reply(400, {"error": message})
        except sqlite3.Error:
            self.reply(503, {"error": "저장이 지연되고 있습니다. 잠시 후 다시 시도해 주세요."})

    @staticmethod
    def draw(db, month, data):
        name = field(data.get("nickname"), 24)
        member = name.lower()
        request = field(data.get("request"), 64)
        current, _ = songs_for(db, month)
        previous = list(db.execute(
            "SELECT sequence, slot, song, request FROM draws WHERE month=? AND member=? ORDER BY sequence",
            (month, member)))
        for order, slot, song, token in previous:
            if token == request:
                return {"slot": slot, "order": order, "song": json.loads(song), "songs": current}
        played_titles = {(song["title"].casefold(), song["artist"].casefold())
                         for song in (json.loads(row[2]) for row in previous)}
        available = [i for i, song in enumerate(current)
                     if (song["title"].casefold(), song["artist"].casefold()) not in played_titles]
        if len(previous) == 6 or not available:
            raise ValueError("이미 이달의 여섯 곡을 모두 추첨했습니다.")
        slot = secrets.choice(available)
        order = len(previous) + 1
        song = current[slot]
        db.execute("INSERT INTO draws VALUES (?, ?, ?, ?, ?, ?, ?)",
                   (month, member, name, order, slot, json.dumps(song), request))
        return {"slot": slot, "order": order, "song": song, "songs": current}


def initialize():
    with closing(sqlite3.connect(DATABASE)) as db, db:
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("CREATE TABLE IF NOT EXISTS months (month TEXT PRIMARY KEY, songs TEXT NOT NULL)")
        db.execute("""CREATE TABLE IF NOT EXISTS draws (
            month TEXT NOT NULL, member TEXT NOT NULL, nickname TEXT NOT NULL,
            sequence INTEGER NOT NULL, slot INTEGER NOT NULL, song TEXT NOT NULL, request TEXT NOT NULL,
            PRIMARY KEY (month, member, sequence),
            UNIQUE (month, member, request))""")


if __name__ == "__main__":
    initialize()
    with ThreadingHTTPServer((os.environ.get("ROULETTE_HOST", "127.0.0.1"),
                              int(os.environ.get("PORT", "8000"))), Handler) as server:
        print(f"7080 Roulette: http://{server.server_address[0]}:{server.server_port}", flush=True)
        if not ADMIN:
            print("Admin editing disabled: set ROULETTE_ADMIN_PASSWORD before starting the server.", flush=True)
        server.serve_forever()
