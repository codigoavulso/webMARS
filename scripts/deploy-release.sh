#!/usr/bin/env bash
# Publish an intact package for the Nginx layout in docs/self-hosting.md.
# Package verification requires Python 3.9+ locally and on the host.
set -euo pipefail

cd "$(dirname "$0")/.."
check_only=false
if [[ ${1:-} == --check ]]; then
    check_only=true
    shift
fi
if (( $# > 1 )); then
    echo "Usage: $0 [--check] [packaged-release-directory]" >&2
    exit 2
fi

deploy_host=${WEBMARS_DEPLOY_HOST:-}
release_source=${1:-dist/webmars-$(node -p "require('./package.json').version")}
if command -v python3 >/dev/null && python3 -c 'import sys; sys.exit(sys.version_info < (3, 9))' 2>/dev/null; then
    local_python=python3
elif command -v python >/dev/null && python -c 'import sys; sys.exit(sys.version_info < (3, 9))' 2>/dev/null; then
    local_python=python
else
    echo "Python 3.9 or newer is required to verify the release." >&2
    exit 2
fi

verifier=$(cat scripts/verify-release.py)
identity=$("$local_python" -c "$verifier" check -- "$release_source")
read -r release_id manifest_digest <<< "$identity"
if $check_only; then
    echo "Package verified: $release_id"
    exit 0
fi
if [[ -z $deploy_host ]]; then
    echo "Set WEBMARS_DEPLOY_HOST to the SSH destination before deploying." >&2
    exit 2
fi

remote_script=$(cat <<'REMOTE'
set -euo pipefail
umask 022
root=/var/www/webmars-deploy
id=$1
manifest_digest=$2
verifier=$3
[[ $id =~ ^[a-f0-9]{64}$ ]]
[[ $manifest_digest =~ ^[a-f0-9]{64}$ ]]
if ! command -v python3 >/dev/null || ! python3 -c 'import sys; sys.exit(sys.version_info < (3, 9))'; then
    echo "Python 3.9 or newer is required on the server to verify the release." >&2
    exit 2
fi
release="$root/releases/$id"
if [[ -L /var || ( -e /var && ! -d /var ) ]]; then
    echo "Deployment parent must be a real directory: /var" >&2
    exit 1
fi
if [[ -L /var/www || ( -e /var/www && ! -d /var/www ) ]]; then
    echo "Deployment parent must be a real directory: /var/www" >&2
    exit 1
fi
mkdir -p -- /var/www
if [[ -L /var || ! -d /var || -L /var/www || ! -d /var/www ]]; then
    echo "Deployment parents changed during preparation." >&2
    exit 1
fi
if [[ -L $root || ( -e $root && ! -d $root ) ]]; then
    echo "Deployment root must be a real directory: $root" >&2
    exit 1
fi
mkdir -p -- "$root"
if [[ -L $root || ! -d $root ]]; then
    echo "Deployment root must be a real directory: $root" >&2
    exit 1
fi
releases="$root/releases"
if [[ -L $releases || ( -e $releases && ! -d $releases ) ]]; then
    echo "Release directory must be a real directory: $releases" >&2
    exit 1
fi
mkdir -p -- "$releases"
if [[ -L /var || ! -d /var || -L /var/www || ! -d /var/www
    || -L $root || ! -d $root || -L $releases || ! -d $releases ]]; then
    echo "Deployment paths changed during preparation." >&2
    exit 1
fi
lock="$root/deploy.lock"
if [[ -L $lock || ( -e $lock && ! -f $lock ) ]]; then
    echo "Deployment lock must be a regular non-symlink file: $lock" >&2
    exit 1
fi
exec 9>>"$lock"
flock 9

staging=$(mktemp -d "$releases/.staging-$id.XXXXXXXX")
current_cache_unit=webmars-startup-cache@current.service
candidate_cache_unit=
restore_current=false

cleanup() {
    local status=$?
    trap '' HUP INT TERM
    if $restore_current; then
        if [[ -L $staging/previous ]]; then
            if mv -Tf -- "$staging/previous" "$root/current"; then
                printf '%s\n' "Restored the previous webMARS build." >&2
                systemctl reset-failed "$current_cache_unit" >/dev/null 2>&1 || true
                systemctl restart "$current_cache_unit" ||
                    printf '%s\n' "Could not restore the previous build's memory cache." >&2
            else
                printf '%s\n' "Could not restore the previous webMARS build." >&2
            fi
        else
            rm -f -- "$root/current" ||
                printf '%s\n' "Could not remove the new webMARS release link." >&2
            systemctl stop "$current_cache_unit" ||
                printf '%s\n' "Could not stop the active build cache service." >&2
        fi
    fi
    if [[ -n $candidate_cache_unit ]]; then
        systemctl stop "$candidate_cache_unit" ||
            printf 'Could not stop temporary cache %s\n' "$candidate_cache_unit" >&2
    fi
    rm -rf -- "$staging"
    exit "$status"
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

payload="$staging/payload"
python3 -c "$verifier" unpack --expect-id "$id" --expect-manifest "$manifest_digest" -- "$payload"

if [[ -e $release || -L $release ]]; then
    python3 -c "$verifier" check --expect-id "$id" --expect-manifest "$manifest_digest" -- "$release"
else
    chmod 755 "$payload"
    mv -T -- "$payload" "$release"
fi
ln -s -- "$release" "$staging/current"
if command -v systemctl >/dev/null &&
    systemctl is-enabled --quiet "$current_cache_unit" 2>/dev/null; then
    if [[ -L $root/current ]]; then
        cp -P -- "$root/current" "$staging/previous"
    elif [[ -e $root/current ]]; then
        printf '%s\n' "Expected an active release symlink at $root/current." >&2
        exit 1
    fi
    candidate_cache_unit="webmars-startup-cache@$id.service"
    # The candidate unit reports readiness only once its pages are locked.
    systemctl start "$candidate_cache_unit"
    restore_current=true
fi

mv -Tf -- "$staging/current" "$root/current"
if [[ -n $candidate_cache_unit ]]; then
    systemctl restart "$current_cache_unit"
    restore_current=false
fi
printf '%s\n' "Activated webMARS build $id"
REMOTE
)

quoted_remote_script=$(node scripts/quote-shell-arg.mjs "$remote_script")
quoted_verifier=$(node scripts/quote-shell-arg.mjs "$verifier")
tar -czf - -C "$release_source" . | ssh -o StrictHostKeyChecking=accept-new -- "$deploy_host" \
    "sudo bash -c $quoted_remote_script -- $release_id $manifest_digest $quoted_verifier"
