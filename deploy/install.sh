#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
domain=${1:-}
if [[ $EUID != 0 || ! $domain =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ || $domain == *.example.com ]]; then
    echo "请用 sudo bash deploy/install.sh 加上自己的小写域名，不带协议和端口。" >&2
    exit 1
fi
for program in python3 nginx certbot openssl curl systemctl; do
    command -v "$program" >/dev/null || { echo "缺少 $program，请先按 README 安装依赖。"; exit 1; }
done
app=/opt/kindle-bookshelf
envfile=/etc/kindle-bookshelf.env
site=/etc/nginx/sites-available/kindle-bookshelf
enabled=/etc/nginx/sites-enabled/kindle-bookshelf
cert=/etc/letsencrypt/live/$domain
if [[ -e $envfile ]]; then
    grep -Fxq "APP_HOSTS=$domain" "$envfile" || { echo "已有其他域名配置，请先核实 $envfile"; exit 1; }
elif [[ -e $site || -e $enabled ]]; then
    echo "已存在同名 Nginx 配置，请先核实 $site"; exit 1
fi
if [[ ( -e $enabled || -L $enabled ) && $(readlink "$enabled" || true) != "$site" ]]; then
    echo "请先核实 $enabled 指向的站点"; exit 1
fi
install -d -m 755 "$app/web" /var/www/kindle-acme
install -m 644 app.py "$app/"
install -m 644 web/*.js web/*.txt web/style.css web/index.html "$app/web/"
install -m 644 deploy/kindle-bookshelf.service /etc/systemd/system/
if [[ ! -e $envfile ]]; then
    secret=$(openssl rand -hex 24)
    (umask 077; printf 'LISTEN_HOST=127.0.0.1\nPORT=8765\nAPP_HOSTS=%s\nAPP_PASSWORD=%s\n' "$domain" "$secret" > "$envfile")
fi
chmod 600 "$envfile"
systemctl daemon-reload
systemctl enable kindle-bookshelf
systemctl restart kindle-bookshelf
status=$(curl -s --retry 5 --retry-connrefused --retry-delay 1 -o /dev/null -w '%{http_code}' -H "Host: $domain" http://127.0.0.1:8765/)
[[ $status == 401 ]] || { echo "未通过本地访问认证检查，请检查服务日志。"; exit 1; }

configure_site() {
    sed "s/books[.]example[.]com/$domain/g" "$@" > "$site"
    if [[ ! -L $enabled ]]; then ln -s "$site" "$enabled"; fi
    nginx -t
    systemctl reload nginx
}
systemctl enable --now nginx
if [[ ! -s $cert/fullchain.pem || ! -s $cert/privkey.pem ]]; then
    configure_site deploy/http.conf
    certbot certonly --webroot -w /var/www/kindle-acme --cert-name "$domain" -d "$domain"
fi
configure_site deploy/http.conf deploy/nginx.conf
install -d /etc/letsencrypt/renewal-hooks/deploy
printf '#!/bin/sh\nsystemctl reload nginx\n' > /etc/letsencrypt/renewal-hooks/deploy/kindle-bookshelf
chmod 755 /etc/letsencrypt/renewal-hooks/deploy/kindle-bookshelf
systemctl enable --now certbot.timer
status=$(curl --resolve "$domain:443:127.0.0.1" -sS -o /dev/null -w '%{http_code}' "https://$domain/")
[[ $status == 401 ]] || { echo "HTTPS 认证检查失败，请检查 Nginx 站点配置。"; exit 1; }
echo "部署完成，访问 https://$domain/ ，用户名 kindle。运行 sudo grep '^APP_PASSWORD=' /etc/kindle-bookshelf.env 查看入口密码。"
