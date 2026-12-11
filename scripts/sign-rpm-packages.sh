#!/usr/bin/env bash
# Signs every .rpm in a folder with Flow's OpenPGP key, so rpm on systems that
# only install signed packages (Fedora 45 and later) takes them once the key is
# imported (#942). rpmsign rewrites each package, so this runs before the
# updater signatures are made. Then checks each package against the public key
# users import: the published one when given, so a release can't be signed with
# any other key, or the signing key's own for a dry run.
# Usage: sign-rpm-packages.sh <folder> [packaging/rpm/flow-rpm.asc]
# Env: RPM_GPG_PRIVATE_KEY (ASCII-armored) and RPM_GPG_PASSPHRASE
# Needs: gpg, rpmsign and rpmkeys (the rpm package on Ubuntu)
set -euo pipefail

folder="$1"
published_key="${2:-}"

if [[ -z "${RPM_GPG_PRIVATE_KEY:-}" || -z "${RPM_GPG_PASSPHRASE:-}" ]]; then
  echo "::error::No RPM signing key in this job's environment." >&2
  exit 1
fi

work="$(mktemp -d)"
trap 'gpgconf --homedir "$work/gnupg" --kill all >/dev/null 2>&1 || true; rm -rf "$work"' EXIT
export GNUPGHOME="$work/gnupg"
mkdir -m 700 "$GNUPGHOME"
printf '%s' "$RPM_GPG_PASSPHRASE" >"$work/passphrase"
printf '%s\n' "$RPM_GPG_PRIVATE_KEY" | gpg --batch --quiet --import
fingerprint="$(gpg --batch --with-colons --list-secret-keys | awk -F: '$1 == "fpr" { print $10; exit }')"
if [[ -z "$fingerprint" ]]; then
  echo "the RPM signing key didn't import" >&2
  exit 1
fi
public_key="$work/signing.asc"
gpg --batch --armor --export "$fingerprint" >"$public_key"
if [[ -n "$published_key" ]]; then
  if ! gpg --batch --with-colons --show-keys "$published_key" | awk -F: '$1 == "fpr" { print $10 }' | grep -qx "$fingerprint"; then
    echo "the signing key is not the one in $published_key" >&2
    exit 1
  fi
  public_key="$published_key"
fi

shopt -s nullglob
packages=("$folder"/*.rpm)
if [[ ${#packages[@]} -eq 0 ]]; then
  echo "no RPM packages in $folder" >&2
  exit 1
fi

for package in "${packages[@]}"; do
  rpmsign --addsign \
    --define "_gpg_name $fingerprint" \
    --define "_gpg_path $GNUPGHOME" \
    --define "__gpg $(command -v gpg)" \
    --define "_gpg_digest_algo sha256" \
    --define "_gpg_sign_cmd_extra_args --batch --pinentry-mode loopback --passphrase-file $work/passphrase" \
    "$package" >/dev/null
  echo "signed $(basename "$package")"
done

# A throwaway rpm database that trusts only this key: a package passes only if
# its signature is there and verifies.
rpmkeys --dbpath "$work/rpmdb" --import "$public_key"
for package in "${packages[@]}"; do
  if ! rpmkeys --dbpath "$work/rpmdb" --checksig "$package" | grep -q 'signatures OK'; then
    rpmkeys --dbpath "$work/rpmdb" --checksig -v "$package" >&2 || true
    echo "$(basename "$package") is not signed with the key" >&2
    exit 1
  fi
done
echo "checked ${#packages[@]} RPM signatures"
