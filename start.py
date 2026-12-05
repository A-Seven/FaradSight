#!/usr/bin/env python3
"""FaradSight 启动器：起本地静态服务并打开浏览器。

用法:
    python start.py            # 自动选端口（从 3000 起），并打开浏览器
    python start.py 8080       # 指定端口
    python start.py --no-open  # 只起服务，不开浏览器
"""
import http.server
import os
import socket
import socketserver
import sys
import threading
import webbrowser

ROOT = os.path.dirname(os.path.abspath(__file__))
BASE_PORT = 3000


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):
        sys.stderr.write("  " + (fmt % args) + "\n")


def port_free(port):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            s.bind(("127.0.0.1", port))
            return True
        except OSError:
            return False


def pick_port(start, tries=12):
    for port in range(start, start + tries):
        if port_free(port):
            return port
    raise SystemExit("端口 %d-%d 都被占用了，请手动指定：python start.py 8888" % (start, start + tries - 1))


def main():
    args = [a for a in sys.argv[1:]]
    no_open = False
    port_arg = None
    for a in args:
        if a in ("--no-open", "-n"):
            no_open = True
        elif a.isdigit():
            port_arg = int(a)
        else:
            raise SystemExit("不认识的参数: " + a)

    port = port_arg if port_arg is not None else pick_port(BASE_PORT)
    url = "http://127.0.0.1:%d/" % port
    if port_arg is not None and not port_free(port):
        raise SystemExit("端口 %d 被占用，换一个：python start.py 3001" % port)

    if not no_open:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()

    socketserver.ThreadingTCPServer.allow_reuse_address = True
    with socketserver.ThreadingTCPServer(("127.0.0.1", port), Handler) as httpd:
        httpd.daemon_threads = True
        print("FaradSight 已启动  " + url)
        print("目录: " + ROOT)
        print("按 Ctrl+C 停止。")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\n已停止。")


if __name__ == "__main__":
    main()
