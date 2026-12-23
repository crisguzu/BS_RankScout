#!/bin/zsh -f
set -eu
umask 077
cd "${0:A:h}"
export PATH="/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:$PATH"
# Older instructions piped a token here even if Coach was already running.
# Reuse the managed collector and leave its key untouched.
if [[ "${1:-}" != --once ]]; then
  if [[ -f ranked-local/supercell.token ]] || /usr/bin/curl --noproxy '*' -fs --max-time 2 http://127.0.0.1:8768/api/status >/dev/null; then
    exec ./Coach.command start
  fi
fi
if /usr/sbin/lsof -nP -iTCP:8768 -sTCP:LISTEN >/dev/null 2>&1; then
  print 'Port 8768 is in use. Check ./Coach.command status. No second collector started.'
  exit 1
fi
if [[ -t 0 ]]; then
  read -rs 'private_key?One session only. Supercell token (hidden, Return for offline mode): '
  print
  print -r -- "$private_key" | node server.js
else
  exec node server.js
fi
