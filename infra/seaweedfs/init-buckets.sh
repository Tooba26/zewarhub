#!/bin/sh
# Creates the local buckets. Safe to run repeatedly: only "created" and "already exists" count as
# success, and anything else fails the stack start.
set -eu

for bucket in "$S3_BUCKET_PUBLIC" "$S3_BUCKET_PRIVATE" "$S3_BUCKET_QUARANTINE"; do
  output=$(echo "s3.bucket.create -name $bucket" |
    weed shell -master=seaweedfs:9333 -filer=seaweedfs:8888 2>&1) || true
  echo "$output"
  case "$output" in
    *"created bucket $bucket"* | *"bucket $bucket already exists"*) ;;
    *)
      echo "Could not create bucket $bucket" >&2
      exit 1
      ;;
  esac
done
echo "Buckets ready"
