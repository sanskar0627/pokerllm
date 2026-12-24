#!/usr/bin/env bash
set -euo pipefail

dir=${DEPLOY_DIR:-/root/pokerllm}
repo=${DEPLOY_REPO:-ghcr.io/sanskar0627/pokerllm}
tries=${DEPLOY_TRIES:-40}
lock=${DEPLOY_LOCK:-/var/lock/pokerllm-deploy.lock}
failed_log=${DEPLOY_FAILED_LOG:-/var/log/pokerllm-deploy-failed.log}

sha=${SSH_ORIGINAL_COMMAND:-${1:-}}
if ! [[ $sha =~ ^[0-9a-f]{40}$ ]]; then
  echo "This key can only deploy PokerLLM. Expected a full commit id." >&2
  exit 2
fi

exec 9>"$lock"
flock -w 600 9 || { echo "Another deploy is still running." >&2; exit 1; }

cd "$dir"
image="$repo:$sha"
token=""
IFS= read -r -t 10 token || true

login=$(mktemp -d)
trap 'rm -rf "$login"' EXIT
if [[ -n $token ]]; then
  printf '%s' "$token" | DOCKER_CONFIG="$login" docker login "${repo%%/*}" -u github --password-stdin >/dev/null 2>&1
fi
echo "Pulling $sha"
DOCKER_CONFIG="$login" docker pull -q "$image" >/dev/null
rm -rf "$login"

start() { APP_IMAGE=$1 docker compose up -d --no-deps --no-build --force-recreate app </dev/null >/dev/null 2>&1; }

healthy() {
  local i
  for ((i = 0; i < tries; i++)); do
    if docker exec pokerllm-app bun -e 'fetch("http://127.0.0.1:3000/login").then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))' </dev/null >/dev/null 2>&1; then
      return 0
    fi
    sleep 3
  done
  return 1
}

previous=$(docker inspect -f '{{.Image}}' pokerllm-app 2>/dev/null || true)
[[ -n $previous ]] && docker tag "$previous" pokerllm-app:previous

echo "Starting $sha"
if start "$image" && healthy; then
  if grep -q '^APP_IMAGE=' .env; then
    sed -i "s#^APP_IMAGE=.*#APP_IMAGE=$image#" .env
  else
    printf '\nAPP_IMAGE=%s\n' "$image" >> .env
  fi
  docker images "$repo" --format '{{.Repository}}:{{.Tag}}' | grep -vF "$image" | xargs -r docker rmi >/dev/null 2>&1 || true
  echo "Live: $sha"
  exit 0
fi

docker logs --tail 300 pokerllm-app > "$failed_log" 2>&1 || true
echo "The new version did not start. Its log is on the server in $failed_log" >&2
if [[ -n $previous ]] && start pokerllm-app:previous && healthy; then
  echo "Rolled back. The previous version is live again." >&2
else
  echo "Rollback failed too. The site needs a look now." >&2
fi
exit 1
