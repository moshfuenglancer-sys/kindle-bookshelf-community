import unittest
from unittest.mock import patch
import app


class Books(unittest.TestCase):
    @patch("app.public_page")
    def test_douban_search(self, page):
        page.return_value = '[{"type":"b","id":"10","title":"三体","author_name":"刘慈欣","pic":"https://example.org/x"},' \
                            '{"type":"a","id":"11","title":"作者"},{"type":"b","id":"../","title":"bad"}]'
        result = app.douban_search(" 三体 ")
        page.assert_called_once_with("/j/subject_suggest?q=%E4%B8%89%E4%BD%93")
        self.assertEqual(result["books"], [{"title":"三体","subject":"10","author":"刘慈欣","cover":"","year":""}])
        page.return_value = "[]"
        self.assertEqual(app.douban_search("x"), {"books":[]})
        page.return_value = "<html>error</html>"
        for q in ("x", "", None, "x"*101):
            with self.assertRaises(app.AppError):
                app.douban_search(q)

    def test_subject(self):
        html = """<h1>图书</h1><div id="mainpic"></div>
        <div id="link-report"><div class="intro">节选</div>
        <div class="intro"><p>完整</p><p>简介</p></div></div><h2>作者</h2>"""
        html += '<li class="comment-item"><p class="comment-content"><span class="short">短评</span></p></li>' * 7
        data = app.parse_subject(html)
        self.assertEqual(data["description"], "完整\n简介")
        self.assertEqual(len(data["comments"]), 5)
        with self.assertRaises(ValueError):
            app.parse_subject("<h1>请登录</h1>")
        with self.assertRaises(app.AppError):
            app.douban_subject("../123")

    def test_public_link(self):
        path = "/book/abC123/活着.html"
        self.assertEqual(app.public_book_path("https://example.com" + path + "?token=x#x", "A"), path)
        self.assertEqual(app.public_book_path("//example.com/login", "A/B"), "/s/A%2FB")

    @patch("app.zlib_api", return_value={"book": {"summary": "<p>Hello &amp; world</p>"}})
    def test_details(self, api):
        self.assertEqual(app.book_details({}, ["123", "abc"])["description"], "Hello & world")
        api.assert_called_once_with({}, "/eapi/book/123/abc")

    @patch("app.catalog_cache", (0, ()))
    @patch("app.HTTPSConnection")
    def test_discovery(self, connection):
        response = connection.return_value.getresponse.return_value
        response.status = 200
        response.read.return_value = b'{"domains":[{"domain":"z-lib.test"},{"domain":"bad.example"},{"domain":"1lib.xyz","isRedirector":true}]}'
        hosts = app.candidate_hosts()
        self.assertEqual(hosts[0], "z-lib.test")
        self.assertNotIn("bad.example", hosts)
        self.assertNotIn("1lib.xyz", hosts)
        self.assertEqual(hosts, app.candidate_hosts())
        connection.return_value.request.assert_called_once_with("GET", "/ZlibraryKO/zlibrary.koplugin/main/assets/domains.json")
        app.catalog_cache = (0, ())
        response.status = 503
        self.assertEqual(app.candidate_hosts(), app.DISCOVERY_HOSTS)

    def test_proxy_host_and_auth(self):
        from http.client import HTTPConnection
        from threading import Thread
        with app.ThreadingHTTPServer(("127.0.0.1", 0), app.Handler) as server:
            server.allowed_hosts = {"books.example.com"}
            server.basic_auth = b"Basic a2luZGxlOnRlc3Q="
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                for domain, auth, status in [
                    ("other.example.com", "", 403),
                    ("books.example.com", "", 401),
                    ("books.example.com", server.basic_auth.decode(), 200),
                ]:
                    conn = HTTPConnection(*server.server_address, timeout=3)
                    conn.request("GET", "/", headers={"Host": domain, "Authorization": auth})
                    response = conn.getresponse()
                    response.read()
                    conn.close()
                    self.assertEqual(response.status, status)
            finally:
                server.shutdown()
                thread.join()

    def test_comment_rating(self):
        page = '<h1>Book</h1><div id="mainpic"></div>'
        for stars in ('<span class="user-stars allstar40 rating"></span>', ''):
            page += '<li class="comment-item">' + stars + '<p class="comment-content"><span class="short">Hi</span></p></li>'
        self.assertEqual([c["rating"] for c in app.parse_subject(page)["comments"]], [4, None])

    @patch("app.zlib_api")
    def test_reader(self, api):
        source = ("https://z-lib.gd", ("10", "test"), [])
        url = "https://reader.z-lib.gd/read/a/b?signature=sample"
        info = {"readOnlineUrl": url, "readOnlineAvailable": True}
        api.return_value = {"book": info}
        self.assertEqual(app.reader_link(source, ["12", "abc"]), {"url": url})
        api.assert_called_once_with(source, "/eapi/book/12/abc")
        for value in ("", "https://reader.z-lib.gd.example.com/read/x", "http://reader.z-lib.gd/read/x", "https://reader.z-lib.gd/read/../login"):
            info["readOnlineUrl"] = value
            with self.assertRaises(app.AppError):
                app.reader_link(source, ["12", "abc"])
        info.update(readOnlineAvailable=False, readOnlineUrl=url)
        with self.assertRaises(app.AppError):
            app.reader_link(source, ["12", "abc"])

    @patch("app.HTTPSConnection")
    def test_cover(self, conn):
        app.douban_cover.cache_clear()
        path = "/view/subject/s/public/s1234.jpg"
        self.assertIsNone(app.douban_cover("https://localhost" + path, 1))
        conn.assert_not_called()
        response = conn.return_value.getresponse.return_value
        response.status = 200
        response.headers.get_content_type.return_value = "image/jpeg"
        response.read.return_value = b"\xff\xd8test\xff\xd9"
        for _ in range(2):
            self.assertEqual(app.douban_cover("https://img9.doubanio.com" + path, 1), response.read.return_value)
        conn.assert_called_once_with("img3.doubanio.com", timeout=8)
        response.read.return_value = b"<script>"
        self.assertIsNone(app.douban_cover("https://img3.doubanio.com" + path, 2))

    @patch("app.public_page")
    def test_review_pagination(self, fetch):
        item = '<li class="comment-item"><p class="comment-content"><span class="short">内容</span></p></li>'
        fetch.return_value = item * 20 + '<div id="paginator" data-total="44"><a href="?start=40&amp;limit=20">后页</a></div>'
        page = app.review_page("456", 20, 1)
        self.assertIn("start=20&limit=20", fetch.call_args.args[0])
        self.assertEqual(len(page["comments"]), 20)
        self.assertEqual(page["total"], 44)
        self.assertTrue(page["next"])
        fetch.side_effect = PermissionError()
        with self.assertRaises(PermissionError):
            app.review_page("456", 40, 1)

    def test_chart_archive(self):
        html = '''<h1>12月热门图书榜</h1><div class="year-section"><div class="year">2026</div>
        <a href="?subcat=all&updated_at=2026-12-01" class="month">11月</a></div>
        <div class="year-section"><div class="year">2025</div><div class="month selected">12月</div>
        <i class="now"><span>全部</span></i><li class="media clearfix">
        <strong class="green-num-box">21</strong><h2><a href="https://book.douban.com/subject/123/">作品</a></h2>
        <a href="?subcat=all&amp;p=3">3</a>'''
        chart = app.parse_chart(html, "all")
        self.assertEqual(chart["period"], "2025年12月")
        self.assertEqual(chart["history"], [{"date": "2026-12-01", "label": "2026年11月"}])
        self.assertEqual(chart["pages"], 3)
        self.assertEqual(chart["books"][0]["rank"], 21)

    def test_tag_pagination(self):
        html = '''<li class="subject-item"><h2><a href="/subject/123/" title="书名">书名</a></h2>
        <div class="pub">作者 / 出版社</div><span class="rating_nums">9.1</span></li>
        <span class="thispage">2</span><a href="/tag/test?start=980&amp;type=S">50</a>'''
        data = app.parse_tag(html, 2)
        self.assertEqual(data["pages"], 50)
        self.assertEqual(data["books"][0]["rank"], 21)
        self.assertEqual(data["books"][0]["author"], "作者")
        with self.assertRaises(ValueError):
            app.parse_tag(html, 3)
