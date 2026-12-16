"""Check the book search endpoint without sending an account or session."""
import sys
from functools import partial
from http.client import HTTPSConnection, HTTPException
from urllib.parse import quote, urljoin, urlsplit

from app import AppError, public_socket, source_origin


def main():
    try:
        origin = source_origin(sys.argv[1] if len(sys.argv) > 1 else "https://zh.z-library.sk")
        host = urlsplit(origin).hostname
        connection = HTTPSConnection(host, timeout=15)
        connection._create_connection = partial(public_socket, book_source=True)
        try:
            connection.request("POST", "/eapi/book/search", "message=test&limit=1", {
                "Content-Type": "application/x-www-form-urlencoded",
                "User-Agent": "KindleBookshelf/2.0",
            })
            with connection.getresponse() as response:
                location = response.getheader("Location")
                target = urlsplit(urljoin(origin, location)) if location else None
                print(f"HTTP 状态: {response.status}")
                print(f"服务器: {response.getheader('Server') or '未提供'}")
                print(f"跳转目标域名: {target.hostname if target else '无'}")
                print("设置 Cookie: " + ("是" if response.headers.get_all("Set-Cookie") else "否"))
                print(f"响应类型: {response.getheader('Content-Type') or '未提供'}")
        finally:
            connection.close()
        print("\n网页搜索（不带账号和 Cookie）:")
        connection = HTTPSConnection(host, timeout=15)
        connection._create_connection = partial(public_socket, book_source=True)
        try:
            connection.request("GET", "/s/" + quote("以日为鉴"), headers={
                "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
                "Accept": "text/html",
            })
            with connection.getresponse() as response:
                print(f"HTTP 状态: {response.status}")
                print(f"服务器: {response.getheader('Server') or '未提供'}")
                print(f"响应类型: {response.getheader('Content-Type') or '未提供'}")
                print(f"是否包含搜索结果标记: {'是' if b'z-bookcard' in response.read(2000000).lower() else '否'}")
        finally:
            connection.close()
    except (AppError, OSError, HTTPException, ValueError) as error:
        print(f"连接失败: {type(error).__name__}: {error}")
        sys.exit(1)


if __name__ == "__main__":
    main()
