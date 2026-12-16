#!/usr/bin/env python3
"""
JARVIS Desktop Companion Server (Windows / macOS / Linux)
Run on your PC:
    python jarvis_pc_server.py --port 8765 --token YOUR_OPTIONAL_SECRET

Then in JARVIS Android -> Settings -> MCP & PC Bridge (or by voice),
enter: http://<YOUR_PC_WIFI_IP>:8765
"""

import argparse
import json
import os
import platform
import subprocess
import webbrowser
from http.server import BaseHTTPRequestHandler, HTTPServer

AUTH_TOKEN = ""


def execute_action(action: str, value: str) -> dict:
    sys_name = platform.system().lower()
    act = (action or "").strip().lower()
    val = (value or "").strip()

    if act == "ping":
        return {"status": "ok", "message": f"JARVIS PC Companion online ({platform.node()} - {platform.system()})"}

    if act in ("open_url", "browser", "chrome"):
        url = val if val.startswith(("http://", "https://")) else f"https://{val or 'google.com'}"
        webbrowser.open(url)
        return {"status": "ok", "message": f"Opened {url} on PC browser."}

    if act in ("vscode", "code"):
        subprocess.Popen(["code", val] if val else ["code"], shell=(sys_name == "windows"))
        return {"status": "ok", "message": "Launched VS Code on PC."}

    if act == "lock":
        if "windows" in sys_name:
            subprocess.Popen(["rundll32.exe", "user32.dll,LockWorkStation"])
        elif "darwin" in sys_name:
            subprocess.Popen(["pmset", "displaysleepnow"])
        else:
            subprocess.Popen(["loginctl", "lock-session"])
        return {"status": "ok", "message": "Locked PC workstation."}

    if act == "open_app":
        if "windows" in sys_name:
            subprocess.Popen(f'start "" "{val}"', shell=True)
        elif "darwin" in sys_name:
            subprocess.Popen(["open", "-a", val])
        else:
            subprocess.Popen([val])
        return {"status": "ok", "message": f"Launched '{val}' on PC."}

    if act in ("set_clipboard", "clipboard"):
        if "windows" in sys_name:
            p = subprocess.Popen(["clip"], stdin=subprocess.PIPE, shell=True)
            p.communicate(input=val.encode("utf-8"))
        elif "darwin" in sys_name:
            p = subprocess.Popen(["pbcopy"], stdin=subprocess.PIPE)
            p.communicate(input=val.encode("utf-8"))
        else:
            p = subprocess.Popen(["xclip", "-selection", "clipboard"], stdin=subprocess.PIPE)
            p.communicate(input=val.encode("utf-8"))
        return {"status": "ok", "message": "Copied text from JARVIS phone to PC clipboard."}

    if act == "shutdown":
        if "windows" in sys_name:
            subprocess.Popen(["shutdown", "/s", "/t", "30"])
        else:
            subprocess.Popen(["shutdown", "-h", "+1"])
        return {"status": "ok", "message": "Scheduled PC shutdown (cancel with shutdown /a if needed)."}

    return {"status": "error", "message": f"Unsupported PC action '{act}'"}


class JarvisPcHandler(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.path.rstrip("/") != "/jarvis":
            self.send_response(404)
            self.end_headers()
            return

        if AUTH_TOKEN:
            auth = self.headers.get("Authorization", "")
            if auth != f"Bearer {AUTH_TOKEN}":
                self.send_response(401)
                self.end_headers()
                self.wfile.write(b'{"error":"Unauthorized"}')
                return

        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length).decode("utf-8") if length > 0 else "{}"
        try:
            data = json.loads(body)
            res = execute_action(data.get("action", ""), data.get("value", ""))
            code = 200 if res.get("status") == "ok" else 400
        except Exception as exc:
            res = {"status": "error", "message": str(exc)}
            code = 500

        payload = json.dumps(res).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="JARVIS Desktop Companion Bridge")
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--token", default=os.environ.get("JARVIS_PC_TOKEN", ""))
    args = parser.parse_args()
    AUTH_TOKEN = args.token.strip()
    print(f"[JARVIS PC Bridge] Listening on http://{args.host}:{args.port}/jarvis")
    HTTPServer((args.host, args.port), JarvisPcHandler).serve_forever()
