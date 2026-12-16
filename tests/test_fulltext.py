import unittest
from unittest.mock import patch

import app


class FullText(unittest.TestCase):
    source = ("https://books.example.org", ("2", "test"), set())

    @patch("app.upstream")
    def test_results(self, request):
        request.return_value = ('''<z-bookcard id="72" hash="abcd" extension="EPUB" filesize="1 MB">
          <span slot="title">三体 &amp; <b>地球</b></span><a slot="author">刘慈欣</a>
          </z-bookcard><z-bookcard id="73" hash="xyz" extension="pdf">
          <span slot="title">别的版本</span></z-bookcard>
          <a href="/fulltext/x?type=phrase&amp;page=3">下一页</a>'''.encode(), {})
        result = app.fulltext_search(self.source, "三体/a?", "epub", 2)
        url = request.call_args.args[0]
        self.assertIn("/fulltext/%E4%B8%89%E4%BD%93%2Fa%3F?type=phrase&page=2", url)
        self.assertEqual(request.call_args.kwargs["session"], self.source[1])
        self.assertTrue(result["hasMore"])
        book, = result["books"]
        self.assertEqual(book["title"], "三体 & 地球")
        self.assertEqual(app.decode_book(book["token"], self.source)[:2], ["72", "abcd"])

    @patch("app.upstream", return_value=(b"<html>sign in</html>", {}))
    def test_verification_is_not_empty_success(self, request):
        with self.assertRaises(app.AppError) as err:
            app.fulltext_search(self.source, "test", "", 1)
        self.assertEqual(err.exception.code, "fulltext_unreadable")
