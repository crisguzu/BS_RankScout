#!/bin/zsh -f
# The same job serves the Mac, private HTTPS and the background collector.
set -eu
setopt pipefail
umask 077
cd "${0:A:h}"
export PATH="/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin"
label=local.brawl.ranked-coach
domain="gui/$UID"
agent="$HOME/Library/LaunchAgents/$label.plist"
url=http://127.0.0.1:8768
keyfile=ranked-local/supercell.token
live_status() {
  /usr/bin/curl --noproxy '*' -fs --max-time 3 "$url/api/status"
}
save_key() {
  if [[ -t 0 ]]; then
    local secret
    read -rs 'secret?Supercell key for this Mac (hidden): '
    print
    print -r -- "$secret" | node coach-key.js
    unset secret
  else
    node coach-key.js
  fi
}
install_agent() {
  if [[ -e "$agent" ]]; then return; fi
  mkdir -p "$HOME/Library/LaunchAgents"
  node -e '
    const root=process.cwd()
    console.log(JSON.stringify({Label:"local.brawl.ranked-coach",
      ProgramArguments:[process.execPath,root+"/server.js","--saved"],WorkingDirectory:root,
      RunAtLoad:true,KeepAlive:true,ThrottleInterval:30,StandardErrorPath:root+"/ranked-local/errors.log",
      StandardOutPath:root+"/ranked-local/site.log",Umask:63}))
  ' | /usr/bin/plutil -convert xml1 -o "$agent" -
  chmod 600 "$agent"
}
case "${1:-start}" in
  run) exec node server.js --saved ;;
  supervise)
    install_agent
    [[ "$(/usr/bin/plutil -extract Label raw -o - "$agent")" == "$label" &&
       "$(/usr/bin/plutil -extract ProgramArguments.1 raw -o - "$agent")" == "$PWD/server.js" &&
       "$(/usr/bin/plutil -extract ProgramArguments.2 raw -o - "$agent")" == "--saved" ]] ||
      { print "Unexpected Coach login job. No change made."; exit 1; }
    /usr/bin/plutil -replace KeepAlive -bool true "$agent"
    /usr/bin/plutil -replace ThrottleInterval -integer 30 "$agent"
    /usr/bin/plutil -lint "$agent"
    if /bin/launchctl print "$domain/$label" >/dev/null 2>&1; then
      /bin/launchctl bootout "$domain/$label"
      for attempt in {1..20}; do
        if ! live_status >/dev/null; then break; fi
        sleep 0.5
      done
    fi
    /bin/launchctl bootstrap "$domain" "$agent"
    for attempt in {1..20}; do
      if live_status >/dev/null; then print "Coach supervision enabled."; exit 0; fi
      sleep 1
    done
    print "Coach has not responded yet. Check ./Coach.command status."
    exit 1 ;;
  stop) /bin/launchctl bootout "$domain/$label"; exit 0 ;;
  status)
    if ! live_status | node -e '
      const {state:s}=JSON.parse(require("node:fs").readFileSync(0,"utf8")||"{}")
      if(!s)process.exit(1)
      console.log(s.message)
      if(s.checkedAt)console.log("Last battle log check",new Date(s.checkedAt).toLocaleString())
      if(s.nextAt)console.log("Next check",new Date(s.nextAt).toLocaleString())
      if(s.coverage)console.log("Recent battles",s.coverage.received,"· window",s.continuity||"pending","· possible gaps",s.coverage.gaps||0)
      if(s.copyErrors?.length)console.log("Retrying",s.copyErrors.join(", "))
    '; then
      print 'The live site is unavailable. Run ./Coach.command to start it.'
      exit 1
    fi
    exit 0 ;;
  forget)
    if /bin/launchctl print "$domain/$label" >/dev/null 2>&1; then
      /bin/launchctl bootout "$domain/$label"
    fi
    node -e 'const fs=require("node:fs"); for(const f of process.argv.slice(1)) fs.rmSync(f,{force:true})' "$keyfile" "$agent"
    print 'Removed the local key file and login job. Revoke the key separately at Supercell.'
    exit 0 ;;
  save) save_key ;;
  start)
    if [[ ! -f "$keyfile" ]] && ! live_status >/dev/null; then save_key; fi ;;
  *) print 'Use start, save, status, supervise, stop or forget.';exit 2 ;;
esac
if ! live_status >/dev/null; then
  if /bin/launchctl print "$domain/$label" >/dev/null 2>&1; then
    /bin/launchctl kickstart "$domain/$label"
  else
    if /usr/sbin/lsof -nP -iTCP:8768 -sTCP:LISTEN >/dev/null 2>&1; then
      print 'Port 8768 is already occupied. No second collector started.'
      exit 1
    fi
    install_agent
    /bin/launchctl bootstrap "$domain" "$agent"
  fi
fi
for attempt in {1..15}; do
  if live_status >/dev/null; then
    print "Coach is running at $url/"
    if [[ "${1:-start}" == save ]]; then print 'The running collector picks up a changed key on its next check.'; fi
    if [[ -z "${SSH_CONNECTION:-}" ]]; then /usr/bin/open "$url/"; fi
    exit 0
  fi
  sleep 1
done
print 'No response yet. Check ranked-local/errors.log and ./Coach.command status.'
exit 1
