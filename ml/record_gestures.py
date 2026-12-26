"""Record real gestures from the board into ml/data/recorded.

    python3 ml/record_gestures.py swipe_left 30

Close the Arduino Serial Monitor first: only one program can use the port.
Works on macOS and Linux.
"""
import argparse
import glob
import os
import select
import sys
import termios
import time
import tty

from simulate_gestures import LABELS, SAMPLES
from train_model import RECORDED

TIPS = {
    "idle": "do anything that is NOT a gesture: hold still, tilt it, pick it up, walk",
    "swipe_left": "swipe left once",
    "swipe_right": "swipe right once",
    "circle": "draw one to three circles",
}


class Board:
    def __init__(self, port):
        self.fd = os.open(port, os.O_RDWR | os.O_NOCTTY)
        tty.setraw(self.fd)
        settings = termios.tcgetattr(self.fd)
        settings[4] = settings[5] = termios.B115200
        termios.tcsetattr(self.fd, termios.TCSANOW, settings)
        self.pending = b""

    def line(self, deadline):
        while b"\n" not in self.pending:
            left = deadline - time.time()
            if left <= 0 or not select.select([self.fd], [], [], left)[0]:
                raise TimeoutError
            self.pending += os.read(self.fd, 4096)
        line, self.pending = self.pending.split(b"\n", 1)
        return line.decode(errors="replace").strip()

    def record(self):
        """Ask for one 2 second recording and return its 100 rows of text."""
        os.write(self.fd, b"r")
        deadline = time.time() + 6
        while self.line(deadline) != "BEGIN":
            pass
        rows = []
        while (row := self.line(deadline)) != "END":
            rows.append(row)
        if len(rows) != SAMPLES or any(r.count(",") != 6 for r in rows):
            raise ValueError("incomplete recording")
        return rows


def find_port():
    ports = [p for pattern in ("/dev/cu.usb*", "/dev/cu.wchusb*", "/dev/cu.SLAB*", "/dev/ttyACM*", "/dev/ttyUSB*")
             for p in glob.glob(pattern)]
    if len(ports) != 1:
        sys.exit("No board found. Is it plugged in?" if not ports
                 else f"Several ports found, pick one with --port: {', '.join(ports)}")
    return ports[0]


def main():
    parser = argparse.ArgumentParser(description="Record real gestures from the board.")
    parser.add_argument("label", choices=LABELS)
    parser.add_argument("count", type=int, nargs="?", default=30)
    parser.add_argument("--port")
    args = parser.parse_args()

    board = Board(args.port or find_port())
    time.sleep(2)  # some boards restart when the port opens
    RECORDED.mkdir(parents=True, exist_ok=True)
    number = 1 + max([int(f.stem.rsplit("_", 1)[1]) for f in RECORDED.glob(f"{args.label}_*.csv")], default=-1)

    print(f"{args.label}: {TIPS[args.label]}. You have 2 seconds after GO.")
    done = 0
    while done < args.count:
        input(f"[{done + 1}/{args.count}] Press Enter when ready...")
        print("GO")
        try:
            rows = board.record()
        except (TimeoutError, ValueError) as problem:
            print(f"That one failed ({problem or 'the board did not answer'}), try again.")
            continue
        path = RECORDED / f"{args.label}_{number:03d}.csv"
        path.write_text("\n".join(["timestamp,ax,ay,az,gx,gy,gz", *rows]) + "\n")
        number += 1
        done += 1
    print(f"Saved {done} recordings in {RECORDED}")


if __name__ == "__main__":
    main()
