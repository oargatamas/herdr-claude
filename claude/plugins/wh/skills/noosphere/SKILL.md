---
name: noosphere
description: Link a new remote machine into Herdr over SSH (hc machine add), step by step - asks what kind of machine it is (Linux, macOS, Windows with OpenSSH Server, or another reached through a command such as WSL, fly or docker), checks this side's SSH key, prints the copy-paste block that sets up the remote side (SSH server, this machine's public key in authorized_keys, linger on systemd Linux), then verifies the key login and registers the machine with hc, ready for a remote space. Use when the user says "noosphere", "annex" or "rite of annexation", or asks to "add a machine to herdr", "add a remote machine", "add a server" or "add a VPS", "connect herdr over ssh", "register a machine", or "set up a remote machine for herdr/hc".
---

# Rite of annexation: link a machine into the noosphere

Herdr reaches other machines through herdr-core: `hc machine add <target>` over ssh (or `--via <cmd>`),
after which `herdr-app do space.new --machine <name> --folder <dir>` opens spaces there. This rite
gets a new machine that far. The person runs everything on the remote side by pasting; you run only
local checks, ssh probes and `hc`.

`<base>` is this skill's folder (the "Base directory" shown when the skill loads):

```sh
<base>/noosphere.sh hosts                    # Host aliases in ~/.ssh/config
<base>/noosphere.sh key [<target>]           # the public key that will be authorized (exit 3: none)
<base>/noosphere.sh setup <linux|macos|windows> <user> [<port>] [<target>]   # the remote block
<base>/noosphere.sh fingerprint <target>     # host key fingerprints as this side sees them
<base>/noosphere.sh verify <target> [--accept-new]   # OK <uname> | FAIL <reason>: <message>
```

`<target>` is anything `hc machine add` takes: a Host alias from `~/.ssh/config`, `user@host` or
`user@host:port`. Never print, copy or move a private key; the script only ever reads `.pub` files and
the agent's public keys.

## 1. Ask what is being annexed

Run `hc machine ls` first: if the machine is already there, say so and stop (or go to step 5 if it
shows `needs_login`). Then ask with one AskUserQuestion, header "Machine":

- **Linux**: a server, VPS, Raspberry Pi or desktop (Debian/Ubuntu, Fedora/RHEL, Arch, openSUSE,
  Alpine: the block finds the package manager itself).
- **macOS**: another Mac (Remote Login).
- **Windows**: OpenSSH Server on Windows 10/11 or Server.
- **Other, through a command**: no ssh server of its own, reached by a command that runs a shell line
  there (WSL on this Windows machine, `fly ssh console`, `docker exec -i`, `kubectl exec -i`): skip to
  [Through a command](#through-a-command).

Then ask in plain text (one message) for what you don't have yet: the address (IP or host name, or
an existing Host alias: offer the ones `noosphere.sh hosts` lists), the user there, the port when
it isn't 22, and the name to call it in Herdr (default: the host's first label). Build the target
from that: `user@host`, or `user@host:port`.

## 2. Check this side

`noosphere.sh key <target>`. On exit 3 there is no key: ask whether to make one with
`ssh-keygen -t ed25519 -N '' -f ~/.ssh/id_ed25519` (no passphrase, so hc can use it unattended), or
whether they'd rather run `ssh-keygen -t ed25519` in a terminal themselves for one with a passphrase
(then `ssh-add --apple-use-keychain ~/.ssh/id_ed25519` on macOS, so the agent holds it). Don't
overwrite an existing key file.

Offer a `~/.ssh/config` entry when the target has a port or a user that would otherwise have to be
repeated, and append it only on a yes (show it first):

```
Host <name>
  HostName <host>
  User <user>
  Port <port>
  ServerAliveInterval 30
```

With it, the target is just `<name>` from then on, for ssh and hc alike.

A machine already reachable (a VPS that was given the key when it was created) needs no setup: run
`noosphere.sh verify <target>` once now, and if it says `OK`, go straight to step 5.

## 3. The remote side, by copy-paste

`noosphere.sh setup <type> <user> [<port>] [<target>]` prints the block with this machine's public key
filled in. Show it to the person in one fenced block (`sh` for Linux and macOS, `powershell` for
Windows), unchanged, and say where to paste it:

- **Linux**: a terminal on that machine as that user (sudo asks once). It installs and starts the ssh
  server, opens the port in ufw or firewalld when one is on, adds the key with the right permissions,
  runs `loginctl enable-linger` so hc's terminals outlive the login, and prints the host key
  fingerprints and addresses.
- **macOS**: Terminal on that Mac. If `systemsetup` asks for Full Disk Access, Remote Login can be
  turned on in System Settings → General → Sharing instead.
- **Windows**: PowerShell "Run as administrator". An administrator's key goes into
  `C:\ProgramData\ssh\administrators_authorized_keys` (a user's own `authorized_keys` is ignored for
  administrators), the block handles both.

Ask them to tell you when it has run, and to paste the fingerprint lines it printed at the end. Wait for
that; don't poll the machine meanwhile.

## 4. Verify

`noosphere.sh verify <target>`:

- `OK <uname>`: logged in with the key, no prompts. `OK windows? …` means it logged in but `uname`
  isn't there: expected for Windows.
- `FAIL hostkey-unknown`: first contact. Run `noosphere.sh fingerprint <target>` and compare its
  SHA256 lines with what the remote block printed. If one matches, say so and run
  `noosphere.sh verify <target> --accept-new` (it records the host key in `~/.ssh/known_hosts`). If
  none matches, or they have nothing to compare with, stop and say why: something else answers at that
  address. Don't accept the key on a guess.
- `FAIL hostkey-changed`: the machine was reinstalled, or it is not the same machine. Don't touch
  `known_hosts` yourself; tell them to check it, then remove the old line with
  `ssh-keygen -R <host>` (with `[host]:port` for a port) if they are sure.
- `FAIL auth`: the key was not accepted: the block wasn't run as that user, the user name is wrong,
  or the permissions are off (Linux/macOS: `~/.ssh` 700, `authorized_keys` 600, the home not group
  writable; Windows: an admin's key in the wrong file). Point at the likely one and verify again after
  they fix it.
- `FAIL refused`: no ssh server listens on that port (not started, another port).
- `FAIL timeout`: the address is unreachable from here: wrong IP, a firewall or security group
  (cloud VPS), the machine asleep, or a private address from outside its network (a VPN or Tailscale
  may be needed).
- `FAIL dns`: the host name doesn't resolve; use the IP or fix the name.

Loop between 3 and 4 until it says `OK`, or the person stops.

## 5. Register

Copying hc to the machine is a change there: `hc machine add` asks first in a terminal, and from
here (no terminal) it needs `--install` to do it. Ask the person once ("hc copies itself to `<name>`
if it has none or an old one: OK?"), then:

```sh
hc machine add <target> --name <name> [--install]
hc machine ls
```

Report the machine's line from `hc machine ls`. If it says `needs_login`, the ssh login wanted a
password or code: ask them to run `! hc machine login <name>`. If it shows `! stops at logout`,
lingering couldn't be enabled: give them `sudo loginctl enable-linger -- <user>` to run there once.
If `hc machine add` fails, show its message as it is; don't retry with other flags on a guess.

Then offer the first space there, asking for the folder:

```sh
herdr-app do space.new --name "<name>" --machine <name> --folder <dir on that machine>
```

## Through a command

No setup block: the command must already work by hand and pass bytes both ways without asking
anything. Ask for it and a name, then try it:

```sh
<cmd> 'uname -srm'     # e.g. fly ssh console -a app --pty=false -C 'uname -srm'
```

When that prints the system, ask about copying hc there (as in step 5) and register:

```sh
hc machine add --via '<cmd>' --name <name> [--install]
```

On Windows, WSL on that same machine is `--via 'wsl.exe -d Ubuntu -e sh -c' --name wsl`; WSL on
another Windows machine is usually simpler as that machine's Windows (OpenSSH) or as a Linux with
its own sshd. Then `hc machine ls` and the space, as in step 5.
