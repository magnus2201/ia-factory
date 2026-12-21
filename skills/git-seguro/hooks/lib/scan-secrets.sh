#!/bin/sh
# Reads a unified diff on stdin and reports added lines that look like secrets.
# Prints "path: line" for each hit and exits 1 if anything was found.

hits=$(
  awk '
    /^\+\+\+ / { path = substr($0, 5); sub(/^b\//, "", path); next }
    /^\+/      { print path ": " substr($0, 2) }
  ' | grep -E \
      -e 're_[A-Za-z0-9]{8}_[A-Za-z0-9]{16,}' \
      -e 'AKIA[0-9A-Z]{16}' \
      -e '(sk|rk)_live_[0-9A-Za-z]{10,}' \
      -e 'gh[pousr]_[A-Za-z0-9]{36}' \
      -e 'github_pat_[A-Za-z0-9_]{40,}' \
      -e 'xox[abprs]-[A-Za-z0-9-]{10,}' \
      -e 'sb_secret_[A-Za-z0-9_-]{16,}' \
      -e 'AIza[0-9A-Za-z_-]{35}' \
      -e 'eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}' \
      -e '-----BEGIN [A-Z ]*PRIVATE KEY-----' \
      -e 'postgres(ql)?://[^:/[:space:]]+:[^@/[:space:]]+@' \
      -e 'process\.env\.[A-Z0-9_]*(KEY|SECRET|TOKEN|PASS)[A-Z0-9_]*[[:space:]]*(\|\||\?\?)[[:space:]]*["'"'"'`][^"'"'"'`]+' \
      -e '[Pp][Aa][Ss][Ss][Ww][Oo][Rr][Dd]["'"'"']?[[:space:]]*[:=][[:space:]]*["'"'"'][^"'"'"'[:space:]]{6,}["'"'"']' \
      -e '[Aa][Pp][Ii]_?[Kk][Ee][Yy]["'"'"']?[[:space:]]*[:=][[:space:]]*["'"'"'][^"'"'"'[:space:]]{12,}["'"'"']' \
      -e '[Ss][Ee][Cc][Rr][Ee][Tt]["'"'"']?[[:space:]]*[:=][[:space:]]*["'"'"'][^"'"'"'[:space:]]{12,}["'"'"']'
)

[ -z "$hits" ] && exit 0

echo "$hits" | cut -c1-160 | sed 's/^/    /'
exit 1
