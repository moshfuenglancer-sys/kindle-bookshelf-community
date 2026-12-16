# Kindle Bookshelf

**English** · [简体中文](./README.zh-CN.md)

A personal bookshelf for desktop and mobile browsers. Browse Douban charts, search Z-Library by title, author or ISBN, and send an EPUB or PDF to your Kindle. If you already have a book, you can upload it without signing in to a book source.

## Screenshots

**Desktop · Find a book** — Browse Douban charts by category or search by title, author or ISBN. Select EPUB or PDF to narrow your results.

![Desktop bookshelf with search, format filters and ranked books](docs/screenshots/en-classics-desktop.jpg)

**Mobile · Preview and share** — Read a synopsis and reader reviews, then tap the heart to save a book. Friends can scan your list in **My list** to import titles and authors.

<p align="center">
  <img src="docs/screenshots/en-classics-details.jpg" width="42%" alt="Mobile book details with synopsis, rating and reviews">
  <img src="docs/screenshots/en-classics-share.jpg" width="42%" alt="Mobile QR card for sharing three favorite books">
</p>

*The charts, ratings and reviews shown here are sample data. Covers from [Standard Ebooks](https://standardebooks.org/).*

**Send history** keeps the latest 200 send attempts in this browser for this site only. It is excluded from settings exports. Submitted means the outgoing mail server accepted the email. Check your Kindle for delivery. Clear history separately on shared devices.

## Favorites and batch transfers

- Tap the heart on a Douban recommendation or search result. **My list** stays in this browser for this site. Clearing site data deletes it.
- **Share list** creates cards containing only titles and authors. Open **My list** to scan or import each image, preview it and merge by title and author.
- Use **＋ Queue** across searches to pick editions in this tab. Search again if the server restarts and the selection expires. Send one email per book or download a browser-built ZIP. To limit memory use, a batch stops after reaching 80 MiB. Download the remaining books in another batch. Keep the page open.

## Quick start

Run this command from the project directory with Python 3.9 or later. The server uses only the Python standard library.

```sh
python3 -B app.py
```

Open [your local bookshelf](http://127.0.0.1:8765). Select **EN** in the upper right for English, then open **Settings**. Your browser remembers the language. Titles, descriptions and reviews stay in their original language.

If an older version is running, stop it with Ctrl+C and run the command again.

## Find and send books

### Browse Douban charts

**Discover** opens the monthly Douban chart. Categories retain the overall ranking. Choose **Archive** for past months or **More picks** for related tags. Psychology and Mystery use Douban tag rankings, with options for popularity and ratings. Use the controls at the bottom to change pages or enter a page number.

Select a cover to read the overview and reviews. Expand overviews longer than 150 characters. Reviews load four at a time and show each reader’s public star rating when available. Douban may restrict access to some pages even when they count toward the total.

The server caches charts by category, month and page for six hours and reuses cached results if a refresh fails. It also caches book details for six hours and Douban covers in memory. Missing covers get a text-based design.

### Search and read

Choose **Search Z-Library for downloads** in the details window to search for that title using the current format filter. Check the edition before sending. You can also search directly using the search bar, which stays visible as you scroll. Refreshing the page clears recent searches.

- Sort the current page by rating or year. Choose **Discover** to return to the charts.
- Select a title to expand the title and author. Covers come from the source’s image CDN. A format label appears if the cover is missing.
- Descriptions initially show up to 90 characters. Select **Overview** to request a missing description.
- Ratings use the source’s five-point `interestScore`, doubled for a ten-point scale. **Reviews** shows three comments per page, up to the first 100 returned by the source.
- **Read online** opens a temporary signed link in a new tab using the session for that edition. Keep the link private. If the reader is unavailable, follow the link to the source page.

### Upload a local file

Open **Upload**, drop or select one EPUB or PDF, check the filename and choose **Send to Kindle**. Close the window with the close button or Esc.

| Action | Limit per book |
| --- | ---: |
| Send a local file or search result by email | 18 MiB |
| Download a search result to your device | 50 MB |

The email limit leaves room for MIME encoding. For larger files, try [Amazon Send to Kindle](https://www.amazon.com/sendtokindle).

## Settings

### Z-Library

1. Enter the HTTPS URL you normally use, your email and password. Choose **Sign in**.
2. Use a private device. The browser clears the password field but stores your session and sign-in credentials in plain text. **Sign out** removes them.
3. To change sources, choose a trusted address and select **Switch source**. The app tries the current session first, then the saved credentials. Older sessions may require signing out and back in.
4. If sign-in redirects, check which domain you land on after signing in on the source site. Complete any verification there and retry with that domain. Sign in again if your session expires.
5. If a download host is missing, verify it before adding its hostname under **Download hosts**.

**Check sources** tests candidate addresses without sending account details or changing your active source. A response only confirms that the endpoint returned recognizable data. Sign-in, search and downloads may still fail.

The app includes 12 candidates and checks the [KOReader plugin list](https://github.com/ZlibraryKO/zlibrary.koplugin/blob/main/assets/domains.json) on demand once a day. It falls back to cached and built-in addresses. Anonymous checks run on page load and roughly every 30 minutes while the page is visible. Select **Add backup**, then **Save backups**. When a search fails, responsive saved backups take priority. Only save hosts you trust with your session.

If system DNS fails or returns only non-public addresses including a fake IP in `198.18.0.0/15`, the app queries Google Public DNS for the source or SMTP hostname. It checks the returned public IPs and verifies TLS against the original hostname.

### Kindle email

1. In Amazon’s **Manage Your Content and Devices → Preferences → Personal Document Settings**, find your Kindle email. Add your sending address to the approved sender list.
2. In **Settings → Kindle email**, enter the Kindle address, sending account and SMTP app password. Check the SMTP host and choose SSL on port 465 or STARTTLS on port 587 according to your provider. The From address defaults to the sending account.
3. Save and test with a small EPUB using **Upload**. **Submitted** means your SMTP server accepted the message. Check your Kindle library and look for delivery failures or verification requests in your inbox.

When you send a search result, the browser submits the book token, source session and email settings. The server fetches and checks the attachment in memory, submits it over SMTP and returns the status. Downloading and then sending the same result can use two downloads. If you already have the file, use **Upload**.

Each server process handles one download or email transfer at a time. A busy process returns HTTP 429. There is no queue or automatic resend.

## Privacy and storage

Each browser stores its own settings per site. **Sign out** clears the book account and session. **Clear settings** under Kindle email removes the SMTP settings and app password. The app ignores the legacy `.env` file.

The server handles sign-in, downloads and email, so use a host you trust. The application does not log request contents or write credentials, sessions, mail settings or books to disk.

The Ubuntu service template sets `MemorySwapMax=0` and `LimitCORE=0`. The Linux process disables core dumps. Keep `proxy_request_buffering off` and `proxy_buffering off` in Nginx. These controls do not cover other proxies, host snapshots or your email provider.

## Mobile access

The server listens on loopback by default. For private HTTPS access with Tailscale Serve, keep the host online and configure each browser separately.

1. Connect your phone and host to the same tailnet.
2. Start the app with `APP_HOSTS=my-mac.example.ts.net` and a random `APP_PASSWORD` of at least 16 characters in its environment. Substitute your host’s actual private hostname. Use the username `kindle` and that password to access the site. Configure your book source and email separately in Settings.
3. Run `tailscale serve --bg http://127.0.0.1:8765` and open the URL it prints.

See [Amazon Send to Kindle help](https://digprjsurvey.amazon.co.uk/csad/help/node/G5WYD9SAF7PGXRNA) and the [community Z-Library EAPI documentation](https://github.com/baroxyton/zlibrary-eapi-documentation).

## Transfer settings

On the original device, open **Settings → Transfer** and choose **Export file** or **Show QR**. On the new device, use **File or image** for a `.kbs` file or screenshot, or **Scan QR** to scan the other screen. Review the sources and email addresses before confirming. The page reloads and replaces only the groups in the backup. Expired sessions may require a new sign-in.

**Backups are unencrypted by default.** They can contain your login session, saved passwords and SMTP app password. Keep them private and delete them after transfer. QR codes are generated and scanned locally. The code disappears after two minutes, but screenshots remain usable. Use a file if the backup is too large for QR.

For an encrypted export, expand the encryption option and choose a passphrase of at least 10 characters. The app uses PBKDF2-SHA256 and AES-GCM. Store the passphrase separately. Older encrypted backups require the original passphrase. Export encryption does not encrypt browser storage.

## Single-user deployment on Ubuntu 24.04

The [installer](./deploy/install.sh) assumes systemd, a dedicated domain and Nginx installed through apt. Point the domain’s A record to the server’s public IPv4 address, check any AAAA record and allow inbound TCP ports 80 and 443. Keep port 8765 private. Restrict HTTPS access to your devices where possible.

The installer creates or updates the bookshelf service and Nginx site. If another site, control panel, Docker container or reverse proxy already uses these ports or the domain, reconcile that configuration first.

Choose **Code → Download ZIP** on GitHub and upload the default branch archive to your server. From the directory containing it, adjust the filenames as needed and replace `books.example.com` with your actual domain.

```bash
sudo apt update
sudo apt install -y unzip python3 ca-certificates nginx openssl curl certbot
unzip kindle-bookshelf-community-main.zip
cd kindle-bookshelf-community-main
sudo bash deploy/install.sh books.example.com
```

Follow Certbot’s prompts for your email and terms. It verifies the domain over HTTP, stores certificates under `/etc/letsencrypt/live/<domain>/` and renews them through `certbot.timer`. If issuance fails, check DNS and port 80 before retrying.

The application runs from `/opt/kindle-bookshelf` on `127.0.0.1` behind Nginx. The installer checks that unauthenticated requests return HTTP 401. The server needs outbound HTTPS access to Douban, your book source and GitHub, plus TCP 465 or 587 for SMTP. Node.js and pip are unnecessary for deployment.

Open the HTTPS site as **kindle**. Run this command in a private terminal and use the value after the equals sign. Keep the output private.

```bash
sudo grep '^APP_PASSWORD=' /etc/kindle-bookshelf.env
```

Sign in and follow [Transfer settings](#transfer-settings) to import an existing configuration.

### Check and update

```bash
sudo systemctl status kindle-bookshelf --no-pager
sudo journalctl -u kindle-bookshelf -n 50 --no-pager
sudo nginx -t
sudo systemctl status certbot.timer --no-pager
```

For updates, extract a fresh copy into a new directory and rerun the installer with the same domain. It keeps the existing site password. To rotate it, run `sudoedit /etc/kindle-bookshelf.env`, change `APP_PASSWORD` and run `sudo systemctl restart kindle-bookshelf`. You can generate a new password with `openssl rand -hex 24`.

### Development tests

The first command runs the Python tests. The first two Node.js checks use Node.js 18 or later to test search fallback and QR transfer.

```sh
python3 -B -m unittest discover -s tests
node tests/fallback.cjs
node tests/transfer.cjs
# Requires Playwright and Chrome
node tests/deliveries.cjs
node tests/collection.cjs
```

The project includes jsQR 1.4.0 and qrcode-generator 1.4.4. See the [jsQR license](./web/jsQR-LICENSE.txt) and [qrcode-generator license](./web/qrcode-LICENSE.txt).

## License and disclaimer

The original code is available under the [MIT License](LICENSE), including for commercial use. Keep the copyright and permission notices in copies or substantial portions. Bundled libraries retain their own licenses listed below. This notice adds no conditions to MIT.

**Content and services.** This independent project has no affiliation with or endorsement from Amazon, Kindle, Douban or Z-Library. No ebooks or accounts are supplied. Search results do not grant rights to books, covers, reviews or other third-party material. Check permissions, applicable laws and service terms before accessing, copying, sending or sharing content. Operators should review copyright, privacy and platform requirements before offering a public service.

**Privacy and reliability.** Credentials can be stored in plain text in your browser. The server processes credentials and book data for the requested operations. Use a trusted server, HTTPS and access controls. Keep exported settings and migration QR codes private. SMTP acceptance does not confirm Kindle delivery. Third-party services may change or stop working. The software is provided as is, subject to the warranty and liability provisions in LICENSE to the extent permitted by law.

For copyright concerns, open an issue identifying the repository file and the affected work. Omit credentials, private documents and personal information.
