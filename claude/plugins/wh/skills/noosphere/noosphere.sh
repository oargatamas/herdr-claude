#!/bin/bash
# The rite of annexation: helpers for linking a machine into the noosphere (hc machine add over ssh).
# Only reads this machine's ssh setup and opens ssh connections; it never writes a file and never
# prints a private key.
#
#   noosphere.sh hosts                          Host aliases in ~/.ssh/config (one per line)
#   noosphere.sh key [<target>]                 the public key to authorize there (exit 3: none)
#   noosphere.sh setup <linux|macos|windows> <user> [<port>] [<target>]
#                                               the block to paste on the remote machine, key filled in
#   noosphere.sh fingerprint <target>           the host key fingerprints this side sees (ssh-keyscan)
#   noosphere.sh verify <target> [--accept-new] key login without prompts, then the remote OS;
#                                               --accept-new trusts an unknown host key (after the
#                                               person compared its fingerprint)
#
# <target> is what hc machine add takes: a Host alias, user@host or user@host:port.
# verify exits 0 when connected; otherwise it prints one line "FAIL <reason>: <ssh's message>" with
# reason hostkey-unknown, hostkey-changed, auth, refused, timeout, dns or other, and exits 1.
set -uo pipefail

die() { echo "$*" >&2; exit 2; }

# ssh arguments for a target, turning hc's user@host:port into -p port user@host.
ssh_target() {
  local t=$1
  TARGET_ARGS=()
  if [[ $t =~ ^([^:]+):([0-9]+)$ ]]; then TARGET_ARGS=(-p "${BASH_REMATCH[2]}" "${BASH_REMATCH[1]}")
  else TARGET_ARGS=("$t"); fi
}

valid_key() { [[ $1 =~ ^(ssh-(ed25519|rsa|dss)|ecdsa-sha2-nistp[0-9]+|sk-(ssh-ed25519|ecdsa-sha2-nistp256)@openssh\.com)\ [A-Za-z0-9+/=]+(\ [^\'\"\`\$\\]*)?$ ]]; }

# The public key: the target's IdentityFile when it has a .pub, else ~/.ssh/id_{ed25519,ecdsa,rsa}.pub,
# else the first key the ssh agent holds (1Password, Secretive, the macOS keychain).
public_key() {
  local f line candidates=()
  if [ -n "${1:-}" ]; then
    ssh_target "$1"
    while read -r f; do
      f=${f/#\~/$HOME}; candidates+=("$f.pub")
    done < <(ssh -G "${TARGET_ARGS[@]}" 2>/dev/null | awk '$1=="identityfile"{print $2}')
  fi
  candidates+=("$HOME/.ssh/id_ed25519.pub" "$HOME/.ssh/id_ecdsa.pub" "$HOME/.ssh/id_rsa.pub")
  for f in "${candidates[@]}"; do
    [ -f "$f" ] || continue
    line=$(head -n1 "$f" | tr -d '\r')
    valid_key "$line" && { KEY=$line; KEY_FROM=$f; return 0; }
  done
  while read -r line; do
    valid_key "$line" && { KEY=$line; KEY_FROM="ssh agent"; return 0; }
  done < <(ssh-add -L 2>/dev/null)
  return 3
}

cmd=${1:-}; shift || true
case $cmd in
  hosts)
    [ -f "$HOME/.ssh/config" ] || exit 0
    awk 'tolower($1)=="host"{for(i=2;i<=NF;i++) if($i !~ /[*?!]/) print $i}' "$HOME/.ssh/config" ;;

  key)
    public_key "${1:-}" || { echo "no public key: none in ~/.ssh/id_{ed25519,ecdsa,rsa}.pub, none in the ssh agent" >&2; exit 3; }
    echo "# from $KEY_FROM"
    echo "$KEY" ;;

  setup)
    type=${1:-}; user=${2:-}; port=${3:-22}; target=${4:-}
    [ -n "$type" ] && [ -n "$user" ] || die "usage: noosphere.sh setup <linux|macos|windows> <user> [<port>] [<target>]"
    [[ $user =~ ^[A-Za-z0-9._@\\-]+$ ]] || die "odd user name: $user"
    [[ $port =~ ^[0-9]+$ ]] || die "odd port: $port"
    public_key "$target" || { echo "no public key: make one first (ssh-keygen -t ed25519)" >&2; exit 3; }
    case $type in
      linux) cat <<EOF
# ── Rite of annexation: Linux. Paste in a terminal on that machine, logged in as $user (sudo asks once).
# 1. The SSH server: install, start now and at boot
if command -v apt-get >/dev/null; then sudo apt-get update && sudo apt-get install -y openssh-server
elif command -v dnf >/dev/null; then sudo dnf install -y openssh-server
elif command -v yum >/dev/null; then sudo yum install -y openssh-server
elif command -v pacman >/dev/null; then sudo pacman -S --needed --noconfirm openssh
elif command -v zypper >/dev/null; then sudo zypper --non-interactive install openssh
elif command -v apk >/dev/null; then sudo apk add openssh
fi
if command -v systemctl >/dev/null; then sudo systemctl enable --now ssh 2>/dev/null || sudo systemctl enable --now sshd
elif command -v rc-update >/dev/null; then sudo rc-update add sshd && sudo rc-service sshd start
fi
# 2. Let port $port through a firewall that is on
if command -v ufw >/dev/null && sudo ufw status | grep -q 'Status: active'; then sudo ufw allow $port/tcp; fi
if command -v firewall-cmd >/dev/null && sudo firewall-cmd --state >/dev/null 2>&1; then sudo firewall-cmd --permanent --add-port=$port/tcp && sudo firewall-cmd --reload; fi
# 3. Authorize this key (the public half of it; nothing secret)
mkdir -p ~/.ssh && chmod 700 ~/.ssh
grep -qxF '$KEY' ~/.ssh/authorized_keys 2>/dev/null || echo '$KEY' >> ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys
# 4. Keep hc's terminals running after you log out (systemd)
if command -v loginctl >/dev/null; then sudo loginctl enable-linger -- "\$USER"; fi
# 5. Tell Claude these: the host key fingerprints and the addresses
for f in /etc/ssh/ssh_host_*_key.pub; do ssh-keygen -lf "\$f"; done
hostname -I 2>/dev/null || ip -4 -brief addr 2>/dev/null
EOF
        [ "$port" = 22 ] || echo "# sshd listens on 22 unless its config says otherwise: for $port, set 'Port $port' in /etc/ssh/sshd_config (or forward $port to 22 on the router) and restart it." ;;
      macos) cat <<EOF
# ── Rite of annexation: macOS. Paste in Terminal on that Mac, logged in as $user (sudo asks once).
# 1. Remote Login (the SSH server). If it says Terminal needs Full Disk Access, turn it on instead in
#    System Settings → General → Sharing → Remote Login, then carry on with step 2.
sudo systemsetup -setremotelogin on
# 2. Authorize this key (the public half of it; nothing secret)
mkdir -p ~/.ssh && chmod 700 ~/.ssh
grep -qxF '$KEY' ~/.ssh/authorized_keys 2>/dev/null || echo '$KEY' >> ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys
# 3. Tell Claude these: the host key fingerprints and the address
for f in /etc/ssh/ssh_host_*_key.pub; do ssh-keygen -lf "\$f"; done
ipconfig getifaddr en0 || ipconfig getifaddr en1
# A Mac that sleeps drops its terminals' connection; to keep it awake on power: sudo pmset -c sleep 0
EOF
        [ "$port" = 22 ] || echo "# Remote Login listens on 22: for $port, forward $port to 22 on the router." ;;
      windows) cat <<EOF
# ── Rite of annexation: Windows. Paste in PowerShell opened with "Run as administrator" on that machine.
# 1. OpenSSH Server: install, start now and at boot, open port $port
Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0
Start-Service sshd
Set-Service -Name sshd -StartupType Automatic
if (-not (Get-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' -ErrorAction SilentlyContinue)) { New-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' -DisplayName 'OpenSSH Server (sshd)' -Enabled True -Direction Inbound -Protocol TCP -Action Allow -LocalPort $port }
# 2. Authorize this key for $user (the public half of it; nothing secret). Administrators' keys
#    live in one shared file that only Administrators and SYSTEM may read.
\$User = '$user'; \$Key = '$KEY'
\$admins = Get-LocalGroupMember -SID 'S-1-5-32-544' -ErrorAction SilentlyContinue | ForEach-Object { (\$_.Name -split '\\\\')[-1] }
if (\$admins -contains \$User) {
  \$f = "\$env:ProgramData\\ssh\\administrators_authorized_keys"
  if (-not ((Test-Path \$f) -and (Select-String -Path \$f -SimpleMatch \$Key -Quiet))) { Add-Content -Path \$f -Value \$Key -Encoding ascii }
  icacls.exe \$f /inheritance:r /grant '*S-1-5-32-544:F' /grant '*S-1-5-18:F'
} else {
  \$d = "C:\\Users\\\$User\\.ssh"; New-Item -ItemType Directory -Force -Path \$d | Out-Null
  \$f = "\$d\\authorized_keys"
  if (-not ((Test-Path \$f) -and (Select-String -Path \$f -SimpleMatch \$Key -Quiet))) { Add-Content -Path \$f -Value \$Key -Encoding ascii }
}
# 3. Tell Claude these: the host key fingerprints and the addresses
Get-ChildItem "\$env:ProgramData\\ssh\\ssh_host_*_key.pub" | ForEach-Object { ssh-keygen -lf \$_.FullName }
Get-NetIPAddress -AddressFamily IPv4 | Where-Object IPAddress -notlike '127.*' | Select-Object -ExpandProperty IPAddress
EOF
        [ "$port" = 22 ] || echo "# sshd listens on 22: for $port, set 'Port $port' in \$env:ProgramData\\ssh\\sshd_config and Restart-Service sshd." ;;
      *) die "unknown type: $type (linux, macos or windows)" ;;
    esac ;;

  fingerprint)
    [ -n "${1:-}" ] || die "usage: noosphere.sh fingerprint <target>"
    ssh_target "$1"
    read -r host port < <(ssh -G "${TARGET_ARGS[@]}" 2>/dev/null | awk '$1=="hostname"{h=$2} $1=="port"{p=$2} END{print h, p}')
    [ -n "$host" ] || die "ssh can't resolve $1"
    keys=$(ssh-keyscan -T 10 -p "$port" "$host" 2>/dev/null)
    [ -n "$keys" ] || { echo "no host keys from $host:$port (down, filtered or not an ssh server)"; exit 1; }
    echo "$host:$port"
    ssh-keygen -lf - <<<"$keys" ;;

  verify)
    [ -n "${1:-}" ] || die "usage: noosphere.sh verify <target> [--accept-new]"
    ssh_target "$1"
    hk=yes; [ "${2:-}" = --accept-new ] && hk=accept-new
    # uname answers on Linux and macOS; on Windows the command fails, yet the login worked.
    out=$(ssh -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=$hk "${TARGET_ARGS[@]}" 'uname -srm' 2>&1); rc=$?
    if [ $rc -ne 255 ]; then
      if [ $rc -eq 0 ]; then echo "OK $out"
      else echo "OK windows? (logged in; uname failed: $(printf '%s' "$out" | head -n1))"; fi
      exit 0
    fi
    msg=$(printf '%s' "$out" | grep -v '^\*\*\*\|^@\|^$' | tail -n1)
    case $out in
      *"REMOTE HOST IDENTIFICATION HAS CHANGED"*) reason=hostkey-changed ;;
      *"Host key verification failed"*|*"No "*"host key is known"*) reason=hostkey-unknown ;;
      *"Permission denied"*|*"Too many authentication failures"*) reason=auth ;;
      *"Connection refused"*) reason=refused ;;
      *"timed out"*|*"No route to host"*|*"Network is unreachable"*) reason=timeout ;;
      *"Could not resolve hostname"*|*"nodename nor servname"*) reason=dns ;;
      *) reason=other ;;
    esac
    echo "FAIL $reason: $msg"
    exit 1 ;;

  *) die "usage: noosphere.sh hosts | key [<target>] | setup <linux|macos|windows> <user> [<port>] [<target>] | fingerprint <target> | verify <target> [--accept-new]" ;;
esac
