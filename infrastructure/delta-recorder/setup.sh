#!/usr/bin/env bash
# Runs on the recording server as root, from the folder deploy-delta-recorder.py copied there. Safe to run again.
set -euo pipefail
cd "$(dirname "$0")"
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l
APP=/opt/delta-recorder DATA=/var/lib/delta-ticks

# New York time: the trading day has a free hour there (17:00 to 18:00) all year, for updates and restarts
timedatectl set-timezone America/New_York
if [ ! -f /swapfile ]; then
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
swapon -a

if ! dpkg -s python3-venv >/dev/null 2>&1; then
  apt-get -qq -o DPkg::Lock::Timeout=300 update
  apt-get -qq -y -o DPkg::Lock::Timeout=300 install python3-venv unattended-upgrades >/dev/null
fi
# not needed here, and the machine is small
systemctl disable --now snapd.service snapd.socket snapd.seeded.service 2>/dev/null || true

id ticks >/dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin ticks
install -d -o ticks -g ticks -m 750 "$DATA"
install -d -m 755 "$APP"
[ -x "$APP/venv/bin/python" ] || python3 -m venv "$APP/venv"
"$APP/venv/bin/pip" install -q --disable-pip-version-check --no-cache-dir -r requirements.txt
install -m 644 capture_delta_ticks.py upload_delta_ticks.py pricing_pb2.py "$APP/"

# security updates every day, and the restart they sometimes need, in the free hour
cat > /etc/apt/apt.conf.d/52delta-recorder <<'CONF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-WithUsers "true";
Unattended-Upgrade::Automatic-Reboot-Time "17:45";
CONF
install -d /etc/systemd/system/apt-daily.timer.d /etc/systemd/system/apt-daily-upgrade.timer.d
printf '[Timer]\nOnCalendar=\nOnCalendar=*-*-* 17:03\nRandomizedDelaySec=0\n' > /etc/systemd/system/apt-daily.timer.d/when.conf
printf '[Timer]\nOnCalendar=\nOnCalendar=*-*-* 17:12\nRandomizedDelaySec=0\n' > /etc/systemd/system/apt-daily-upgrade.timer.d/when.conf
install -d /etc/systemd/journald.conf.d
printf '[Journal]\nSystemMaxUse=200M\n' > /etc/systemd/journald.conf.d/size.conf

install -m 644 delta-recorder.service delta-upload.service delta-upload.timer /etc/systemd/system/
systemctl daemon-reload
systemctl restart systemd-journald apt-daily.timer apt-daily-upgrade.timer
systemctl enable -q delta-recorder.service delta-upload.timer
systemctl restart delta-recorder.service
