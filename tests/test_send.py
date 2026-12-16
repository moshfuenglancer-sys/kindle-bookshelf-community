import json
import unittest
from http.client import HTTPConnection
from threading import Thread
from unittest.mock import patch
from urllib.parse import quote

import app


real_upstream = app.upstream


class Transfer(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server = cls.server = app.ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
        server.allowed_hosts = {"localhost"}
        server.basic_auth = b""
        Thread(target=server.serve_forever, daemon=True).start()
        cls.addClassCleanup(server.server_close)
        cls.addClassCleanup(server.shutdown)

    def setUp(self):
        self.mail = dict(user="test@example.org", host="smtp.example.org", password="fake",
                         security="ssl", recipient="test@kindle.com")
        source = dict(origin="https://example.org", userId="42", userKey="test")
        token = app.encode_book(["12", "abc", "测试", "pdf"], app.source_settings(source))
        self.selection = dict(source=source, token=token)
        self.pdf = b"%PDF-1.4\nmock content"
        for name in ("zlib_api", "upstream", "PublicSMTPSSL"):
            mock = patch.object(app, name)
            setattr(self, name, mock.start())
            self.addCleanup(mock.stop)
        self.zlib_api.return_value = {"file": {"downloadLink": "/test.pdf"}}
        self.upstream.return_value = (self.pdf, {})
        self.smtp = self.PublicSMTPSSL.return_value

    def post(self, path="/api/send-book", body=None, **headers):
        client = HTTPConnection(*self.server.server_address, timeout=5)
        try:
            if body is None:
                body = json.dumps(dict(self.selection, mail=self.mail))
            client.request("POST", path, body, {"Host": "localhost", "X-Bookshelf-Request": "1", **headers})
            response = client.getresponse()
            return response.status, response.read()
        finally:
            client.close()

    def test_trust_download_host(self):
        self.upstream.side_effect = real_upstream
        link = self.zlib_api.return_value["file"]
        with patch.object(app, "HTTPSConnection") as https:
            link["downloadLink"] = "https://cdn.example.org/book?token=private"
            status, body = self.post()
            self.assertEqual(status, 502)
            self.assertEqual(json.loads(body)["code"], "download_host_required")
            self.assertEqual(json.loads(body)["downloadHost"], "cdn.example.org")
            self.assertNotIn(b"private", body)
            for url in ("http://cdn.example.org/", "https://127.0.0.1/", "https://user@cdn.example.org/"):
                link["downloadLink"] = url
                self.assertNotIn("downloadHost", json.loads(self.post()[1]))
            https.assert_not_called()
            self.PublicSMTPSSL.assert_not_called()
            link["downloadLink"] = "https://cdn.example.org/book"
            self.selection["source"]["fileHosts"] = ["cdn.example.org"]
            response = https.return_value.getresponse.return_value.__enter__.return_value
            response.status = 200
            response.read.return_value = self.pdf
            response.getheader.return_value = None
            self.assertEqual(self.post()[0], 200)
            headers = https.return_value.request.call_args.args[-1]
            self.assertFalse({"Cookie", "remix-userkey", "remix-userid"} & headers.keys())
            self.smtp.send_message.assert_called_once()

    def test_direct(self):
        status, data = self.post()
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(data), {"accepted": True})
        self.assertEqual(self.upstream.call_args.args[1], app.ATTACHMENT_LIMIT)
        self.smtp.login.assert_called_once_with(self.mail["user"], self.mail["password"])
        self.smtp.send_message.assert_called_once()
        message = self.smtp.send_message.call_args.args[0]
        self.assertEqual(message["To"], self.mail["recipient"])
        attachment, = message.iter_attachments()
        self.assertEqual(attachment.get_payload(decode=True), self.pdf)
        self.assertEqual(attachment.get_filename(), "测试.pdf")

    def test_validate_before_fetch(self):
        self.mail["recipient"] = "test@example.org"
        self.assertEqual(self.post()[0], 400)
        self.selection["token"] = "expired"
        self.assertEqual(self.post()[0], 400)
        self.zlib_api.assert_not_called()
        self.PublicSMTPSSL.assert_not_called()

    def test_file_checks(self):
        self.upstream.return_value = (b"invalid", {})
        self.assertEqual(self.post()[0], 502)
        self.upstream.side_effect = app.AppError("too large", 413)
        self.assertEqual(self.post()[0], 413)
        self.PublicSMTPSSL.assert_not_called()

    def test_busy_and_recovery(self):
        with app.transfer_slot:
            for path in ("/api/send-book", "/api/file", "/api/send"):
                status, data = self.post(path)
                self.assertEqual(status, 429)
                self.assertEqual(json.loads(data)["code"], "transfer_busy")
        self.upstream.assert_not_called()
        self.smtp.send_message.side_effect = OSError("test")
        status, data = self.post()
        self.assertEqual(status, 502)
        self.assertEqual(json.loads(data)["code"], "smtp_unconfirmed")
        self.smtp.send_message.assert_called_once()
        self.smtp.close.assert_called_once()
        self.assertEqual(self.post("/api/file", json.dumps(self.selection)), (200, self.pdf))
        self.assertEqual(self.upstream.call_args.args[1], app.FILE_LIMIT)

    def test_upload(self):
        headers = {"X-Bookshelf-Mail": quote(json.dumps(self.mail))}
        self.assertEqual(self.post("/api/send?name=test.pdf", self.pdf, **headers)[0], 200)
        self.smtp.send_message.assert_called_once()
        self.upstream.assert_not_called()
