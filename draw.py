"""Draw shapes in the air with your finger:  python3 draw.py"""
import functools
import http.server
import subprocess
import sys
import webbrowser
from pathlib import Path

URL = "http://localhost:8765/draw.html"  # fixed port: the browser stores taught shapes per address


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")  # always show the latest version of the page
        super().end_headers()

    def log_message(self, *args):
        pass


handler = functools.partial(Handler, directory=Path(__file__).parent / "demo")
try:
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 8765), handler)
except OSError:
    sys.exit("Port 8765 is busy. Is draw.py already running in another Terminal window?")

# Chrome can show the page as its own app window; otherwise use the default browser.
if sys.platform != "darwin" or subprocess.run(
        ["open", "-na", "Google Chrome", "--args", f"--app={URL}"], capture_output=True).returncode:
    webbrowser.open(URL)
print("Drawing app opened. Press Ctrl+C here to quit.")
try:
    server.serve_forever()
except KeyboardInterrupt:
    pass
