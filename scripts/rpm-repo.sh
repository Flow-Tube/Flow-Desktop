#!/usr/bin/env bash
# Builds the dnf repository metadata for one channel of Flow's RPMs (#963). The
# packages stay on GitHub Releases: the metadata points at them with
# createrepo_c's --baseurl, and only the metadata, signed with Flow's RPM key,
# goes on GitHub Pages. dnf checks that signature (repo_gpgcheck) and each
# package's own (gpgcheck) against the same key.
# Usage: rpm-repo.sh <packages folder> <site folder> <channel> <download URL> [packaging/rpm/flow-rpm.asc]
#   Writes <site>/rpm/<channel>/<arch>/repodata for every arch it finds.
# Env: RPM_GPG_PRIVATE_KEY (ASCII-armored) and RPM_GPG_PASSPHRASE
# Needs: gpg, rpm and createrepo_c
set -euo pipefail

packages="$1"
site="$2"
channel="$3"
download_url="$4"
published_key="${5:-packaging/rpm/flow-rpm.asc}"

if [[ -z "${RPM_GPG_PRIVATE_KEY:-}" || -z "${RPM_GPG_PASSPHRASE:-}" ]]; then
  echo "::error::No RPM signing key in this job's environment." >&2
  exit 1
fi

shopt -s nullglob
rpms=("$packages"/*.rpm)
if [[ ${#rpms[@]} -eq 0 ]]; then
  echo "no RPM packages in $packages" >&2
  exit 1
fi

work="$(mktemp -d)"
trap 'gpgconf --homedir "$work/gnupg" --kill all >/dev/null 2>&1 || true; rm -rf "$work"' EXIT
export GNUPGHOME="$work/gnupg"
mkdir -m 700 "$GNUPGHOME"
printf '%s' "$RPM_GPG_PASSPHRASE" >"$work/passphrase"
printf '%s\n' "$RPM_GPG_PRIVATE_KEY" | gpg --batch --quiet --import
fingerprint="$(gpg --batch --with-colons --list-secret-keys | awk -F: '$1 == "fpr" { print $10; exit }')"
if ! gpg --batch --with-colons --show-keys "$published_key" | awk -F: '$1 == "fpr" { print $10 }' | grep -qx "$fingerprint"; then
  echo "the signing key is not the one in $published_key" >&2
  exit 1
fi

# Every package must already carry Flow's signature, or dnf would refuse it
# after trusting the metadata.
rpmkeys --dbpath "$work/rpmdb" --import "$published_key"
arches=()
for package in "${rpms[@]}"; do
  if ! rpmkeys --dbpath "$work/rpmdb" --checksig "$package" | grep -q 'signatures OK'; then
    echo "$(basename "$package") is not signed with Flow's RPM key" >&2
    exit 1
  fi
  arch="$(rpm -qp --qf '%{ARCH}' "$package")"
  echo "$channel $arch: $(rpm -qp --qf '%{NAME} %{VERSION}-%{RELEASE}' "$package") from $(basename "$package")"
  mkdir -p "$site/rpm/$channel/$arch"
  cp "$package" "$site/rpm/$channel/$arch/"
  [[ " ${arches[*]} " == *" $arch "* ]] || arches+=("$arch")
done

for arch in "${arches[@]}"; do
  folder="$site/rpm/$channel/$arch"
  createrepo_c --quiet --baseurl "$download_url" "$folder"
  rm "$folder"/*.rpm
  gpg --batch --yes --pinentry-mode loopback --passphrase-file "$work/passphrase" \
    --local-user "$fingerprint" --armor --detach-sign --output "$folder/repodata/repomd.xml.asc" \
    "$folder/repodata/repomd.xml"
  # Checked against the published key alone, the one users import.
  verify="$work/verify-$arch"
  mkdir -m 700 "$verify"
  gpg --homedir "$verify" --batch --quiet --import "$published_key"
  gpg --homedir "$verify" --batch --quiet --verify "$folder/repodata/repomd.xml.asc" "$folder/repodata/repomd.xml"
  gpgconf --homedir "$verify" --kill all >/dev/null 2>&1 || true
  echo "wrote rpm/$channel/$arch"
done

cp "$published_key" "$site/rpm/flow-rpm.asc"
cp "packaging/rpm/flow-desktop-$channel.repo" "$site/rpm/"
