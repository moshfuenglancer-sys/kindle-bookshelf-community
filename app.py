"""Private Z-Library search and Send to Kindle web app."""
import base64
import hashlib
from html import unescape
from html.parser import HTMLParser
from time import monotonic
from threading import Lock
import hmac
import io
import ipaddress
import json
import os
import re
import secrets
import smtplib
import socket
import ssl
import sys
import zipfile
from concurrent.futures import ThreadPoolExecutor
from email.message import EmailMessage
from functools import partial, lru_cache
from http.client import HTTPSConnection, HTTPException
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlencode, urljoin, urlsplit

ROOT = Path(__file__).resolve().parent
FORMATS = {"epub": "application/epub+zip", "pdf": "application/pdf"}
# Leave room for base64 MIME encoding under common SMTP message limits.
ATTACHMENT_LIMIT = 18 * 1024 * 1024
FILE_LIMIT = 50_000_000
PAGE_SIZE = 20
SECRET = secrets.token_bytes(32)
FAKE_IP_RANGE = ipaddress.ip_network("198.18.0.0/15")
# Snapshot of candidate domains listed by the KOReader plugin, not an assertion
# that their ownership or availability is unchanged.
DISCOVERY_HOSTS = ("z-lib.sk", "z-lib.fm", "z-lib.gd", "z-lib.gl", "z-library.ec", "z-library.sk", "1lib.sk", "z-lib.bz", "z-lib.do", "z-library.hn", "z-library.la", "z-lib.fo")
# Known Z-Library file host. Credentials are sent only to the account host;
# all hosts still go through HTTPS and public-address checks.
DEFAULT_FILE_HOSTS = {"dln1.ncdn.ec"}


class AppError(Exception):
    def __init__(self, message, status=400, code=None):
        super().__init__(message)
        self.status = status
        self.code = code


class DownloadHostRequired(AppError):
    def __init__(self, host):
        super().__init__(f"书源使用了未配置的下载域名：{host}。请核实该域名后，在设置的“下载域名”中添加。",
                         502, "download_host_required")
        self.host = host


def source_error(raw, status, login=False):
    try:
        data = json.loads(raw)
    except (ValueError, UnicodeError):
        return AppError(f"书源返回 HTTP {status}，未提供可识别的错误信息。请稍后重试或切换书源。", 502)
    detail = (data.get("error") or data.get("message") or "") if isinstance(data, dict) else ""
    if isinstance(detail, dict):
        detail = detail.get("message") or detail.get("error") or ""
    original_detail = detail.strip() if isinstance(detail, str) else ""
    detail = original_detail.lower()
    if any(term in detail for term in ("authorization failed", "unauthorized", "not authorized", "invalid session", "login required")):
        return AppError("书源未接受当前登录会话，请重新登录后重试。", 401, "source_session_invalid")
    if "access denied" in detail:
        return AppError("书源拒绝了搜索请求，可能是登录会话失效或接口限制。请重新登录或切换书源。", 502)
    if "search service" in detail and ("unavailable" in detail or "temporar" in detail):
        return AppError("当前书源的搜索服务报告暂时不可用。请稍后重试，或在设置中选择其他可信书源。", 503, "source_search_unavailable")
    if "too many" in detail or "limit reached" in detail:
        return AppError("书源提示请求过于频繁或已达到使用额度，请稍后重试。", 429)
    if login:
        return AppError("书源未接受登录请求，请检查账号或在官网完成验证。", 401)
    if status == 200:
        return AppError("书源未完成请求，原因暂时无法识别。请稍后重试或切换书源。", 502)
    # Only return short, plain-language messages. Never expose URLs, addresses,
    # long token-like strings, or arbitrary JSON that might contain credentials.
    if (not login and original_detail and len(original_detail) <= 160
            and re.fullmatch(r"[\w\s.,:!?()'\-\u4e00-\u9fff]+", original_detail)
            and not re.search(r"[A-Za-z0-9_]{24,}|https?\b|token|password|cookie|session|key", original_detail, re.I)):
        return AppError(f"书源返回 HTTP {status}：{original_detail}。", 502)
    return AppError(f"书源返回 HTTP {status}，未能完成请求。请稍后重试或切换书源。", 502)


def hostname(value):
    if not isinstance(value, str) or not re.fullmatch(
        r"(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z][a-zA-Z0-9-]{0,62}", value
    ):
        raise AppError("请填写有效的域名。")
    return value.lower()


def source_origin(value):
    if not isinstance(value, str) or not value.startswith("https://"):
        raise AppError("Z-Library 地址应使用 HTTPS。")
    return "https://" + hostname(value[8:].rstrip("/"))


def valid_session(user_id, user_key):
    return (isinstance(user_id, str) and re.fullmatch(r"[0-9]{1,24}", user_id)
            and isinstance(user_key, str) and re.fullmatch(r"[A-Za-z0-9._~%+:/=-]{1,1024}", user_key))


def source_settings(source):
    if not isinstance(source, dict):
        raise AppError("请先在网页的设置里登录 Z-Library。", 401)
    origin = source_origin(source.get("origin"))
    user_id, user_key = source.get("userId"), source.get("userKey")
    if not valid_session(user_id, user_key):
        raise AppError("Z-Library 会话无效，请重新登录。", 401)
    extra = source.get("fileHosts") or []
    if not isinstance(extra, list) or len(extra) > 8:
        raise AppError("最多可配置 8 个文件域名。")
    return origin, (user_id, user_key), {hostname(host) for host in extra}


def public_dns_candidates(host, port):
    candidates = []
    for record_type, family in ((1, socket.AF_INET), (28, socket.AF_INET6)):
        dns = HTTPSConnection("dns.google", timeout=4, context=ssl.create_default_context())
        dns._create_connection = lambda address, timeout, source: socket.create_connection(
            ("8.8.8.8", address[1]), timeout, source
        )
        try:
            query = urlencode({"name": host, "type": record_type})
            dns.request("GET", "/resolve?" + query)
            with dns.getresponse() as response:
                if response.status != 200:
                    continue
                result = json.loads(response.read(32_768))
            if not isinstance(result, dict) or result.get("Status") != 0:
                continue
            for answer in result.get("Answer", []):
                if answer.get("type") != record_type:
                    continue
                ip = ipaddress.ip_address(answer["data"])
                if ip.version != (4 if family == socket.AF_INET else 6):
                    continue
                destination = (str(ip), port) if family == socket.AF_INET else (str(ip), port, 0, 0)
                candidates.append((family, socket.SOCK_STREAM, socket.IPPROTO_TCP, "", destination))
        except (OSError, HTTPException, ValueError, TypeError, KeyError, AttributeError):
            continue
        finally:
            dns.close()
    return candidates


def public_candidates(candidates):
    for candidate in candidates:
        ip = ipaddress.ip_address(candidate[4][0])
        ip = getattr(ip, "ipv4_mapped", None) or ip
        if ip.is_global and not ip.is_multicast and not ip.is_reserved:
            yield candidate


def public_socket(address, timeout, source_address=None, *, book_source=False):
    host, port = address
    # Connect to the checked address directly while TLS verifies the original host name.
    try:
        resolved = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror:
        resolved = []
    candidates = list(public_candidates(resolved))
    if not candidates and (
        not resolved or any(ipaddress.ip_address(row[4][0]) in FAKE_IP_RANGE for row in resolved)
    ):
        candidates = list(public_candidates(public_dns_candidates(host, port)))
        if not candidates:
            kind = "书源" if book_source else "邮件服务器"
            raise AppError(f"无法为{kind} {host} 查到可连接的公网 IP。请检查 DNS 和网络。", 502)
    last_error = None
    for family, kind, protocol, _, destination in candidates:
        connection = socket.socket(family, kind, protocol)
        try:
            connection.settimeout(timeout)
            if source_address:
                connection.bind(source_address)
            connection.connect(destination)
            return connection
        except OSError as error:
            connection.close()
            last_error = error
    if last_error:
        raise last_error
    raise AppError("目标域名必须解析到公开网络地址。")


def upstream(url, limit, form=None, *, origin, session=None, file_hosts=(), login=False):
    account_host = urlsplit(origin).hostname
    allowed = {account_host, *file_hosts}
    redirect_cookies = {}
    for _ in range(5):
        try:
            parsed = urlsplit(url)
        except ValueError:
            raise AppError("书源返回的文件地址格式有误。", 502) from None
        host = parsed.hostname
        if (parsed.scheme != "https" or not host or parsed.username is not None
                or parsed.password is not None or parsed.netloc.lower() not in {host, f"{host}:443"}):
            raise AppError("书源返回了不受支持的下载地址，请检查书源网址。", 502)
        if host not in allowed:
            try:
                safe_host = hostname(host)
            except AppError:
                raise AppError("书源返回了无效的下载域名。", 502) from None
            if file_hosts:
                raise DownloadHostRequired(safe_host)
            raise AppError("书源返回了不受支持的下载地址，请检查书源网址。", 502)

        headers = {"User-Agent": "KindleBookshelf/2.0", "Accept": "application/json" if form is not None else "*/*"}
        if host == account_host and parsed.path.startswith("/eapi/"):
            headers["source"] = "kindle-bookshelf"
        cookies_for_host = dict(redirect_cookies.get(host, {}))
        if session and host == account_host:
            user_id, user_key = session
            cookies_for_host.update({"remix_userid": user_id, "remix_userkey": user_key})
            headers.update({
                "remix-userid": user_id,
                "remix-userkey": user_key,
            })
        if cookies_for_host:
            headers["Cookie"] = "; ".join(f"{name}={value}" for name, value in cookies_for_host.items())
        body = None
        if form is not None:
            body = urlencode(form).encode()
            headers["Content-Type"] = "application/x-www-form-urlencoded"

        path = parsed.path or "/"
        if parsed.query:
            path += "?" + parsed.query
        connection = HTTPSConnection(host, timeout=30, context=ssl.create_default_context())
        connection._create_connection = partial(public_socket, book_source=True)
        try:
            connection.request("POST" if body is not None else "GET", path, body, headers)
            with connection.getresponse() as response:
                if response.status in (301, 302, 303, 307, 308) and response.getheader("Location"):
                    if login:
                        raise AppError("登录接口要求跳转。请确认登录后使用的 Z-Library HTTPS 域名，再用该域名重新尝试。", 502)
                    if "diamwall" in (response.getheader("Server") or "").lower():
                        raise AppError("书源的 DiamWall 验证拦截了搜索请求。请使用书源官方确认可用的网址重新登录，或联系书源支持。", 502)
                    for cookie_header in response.headers.get_all("Set-Cookie", []):
                        cookie = SimpleCookie()
                        try:
                            cookie.load(cookie_header)
                        except CookieError:
                            continue
                        for name, morsel in cookie.items():
                            domain = morsel["domain"].lstrip(".").lower()
                            if (domain and domain != host) or morsel["path"] not in ("", "/"):
                                continue
                            if name not in ("remix_userid", "remix_userkey"):
                                redirect_cookies.setdefault(host, {})[name] = morsel.coded_value
                    url = urljoin(url, response.getheader("Location"))
                    if response.status == 303:
                        form = None
                    continue
                if response.status in (401, 403):
                    message = "Z-Library 拒绝了登录请求，请核对书源域名和账号，或检查是否需要在官网完成验证。" if login else "Z-Library 拒绝了请求。请检查书源域名，或重新登录。"
                    raise AppError(message, 502 if login else 401)
                if response.status == 429:
                    raise AppError("Z-Library 请求频率或下载额度已达上限，请稍后再试。", 429)
                if not 200 <= response.status < 300:
                    raise source_error(response.read(65537), response.status, login)
                data = response.read(limit + 1)
                if len(data) > limit:
                    raise AppError("书源返回的内容超过大小上限。", 413)
                return data, response.headers
        except (OSError, HTTPException):
            raise AppError("服务器暂时连不上 Z-Library，请检查域名和网络。", 502) from None
        finally:
            connection.close()
    raise AppError("书源搜索接口反复跳转，可能受网站验证或域名限制。请在官网确认可用的书源网址，然后在设置中用该网址重新登录。", 502)


def api_response(raw, login=False):
    try:
        data = json.loads(raw)
    except (UnicodeError, ValueError):
        raise AppError("Z-Library 返回了网页。请检查域名，或先在官网完成登录验证。", 502) from None
    if not isinstance(data, dict):
        raise AppError("Z-Library 接口返回了非预期响应。", 502)
    if str(data.get("success", "")).lower() not in ("1", "true"):
        if not login:
            raise source_error(raw, 200)
        if login:
            raise AppError("Z-Library 登录未成功，请核对账号密码，或在官网检查是否需要额外验证。", 401)
    return data


def sign_in(payload):
    origin = source_origin(payload.get("origin"))
    email, password = payload.get("email"), payload.get("password")
    if not isinstance(email, str) or not re.fullmatch(r"[^\s@]+@[^\s@]+", email) or len(email) > 254:
        raise AppError("请输入有效的 Z-Library 登录邮箱。")
    if not isinstance(password, str) or not 1 <= len(password) <= 256:
        raise AppError("请输入 Z-Library 的登录密码。")
    form = {"email": email, "password": password}
    raw, headers = upstream(origin + "/eapi/user/login", 1_000_000, form, origin=origin, login=True)
    data = api_response(raw, login=True)
    user = data.get("user")
    user = user if isinstance(user, dict) else {}
    cookies = SimpleCookie()
    for header in headers.get_all("Set-Cookie", []):
        try:
            cookies.load(header)
        except CookieError:
            continue
    user_cookie, key_cookie = cookies.get("remix_userid"), cookies.get("remix_userkey")
    user_id = str(user.get("id") or (user_cookie.value if user_cookie else ""))
    user_key = user.get("remix_userkey") or (key_cookie.value if key_cookie else "")
    if not valid_session(user_id, user_key):
        raise AppError("登录响应未包含可用会话。请确认书源域名，或在官网检查账号验证。", 502)
    return {"origin": origin, "userId": user_id, "userKey": user_key}


def zlib_api(source, path, form=None):
    origin, session, _ = source
    raw, _ = upstream(origin + path, 2_000_000, form, origin=origin, session=session)
    return api_response(raw)


def probe_source(host):
    """Probe anonymously: never send a session or follow a redirect."""
    connection = HTTPSConnection(host, timeout=6, context=ssl.create_default_context())
    connection._create_connection = partial(public_socket, book_source=True)
    try:
        connection.request("POST", "/eapi/book/search", "message=test&limit=1", {
            "User-Agent": "KindleBookshelf/2.0", "source": "kindle-bookshelf",
            "Accept": "application/json", "Content-Type": "application/x-www-form-urlencoded",
        })
        with connection.getresponse() as response:
            if response.status not in (200, 400, 401, 403):
                return None
            data = json.loads(response.read(65537))
            if not isinstance(data, dict) or "success" not in data:
                return None
            error = data.get("error") or data.get("message") or ""
            if isinstance(error, dict):
                error = error.get("message") or ""
            if isinstance(error, str) and ("unavailable" in error.lower() or "temporar" in error.lower()):
                return None
            return "https://" + host
    except (AppError, OSError, HTTPException, ValueError, UnicodeError):
        return None
    finally:
        connection.close()


discovery_lock = Lock()
discovery_cache = (0, None)
catalog_cache = (0, ())


def candidate_hosts():
    global catalog_cache
    if monotonic() >= catalog_cache[0]:
        conn = HTTPSConnection("raw.githubusercontent.com", timeout=6)
        try:
            conn.request("GET", "/ZlibraryKO/zlibrary.koplugin/main/assets/domains.json")
            response = conn.getresponse()
            if response.status != 200:
                raise ValueError()
            rows = json.loads(response.read(65536))["domains"]
            hosts = []
            for row in rows:
                if not isinstance(row, dict) or row.get("isRedirector") or row.get("contentAvailable") is False:
                    continue
                host = row.get("domain")
                if isinstance(host, str) and re.fullmatch(r"(?:z-lib|z-library|1lib)\.[a-z]{2,8}", host):
                    hosts.append(host)
            if not hosts:
                raise ValueError()
            catalog_cache = (monotonic() + 86400, tuple(hosts[:16]))
        except (OSError, HTTPException, ValueError, KeyError, TypeError):
            catalog_cache = (monotonic() + 3600, catalog_cache[1])
        finally:
            conn.close()
    return tuple(dict.fromkeys(catalog_cache[1] + DISCOVERY_HOSTS))[:20]


def discover_sources():
    global discovery_cache
    with discovery_lock:
        if monotonic() < discovery_cache[0]:
            return discovery_cache[1]
        hosts = candidate_hosts()
        with ThreadPoolExecutor(max_workers=5) as pool:
            origins = [origin for origin in pool.map(probe_source, hosts) if origin]
        result = {"origins": origins, "checked": len(hosts), "remote": bool(catalog_cache[1])}
        discovery_cache = (monotonic() + (1800 if origins else 300), result)
        return result


def encode_book(book, source):
    body = base64.urlsafe_b64encode(json.dumps(book, ensure_ascii=False).encode()).decode()
    digest = book_signature(body, source)
    return f"{body}.{digest}"


def book_signature(body, source):
    origin, session, _ = source
    return hmac.new(SECRET, json.dumps([origin, session[0], body]).encode(), hashlib.sha256).hexdigest()


def decode_book(token, source):
    if not isinstance(token, str) or len(token) > 4096:
        raise AppError("无效的书籍选项，请重新搜索。")
    body, _, digest = token.partition(".")
    if not body.isascii() or not digest.isascii():
        raise AppError("无效的书籍选项，请重新搜索。")
    expected = book_signature(body, source)
    if not hmac.compare_digest(digest, expected):
        raise AppError("书籍选项已失效，请重新搜索。")
    return json.loads(base64.urlsafe_b64decode(body))


def cover_url(value):
    """Only expose HTTPS images from the cover CDN, never account URLs."""
    if not isinstance(value, str) or len(value) > 2048:
        return None
    if value.startswith("//"):
        value = "https:" + value
    if re.fullmatch(r"https://[a-z0-9-]+[.]cdn-zlib[.]sk/[^\\\s#]+", value, re.I):
        return value
    return None


def public_book_path(href, title):
    # Keep only a public path on the selected source. Never forward URL tokens.
    if isinstance(href, str):
        try:
            path = urlsplit(href[:2048]).path
            if re.fullmatch(r"/book/[A-Za-z0-9_-]{1,128}/[^/\\?#]+[.]html", path):
                return path
        except ValueError:
            pass
    return "/s/" + quote(title, safe="")


class FullTextPage(HTMLParser):
    """Read result cards without executing scripts or following links from the page."""
    def __init__(self, page):
        super().__init__()
        self.page = page
        self.books = []
        self.card = self.slot = None
        self.more = False

    def handle_starttag(self, tag, attrs):
        a = {k: v or "" for k, v in attrs}
        if tag == "a":
            href = a.get("href", "")
            if href.startswith(("/fulltext/", "?")):
                params = parse_qs(href.partition("?")[2].split("#")[0])
                if params.get("page") == [str(self.page + 1)]:
                    self.more = True
        if tag == "z-bookcard":
            self.slot = None
            self.card = {
                "id": a.get("id") or a.get("book-id"), "hash": a.get("hash") or a.get("book-hash"),
                "href": a.get("href"), "extension": a.get("extension"),
                "year": a.get("year"), "language": a.get("language"),
                "filesizeString": a.get("filesize") or a.get("file-size"),
                "interestScore": a.get("interest-score"), "cover": a.get("cover"),
            }
            path = re.match(r"^/book/([0-9]+)/([a-zA-Z0-9_-]+)/", a.get("href", ""))
            if path:
                self.card.update(id=path[1], hash=path[2])
        if self.card is None:
            return
        if tag in ("img", "z-cover"):
            self.card["cover"] = a.get("data-src") or a.get("src") or self.card["cover"]
        if a.get("slot") in ("title", "author", "description"):
            self.slot = (tag, a["slot"])

    def handle_data(self, data):
        if self.slot and self.card is not None:
            key = self.slot[1]
            self.card[key] = (self.card.get(key, "") + data)[:1200]

    def handle_endtag(self, tag):
        if self.slot and tag == self.slot[0]:
            self.slot = None
        if tag == "z-bookcard" and self.card is not None:
            if self.card.get("title", "").strip():
                self.card["title"] = self.card["title"].strip()
                self.books.append(self.card)
            self.card = self.slot = None


def fulltext_search(source, query, file_format, page):
    origin, session, _ = source
    if query in (".", ".."):
        raise AppError("请输入有效的检索词。")
    params = [("type", "phrase"), ("page", page)]
    params.extend(("extensions[]", ext) for ext in ([file_format] if file_format else FORMATS))
    url = origin + "/fulltext/" + quote(query, safe="") + "?" + urlencode(params)
    raw, _ = upstream(url, 4000000, origin=origin, session=session)
    parser = FullTextPage(page)
    parser.feed(raw.decode("utf-8", errors="replace"))
    parser.close()
    result = search_result(source, {"books": parser.books}, file_format, page)
    if not result["books"]:
        raise AppError("全文检索页未返回可识别的图书，请在书源网页查看。", 502, "fulltext_unreadable")
    result["hasMore"] = parser.more
    return result


def search_books(source, query, file_format, page):
    fields = [("message", query), ("limit", PAGE_SIZE), ("page", page)]
    fields.extend((f"extensions[{index}]", extension) for index, extension in enumerate([file_format] if file_format else FORMATS))
    data = zlib_api(source, "/eapi/book/search", fields)
    return search_result(source, data, file_format, page)


def search_result(source, data, file_format, page):
    books = data.get("books", [])
    if not isinstance(books, list):
        raise AppError("书源返回的搜索结果格式有误。", 502)
    items = []
    for book in books:
        if not isinstance(book, dict):
            continue
        extension = str(book.get("extension") or "").lower()
        book_id, book_hash = str(book.get("id", "")), str(book.get("hash", ""))
        if (extension not in FORMATS or (file_format and extension != file_format)
                or not re.fullmatch(r"[0-9]{1,20}", book_id) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", book_hash)):
            continue
        title = str(book.get("title") or "未命名")[:240]
        try:
            rating = float(book.get("interestScore"))
            if not 0 < rating <= 5:
                rating = None
        except (TypeError, ValueError, OverflowError):
            rating = None
        item = {
            "title": title,
            "author": str(book.get("author") or "")[:240],
            "year": str(book.get("year") or "")[:20],
            "size": str(book.get("filesizeString") or "")[:30],
            "language": str(book.get("language") or "")[:40],
            "format": extension,
            "rating": rating,
            "cover": cover_url(book.get("cover")),
            "description": plain_text(book.get("description") or book.get("summary")),
            "bookPath": public_book_path(book.get("href"), title),
            "token": encode_book([book_id, book_hash, title, extension], source),
        }
        items.append(item)
    total = data.get("total")
    has_more = page * PAGE_SIZE < int(total) if isinstance(total, (str, int)) and str(total).isdigit() else len(books) >= PAGE_SIZE
    return {"books": items, "hasMore": has_more}


def plain_text(value, limit=12000):
    if not isinstance(value, str):
        return ""
    value = re.sub(r'<(?:br\s*/?|/p|/div)>', '\n', value[:60000], flags=re.I)
    value = unescape(re.sub(r'<[^>]+>', '', value))
    return '\n'.join(' '.join(line.split()) for line in value.splitlines() if line.strip())[:limit]


def book_details(source, book):
    book_id, book_hash = book[:2]
    data = zlib_api(source, f"/eapi/book/{book_id}/{book_hash}")
    info = data.get("book")
    if not isinstance(info, dict):
        raise AppError("书源没有返回详情。", 502)
    return {"description": plain_text(info.get("description") or info.get("summary"))}


def reader_link(source, book):
    info = zlib_api(source, f"/eapi/book/{book[0]}/{book[1]}").get("book")
    if not isinstance(info, dict) or info.get("readOnlineAvailable") is False:
        raise AppError("这个版本暂不支持在线阅读，请换一个版本。", 404)
    url = info.get("readOnlineUrl")
    if not isinstance(url, str) or not url:
        raise AppError("书源未提供阅读链接，请尝试其他版本。", 404)
    # Signed links stay transient. Accept only the source's HTTPS reader.
    host = urlsplit(source[0]).hostname
    try:
        target = urlsplit(url)
        allowed = {"reader." + host}
        prefix, _, domain = host.partition(".")
        if prefix in ("www", "zh", "en") and domain in DISCOVERY_HOSTS:
            allowed.add("reader." + domain)
        valid = (target.scheme == "https" and target.netloc in allowed
                 and target.path.startswith("/read/") and not target.fragment
                 and not re.search(r'[\s\\\x00-\x1f]', url)
                 and not re.search(r'(?:^|/)\.{1,2}(?:/|$)', unquote(target.path)))
    except ValueError:
        valid = False
    if not valid:
        raise AppError("书源返回了无法验证的阅读地址。", 502)
    return {"url": url}


@lru_cache(maxsize=96)
def douban_cover(url, period):
    # Limit requests to Douban's public subject artwork. Never forward cookies.
    match = re.fullmatch(r"https://(img[0-9]?\.doubanio\.com)(/view/subject/[sl]/public/s[0-9]{1,15}\.jpg)", url)
    if not match:
        return None
    for host in dict.fromkeys(("img3.doubanio.com", match[1])):
        image = fetch_cover(host, match[2])
        if image:
            return image
    return None


def fetch_cover(host, path):
    conn = HTTPSConnection(host, timeout=8)
    try:
        conn.request("GET", path, headers={"Referer": "https://book.douban.com/", "Accept": "image/jpeg"})
        response = conn.getresponse()
        if response.status == 200 and response.headers.get_content_type() == "image/jpeg":
            data = response.read(600001)
            if len(data) <= 600000 and data.startswith(b"\xff\xd8") and data.endswith(b"\xff\xd9"):
                return data
    except (OSError, HTTPException):
        pass
    finally:
        conn.close()
    return None


def parse_short_reviews(page, limit=20):
    def match(pattern, block):
        found = re.search(pattern, block, re.S)
        return found[1] if found else ""

    comments = []
    for section in page.split('<li class="comment-item"')[1:limit+1]:
        block = section.partition('</li>')[0]
        author = match(r'class="comment-info">\s*<a [^>]*>(.*?)</a>', block)
        text = match(r'class="comment-content"[^>]*>.*?<span class="short">(.*?)</span>', block)
        stars = match(r'class="[^"]*\ballstar([1-5])0\b[^"]*"', block)
        if text:
            comments.append({"rating": int(stars) if stars else None, "author": plain_text(author, 80), "text": plain_text(text, 2000),
                             "date": match(r'class="comment-time"[^>]*>([0-9-]{10})', block)})
    return comments


def public_page(path):
    conn = HTTPSConnection("book.douban.com", timeout=9)
    try:
        conn.request("GET", path, headers={"User-Agent": "KindleBookshelf/1.0", "Accept": "text/html"})
        response = conn.getresponse()
        if response.status == 403:
            raise PermissionError("Not public")
        if response.status != 200:
            raise ValueError("Unavailable")
        return response.read(800000).decode("utf-8")
    finally:
        conn.close()


def douban_search(query):
    if not isinstance(query, str) or not 1 <= len(query.strip()) <= 100:
        raise AppError("请输入有效的书名。")
    try:
        rows = json.loads(public_page("/j/subject_suggest?" + urlencode({"q": query.strip()})))
        if not isinstance(rows, list):
            raise ValueError("Unexpected search response")
    except (OSError, HTTPException, ValueError):
        raise AppError("豆瓣搜索暂时不可用，请稍后重试。", 502) from None
    books = {}
    for row in rows:
        if not isinstance(row, dict) or row.get("type") != "b":
            continue
        subject = str(row.get("id", ""))
        title = str(row.get("title") or "").strip()
        if not re.fullmatch(r"[0-9]{1,12}", subject) or not title:
            continue
        cover = str(row.get("pic") or "")
        if not re.fullmatch(r"https://img[0-9]?[.]doubanio[.]com/view/subject/[sl]/public/s[0-9]{1,15}[.]jpg", cover):
            cover = ""
        books[subject] = {"subject": subject, "title": title[:240], "cover": cover,
                          "author": str(row.get("author_name") or "")[:240],
                          "year": str(row.get("year") or "")[:10]}
    return {"books": list(books.values())}


@lru_cache(maxsize=96)
def review_page(subject, offset, period):
    path = f"/subject/{subject}/comments/?status=P&sort=score&percent_type=&start={offset}&limit=20"
    page = public_page(path)
    total = re.search(r'id="paginator"[^>]*data-total="([0-9]+)"', page)
    comments = parse_short_reviews(page)
    if not comments and (not total or int(total[1])):
        raise ValueError("Reviews unavailable")
    return {"comments": comments, "total": int(total[1]) if total else None,
            "next": bool(re.search(fr'[?&]start={offset+20}(?:&|")', unescape(page)))}


def parse_subject(page):
    def match(pattern, content=page):
        found = re.search(pattern, content, re.S)
        return found[1] if found else ""

    title = plain_text(match(r'property="v:itemreviewed"[^>]*>(.*?)</span>'), 240)
    if not title:
        title = plain_text(match(r'<h1[^>]*>(.*?)</h1>'), 240)
    if not title or 'id="mainpic"' not in page:
        raise ValueError("Missing subject")
    cover = match(r'id="mainpic".*?href="(https://img\d*\.doubanio\.com/view/subject/[ls]/public/[\w.-]+)"')
    summary = page.partition('id="link-report"')[2].split('<h2', 1)[0]
    parts = re.findall(r'<div class="intro">(.*?)</div>', summary, re.S)
    intro = max((plain_text(p) for p in parts), key=len, default="")
    comments = parse_short_reviews(page, 5)
    return {"title": title, "cover": cover, "description": intro, "comments": comments,
            "rating": match(r'property="v:average"[^>]*>\s*([\d.]+)', page),
            "votes": match(r'property="v:votes">(\d+)', page)}


subject_cache = {}
subject_lock = Lock()


def douban_subject(subject_id):
    if not re.fullmatch(r"[0-9]{1,12}", subject_id):
        raise AppError("无效的豆瓣书目。")
    with subject_lock:
        expires, data = subject_cache.get(subject_id, (0, None))
        if expires > monotonic():
            return data
    conn = HTTPSConnection("book.douban.com", timeout=9)
    try:
        conn.request("GET", f"/subject/{subject_id}/", headers={"User-Agent": "KindleBookshelf/1.0", "Accept": "text/html"})
        response = conn.getresponse()
        if response.status != 200:
            raise ValueError("Subject unavailable")
        result = parse_subject(response.read(800000).decode("utf-8"))
    except (OSError, HTTPException, ValueError):
        raise AppError("暂时无法加载详情，可前往豆瓣查看。", 502) from None
    finally:
        conn.close()
    with subject_lock:
        if len(subject_cache) >= 128:
            subject_cache.pop(next(iter(subject_cache)))
        subject_cache[subject_id] = (monotonic() + 21600, result)
    return result


def book_comments(source, book):
    book_id = book[0]
    data = zlib_api(source, f"/papi/comments/book/{book_id}/0")
    comments = data.get("comments")
    if not isinstance(comments, list):
        raise AppError("书源返回的评论格式有误，请稍后重试。", 502)
    result = []
    for comment in comments[:100]:
        if not isinstance(comment, dict):
            continue
        user = comment.get("user")
        user = user if isinstance(user, dict) else {}
        result.append({
            "author": str(user.get("name") or "匿名")[:100],
            "date": str(comment.get("dateRelative") or comment.get("date") or "")[:100],
            "text": str(comment.get("text") or "")[:10000],
        })
    return {"comments": result}


def get_file(source, book, limit):
    book_id, book_hash, title, extension = book
    response = zlib_api(source, f"/eapi/book/{book_id}/{book_hash}/file")
    file_info = response.get("file")
    link = file_info.get("downloadLink") if isinstance(file_info, dict) else None
    if not isinstance(link, str) or not link.strip():
        raise AppError("书源未提供下载链接，请检查账号下载额度和该版本的下载权限。", 502)
    origin, session, file_hosts = source
    data, _ = upstream(urljoin(origin + "/", link), limit, origin=origin, session=session, file_hosts=file_hosts | DEFAULT_FILE_HOSTS)
    if not valid_file(data, extension):
        raise AppError("书源返回的文件与搜索结果格式不符，请换一个版本。", 502)
    return safe_filename(f"{title}.{extension}"), extension, data


def safe_filename(name):
    stem, _, extension = name.rpartition(".")
    if extension.lower() not in FORMATS:
        raise AppError("请选择 EPUB 或 PDF 文件。")
    stem = re.sub(r'[\x00-\x1f\x7f/\\:*?"<>|]', "_", stem).strip(". ")[:120]
    return f"{stem or 'book'}.{extension.lower()}"


def valid_file(data, extension):
    if extension == "pdf":
        return data.startswith(b"%PDF-")
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as book:
            mimetype = book.getinfo("mimetype")
            return mimetype.file_size == 20 and book.read(mimetype) == b"application/epub+zip"
    except (zipfile.BadZipFile, KeyError, RuntimeError, NotImplementedError):
        return False


class PublicSMTP(smtplib.SMTP):
    def _get_socket(self, host, port, timeout):
        return public_socket((host, port), timeout, self.source_address)


class PublicSMTPSSL(smtplib.SMTP_SSL):
    def _get_socket(self, host, port, timeout):
        connection = public_socket((host, port), timeout, self.source_address)
        try:
            return self.context.wrap_socket(connection, server_hostname=host)
        except BaseException:
            connection.close()
            raise


def mail_settings(mail):
    if not isinstance(mail, dict):
        raise AppError("请先在网页的设置里填写 Kindle 邮件。")
    server = hostname(mail.get("host"))
    user, password, recipient = (mail.get(key) for key in ("user", "password", "recipient"))
    sender = mail.get("sender") or user
    mode = mail.get("security")
    if mode not in ("ssl", "starttls"):
        raise AppError("请选择 SMTP 的加密方式。")
    port = 465 if mode == "ssl" else 587
    if not isinstance(user, str) or not user or len(user) > 254 or not user.isascii() or any(ord(ch) < 32 for ch in user):
        raise AppError("请输入有效的发件邮箱账号。")
    if not isinstance(password, str) or not password.isascii() or not 1 <= len(password) <= 512:
        raise AppError("请输入发件邮箱的 SMTP 授权码。")
    if not isinstance(sender, str) or not re.fullmatch(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+", sender) or len(sender) > 254:
        raise AppError("请输入有效的发件邮箱地址。")
    if not isinstance(recipient, str) or not re.fullmatch(r"[A-Za-z0-9._%+-]+@kindle\.com", recipient, re.I) or len(recipient) > 254:
        raise AppError("请输入有效的 @kindle.com 地址。")
    return server, port, mode, user, password, sender, recipient


def send_book(settings, filename, data):
    server, port, mode, user, password, sender, recipient = settings
    if len(data) > ATTACHMENT_LIMIT:
        raise AppError("文件超过此操作的大小上限。", 413)
    extension = filename.rsplit(".", 1)[1]
    if not valid_file(data, extension):
        raise AppError("这个文件无法识别为有效的 EPUB 或 PDF。")
    message = EmailMessage()
    message["From"], message["To"], message["Subject"] = sender, recipient, "Send to Kindle"
    message.set_content("Kindle personal document attached.")
    main, sub = FORMATS[extension].split("/")
    message.add_attachment(data, maintype=main, subtype=sub, filename=filename)
    tls = ssl.create_default_context()
    try:
        client = (PublicSMTPSSL(server, port, timeout=30, context=tls) if mode == "ssl"
                  else PublicSMTP(server, port, timeout=30))
        try:
            if mode == "starttls":
                client.starttls(context=tls)
            client.login(user, password)
            client.send_message(message)
        finally:
            client.close()
    except smtplib.SMTPAuthenticationError:
        raise AppError("发件邮箱认证失败，请核对邮箱账号和应用专用密码。", 502) from None
    except (smtplib.SMTPException, OSError, ValueError):
        raise AppError("尚未确认邮件已提交。请检查发件邮箱是否收到退信，再决定是否重试。", 502, "smtp_unconfirmed") from None


CHARTS = {"all": "全部", "literary": "文学", "novel": "小说", "history": "历史文化",
          "social": "社会纪实", "art": "艺术设计", "comics": "绘本漫画"}
TAGS = {"psychology": "心理学", "mystery": "悬疑", "literary": "文学", "novel": "小说",
        "history": "历史", "social": "纪实", "art": "艺术", "comics": "漫画"}
chart_cache = {}
chart_locks = {category: Lock() for category in CHARTS.keys() | TAGS.keys()}


def parse_chart(page, category):
    def field(pattern, text):
        match = re.search(pattern, text, re.S)
        return unescape(match[1].strip()) if match else ""

    month = field(r'<h1>\s*(\d{1,2}月)热门图书榜', page)
    history = []
    year = ""
    for section in page.split('class="year-section">')[1:]:
        y = field(r'class="year">([0-9]{4})</div>', section)
        if 'class="month selected"' in section:
            year = y
        for date, label in re.findall(r'updated_at=([0-9-]{10})" class="month">(\d{1,2}月)</a>', section):
            history.append({"date": date, "label": y + "年" + label})
    selected = field(r'class="now"><span>([^<]+)</span>', page)
    if not month or not year or selected != CHARTS[category]:
        raise ValueError("Unknown chart")
    books = []
    for block in re.split(r'<li class="media clearfix(?: last)?">', page)[1:]:
        rank = field(r'class="green-num-box">(\d+)</strong>', block)
        title = field(r'<h2[^>]*>\s*<a [^>]*>([^<]+)</a>', block)
        if not rank or not title:
            continue
        subject_id = field(r'href="https://book[.]douban[.]com/subject/([0-9]+)/"', block)
        cover = field(r'src="(https://img\d*\.doubanio\.com/view/subject/s/public/[\w.-]+)"', block)
        author = field(r'class="subject-abstract[^"]*">([^<]+)</p>', block).split(" / ")[0]
        rating = field(r'class="font-small fleft">([\d.]+)</span>', block)
        books.append({"subject": subject_id, "title": title[:200], "author": author[:120], "rank": int(rank),
                      "cover": cover, "rating": rating})
    if not books:
        raise ValueError("Empty chart")
    pages = [int(n) for n in re.findall(r'(?:[?&]p=|class="thispage">)(\d+)', unescape(page))]
    return {"period": year + "年" + month, "books": books, "history": history, "pages": max(pages, default=1)}


def parse_tag(html, number):
    def field(pattern):
        found = re.search(pattern, block, re.S)
        return plain_text(found[1], 240) if found else ""

    books = []
    for index, block in enumerate(html.split('<li class="subject-item">')[1:]):
        subject = field(r'/subject/(\d+)/')
        title = field(r'<h2[^>]*>.*?title="([^"]+)"') or field(r'<h2[^>]*>(.*?)</h2>')
        if not subject or not title:
            continue
        books.append({"subject": subject, "title": title, "rank": (number-1)*20 + index+1,
                      "author": field(r'class="pub">(.*?)</div>').split(" / ")[0],
                      "rating": field(r'class="rating_nums">([\d.]+)'),
                      "cover": field(r'src="(https://img\d*\.doubanio\.com/view/subject/s/public/s\d+.jpg)"')})
    current = re.search(r'class="thispage">(\d+)', html)
    if not books or (current and int(current[1]) != number):
        raise ValueError("Tag unavailable")
    offsets = re.findall(r'/tag/[^"?]+\?start=(\d+)', html)
    return {"books": books, "pages": max([number] + [int(n)//20+1 for n in offsets])}


def douban_chart(category, number=1, date="", mode="month"):
    key = category, number, date, mode
    with chart_locks[category]:
        expires, saved = chart_cache.get(key, (0, None))
        if monotonic() < expires:
            return saved
        if mode == "month":
            params = {"subcat": category, "p": number}
            if date:
                params["updated_at"] = date
            path = "/chart?" + urlencode(params)
        else:
            path = "/tag/" + quote(TAGS[category]) + "?start=" + str((number-1)*20) + "&type=" + ("S" if mode == "score" else "T")
        try:
            html = public_page(path)
            data = parse_chart(html, category) if mode == "month" else parse_tag(html, number)
            data["url"] = "https://book.douban.com" + path
            ttl = 21600
        except (OSError, HTTPException, ValueError):
            data = {**saved, "stale": True} if saved else None
            ttl = 60
        with chart_cache_lock:
            if len(chart_cache) >= 128:
                chart_cache.pop(next(iter(chart_cache)))
            chart_cache[key] = (monotonic() + ttl, data)
        return data


chart_cache_lock = Lock()
# MIME encoding and SMTP serialization can hold several copies of a book.
# Only one large file operation at a time on the single-process, 1 GiB host.
transfer_slot = Lock()


class Handler(BaseHTTPRequestHandler):
    timeout = 45

    def log_message(self, *_):
        # Search terms, book tokens and account details stay out of server logs.
        pass

    def reply(self, status, content, content_type, **headers):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; img-src 'self' https://*.cdn-zlib.sk https://*.doubanio.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
        for name, value in headers.items():
            self.send_header(name.replace("_", "-"), value)
        self.end_headers()
        self.wfile.write(content)

    def json(self, content, status=200):
        self.reply(status, json.dumps(content, ensure_ascii=False).encode(), "application/json; charset=utf-8")

    def authorize(self):
        host = self.headers.get("Host", "").lower()
        if host not in self.server.allowed_hosts:
            self.json({"error": "该网址尚未在服务器配置中启用。"}, 403)
            return False
        if not self.server.basic_auth:
            return True
        supplied = self.headers.get("Authorization", "").encode()
        if hmac.compare_digest(supplied, self.server.basic_auth):
            return True
        self.reply(401, b"Authorization required", "text/plain", WWW_Authenticate='Basic realm="Kindle Bookshelf"')
        return False

    def read_body(self, maximum):
        size = self.headers.get("Content-Length", "")
        if not re.fullmatch(r"[0-9]{1,10}", size):
            raise AppError("无效的请求大小。")
        if int(size) > maximum:
            raise AppError("文件超过此操作的大小上限。", 413)
        content = self.rfile.read(int(size))
        if len(content) != int(size):
            raise AppError("文件上传中断。")
        return content

    def do_GET(self):
        if not self.authorize():
            return
        location = urlsplit(self.path)
        if location.path == "/api/cover":
            url = parse_qs(location.query).get("url", [""])[0]
            image = douban_cover(url, int(monotonic() // 1800))
            return self.reply(200 if image else 204, image or b"", "image/jpeg")
        if location.path == "/api/subject":
            try:
                return self.json(douban_subject(parse_qs(location.query).get("id", [""])[0]))
            except AppError as error:
                return self.json({"error": str(error)}, error.status)
        if location.path in ("/api/chart", "/api/short-reviews"):
            params = parse_qs(location.query)
            number = params.get("page", ["1"])[0]
            if not re.fullmatch(r"[1-9][0-9]{0,5}", number):
                return self.json({"error": "无效页码"}, 400)
            number = int(number)
            if location.path == "/api/short-reviews":
                subject = params.get("id", [""])[0]
                if not re.fullmatch(r"[0-9]{1,12}", subject):
                    return self.json({"error": "无效书目"}, 400)
                try:
                    return self.json(review_page(subject, (number-1)*20, int(monotonic()//1800)))
                except PermissionError:
                    return self.json({"error": "豆瓣限制了这一页短评的访问。"}, 403)
                except (OSError, HTTPException, ValueError):
                    return self.json({"error": "暂时无法读取这一页短评。"}, 503)
            category = params.get("category", ["all"])[0]
            date = params.get("date", [""])[0]
            mode = params.get("mode", ["month"])[0]
            if (mode not in ("month", "tag", "score")
                    or category not in (CHARTS if mode == "month" else TAGS)
                    or (date and not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", date))):
                return self.json({"error": "无效榜单参数"}, 400)
            data = douban_chart(category, number, date, mode)
            if data is None:
                return self.json({"error": "暂时无法获取豆瓣榜单"}, 503)
            return self.json(data)
        static = {
            "/": ("index.html", "text/html; charset=utf-8"),
            "/style.css": ("style.css", "text/css; charset=utf-8"),
            "/app.js": ("app.js", "text/javascript; charset=utf-8"),
        }
        for script in ("collection.js", "i18n.js", "transfer.js", "qrcode.js", "jsQR.js"):
            static["/" + script] = (script, "text/javascript; charset=utf-8")
        if location.path in static:
            name, mime = static[location.path]
            self.reply(200, (ROOT / "web" / name).read_bytes(), mime)
            return
        self.json({"error": "页面不存在。"}, 404)

    def read_json(self):
        return self.parse_object(self.read_body(12_000))

    def parse_object(self, raw):
        try:
            value = json.loads(raw)
        except (ValueError, UnicodeError):
            raise AppError("请求格式有误。") from None
        if not isinstance(value, dict):
            raise AppError("请求格式有误。")
        return value

    def transfer(self, location):
        if location.path == "/api/send":
            # Local upload. Keep the original route for existing clients.
            header = self.headers.get("X-Bookshelf-Mail", "")
            if not header or len(header) > 8192:
                raise AppError("请先在网页的设置里填写 Kindle 邮件。")
            settings = mail_settings(self.parse_object(unquote(header)))
            filename = safe_filename(parse_qs(location.query).get("name", [""])[0])
            data = self.read_body(ATTACHMENT_LIMIT)
        else:
            payload = self.read_json()
            source = source_settings(payload.get("source"))
            book = decode_book(payload.get("token"), source)
            if location.path == "/api/file":
                limit = ATTACHMENT_LIMIT if payload.get("forMail") else FILE_LIMIT
                filename, extension, data = get_file(source, book, limit)
                self.reply(200, data, FORMATS[extension], Content_Disposition=f"attachment; filename*=UTF-8''{quote(filename, safe='')}")
                return
            # Validate before spending a download. Only source credentials go upstream.
            settings = mail_settings(payload.get("mail"))
            filename, _, data = get_file(source, book, ATTACHMENT_LIMIT)
        send_book(settings, filename, data)
        self.json({"accepted": True})

    def do_POST(self):
        if not self.authorize():
            return
        if self.headers.get("X-Bookshelf-Request") != "1":
            self.json({"error": "请从书架页面发起操作。"}, 403)
            return
        location = urlsplit(self.path)
        try:
            if location.path == "/api/login":
                self.json(sign_in(self.read_json()))
            elif location.path == "/api/check-session":
                source = source_settings(self.read_json().get("source"))
                zlib_api(source, "/eapi/user/profile")
                self.json({"valid": True})
            elif location.path == "/api/discover":
                self.read_json()
                self.json(discover_sources())
            elif location.path == "/api/douban-search":
                self.json(douban_search(self.read_json().get("query")))
            elif location.path == "/api/search":
                payload = self.read_json()
                query, file_format, page = payload.get("query"), payload.get("format"), payload.get("page")
                if (not isinstance(query, str) or not 1 <= len(query.strip()) <= 200
                        or file_format not in ("", *FORMATS) or type(page) is not int or not 1 <= page <= 999):
                    raise AppError("请输入有效的书名、作者或 ISBN。")
                mode = payload.get("mode", "general")
                if mode not in ("general", "fulltext"):
                    raise AppError("不支持的搜索方式。")
                search = fulltext_search if mode == "fulltext" else search_books
                self.json(search(source_settings(payload.get("source")), query.strip(), file_format, page))
            elif location.path in ("/api/file", "/api/send", "/api/send-book"):
                if not transfer_slot.acquire(blocking=False):
                    raise AppError("正在处理其他传书或下载任务，请稍后重试。", 429, "transfer_busy")
                try:
                    self.transfer(location)
                finally:
                    transfer_slot.release()
            elif location.path == "/api/read":
                payload = self.read_json()
                source = source_settings(payload.get("source"))
                self.json(reader_link(source, decode_book(payload.get("token"), source)))
            elif location.path == "/api/details":
                payload = self.read_json()
                source = source_settings(payload.get("source"))
                self.json(book_details(source, decode_book(payload.get("token"), source)))
            elif location.path == "/api/comments":
                payload = self.read_json()
                source = source_settings(payload.get("source"))
                self.json(book_comments(source, decode_book(payload.get("token"), source)))
            else:
                self.json({"error": "页面不存在。"}, 404)
        except AppError as error:
            payload = {"error": str(error)}
            if error.code:
                payload["code"] = error.code
            if isinstance(error, DownloadHostRequired):
                payload["downloadHost"] = error.host
            self.json(payload, error.status)


def main():
    if sys.platform == "linux":
        # Ubuntu may pipe core dumps to Apport even with LimitCORE=0.
        import ctypes
        prctl = ctypes.CDLL(None, use_errno=True).prctl
        PR_SET_DUMPABLE = 4
        if prctl(PR_SET_DUMPABLE, 0, 0, 0, 0) != 0:
            sys.exit("Cannot disable process core dumps")
    host = os.environ.get("LISTEN_HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "8765"))
    access_password = os.environ.get("APP_PASSWORD", "")
    extra_hosts = {item.strip().lower() for item in os.environ.get("APP_HOSTS", "").split(",") if item.strip()}
    if (host != "127.0.0.1" or extra_hosts) and len(access_password) < 16:
        sys.exit("远程访问需要设置至少 16 个字符的 APP_PASSWORD。")
    with ThreadingHTTPServer((host, port), Handler) as server:
        server.allowed_hosts = {f"localhost:{port}", f"127.0.0.1:{port}"} | extra_hosts
        server.basic_auth = b"Basic " + base64.b64encode(("kindle:" + access_password).encode()) if access_password else b""
        print(f"Kindle 书架 http://127.0.0.1:{port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
