#!/usr/bin/env bash
# Cài bộ tự cập nhật theo nhánh main cho bản chính thức trên laptop Linux (không cần sudo). Chạy lại cũng được.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
dir=$root/.deploy
[ -f "$root/BE/.env" ] || { echo "Chưa có BE/.env, xem README mục Deploy."; exit 1; }
for tool in docker git jq curl flock; do command -v "$tool" > /dev/null || { echo "Máy thiếu lệnh $tool."; exit 1; }; done

mkdir -p "$dir" "$root/BE/uploads"
[ -d "$dir/repo.git" ] || git clone -q --bare "$(git -C "$root" remote get-url origin)" "$dir/repo.git"
install -m 755 "$root/deploy/auto-update.sh" "$dir/auto-update.sh"

units=$HOME/.config/systemd/user
mkdir -p "$units"
cat > "$units/study-mate-update.service" <<UNIT
[Unit]
Description=Study Mate AI: cập nhật bản chính thức theo nhánh main

[Service]
Type=oneshot
ExecStart="$dir/auto-update.sh"
TimeoutStartSec=4h
UNIT
cat > "$units/study-mate-update.timer" <<UNIT
[Unit]
Description=Study Mate AI: kiểm tra bản mới mỗi 3 phút

[Timer]
OnBootSec=2min
OnUnitInactiveSec=3min

[Install]
WantedBy=timers.target
UNIT
systemctl --user daemon-reload
# Chạy cả khi chưa đăng nhập vào máy.
loginctl enable-linger "$(id -un)" || echo "Không bật được linger: bộ cập nhật chỉ chạy khi bạn đã đăng nhập vào máy."
systemctl --user enable --now study-mate-update.timer
echo "Đã cài. Nhật ký: $dir/update.log"
