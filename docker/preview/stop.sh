#!/bin/sh
docker stop -t 2 "${PREVIEW_NAME:-techlake-preview}"
