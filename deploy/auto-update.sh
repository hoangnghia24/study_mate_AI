#!/usr/bin/env bash
# Tự cập nhật bản chính thức trên laptop theo nhánh main. Cài bằng deploy/install-auto-update.sh.
#
# Mọi thứ nằm trong .deploy/ (bản sao riêng của kho code), không đụng tới code đang sửa trong thư mục dự án.
# Build xong mới thay bản đang chạy, và đợi AI làm xong việc. Build lỗi thì bản cũ chạy tiếp; bản mới không
# chạy được thì quay lại bản cũ.
set -uo pipefail

main() {
  local root=$1 dir=$1/.deploy project=study_mate_ai
  local branch=${DEPLOY_BRANCH:-main} max_wait=${AI_MAX_WAIT:-7200} health=http://127.0.0.1:3000/api/v1/health
  local max_tries=3

  exec 9> "$dir/lock"
  flock -n 9 || exit 0

  log() { echo "$(date '+%F %T') $*" | tee -a "$dir/update.log"; }
  compose() { local src=$1; shift; docker compose -p "$project" --project-directory "$src" -f "$src/compose.yaml" -f "$src/compose.server.yaml" "$@"; }
  image() { docker image inspect -f '{{.Id}}' "$project-$1:latest" 2>/dev/null; }
  # File bí mật và ảnh của người dùng ở thư mục dự án, bản sao chỉ trỏ tới.
  link_data() { ln -sfn "$root/BE/.env" "$1/BE/.env"; ln -sfn "$root/BE/uploads" "$1/BE/uploads"; }
  healthy() {
    local i
    for i in $(seq "${HEALTH_TRIES:-45}"); do
      curl -sf -m 5 -o /dev/null "$health" && curl -sf -m 5 -o /dev/null http://127.0.0.1:3000/login && return 0
      sleep 2
    done
    return 1
  }
  # Số việc AI đang chạy và đang chờ. Bản cũ chưa báo số này thì đếm kết nối đang mở tới Ollama; backend đang tắt thì là 0.
  ai_jobs() {
    local n
    n=$(curl -s -m 5 "$health" | jq -r '.data.aiJobs // empty' 2>/dev/null)
    echo "${n:-$(ss -tnH state established '( dport = :11434 )' | wc -l)}"
  }
  # Bật các dịch vụ từ bản sao; Caddy không tự đọc lại cấu hình nên khởi động lại khi file đổi.
  start() {
    compose "$dir/src" up -d --no-build --remove-orphans >> "$dir/build.log" 2>&1 || return 1
    if [ "$1" = proxy ]; then compose "$dir/src" restart proxy >> "$dir/build.log" 2>&1; fi
  }

  if ! timeout 60 git -C "$dir/repo.git" fetch -q origin "+refs/heads/$branch:refs/heads/$branch" 2>/dev/null; then
    log "Không kết nối được GitHub, lần sau thử lại."
    exit 0
  fi
  local new old tries
  new=$(git -C "$dir/repo.git" rev-parse "refs/heads/$branch")
  old=$(cat "$dir/deployed" 2>/dev/null)
  [ "$new" = "$old" ] && exit 0
  tries=$(awk -v c="$new" '$1 == c { print $2 }' "$dir/failed" 2>/dev/null)
  [ "${tries:-0}" -ge "$max_tries" ] && exit 0
  fail() { echo "$new $((${tries:-0} + 1))" > "$dir/failed"; log "$1 (lần $((${tries:-0} + 1))/$max_tries). Chi tiết: $dir/build.log"; exit 1; }

  # Ổ đĩa sắp đầy thì bỏ bớt bộ nhớ đệm build của Docker trước.
  free_gb() { df -BG --output=avail "$(docker info -f '{{.DockerRootDir}}')" | tail -1 | tr -dc 0-9; }
  if [ "$(free_gb)" -lt 5 ]; then docker builder prune -f --max-used-space 3GB > /dev/null 2>&1; fi
  if [ "$(free_gb)" -lt 3 ]; then log "Ổ đĩa còn dưới 3 GB nên chưa cập nhật."; exit 1; fi

  log "Có bản mới: $(git -C "$dir/repo.git" log -1 --format='%h %s' "$new"). Đang build..."
  rm -rf "$dir/next" && mkdir "$dir/next" && git -C "$dir/repo.git" archive "$new" | tar x -C "$dir/next" || fail "Không giải nén được code mới"
  link_data "$dir/next"
  local old_api old_web
  old_api=$(image api); old_web=$(image web)
  restore_images() {
    [ -n "$old_api" ] && docker tag "$old_api" "$project-api:latest"
    [ -n "$old_web" ] && docker tag "$old_web" "$project-web:latest"
  }
  if ! compose "$dir/next" build api web > "$dir/build.log" 2>&1; then
    restore_images
    fail "Build lỗi, bản cũ vẫn chạy"
  fi

  local waited=0 jobs
  while jobs=$(ai_jobs); [ "${jobs:-0}" -gt 0 ]; do
    [ "$waited" -eq 0 ] && log "Build xong. Đợi AI làm xong $jobs việc rồi mới khởi động lại."
    if [ "$waited" -ge "$max_wait" ]; then restore_images; log "AI vẫn bận sau $((max_wait / 60)) phút, để lần sau."; exit 0; fi
    sleep 5; waited=$((waited + 5))
  done

  local proxy=keep
  cmp -s "$dir/src/deploy/Caddyfile" "$dir/next/deploy/Caddyfile" || proxy=proxy
  rm -rf "$dir/prev"; [ -d "$dir/src" ] && mv "$dir/src" "$dir/prev"
  mv "$dir/next" "$dir/src"
  if start "$proxy" && healthy; then
    echo "$new" > "$dir/deployed"; rm -f "$dir/failed"
    # Chỉ xóa image cũ của dự án này.
    [ "$old_api" != "$(image api)" ] && docker image rm "$old_api" > /dev/null 2>&1
    [ "$old_web" != "$(image web)" ] && docker image rm "$old_web" > /dev/null 2>&1
    # Bộ tự cập nhật cũng cập nhật theo.
    if bash -n "$dir/src/deploy/auto-update.sh" 2>/dev/null; then
      install -m 755 "$dir/src/deploy/auto-update.sh" "$dir/auto-update.sh.new" && mv "$dir/auto-update.sh.new" "$dir/auto-update.sh"
    fi
    log "Đã cập nhật xong lên ${new:0:7}."
    exit 0
  fi

  docker logs --tail 40 "$project-api-1" >> "$dir/build.log" 2>&1
  restore_images
  if [ -d "$dir/prev" ]; then rm -rf "$dir/src"; mv "$dir/prev" "$dir/src"; fi
  start "$proxy"; healthy && fail "Bản mới không chạy được, đã quay lại bản cũ"
  fail "Bản mới không chạy được và bản cũ cũng chưa trả lời, cần xem ngay"
}

# Đọc hết file rồi mới chạy, để file tự thay được chính nó.
main "$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"; exit
