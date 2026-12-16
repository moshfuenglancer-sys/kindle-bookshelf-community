"use strict";

(() => {
  const labels = {
    "信任并添加": "Trust and add",
    "重新发送到 Kindle": "Retry sending to Kindle",
    "重新下载": "Retry download",
    "书源将从此域名下载文件。请核实后再添加，仅在此浏览器生效。": "The book file is hosted here. Verify the domain before trusting it in this browser.",
    "已信任此下载域名，可继续操作。": "Download host trusted. You can retry now.",
    "书源已变更，请重新搜索。": "Source changed. Search again.",
    "豆瓣搜索": "Douban search",
    "搜索豆瓣图书": "Search Douban Books",
    "返回榜单": "Back to charts",
    "豆瓣搜索结果": "Douban results",
    "未找到相关图书，试试更短的书名。": "No matches. Try a shorter title.",
    "豆瓣搜索暂时不可用，请稍后重试。": "Douban search is unavailable. Try again later.",
    "已下载": "Downloaded",
    "处理中…": "Processing…",
    "移除": "Remove",
    "在搜索结果中选择「加入待传」。": "Select ＋ Queue in search results to add books here.",
    "还没有收藏，点书旁的爱心加入书单。": "Tap a heart beside a book to save it here.",
    "加入我的书单": "Add to my list",
    "扫描好友的书单卡片，确认后合并，重复书目会跳过。": "Scan a friend's list and confirm to merge. Duplicates are skipped.",
    "从图片识别": "Import image",
    "打开相机": "Open camera",
    "二维码只含书名和作者。多张卡片请分别保存和导入。": "Only titles and authors are included. Save and import each card separately.",
    "分享图片": "Share image",
    "保存图片": "Save image",
    "下一张": "Next",
    "上一张": "Previous",
    "书单分享卡": "Reading list card",
    "处理完当前书后停止": "Stop after this book",
    "下载 ZIP": "Download ZIP",
    "批量发送到 Kindle": "Send to Kindle",
    "逐本处理，发送时每本一封邮件。请保持页面打开。": "Books are processed one at a time, one email per book. Keep this page open.",
    "仅保存在此浏览器。点书名可在 Z-Library 搜索。": "Saved in this browser only. Select a title to search Z-Library.",
    "分享书单": "Share list",
    "✓ 已加入待传": "✓ Queued",
    "＋ 加入待传": "＋ Queue",
    "移出书单": "Remove from favorites",
    "加入书单": "Add to favorites",
    "待传": "Queue",
    "待传清单": "Queue",
    "红心书单": "Favorites",
    "我的书单": "My list",
    "传书记录": "Send history",
    "仅在此浏览器保留最近 200 次传书。已提交表示发件服务器已接收邮件，Kindle 是否收到请在设备上确认。": "Only the last 200 sends are kept in this browser. Submitted means your mail server accepted the email. Check your Kindle for delivery.",
    "暂无传书记录": "No sends yet",
    "无法访问浏览器存储，传书记录不可用。": "Browser storage unavailable. History cannot be saved.",
    "清空记录": "Clear history",
    "发送中": "Sending",
    "发送失败": "Failed",
    "结果未知": "Unconfirmed",
    "本地文件": "Local file",
    "Kindle 书架": "Kindle Shelf",
    "传本地文件": "Upload",
    "设置": "Settings",
    "今天，读点什么？": "What will you read today?",
    "书名、作者或 ISBN": "Title, author or ISBN",
    "搜索书名、作者或 ISBN": "Title, author or ISBN",
    "文件格式": "File format",
    "全部格式": "All",
    "搜索": "Search",
    "精选书目": "Discover",
    "豆瓣热门图书榜 ↗": "Douban charts ↗",
    "书目分类": "Categories",
    "榜单类型": "Chart type",
    "历史榜月份": "Chart month",
    "搜索结果": "Results",
    "本页排序": "Sort this page",
    "默认排序": "Default",
    "评分优先": "Top rated",
    "年份最新": "Newest",
    "返回精选": "Discover",
    "输入书名、作者或 ISBN 开始搜索。": "Search by title, author or ISBN.",
    "Z-Library 评分 · 原始五星评分换算为 10 分制": "Z-Library ratings converted from 5 to 10 points",
    "上一页": "Prev",
    "下一页": "Next",
    "关闭": "Close",
    "Z-Library 书源": "Z-Library",
    "Kindle 邮件": "Kindle email",
    "配置迁移": "Transfer",
    "登录信息保存在当前浏览器，用于切换书源时重新登录。请仅在私人设备上使用。": "Your browser saves your login to reconnect when you switch sources. Only use a private device.",
    "书源网址": "Source URL",
    "检查可用书源": "Check sources",
    "自动更新候选列表，仅匿名检查。新地址需确认信任并保存后才会用于搜索。": "The list updates automatically. Checks are anonymous. Only trusted sources you save are used for searches.",
    "登录邮箱": "Email",
    "登录密码": "Password",
    "账号和密码会以明文保存在此浏览器的本地存储中，退出登录时清除。请仅在私人设备上使用。": "This browser stores your email and password in plain text until you sign out. Only use a private device.",
    "登录": "Sign in",
    "切换书源": "Switch source",
    "退出登录": "Sign out",
    "备用书源与下载域名": "Backup sources and download hosts",
    "备用书源（可选）": "Backup sources (optional)",
    "输入 HTTPS 网址，多个用英文逗号分隔": "HTTPS URLs separated by commas",
    "搜索失败时会依次尝试这些地址，并向它们发送当前登录会话。请只填写你信任的书源。": "If a search fails, your session will be sent to these addresses in order. Only add sources you trust.",
    "保存备用书源": "Save backups",
    "下载域名（可选）": "Download hosts (optional)",
    "如有多个，用英文逗号分开": "Separate hosts with commas",
    "保存下载域名": "Save hosts",
    "第一次使用？查看传书配置指南": "First time? Set up Send to Kindle",
    "找到 Kindle 收件地址": "Find your Kindle email",
    "在亚马逊「管理我的内容和设备 → 偏好设置 → 个人文档设置」中，找到目标设备的 @kindle.com 地址。": "On Amazon, open Manage Your Content and Devices → Preferences → Personal Document Settings. Find the @kindle.com address for your device.",
    "允许你的邮箱发信": "Approve your sender",
    "在同一页的「已认可的发件人电子邮箱列表」中添加下方要使用的发件邮箱。": "On the same page, add your sending email to the Approved Personal Document E-mail List.",
    "打开亚马逊设置（美区）↗": "Amazon settings (US) ↗",
    "获取授权码": "Get an app password",
    "选择发件邮箱查看操作步骤。请勿填写邮箱登录密码。": "Choose your provider for instructions. Never enter your regular email password.",
    "QQ 邮箱": "QQ Mail",
    "QQ 邮箱 ↗": "QQ Mail ↗",
    "，打开「设置 → 账号与安全」，找到 IMAP/SMTP 服务，开启后按提示验证身份，生成授权码。": ", open Settings → Account security and enable IMAP/SMTP. Verify your identity to generate a code.",
    "先开启 Google 两步验证，再到": "Turn on Google 2-Step Verification, then open",
    "应用专用密码 ↗": "App passwords ↗",
    "创建一个名为 Kindle 的密码，复制 16 位密码。部分单位账号不支持此功能。": " and create a password named Kindle. Copy the 16-character password. Some work accounts disable this option.",
    "网易 163 / 126": "NetEase 163 / 126",
    "网易邮箱 ↗": "NetEase Mail ↗",
    "，点击「设置 → POP3/SMTP/IMAP」，开启 SMTP 服务，选择「新增授权密码」并完成验证。": ", open Settings → POP3/SMTP/IMAP and enable SMTP. Create an app password and verify your identity.",
    "其他邮箱": "Other providers",
    "查看邮箱服务商的 SMTP 客户端设置，获取授权码。在高级设置里填写服务器域名，选择 SSL 465 或 STARTTLS 587。仅支持 OAuth 登录的邮箱暂不可用。": "Check your provider’s SMTP instructions for an app password. In Advanced, set the host and choose SSL 465 or STARTTLS 587. OAuth-only accounts are not supported.",
    "保存后试发一本书": "Save and try sending a book",
    "用「传本地文件」发送小份 EPUB 或 PDF。若未收到，请检查发件邮箱中的确认邮件或退信。": "Use Upload to send a small EPUB or PDF. If it does not arrive, check your inbox for verification or delivery failure messages.",
    "Kindle 收件地址": "Kindle email",
    "设备专属地址@kindle.com": "device@kindle.com",
    "发件邮箱": "Sending email",
    "已在亚马逊中认可的邮箱": "Email approved by Amazon",
    "SMTP 授权码": "SMTP app password",
    "如何获取？": "Get help",
    "填写授权码或应用专用密码": "Authorization code or app password",
    "高级设置": "Advanced",
    "SMTP 服务器": "SMTP server",
    "例如 smtp.gmail.com": "e.g. smtp.gmail.com",
    "加密方式": "Encryption",
    "发件地址（可选）": "From address (optional)",
    "默认使用发件邮箱": "Defaults to sending email",
    "授权码保存在此浏览器，发信时交给书架服务器使用。仅在私人设备上保存。": "This browser saves the app password and sends it to the bookshelf server when sending mail. Only save it on a private device.",
    "保存邮件设置": "Save email settings",
    "清除设置": "Clear settings",
    "扫码迁移配置": "Transfer via QR",
    "在另一台设备打开「配置迁移 → 扫码导入」": "On your other device, open Transfer → Scan QR",
    "配置二维码": "Settings QR code",
    "2 分钟后自动隐藏。截图仍可使用，请勿分享。": "Hidden after 2 minutes. Screenshots still work. Keep them private.",
    "隐藏二维码": "Hide QR code",
    "默认免口令。文件和二维码含书源登录信息、已保存的密码和邮箱授权码，拿到副本的人也能使用。请勿分享，用后删除。": "Exports are unencrypted by default. Files and QR codes include saved logins, passwords and email codes. Anyone with a copy can use them. Keep them private and delete after use.",
    "加密导出或恢复旧备份（可选）": "Encrypt export or restore an old backup (optional)",
    "迁移口令": "Passphrase",
    "至少 10 位": "At least 10 characters",
    "解锁备份": "Unlock",
    "导出文件": "Export file",
    "生成二维码": "Show QR",
    "导入配置": "Import settings",
    "文件或码图": "File or image",
    "扫码导入": "Scan QR",
    "确认导入": "Confirm import",
    "取消": "Cancel",
    "拖放电子书到这里，或点击选择": "Drop a book here or tap to browse",
    "发送前请先": "Before sending, ",
    "设置 Kindle 邮件": "set up Kindle email",
    "发送到 Kindle": "Send to Kindle",
    "亚马逊网页上传 ↗": "Upload via Amazon ↗",
    "图书详情": "Book details",
    "豆瓣原页 ↗": "Douban ↗",
    "关闭图书详情": "Close book details",
    "内容简介": "Overview",
    "豆瓣短评": "Douban reviews",
    "在 Z-Library 中搜索下载": "Search Z-Library for downloads",
    "读者评论": "Reader reviews",
    "关闭评论": "Close reviews",
    "查看评论": "Reviews",
    "在线阅读 ↗": "Read online ↗",
    "下载": "Download",
    "请一次选择一本书。": "Choose one book at a time.",
    "最近搜索": "Recent",
    "试试搜索": "Try",
    "清空": "Clear",
    "收起": "Less",
    "展开": "More",
    "页码": "page number",
    "豆瓣评分": "Douban rating",
    "正在加载豆瓣简介…": "Loading overview…",
    "本书暂无豆瓣详情。": "No Douban details available.",
    "人评价": "ratings",
    "豆瓣暂未提供内容简介。": "No overview available on Douban.",
    "暂无公开短评。": "No public reviews.",
    "豆瓣读者": "Douban reader",
    "读者评分": "Reader rating",
    "正在加载短评…": "Loading reviews…",
    "该页没有公开短评。": "No public reviews on this page.",
    "短评": "Reviews",
    "重试": "Retry",
    "去豆瓣查看 ↗": "View on Douban ↗",
    "短评暂不可用。": "Reviews unavailable.",
    "正在打开阅读器": "Opening reader",
    "打开中…": "Opening…",
    "查看书源页面 ↗": "View source ↗",
    "查看简介": "Overview",
    "加载中…": "Loading…",
    "该版本暂无简介": "No overview for this edition",
    "简介加载失败，重试": "Overview unavailable. Retry",
    "请求失败，请稍后重试。": "Request failed. Please try again.",
    "本浏览器已保存 Z-Library 登录会话。": "Z-Library session saved in this browser.",
    "请先登录，再试搜索书籍。": "Sign in to search for books.",
    "此浏览器已保存邮件设置。发送时会验证邮箱连接。": "Email settings saved in this browser. The connection is checked when sending.",
    "填写并保存后即可发送到 Kindle。": "Save your settings to send books to Kindle.",
    "输入账号前，请用 localhost 或 HTTPS 打开页面。": "Open this site via HTTPS or localhost before signing in.",
    "输入邮箱授权码前，请用 localhost 或 HTTPS 打开页面。": "Open this site via HTTPS or localhost before entering your app password.",
    "请先保存 Kindle 邮件设置。": "Save your Kindle email settings first.",
    "文件超过本站的邮件附件上限，请下载后使用亚马逊网页上传。": "This book exceeds the 18 MiB email limit. Download it and try uploading via Amazon.",
    "暂无评分": "Not rated",
    "这本书还没有评论。": "No reviews yet.",
    "匿名读者": "Anonymous",
    "正在加载评论…": "Loading reviews…",
    "评论加载失败，请关闭后重试。": "Could not load reviews. Close and try again. ",
    "展开或收起书名与作者": "Expand or collapse title and author",
    "中文": "Chinese",
    "英语": "English",
    "日语": "Japanese",
    "正在获取书籍并发送邮件…": "Fetching the book and sending email…",
    "正在处理其他传书或下载任务，请稍后重试。": "Another transfer is in progress. Try again shortly.",
    "正在提交邮件…": "Sending email…",
    "正在获取文件…": "Fetching file…",
    "已提交": "Submitted",
    "发件服务器已接收邮件，等待亚马逊转换。请在联网的 Kindle 上同步书库。": "Your mail server accepted the message. Wait for Amazon to convert the book, then sync your Kindle online.",
    "已发起浏览器下载。": "Download started.",
    "打开设置": "Open settings",
    "请先在顶部“设置”中登录 Z-Library。": "Sign in to Z-Library in Settings first.",
    "正在全文检索…": "Searching full text…",
    "正在搜索 Z-Library…": "Searching Z-Library…",
    "全文检索": "Full text",
    "通用搜索": "General search",
    "登录会话已失效，正在重新登录…": "Session expired. Signing in again…",
    "没有可用书源，请检查设置。": "No available sources. Check Settings.",
    "当前页没有匹配的 EPUB 或 PDF。试试简化书名或更改格式。": "No matching EPUB or PDF on this page. Try a shorter title or another format.",
    "全文检索 ·": "Full text ·",
    "通用搜索和书架内的全文检索均未成功。": "General and full-text searches failed. ",
    "在书源网页继续全文检索": "Continue full-text search on the source site",
    "当前没有配置备用书源。": "No backup sources configured.",
    "前往设置备用书源": "Set up backup sources",
    "在书源网站搜索": "Search on the source site",
    "（下载后可用“传本地文件”发送到 Kindle）": " (After downloading, use Upload to send the book to Kindle.)",
    "请选择 EPUB 或 PDF 文件。": "Choose an EPUB or PDF.",
    "发件服务器已接收邮件，等待亚马逊转换。": "Mail server accepted the message. Waiting for Amazon to convert the book.",
    "正在登录 Z-Library…": "Signing in to Z-Library…",
    "已登录。现在可以试搜书籍。": "Signed in. Try searching for a book.",
    "浏览器无法保存登录会话，请允许此网址使用本地存储。": "Could not save your session. Allow local storage for this site.",
    "正在匿名检查候选服务器，不会发送账号信息…": "Checking sources anonymously without sending account details…",
    "插件与内置候选": "Plugin and built-in sources",
    "内置候选": "Built-in sources",
    "个已检查，": "checked, ",
    "个响应。仅向已保存的可信书源发送会话。": "responded. Your session is only sent to trusted sources you save.",
    "未找到能返回接口响应的候选服务器，请稍后重试。": "No sources responded. Try again later.",
    "以下地址可返回接口响应，匿名检查无法保证登录后能搜索。请核实地址后选择：": "These sources responded. Anonymous checks cannot confirm search access after sign-in. Verify each address before selecting it.",
    "加入备用书源": "Add backup",
    "请输入有效的 HTTPS 书源网址。": "Enter a valid HTTPS source URL.",
    "当前已使用该书源。": "This source is already active.",
    "正在验证新书源上的登录会话…": "Checking session on the new source…",
    "新书源不接受现有会话。当前浏览器没有保存密码，请清除会话后重新登录一次。": "The new source rejected your session. No saved password. Sign out and sign in again.",
    "正在使用保存的账号登录新书源…": "Signing in to the new source with your saved account…",
    "书源已切换，可以返回找书。": "Source switched. You can search now.",
    "最多添加 5 个备用书源。": "Add up to 5 backup sources.",
    "请输入有效的 HTTPS 书源网址，多个地址用英文逗号分隔。": "Enter valid HTTPS URLs separated by commas.",
    "备用书源已保存。搜索时会依次尝试，并向这些地址发送当前登录会话。": "Backups saved. Searches will try these sources in order and send them your current session.",
    "最多填写 8 个下载域名，域名不用加 https://。": "Enter up to 8 hosts without https://.",
    "已保存下载域名。": "Download hosts saved.",
    "浏览器无法保存下载域名，请允许本地存储。": "Could not save hosts. Allow local storage.",
    "网易 163": "NetEase 163",
    "网易 126": "NetEase 126",
    "QQ、Gmail、163、126 自动配置": "Auto setup for QQ, Gmail, 163 and 126",
    "请输入邮箱授权码。": "Enter your email app password.",
    "Kindle 收件地址应以 @kindle.com 结尾。": "The Kindle address must end in @kindle.com.",
    "SMTP 服务器请填写域名，例如 smtp.gmail.com。": "Enter an SMTP hostname such as smtp.gmail.com.",
    "浏览器无法保存邮件设置，请允许本地存储。": "Could not save email settings. Allow local storage.",
    "豆瓣热门": "Trending",
    "文学": "Literature",
    "小说": "Fiction",
    "历史文化": "History",
    "社会纪实": "Society",
    "艺术设计": "Art & design",
    "绘本漫画": "Comics",
    "心理学": "Psychology",
    "悬疑": "Mystery",
    "热门榜": "Popular",
    "历史高分榜": "Top rated",
    "历史榜": "Archive",
    "更多推荐": "More picks",
    "正在加载书目…": "Loading books…",
    "暂无往期榜单。": "No past charts available.",
    "豆瓣标签 ↗": "Douban tags ↗",
    "· 豆瓣总榜名次": "· Douban rank",
    "豆瓣标签 ·": "Douban tags ·",
    "按评价排序": "By rating",
    "综合排序": "Overall",
    "· 已缓存": "· Cached",
    "榜单": "Chart",
    "豆瓣暂时没有返回这一页。": "This page is unavailable on Douban.",
    "返回首页": "Home",
    "请输入至少 10 位的迁移口令。": "Enter a passphrase of at least 10 characters.",
    "配置格式不正确，未导入。": "Invalid settings. Nothing imported.",
    "未识别到书架配置，请选择导出的文件或二维码。": "Select an exported settings file or QR code.",
    "迁移口令不匹配或配置已损坏，原设置未变。": "Wrong passphrase or damaged backup. Settings unchanged.",
    "未识别到书架配置。": "Settings not recognized.",
    "配置格式错误或文件已损坏，原设置未变。": "Invalid or damaged file. Settings unchanged.",
    "二维码组件未加载，请刷新重试。": "QR tools failed to load. Refresh and try again.",
    "请通过 HTTPS 或本机地址使用配置迁移。": "Use HTTPS or localhost to transfer settings.",
    "正在处理…": "Processing…",
    "配置处理失败，请重试。": "Transfer failed. Try again.",
    "尚无已保存的书源或邮件配置。": "No saved source or email settings.",
    "请填写口令，或收起加密选项后免口令导出。": "Enter a passphrase or close encryption options to export without one.",
    "配置超出二维码容量，请改用导出文件。": "Settings too large for QR. Export a file instead.",
    "已生成加密配置文件。": "Encrypted backup created.",
    "已生成未加密配置文件，请在迁移后删除。": "Unencrypted backup created. Delete it after transfer.",
    "这份备份已加密，请输入原口令并解锁。": "Enter the original passphrase to unlock this backup.",
    "正在读取配置…": "Reading settings…",
    "将覆盖以下配置，未列出的设置保持不变。请核实所有地址。": "Only the settings below will be replaced. Verify all addresses.",
    "书源": "Source",
    "账号": "Account",
    "备用": "Backups",
    "发件": "Sender",
    "保存失败，请检查浏览器存储权限。": "Could not save. Check browser storage permissions.",
    "请使用小于 12 MB 的二维码图片。": "Choose a QR image under 12 MB.",
    "未识别到二维码，请裁剪图片后重试。": "No QR code detected. Crop the image and try again.",
    "配置文件过大。": "Settings file too large.",
    "无法打开相机，请允许相机权限或导入二维码图片。": "Allow camera access or import a QR image.",
    "停止扫码": "Stop scan",
    "请将完整二维码对准镜头。": "Fit the entire QR code in the frame.",
    "发送至 Kindle · 最大 18 MiB · 仅下载最大 50 MB": "Send to Kindle up to 18 MiB · Download up to 50 MB",
    "EPUB / PDF · 最大 18 MiB": "EPUB / PDF · Up to 18 MiB",
    "请选择不超过 18 MiB 的 EPUB 或 PDF 文件。": "Choose an EPUB or PDF up to 18 MiB.",
    "书源未接受当前登录会话，请重新登录后重试。": "Session rejected. Sign in again.",
    "书源拒绝了搜索请求，可能是登录会话失效或接口限制。请重新登录或切换书源。": "Search rejected. Sign in again or switch sources.",
    "当前书源的搜索服务报告暂时不可用。请稍后重试，或在设置中选择其他可信书源。": "Search is temporarily unavailable. Try later or select another trusted source.",
    "书源提示请求过于频繁或已达到使用额度，请稍后重试。": "Request or usage limit reached. Try again later.",
    "书源未接受登录请求，请检查账号或在官网完成验证。": "Sign-in rejected. Check your account or verify it on the source site.",
    "书源未完成请求，原因暂时无法识别。请稍后重试或切换书源。": "Source request failed. Try again or switch sources.",
    "请填写有效的域名。": "Enter a valid hostname.",
    "Z-Library 地址应使用 HTTPS。": "Use an HTTPS Z-Library address.",
    "请先在网页的设置里登录 Z-Library。": "Sign in to Z-Library in Settings.",
    "Z-Library 会话无效，请重新登录。": "Invalid session. Sign in again.",
    "最多可配置 8 个文件域名。": "Add up to 8 download hosts.",
    "目标域名必须解析到公开网络地址。": "The host must resolve to a public IP address.",
    "书源返回的文件地址格式有误。": "Invalid file URL.",
    "书源返回了不受支持的下载地址，请检查书源网址。": "Unsupported download URL. Check your source.",
    "书源返回了无效的下载域名。": "Invalid download host.",
    "登录接口要求跳转。请确认登录后使用的 Z-Library HTTPS 域名，再用该域名重新尝试。": "Sign-in redirected. Check your signed-in HTTPS domain and try again.",
    "书源的 DiamWall 验证拦截了搜索请求。请使用书源官方确认可用的网址重新登录，或联系书源支持。": "DiamWall blocked this search. Verify the source URL or contact support.",
    "Z-Library 请求频率或下载额度已达上限，请稍后再试。": "Request or download limit reached. Try later.",
    "书源返回的内容超过大小上限。": "The response exceeds the size limit.",
    "服务器暂时连不上 Z-Library，请检查域名和网络。": "Cannot reach Z-Library. Check the domain and network.",
    "书源搜索接口反复跳转，可能受网站验证或域名限制。请在官网确认可用的书源网址，然后在设置中用该网址重新登录。": "Too many redirects. Verify the source URL and sign in again.",
    "Z-Library 返回了网页。请检查域名，或先在官网完成登录验证。": "Unexpected web page. Check the domain or complete verification on the source site.",
    "Z-Library 接口返回了非预期响应。": "Unexpected Z-Library response.",
    "Z-Library 登录未成功，请核对账号密码，或在官网检查是否需要额外验证。": "Check your login or verify your account on the source site.",
    "请输入有效的 Z-Library 登录邮箱。": "Enter a valid Z-Library email.",
    "请输入 Z-Library 的登录密码。": "Enter your Z-Library password.",
    "登录响应未包含可用会话。请确认书源域名，或在官网检查账号验证。": "No session returned. Check the domain and account verification.",
    "无效的书籍选项，请重新搜索。": "Invalid book selection. Search again.",
    "书籍选项已失效，请重新搜索。": "Book selection expired. Search again.",
    "请输入有效的检索词。": "Enter a valid query.",
    "全文检索页未返回可识别的图书，请在书源网页查看。": "No recognizable full-text results. Check the source site.",
    "书源返回的搜索结果格式有误。": "Invalid search results.",
    "书源没有返回详情。": "No details returned.",
    "这个版本暂不支持在线阅读，请换一个版本。": "Online reading unavailable. Try another edition.",
    "书源未提供阅读链接，请尝试其他版本。": "No reading link. Try another edition.",
    "书源返回了无法验证的阅读地址。": "Could not verify the reading URL.",
    "无效的豆瓣书目。": "Invalid Douban book.",
    "暂时无法加载详情，可前往豆瓣查看。": "Details unavailable. Try Douban.",
    "书源返回的评论格式有误，请稍后重试。": "Could not read reviews. Try later.",
    "书源未提供下载链接，请检查账号下载额度和该版本的下载权限。": "No download link. Check your quota and access to this edition.",
    "书源返回的文件与搜索结果格式不符，请换一个版本。": "File format mismatch. Try another edition.",
    "请先在网页的设置里填写 Kindle 邮件。": "Set up Kindle email first.",
    "请选择 SMTP 的加密方式。": "Choose SMTP encryption.",
    "请输入有效的发件邮箱账号。": "Enter a valid sending account.",
    "请输入发件邮箱的 SMTP 授权码。": "Enter your SMTP app password.",
    "请输入有效的发件邮箱地址。": "Enter a valid sender email.",
    "请输入有效的 @kindle.com 地址。": "Enter a valid @kindle.com address.",
    "这个文件无法识别为有效的 EPUB 或 PDF。": "Invalid EPUB or PDF.",
    "发件邮箱认证失败，请核对邮箱账号和应用专用密码。": "Email authentication failed. Check your account and app password.",
    "尚未确认邮件已提交。请检查发件邮箱是否收到退信，再决定是否重试。": "Submission unconfirmed. Check for a delivery failure before retrying.",
    "无效的请求大小。": "Invalid request size.",
    "文件超过此操作的大小上限。": "File exceeds the size limit.",
    "文件上传中断。": "Upload interrupted.",
    "请求格式有误。": "Invalid request format.",
    "请输入有效的书名、作者或 ISBN。": "Enter a title, author or ISBN.",
    "不支持的搜索方式。": "Unsupported search mode.",
    "书源文件过大，发送上限为 18 MiB。可尝试下载后通过亚马逊网页上传。": "Over the 18 MiB email limit. Try downloading and uploading via Amazon.",
    "文件超过 50 MB 下载上限。": "File exceeds the 50 MB download limit."
  };

  // Localize the display only. Session handling still uses the original API errors.
  function english(s) {
    if (Object.hasOwn(labels, s)) return labels[s];
    for (const prefix of ["通用搜索和书架内的全文检索均未成功。", "评论加载失败，请关闭后重试。", "切换失败："]) {
      if (s.startsWith(prefix)) return (labels[prefix] || "Switch failed. ") + english(s.slice(prefix.length));
    }
    return s
      .replace(/^第 (\d+) 页$/, "Page $1")
      .replace(/^(全文检索 · )?本页 (\d+) 本 · /, (_,full,n) => (full ? "Full text · " : "") + n + " on this page · ")
      .replace(/^正在尝试备用书源 (.+)（(.+)）…$/, (_,url,mode) => "Trying " + url + " (" + labels[mode] + ")…")
      .replace(/^书源使用了未配置的下载域名：([^。]+)。.*$/, "Verify $1 before adding it to Download hosts in Settings.")
      .replace(/^书源返回 HTTP (\d+).*$/, "Source returned HTTP $1. Try again or switch sources.")
      .replace(/^无法为.+ (\S+) 查到.*$/, "Cannot resolve $1 to a public IP. Check your network and DNS.")
      .replace(/^已选择 (.+)，确认地址可信后点击.*$/, "Selected $1. Verify the address before switching.")
      .replace(/^已选择 (.+)，确认地址可信后登录。$/, "Selected $1. Verify the address before signing in.")
      .replace(/^已将 (.+) 加入待保存列表。.*$/, "Added $1. Verify the address and select Save backups.")
      .replace(/^(插件与内置候选|内置候选) · (\d+) 个已检查，(\d+) 个响应。.*$/, (_,type,n,k) => labels[type]+" · "+n+" checked, "+k+" responded. Sessions go only to trusted sources you save.")
      .replace(/^(QQ 邮箱|网易 163|网易 126) · /, (_,name) => labels[name]+" · ")
      .replace(/^(\d{4})年(\d+)月/, (_,y,m) => y+"-"+m.padStart(2,"0"))
      .replace("豆瓣总榜名次", "Douban rank").replace("豆瓣标签 · 按评价排序","Douban · By rating")
      .replace("豆瓣标签 · 综合排序","Douban · Overall").replace(/(\d+ \/ \d+) 页/, "$1").replace(" · 已缓存"," · Cached")
      .replace(/^查看《(.+)》$/s, "View $1").replace(/^查看详情 (.+)，(标签排序|豆瓣总榜)第 (\d+) 名，(.+)$/s,
        (_,name,kind,n,rating) => "View "+name+", "+(kind==="标签排序"?"tag":"Douban")+" rank "+n+", "+english(rating))
      .replace(/^Z-Library 评分 (.+) /, "Z-Library rating $1 ").replace("，折合 ", ", equivalent to ")
      .replace("  豆瓣评分", "  Douban rating").replace(/ 人评价$/, " ratings")
      .replace(/^读者评分 /,"Reader rating ").replace(/^豆瓣短评 · (.+) 条$/, "Douban reviews · $1")
      .replace(/^豆瓣限制了第 (\d+) 页的访问。$/, "Douban restricted access to page $1.")
      .replace(/^第 (\d+) 页短评暂不可用。$/, "Reviews on page $1 are unavailable.")
      .replace(/^(短评|榜单)页码$/, (_,type) => labels[type]+" page number")
      .replace(/^(中文|英语|日语) · /, (_,name) => labels[name]+" · ");
  }

  const toggle = document.getElementById("locale");
  const key = "kindle-bookshelf.locale";
  let en = false;
  try { en = localStorage.getItem(key) === "en"; } catch {}
  const originals = new WeakMap();
  const attributes = ["title","aria-label","placeholder"];
  function render(node, attr) {
    const value = attr ? node.getAttribute(attr) : node.data;
    if (!value) return;
    const saved = originals.get(node) || {};
    const previous = saved[attr];
    const raw = previous?.translated === value ? previous.raw : value;
    if (!/[\u4e00-\u9fff]/.test(raw)) return;
    let translated = raw;
    if (en) {
      if (node.parentElement?.id === "transfer-summary") {
        translated = raw.split("\n").map(line => english(line).replace(/^(书源|账号|备用|下载|发件) /, (_,k) => labels[k]+" ")).join("\n");
      } else {
        const trimmed = raw.trim();
        translated = raw.replace(trimmed, () => english(trimmed));
      }
    }
    if (translated === value) return;
    saved[attr] = {raw, translated};
    originals.set(node, saved);
    if (attr) node.setAttribute(attr, translated);
    else node.data = translated;
  }

  // Never translate a book, review, or user query that happens to match a UI label.
  const content = '[translate=no],.title,.author,.chart-cover,.chart-card strong,.chart-card>span,#subject-name,#subject-author,#review-title,.comment p,.comment strong';
  function visit(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!node.data.trim()) return;
      if (node.parentElement?.closest(content)) return;
      if (node.parentElement?.matches(".book-intro span,#subject-summary span") &&
          !["该版本暂无简介","豆瓣暂未提供内容简介。"].includes(node.data) && !originals.has(node)) return;
      render(node);
    } else if (node.nodeType === Node.ELEMENT_NODE && !node.matches("svg,script,style,#locale")) {
      for (const attr of attributes) if (node.hasAttribute(attr)) render(node,attr);
      node.childNodes.forEach(visit);
    }
  }
  function apply() {
    document.documentElement.lang = en ? "en" : "zh-CN";
    toggle.textContent = en ? "中文" : "EN";
    toggle.lang = en ? "zh-CN" : "en";
    toggle.title = en ? "切换到中文" : "Switch to English";
    showRecent();
    visit(document.documentElement);
  }
  toggle.onclick = () => {
    en = !en;
    try { localStorage.setItem(key, en ? "en" : "zh-CN"); } catch {}
    apply();
  };
  apply();
  // New search results, cloned templates and async status messages arrive after startup.
  new MutationObserver(records => {
    if (!en) return;
    for (const change of records) {
      if (change.type === "attributes") render(change.target, change.attributeName);
      else change.addedNodes.forEach(visit);
    }
  }).observe(document.body, {subtree:true,childList:true,attributeFilter:attributes});
})();
