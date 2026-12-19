#!/usr/bin/env bash
# Upload one encrypted backup file under each object key in a list
# (docs/runbooks/database-backup.md). Used by db-backup and by
# db-backup-synthetic, so the synthetic test exercises the real upload.
#
#   db-backup-upload.sh <file> <keys file, one key a line>
#
# Needs BACKUP_S3_ENDPOINT, BACKUP_S3_BUCKET and the AWS_* credentials.
#
# The credential can overwrite and delete in its bucket, so this script
# is what prevents an overwrite: a key that already exists stops the run,
# as does any answer other than "not found". After each upload the stored
# size is read back. It never deletes and never lists.
set -euo pipefail

file=${1:?file}
keys=${2:?keys file}
: "${BACKUP_S3_ENDPOINT:?}" "${BACKUP_S3_BUCKET:?}"

# Cloudflare R2 uses the region "auto". A Backblaze B2 endpoint
# (https://s3.<region>.backblazeb2.com) carries its own region.
region=$(echo "$BACKUP_S3_ENDPOINT" | sed -nE 's#^https://s3\.([a-z0-9-]+)\.backblazeb2\.com/?$#\1#p')
export AWS_DEFAULT_REGION="${region:-${BACKUP_S3_REGION:-auto}}"
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required
export AWS_RESPONSE_CHECKSUM_VALIDATION=when_required

# Cloudflare R2 keys have a fixed shape, and R2 answers a malformed one
# with a bare "400 Bad Request". Say what is wrong instead. Lengths only:
# no part of either value is printed.
case "$BACKUP_S3_ENDPOINT" in
  *.r2.cloudflarestorage.com*)
    if ! [[ "${AWS_ACCESS_KEY_ID:-}" =~ ^[0-9a-f]{32}$ ]]; then
      echo "::error::BACKUP_S3_ACCESS_KEY_ID is ${#AWS_ACCESS_KEY_ID} characters or has other characters; an R2 Access Key ID is 32 lowercase hex characters. Check for the wrong value, spaces or a line break."
      exit 2
    fi
    if ! [[ "${AWS_SECRET_ACCESS_KEY:-}" =~ ^[0-9a-f]{64}$ ]]; then
      echo "::error::BACKUP_S3_SECRET_ACCESS_KEY is ${#AWS_SECRET_ACCESS_KEY} characters or has other characters; an R2 Secret Access Key is 64 lowercase hex characters. Check for the wrong value, spaces or a line break."
      exit 2
    fi
    ;;
esac

size=$(wc -c < "$file" | tr -d ' ')
if command -v sha256sum > /dev/null; then
  sha=$(sha256sum "$file" | cut -d' ' -f1)
else
  sha=$(shasum -a 256 "$file" | cut -d' ' -f1)
fi

head_object() {
  aws s3api head-object --bucket "$BACKUP_S3_BUCKET" --key "$1" \
    --endpoint-url "$BACKUP_S3_ENDPOINT" "${@:2}"
}

while read -r key; do
  [ -n "$key" ] || continue
  if head_object "$key" > /dev/null 2> head.err; then
    echo "::error::$key already exists; refusing to overwrite it."
    exit 3
  elif ! grep -qE '\(404\)|Not Found' head.err; then
    echo "::error::could not check whether $key exists."
    cat head.err
    exit 1
  fi
  aws s3 cp "$file" "s3://$BACKUP_S3_BUCKET/$key" \
    --endpoint-url "$BACKUP_S3_ENDPOINT" --only-show-errors \
    --metadata "sha256=$sha"
  stored=$(head_object "$key" --query ContentLength --output text)
  if [ "$stored" != "$size" ]; then
    echo "::error::$key is $stored bytes in the bucket, $size here."
    exit 1
  fi
  echo "stored: $key ($stored bytes)"
done < "$keys"
