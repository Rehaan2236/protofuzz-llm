#!/usr/bin/env python3
"""Phase 1 smoke test: confirm the isolated vsftpd SUT is reachable and speaks
FTP on the control channel. Raw TCP sockets, no scapy needed.

Run:  python scripts/connectivity_test.py
"""
import os
import socket

HOST = os.environ.get("PROTOFUZZ_HOST", "127.0.0.1")
PORT = int(os.environ.get("PROTOFUZZ_PORT", "2121"))
TIMEOUT = 5.0


def recv_line(sock):
    data = b""
    sock.settimeout(TIMEOUT)
    while not data.endswith(b"\r\n"):
        chunk = sock.recv(4096)
        if not chunk:
            break
        data += chunk
    return data.decode(errors="replace").strip()


def send_cmd(sock, cmd):
    sock.sendall((cmd + "\r\n").encode())
    resp = recv_line(sock)
    print(f">>> {cmd}")
    print(f"<<< {resp}")
    return resp


def main():
    with socket.create_connection((HOST, PORT), timeout=TIMEOUT) as s:
        print(f"<<< {recv_line(s)}")   # 220 banner
        send_cmd(s, "USER anonymous")   # expect 331
        send_cmd(s, "PASS test@test")   # expect 230
        send_cmd(s, "SYST")             # expect 215
        send_cmd(s, "PWD")              # expect 257
        send_cmd(s, "QUIT")             # expect 221
    print("\n[OK] Control-channel round trip complete.")


if __name__ == "__main__":
    main()
