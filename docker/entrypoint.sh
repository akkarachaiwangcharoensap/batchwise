#!/bin/sh
set -eu
python /app/docker/initialize.py
exec "$@"
