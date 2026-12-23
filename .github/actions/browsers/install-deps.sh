#!/usr/bin/env bash
# Ubuntu runner only. Playwright owns the dependency list.
set -euo pipefail

install_from_mirror() {
  local attempt status start limit attempts=2
  if [[ $DEPS_RETRY_TIMEOUT == 0 ]]; then attempts=1; fi
  for ((attempt=1; attempt<=attempts; attempt++)); do
    limit=$DEPS_TIMEOUT
    if [[ $attempt == 2 ]]; then
      limit=$DEPS_RETRY_TIMEOUT
    fi
    start=$SECONDS
    echo "System packages: mirror attempt $attempt/$attempts (limit $limit)"
    if install_attempt "$attempt" "$limit"; then
      echo "System packages: mirror attempt $attempt succeeded in $((SECONDS - start))s"
      return 0
    else
      status=$?
    fi
    if [[ $attempt < $attempts ]]; then
      echo "::warning::System package install exited $status after $((SECONDS - start))s; retrying once"
    fi
  done
  if [[ $attempts == 2 ]]; then
    echo "::error::System package install exited $status after $((SECONDS - start))s on its second attempt"
  else
    echo "::error::System package install exited $status after $((SECONDS - start))s"
  fi
  return "$status"
}

# Preserve the runner's suites, components, and keyrings. Change only Ubuntu
# archive URLs, leaving other repositories and the host's source files alone.
make_https_sources() {
  local apt_root=$1 dest=$2 file
  mkdir -p "$dest/sources.list.d" || return
  if [[ -f "$apt_root/sources.list" ]]; then
    cp "$apt_root/sources.list" "$dest/sources.list" || return
  else
    touch "$dest/sources.list" || return
  fi
  for file in "$apt_root"/sources.list.d/*.list "$apt_root"/sources.list.d/*.sources; do
    [[ -f "$file" ]] || continue
    cp "$file" "$dest/sources.list.d/" || return
  done
  for file in "$dest"/sources.list "$dest"/sources.list.d/*.list "$dest"/sources.list.d/*.sources; do
    [[ -f "$file" ]] || continue
    sed -E \
      -e 's#mirror\+file:(//)?/etc/apt/apt-mirrors\.txt([[:space:]]|$)#https://archive.ubuntu.com/ubuntu/\2#g' \
      -e 's#https?://([[:alnum:].-]+\.)?archive\.ubuntu\.com/ubuntu/?([[:space:]]|$)#https://archive.ubuntu.com/ubuntu/\2#g' \
      "$file" > "$file.rewritten" || return
    mv "$file.rewritten" "$file" || return
  done
  printf 'Dir::Etc::sourcelist "%s/sources.list";\nDir::Etc::sourceparts "%s/sources.list.d";\n' "$dest" "$dest" > "$dest/apt.conf"
}

install_attempt() {
  local config=
  if [[ $1 == 2 ]]; then
    local fallback
    fallback=$(mktemp -d "$RUNNER_TEMP/playwright-apt.XXXXXX") || return
    make_https_sources /etc/apt "$fallback" || return
    config="$fallback/apt.conf"
    echo "System packages: retrying Ubuntu archives via https://archive.ubuntu.com/ubuntu/"
  fi
  # Run the deadline as root so it can also stop apt and its child processes.
  # Repair interrupted or partially configured packages inside the same
  # deadline. Leave any archives apt fetched in place for the retry.
  sudo DEBIAN_FRONTEND=noninteractive timeout --kill-after=15s "$2" bash -c '
    if [[ -n $1 ]]; then export APT_CONFIG="$1"; fi
    shift
    apt-get update || exit
    dpkg --configure -a || apt-get -y --no-remove -f install || exit
    exec "$@"
  ' bash "$config" "${playwright[@]}" install-deps "${browsers[@]}"
}

main() {
  local apt_archives=${1:-/var/cache/apt/archives}
  packages="$HOME/.cache/playwright-packages"
  playwright=("$(command -v node)" node_modules/playwright/cli.js)
  read -r -a browsers <<< "$BROWSERS"

  shopt -s nullglob
  local cached=("$packages"/*.deb)
  if [[ $CACHED == true ]]; then
    # Let apt order interdependent upgrades (e.g. libasound2-data and libasound2t64).
    # Keep both the runner's repositories and its existing indexes out of the
    # solver. --no-download also prevents apt from staging local .deb files.
    # Refuse plans that would remove installed packages to make a partial cache fit.
    local lists
    if [[ ${CACHE_RESTORED:-true} == true && ${#cached[@]} -gt 0 ]] \
      && lists=$(mktemp -d "$RUNNER_TEMP/playwright-lists.XXXXXX") \
      && sudo DEBIAN_FRONTEND=noninteractive timeout --kill-after=15s 2m apt-get \
        -y --no-remove --no-install-recommends -o Dir::Etc::sourcelist= -o Dir::Etc::sourceparts= \
        -o Dir::State::lists="$lists" -o Dir::Cache::pkgcache= -o Dir::Cache::srcpkgcache= \
        install "${cached[@]}" \
      && "${playwright[@]}" install-deps --dry-run "${browsers[@]}"; then
      echo "System packages: ${#cached[@]} installed from the cache, none from the mirror"
      return 0
    fi
    echo "::warning::Rejected system package cache key=${CACHE_KEY:-unknown}; discarding cached archives and falling back to the mirror."
    if [[ -n ${GITHUB_OUTPUT:-} ]]; then
      mkdir -p "$HOME/.cache"
      printf '%s\n' "${CACHE_KEY:-}" > "$HOME/.cache/playwright-package-rejection"
      {
        echo "poisoned=true"
        echo "rejected_key=${CACHE_KEY:-}"
      } >> "$GITHUB_OUTPUT"
    fi
    rm -f "$packages"/*.deb
  fi

  echo 'APT::Keep-Downloaded-Packages "true";' | sudo tee /etc/apt/apt.conf.d/99-keep-downloaded-packages > /dev/null
  sudo apt-get clean
  install_from_mirror
  local fetched=("$apt_archives"/*.deb)
  echo "System packages: ${#fetched[@]} downloaded from the mirror"
  # A rejected offline install can still change installed packages. Refill
  # the rotated cache from a fresh job, where the mirror installs the full set.
  if [[ $CACHED != true && ${#fetched[@]} -gt 0 ]]; then
    mkdir -p "$packages"
    find "$packages" -maxdepth 1 -type f -name '*.deb' -delete
    cp "${fetched[@]}" "$packages/"
    echo "archives=true" >> "$GITHUB_OUTPUT"
  fi
}

if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
  main
fi
