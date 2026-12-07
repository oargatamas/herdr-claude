#!/bin/bash
# The Exterminatus: survey what lies unused on this machine (git worktrees, containers, test
# databases, ssh links, orphaned processes, /background-dev and /qa-switch leftovers) and purge
# only what the person has sanctioned.
# The survey commands only read; the purge commands each act on one thing the person confirmed
# and check again, right before acting, that it is not in use.
#
#   exterminatus.sh survey [<root>...]          every section below, each under a "## <name>" line
#   exterminatus.sh sanctified                  what is in use: paths and pids that are never purged
#   exterminatus.sh worktrees [<root>...]       linked git worktrees and <repo>/.claude/worktrees/*
#   exterminatus.sh containers                  docker/podman: stopped containers, database
#                                               containers, dangling volumes and images, build cache
#   exterminatus.sh databases                   test databases in local postgres / mysql (if present)
#   exterminatus.sh ssh                         ssh control sockets and detached ssh processes
#   exterminatus.sh processes                   orphaned dev processes (language servers, dev
#                                               servers, MCP servers, Claude leftovers, daemons)
#   exterminatus.sh leftovers [<root>...]       what the /background-dev and /qa-switch commands
#                                               leave (repos with .claude/commands/background-dev.md
#                                               or qa-switch.md): wt-specs-* containers, mc_test_*
#                                               databases, /tmp/wt-specs.sh, qa-switch state and stashes
#
#   exterminatus.sh purge worktree <path> [--force] [--delete-branch]
#        git worktree remove; the branch is kept unless --delete-branch (git branch -d: only
#        when merged). Refuses a worktree in use, and one with uncommitted changes, unpushed
#        commits or commits on no branch unless --force.
#   exterminatus.sh purge folder <path>         rm -rf a <repo>/.claude/worktrees/* folder that
#                                               git doesn't know as a worktree (not in use)
#   exterminatus.sh purge prune <repo>          git worktree prune (forget worktrees whose folder is gone)
#   exterminatus.sh purge pid <pid>... [--kill] SIGTERM (then SIGKILL with --kill) to processes not
#                                               belonging to a live hc terminal or herdr-core
#   exterminatus.sh purge specs-container <name> docker rm -f a wt-specs-* container whose worktree
#                                               is gone or not in use
#   exterminatus.sh purge specs-db <repo> <db>  drop a mc_test_* database (and its _mv companion) on
#                                               <repo>'s compose mysql when its worktree is gone or
#                                               not in use, and the worktree's db-prepared sentinel
#
# <root>: where to look for repositories (default: those of ~/Projects ~/projects ~/src ~/code
# ~/dev ~/work ~/repos ~/git ~/Developer ~/workspace that exist), searched 4 levels deep.
# Output is tab-separated with a header line, for the skill to turn into a table.
# Sizes are in MB, ages in days. Containers etc. sections print "# skipped: <why>" when the tool
# is missing.
set -uo pipefail

die() { echo "exterminatus: $*" >&2; exit 2; }
D="$HOME/.local/share/herdr-claude"
TMP=$(mktemp -d "${TMPDIR:-/tmp}/exterminatus.XXXXXX") || die "no temp dir"
trap 'rm -rf "$TMP"' EXIT

now=$(date +%s)
days_since() { [ -n "${1:-}" ] && [ "$1" -gt 0 ] 2>/dev/null && echo $(( (now - $1) / 86400 )) || echo "?"; }
mtime() { stat -f %m "$1" 2>/dev/null || stat -c %Y "$1" 2>/dev/null || echo 0; }
inode() { stat -f %d:%i "$1" 2>/dev/null || stat -c %d:%i "$1" 2>/dev/null; }
# macOS volumes are usually case-insensitive: ~/Projects and ~/projects are one folder.
NOCASE=0; [ "$(uname)" = Darwin ] && NOCASE=1
# Runs a command, killing it after <secs> (macOS has no timeout(1)).
with_timeout() {
  local secs=$1; shift
  "$@" & local pid=$!
  ( sleep "$secs"; kill "$pid" 2>/dev/null ) & local watcher=$!
  wait "$pid" 2>/dev/null; local rc=$?
  kill "$watcher" 2>/dev/null; wait "$watcher" 2>/dev/null
  return $rc
}
size_mb() { du -sk "$1" 2>/dev/null | awk '{printf "%d", $1/1024}'; }

# ── What is in use ───────────────────────────────────────────────────────────────────────────
# $TMP/paths: one "path<TAB>why" per line; $TMP/pids: protected pids (live hc terminals and all
# their descendants, herdr-core and its children: hc's own ssh links).
sanctify() {
  [ -f "$TMP/paths" ] && return 0
  : >"$TMP/paths"; : >"$TMP/roots"
  ps -axo pid=,ppid= >"$TMP/ps" 2>/dev/null
  if command -v hc >/dev/null 2>&1; then
    local t j
    for t in $(hc ls --json 2>/dev/null | jq -r '.terminals[]? | select(.address | contains("/") | not) | .address'); do
      j=$(hc get "$t" --json 2>/dev/null) || continue
      jq -r --arg t "$t" '[.cwd, .foreground.cwd, .labels["hc-worker.worktree"]][] | select(. != null and . != "")
        | "\(.)\thc terminal \($t)"' <<<"$j" >>"$TMP/paths"
      jq -r '.pid, .foreground.pid | select(. != null)' <<<"$j" >>"$TMP/roots"
    done
  fi
  pgrep -f herdr-core >>"$TMP/roots" 2>/dev/null
  local id rest clone
  clone=$(cat "$D/repo" 2>/dev/null)
  if [ -f "$D/augment-skulls" ] && [ -n "$clone" ]; then
    while IFS=$'\t' read -r id rest; do
      [ -n "$id" ] && printf '%s\taugment skull %s\n' "$clone/.claude/worktrees/augment-$id" "$id" >>"$TMP/paths"
    done <"$D/augment-skulls"
  fi
  [ -d "$D/augment" ] && printf '%s\tthe augment branch worktree (wh:augment)\n' "$D/augment" >>"$TMP/paths"
  # Every process's working folder: Claude sessions outside Herdr, editors, shells, servers.
  lsof -nP -d cwd -Fpcn 2>/dev/null | awk '
    /^p/ {pid=substr($0,2)} /^c/ {cmd=substr($0,2); if (cmd ~ /^[0-9]+\.[0-9]+\.[0-9]+$/) cmd="claude " cmd}
    /^n/ {p=substr($0,2); if (p != "/" && p != ENVIRON["HOME"]) print p "\t" cmd " (pid " pid ")"}' >>"$TMP/paths"
  awk 'NR == FNR { kids[$2] = kids[$2] " " $1; next }
    { q[++n] = $1 }
    END { while (i < n) { p = q[++i]; if (p == "" || seen[p]++) continue; print p
            m = split(kids[p], k, " "); for (x = 1; x <= m; x++) q[++n] = k[x] } }' "$TMP/ps" "$TMP/roots" >"$TMP/pids"
}

# Why a path is in use: the first entry at or inside it ("" when none).
in_use() {
  awk -F'\t' -v p="$1" -v nc="$NOCASE" 'BEGIN { if (nc) p = tolower(p) }
    { q = nc ? tolower($1) : $1 } q == p || index(q, p "/") == 1 {print $2; exit}' "$TMP/paths"
}
protected_pid() { grep -qx "$1" "$TMP/pids"; }

cmd_sanctified() {
  sanctify
  echo -e "path\twhy"
  # Only folders where work lives (not the system's and apps' own).
  awk -F'\t' -v h="$HOME" '!seen[$1]++ && index($1, h "/") == 1 && index($1, h "/Library/") != 1' "$TMP/paths" | sort
  echo -e "\npids of live hc terminals, their children and herdr-core: $(sort -un "$TMP/pids" | tr '\n' ' ')"
}

# ── Worktrees ────────────────────────────────────────────────────────────────────────────────
default_roots() {
  local r
  for r in Projects projects src code dev work repos git Developer workspace; do
    [ -d "$HOME/$r" ] && echo "$HOME/$r"
  done
  [ -f "$D/repo" ] && cat "$D/repo"
}

find_repos() {
  # Main clones: a .git directory (a linked worktree has a .git file and is found through its repo),
  # each once even when two roots are the same folder.
  find "$@" -maxdepth 5 \( -name node_modules -o -name .venv -o -name venv -o -name vendor -o -name Library \
      -o -name target -o -name build -o -name dist -o -name .cache -o -path '*/.claude/worktrees' \) -prune \
      -o -type d -name .git -print 2>/dev/null | sed 's#/\.git$##' |
    while read -r r; do printf '%s\t%s\n' "$(inode "$r/.git")" "$r"; done | awk -F'\t' '!seen[$1]++ {print $2}'
}

# The main clones under <root>... (or the default roots), found once into $TMP/repos.
repos() {
  [ -f "$TMP/repos" ] && return 0
  local roots=("$@") line
  [ ${#roots[@]} -gt 0 ] || while read -r line; do roots+=("$line"); done < <(default_roots |
    while read -r r; do printf '%s\t%s\n' "$(inode "$r")" "$r"; done | awk -F'\t' '!seen[$1]++ {print $2}')
  [ ${#roots[@]} -gt 0 ] || return 1
  find_repos "${roots[@]}" >"$TMP/repos"
}

worktree_row() {  # <repo> <path> <branch-ref or ""> <detached 0/1> <prunable 0/1>
  local repo=$1 wt=$2 ref=$3 det=$4 prunable=$5 branch why size age dirty unpushed lost gd
  branch=${ref#refs/heads/}; [ "$det" = 1 ] && branch="(detached)"
  if [ "$prunable" = 1 ] || [ ! -d "$wt" ]; then
    printf '%s\t%s\t%s\t-\t-\t-\t-\t-\tstale\tfolder gone: git worktree prune\n' "$wt" "$repo" "$branch"; return
  fi
  why=$(in_use "$wt")
  size="-"; [ -z "$why" ] && size=$(size_mb "$wt")   # du is slow on big trees: only for candidates
  gd=$(git -C "$wt" rev-parse --git-dir 2>/dev/null)
  age=$(days_since "$(for f in "$gd/index" "$gd/logs/HEAD" "$gd/HEAD"; do mtime "$f"; done | sort -n | tail -1)")
  dirty=$(git -C "$wt" status --porcelain 2>/dev/null | wc -l | tr -d ' ')
  unpushed=$(git -C "$wt" rev-list --count HEAD --not --remotes 2>/dev/null || echo "?")
  # Commits that are on no branch and no remote: lost when a detached worktree goes.
  lost=0
  [ "$det" = 1 ] && lost=$(git -C "$wt" rev-list --count HEAD --not --remotes --branches 2>/dev/null || echo "?")
  local state=unused note=""
  [ -n "$why" ] && { state="IN USE"; note="$why"; }
  if [ "$state" = unused ]; then
    [ "$dirty" != 0 ] && note="${note:+$note; }$dirty uncommitted"
    [ "$unpushed" != 0 ] && note="${note:+$note; }$unpushed unpushed"
    [ "$lost" != 0 ] && note="${note:+$note; }$lost on no branch"
    [ -z "$note" ] && note="clean, all pushed"
  fi
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$wt" "$repo" "$branch" "$size" "$age" "$dirty" "$unpushed" "$lost" "$state" "$note"
}

cmd_worktrees() {
  sanctify
  local repo line path ref det prunable
  repos "$@" || { echo "# skipped: no folder to search (pass <root>)"; return; }
  echo -e "path\trepo\tbranch\tsize_mb\tage_days\tuncommitted\tunpushed\ton_no_branch\tstate\twhy"
  : >"$TMP/known"
  while read -r repo; do
    [ -n "$repo" ] || continue
    path=""; ref=""; det=0; prunable=0; local n=0
    while IFS= read -r line; do
      case $line in
        "worktree "*) path=${line#worktree }; ref=""; det=0; prunable=0; n=$((n + 1)) ;;
        "branch "*) ref=${line#branch } ;;
        detached) det=1 ;;
        prunable*) prunable=1 ;;
        "")
          # The first entry is the main clone (or the bare repo itself): never a candidate.
          if [ -n "$path" ] && [ "$n" -gt 1 ]; then
            inode "$path" >>"$TMP/known"
            worktree_row "$repo" "$path" "$ref" "$det" "$prunable"
          fi
          path="" ;;
      esac
    done < <(git -C "$repo" worktree list --porcelain 2>/dev/null; echo)
    # Folders in .claude/worktrees that git no longer knows (a removed worktree's leftovers).
    if [ -d "$repo/.claude/worktrees" ]; then
      for path in "$repo"/.claude/worktrees/*/; do
        [ -d "$path" ] || continue
        path=${path%/}
        grep -qxF "$(inode "$path")" "$TMP/known" && continue
        local why; why=$(in_use "$path")
        printf '%s\t%s\t-\t%s\t%s\t-\t-\t-\t%s\t%s\n' "$path" "$repo" "$([ -n "$why" ] && echo - || size_mb "$path")" "$(days_since "$(mtime "$path")")" \
          "$([ -n "$why" ] && echo "IN USE" || echo orphan-folder)" "${why:-not a git worktree any more: leftover folder}"
      done
    fi
  done <"$TMP/repos"
}

# ── Containers ───────────────────────────────────────────────────────────────────────────────
DB_IMAGES='postgres|postgis|mysql|mariadb|mongo|redis|valkey|elasticsearch|opensearch|clickhouse|cassandra|scylla|mssql|sqlserver|oracle|couchdb|cockroach|neo4j|influxdb|timescale|localstack|rabbitmq|kafka|zookeeper|minio|dynamodb|memcached|keycloak|supabase'

cmd_containers() {
  sanctify
  local engine=""
  for e in docker podman nerdctl; do command -v $e >/dev/null 2>&1 && { engine=$e; break; }; done
  [ -n "$engine" ] || { echo "# skipped: no docker, podman or nerdctl"; return; }
  if ! $engine info >/dev/null 2>&1; then
    echo "# skipped: $engine is installed but its engine isn't running (Docker Desktop, colima, OrbStack or podman machine stopped)"; return
  fi
  echo "# engine: $engine"
  echo "### usage"
  $engine system df 2>/dev/null
  echo "### containers"
  echo -e "id\tname\timage\tstate\tstatus\tsize\tdatabase\tcompose_project\tproject_dir\twhy"
  $engine ps -a -s --format '{{.ID}}\t{{.Names}}\t{{.Image}}\t{{.State}}\t{{.Status}}\t{{.Size}}\t{{.Label "com.docker.compose.project"}}\t{{.Label "com.docker.compose.project.working_dir"}}' 2>/dev/null |
  while IFS=$'\t' read -r id name image state status size proj dir; do
    local db=no why=""
    echo "$image" | grep -qiE "$DB_IMAGES" && db=yes
    [ "$state" != running ] && why="stopped"
    if [ -n "$dir" ] && [ ! -d "$dir" ]; then why="${why:+$why; }its compose folder is gone"
    elif [ -n "$dir" ]; then
      local top use; top=$(git -C "$dir" rev-parse --show-toplevel 2>/dev/null || echo "$dir"); use=$(in_use "$top")
      [ -n "$use" ] && why="${why:+$why; }its project is in use ($use)"
    fi
    [ "$db" = yes ] && echo "$name $proj" | grep -qiE 'test|tmp|scratch|e2e|ci' && why="${why:+$why; }test database"
    [ -z "$why" ] && why="running"
    printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$id" "$name" "$image" "$state" "$status" "${size%% (*}" "$db" "${proj:--}" "${dir:--}" "$why"
  done
  echo "### dangling volumes (no container uses them)"
  echo -e "name\tsize\tcompose_project\twhy"
  $engine volume ls -q -f dangling=true 2>/dev/null >"$TMP/dangling"
  $engine system df -v --format '{{json .Volumes}}' 2>/dev/null |
    jq -r --rawfile d "$TMP/dangling" '($d | split("\n")) as $dv | .[]? | select(.Name as $n | $dv | index($n))
      | [.Name, .Size, ((.Labels // "") | capture("com\\.docker\\.compose\\.project=(?<p>[^,]+)").p // "-"),
         (if (.Name | test("^[0-9a-f]{64}$")) then "anonymous, no container" else "named, no container (may hold a database)" end)] | @tsv'
  echo "### dangling images (untagged, no container)"
  echo -e "id\tcreated\tsize"
  $engine images -f dangling=true --format '{{.ID}}\t{{.CreatedSince}}\t{{.Size}}' 2>/dev/null >"$TMP/imgs"
  head -15 "$TMP/imgs"
  [ "$(wc -l <"$TMP/imgs")" -gt 15 ] && echo "# … $(( $(wc -l <"$TMP/imgs") - 15 )) more: $engine image prune removes them all"
  return 0
}

# ── Local databases ──────────────────────────────────────────────────────────────────────────
TEST_DB='(^|_|-)(test|tests|testing|tmp|temp|e2e|ci|spec)(_|-|$|[0-9])|^test'

cmd_databases() {
  local any=0
  if command -v psql >/dev/null 2>&1; then
    any=1
    echo "### postgres (local, psql)"
    echo -e "database\tsize\twhy"
    if PGCONNECT_TIMEOUT=3 psql -X -At -d postgres -c 'select 1' >/dev/null 2>&1; then
      PGCONNECT_TIMEOUT=3 psql -X -At -F $'\t' -d postgres -c \
        "select datname, pg_size_pretty(pg_database_size(datname)) from pg_database where not datistemplate and datname <> 'postgres' order by pg_database_size(datname) desc" 2>/dev/null |
        while IFS=$'\t' read -r db size; do
          echo "$db" | grep -qiE "$TEST_DB" && printf '%s\t%s\ttest database by its name\n' "$db" "$size"
        done
    else
      echo "# skipped: no local postgres answers (psql without arguments)"
    fi
  fi
  if command -v mysql >/dev/null 2>&1; then
    any=1
    echo "### mysql (local)"
    echo -e "database\tsize\twhy"
    if mysql --connect-timeout=3 -e 'select 1' >/dev/null 2>&1; then
      mysql --connect-timeout=3 -N -B -e "select table_schema, concat(round(sum(data_length+index_length)/1048576), ' MB')
        from information_schema.tables group by table_schema" 2>/dev/null |
        while IFS=$'\t' read -r db size; do
          echo "$db" | grep -qiE "$TEST_DB" && printf '%s\t%s\ttest database by its name\n' "$db" "$size"
        done
    else
      echo "# skipped: no local mysql answers without a password"
    fi
  fi
  [ "$any" = 1 ] || echo "# skipped: no psql or mysql here (databases in containers are under containers)"
}

# ── ssh ──────────────────────────────────────────────────────────────────────────────────────
cmd_ssh() {
  sanctify
  echo "### control sockets"
  echo -e "socket\tage_days\talive\twhy"
  # Where ControlPath puts them: ~/.ssh, and the folders ControlPath names in ~/.ssh/config.
  local dirs=("$HOME/.ssh") c
  while read -r c; do
    c=${c/#\~/$HOME}; c=$(dirname "$c")
    [[ $c == *%* ]] || [ ! -d "$c" ] || dirs+=("$c")
  done < <(awk 'tolower($1)=="controlpath" && $2 != "none" {print $2}' "$HOME/.ssh/config" 2>/dev/null)
  find "${dirs[@]}" -maxdepth 2 -type s 2>/dev/null | grep -v "^$HOME/.ssh/agent/" | sort -u |
  while read -r s; do
    local alive=no
    with_timeout 3 ssh -o BatchMode=yes -O check -S "$s" placeholder >/dev/null 2>&1 && alive=yes
    printf '%s\t%s\t%s\t%s\n' "$s" "$(days_since "$(mtime "$s")")" "$alive" \
      "$([ $alive = yes ] && echo "a master still holds it (ssh -O exit)" || echo "dead socket: nothing listens")"
  done
  echo "### ssh processes"
  echo -e "pid\tage\ttty\trss_mb\tcommand\tstate\twhy"
  ps -axo pid=,ppid=,etime=,tty=,rss=,args= 2>/dev/null | awk '$6 ~ /(^|\/)(ssh|autossh)$/' |
  while read -r pid ppid etime tty rss args; do
    local state=candidate why
    if protected_pid "$pid"; then state=keep; why="hc terminal or herdr-core's link to a machine"
    elif [ "$tty" != "??" ]; then state=keep; why="interactive, in a terminal ($tty)"
    elif [ "$ppid" = 1 ]; then why="detached (parent gone): a mux master or a forgotten tunnel"
    else why="no terminal, parent $(ps -o comm= -p "$ppid" 2>/dev/null | xargs basename 2>/dev/null)"; fi
    printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$pid" "$etime" "$tty" "$((rss/1024))" "${args:0:120}" "$state" "$why"
  done
}

# ── Processes ────────────────────────────────────────────────────────────────────────────────
# Dev processes that outlive what started them: language servers, dev servers, test runners,
# MCP servers, headless browsers, build daemons, and Claude itself.
DEV_PROCS='node|deno|bun|python|ruby|java|tsserver|typescript-language-server|pyright|pylsp|gopls|rust-analyzer|clangd|eslint_d|prettierd|esbuild|vite|webpack|jest|vitest|playwright|chrom(e|ium)|mcp|gradle|kotlin|claude'

cmd_processes() {
  sanctify
  shopt -s nocasematch
  echo -e "pid\tage\trss_mb\ttty\tcommand\tkind\twhy"
  ps -axo pid=,ppid=,etime=,tty=,rss=,args= 2>/dev/null |
  while read -r pid ppid etime tty rss args; do
    local kind="" why=""
    # Apps and the system are not ours to judge; a test browser inside an app bundle is.
    case $args in
      *ms-playwright*|*puppeteer*) ;;
      /System/*|/usr/libexec/*|/usr/sbin/*|/Library/*|/Applications/*|*.app/Contents/*) continue ;;
    esac
    [[ $args =~ $DEV_PROCS ]] || continue
    if [ "$ppid" = 1 ] && [ "$tty" = "??" ]; then why="orphaned: its parent is gone, no terminal"
    elif [[ $args =~ GradleDaemon|KotlinCompileDaemon ]]; then why="idle daemon, restarts on the next build"
    else continue; fi
    protected_pid "$pid" && continue
    case $args in
      *GradleDaemon*|*KotlinCompileDaemon*) kind="build daemon" ;;
      *claude*mcp*|*mcp-server*|*@modelcontextprotocol*|*-mcp\ *|*-mcp) kind="MCP server" ;;
      claude*|*/claude\ *|*/claude) kind="Claude" ;;
      *language-server*|*tsserver*|*pyright*|*pylsp*|*gopls*|*rust-analyzer*|*clangd*|*eslint_d*|*prettierd*) kind="language server" ;;
      *vite*|*webpack*|*next\ dev*|*nodemon*|*ts-node*|*esbuild*) kind="dev server / watcher" ;;
      *jest*|*vitest*|*playwright*|*chrom*) kind="test runner / browser" ;;
      *) kind="dev process" ;;
    esac
    printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$pid" "$etime" "$((rss/1024))" "$tty" "${args:0:120}" "$kind" "$why"
  done | sort -t$'\t' -k3,3nr
}

# ── /background-dev and /qa-switch leftovers ─────────────────────────────────────────────────
# A repo that ships .claude/commands/background-dev.md runs specs per worktree through
# /tmp/wt-specs.sh: a container wt-specs-<slug> (the worktree mounted at /src) and a database
# mc_test_<slug> (+ mc_test_<slug>_mv) on the compose project's shared mysql. Its "down" removes
# the container only, so the databases outlive their worktrees. /qa-switch (qa-switch.md) detaches
# the main checkout at a worktree's branch, stashes its work as "qa-switch:<branch>" and records
# <main>/tmp/.qa-switch-state until "/qa-switch back": those are only ever reported.
SPECS_CONTAINER=wt-specs-
SPECS_DB=mc_test_
specs_slug() { local s; s=$(basename "$1" | tr -c 'a-zA-Z0-9_.-' '-'); echo "${s%-}"; }
specs_db() { local d; d="$SPECS_DB$(specs_slug "$1" | sed 's/[^a-zA-Z0-9_]/_/g')"; echo "${d%_}"; }
env_of() { awk -F= -v k="$2" '$1 == k {sub(/^[^=]*=/, ""); gsub(/^["'\'']|["'\'']$/, ""); v = $0} END {print v}' "$1/.env" 2>/dev/null; }
# The running mysql container of <repo>'s compose project (COMPOSE_PROJECT_NAME, default mc).
specs_mysql() {
  local proj; proj=$(env_of "$1" COMPOSE_PROJECT_NAME); proj=${proj:-mc}
  docker ps -q --filter "label=com.docker.compose.project=$proj" --filter label=com.docker.compose.service=mysql 2>/dev/null | head -1
}
specs_sql() {  # <repo> <mysql container> <sql>: as the repo's MYSQL_USER, inside the container
  local user pass; user=$(env_of "$1" MYSQL_USER); pass=$(env_of "$1" MYSQL_PASS)
  docker exec ${pass:+-e MYSQL_PWD="$pass"} "$2" mysql -u"${user:-root}" -N -B -e "$3" 2>/dev/null
}
# $TMP/specs-wt: "dbname<TAB>path<TAB>state" for every worktree (and .claude/worktrees folder) of
# a background-dev repo; state is "IN USE (why)" or "unused".
specs_worktrees() {
  local repo=$1 p why
  { git -C "$repo" worktree list --porcelain 2>/dev/null | sed -n 's/^worktree //p'
    for p in "$repo"/.claude/worktrees/*/; do [ -d "$p" ] && echo "${p%/}"; done; } | awk '!seen[$0]++' |
  while IFS= read -r p; do
    [ -d "$p" ] || continue
    why=$(in_use "$p")
    printf '%s\t%s\t%s\n' "$(specs_db "$p")" "$p" "$([ -n "$why" ] && echo "IN USE ($why)" || echo unused)"
  done
}

cmd_leftovers() {
  sanctify
  repos "$@" || { echo "# skipped: no folder to search (pass <root>)"; return; }
  : >"$TMP/bgdev"; : >"$TMP/qasw"
  local repo
  while read -r repo; do
    [ -f "$repo/.claude/commands/background-dev.md" ] && echo "$repo" >>"$TMP/bgdev"
    [ -f "$repo/.claude/commands/qa-switch.md" ] && echo "$repo" >>"$TMP/qasw"
  done <"$TMP/repos"
  if [ ! -s "$TMP/bgdev" ] && [ ! -s "$TMP/qasw" ]; then
    echo "# skipped: no repository with .claude/commands/background-dev.md or qa-switch.md"; return
  fi
  echo -e "kind\tname\trepo\tworktree\tsize\tage_days\tstate\twhy"
  local docker_up=0
  command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1 && docker_up=1
  : >"$TMP/specs-wt"
  while read -r repo; do specs_worktrees "$repo" | awk -v r="$repo" '{print $0 "\t" r}' >>"$TMP/specs-wt"; done <"$TMP/bgdev"
  local name state status size src why use n=0 created
  if [ "$docker_up" = 1 ] && [ -s "$TMP/bgdev" ]; then
    # Specs containers: their worktree is the folder mounted at /src.
    docker ps -a -s --filter "name=^$SPECS_CONTAINER" --format '{{.Names}}\t{{.State}}\t{{.Size}}\t{{.CreatedAt}}' 2>/dev/null |
    while IFS=$'\t' read -r name status size created; do
      src=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/src"}}{{.Source}}{{end}}{{end}}' "$name" 2>/dev/null)
      repo=$(awk -F'\t' -v p="$src" '$2 == p {print $4; exit}' "$TMP/specs-wt")
      if [ -z "$src" ] || [ ! -d "$src" ]; then state=candidate; why="its worktree is gone"
      elif use=$(in_use "$src"); [ -n "$use" ]; then state="IN USE"; why="its worktree is in use ($use)"
      else state=candidate; why="its worktree is not in use"; fi
      printf 'specs-container\t%s\t%s\t%s\t%s\t%s\t%s\t%s; %s\n' "$name" "${repo:--}" "${src:--}" "${size%% (*}" \
        "$(days_since "$(date -j -f '%Y-%m-%d %H:%M:%S' "${created:0:19}" +%s 2>/dev/null || date -d "${created:0:19}" +%s 2>/dev/null)")" "$state" "$why" "$status"
    done
    # Specs databases on each repo's compose mysql.
    local my db base sz wt
    while read -r repo; do
      my=$(specs_mysql "$repo")
      if [ -z "$my" ]; then echo "# skipped: the compose mysql of $repo isn't running (its specs databases can't be listed)"; continue; fi
      echo "# mysql of $repo: container $(docker ps --filter "id=$my" --format '{{.Names}}')"
      specs_sql "$repo" "$my" "select s.schema_name, coalesce(round(sum(t.data_length + t.index_length) / 1048576), 0)
        from information_schema.schemata s left join information_schema.tables t on t.table_schema = s.schema_name
        where s.schema_name like '$(echo "$SPECS_DB" | sed 's/_/\\\\_/g')%' group by s.schema_name" >"$TMP/dbs" ||
        { echo "# skipped: mysql in $my doesn't answer as the MYSQL_USER of $repo/.env"; continue; }
      # A <db>_mv is the materialized-views companion of <db>: one row, sizes summed.
      awk -F'\t' 'NR == FNR {have[$1] = 1; next}
        { b = $1; if (b ~ /_mv$/ && have[substr(b, 1, length(b) - 3)]) b = substr(b, 1, length(b) - 3)
          size[b] += $2; if (b != $1) mv[b] = 1; if (!(b in order)) { order[b] = ++n; names[n] = b } }
        END { for (i = 1; i <= n; i++) print names[i] "\t" size[names[i]] "\t" (mv[names[i]] ? "_mv" : "") }' "$TMP/dbs" "$TMP/dbs" |
      sort -t$'\t' -k2,2nr | while IFS=$'\t' read -r db sz base; do
        wt=$(awk -F'\t' -v d="$db" '$1 == d {print $2 "\t" $3; exit}' "$TMP/specs-wt")
        if [ -z "$wt" ]; then state=candidate; why="no worktree of this name: it is gone"; wt="-"
        elif [[ ${wt#*$'\t'} == IN\ USE* ]]; then state="IN USE"; why="its worktree is ${wt#*$'\t'}"; wt=${wt%%$'\t'*}
        else state=candidate; why="its worktree is not in use"; wt=${wt%%$'\t'*}; fi
        printf 'specs-db\t%s\t%s\t%s\t%s MB\t-\t%s\t%s%s\n' "$db" "$repo" "$wt" "$sz" "$state" "$why" "${base:+ (with $db$base)}"
      done
      # A worktree that says its database is prepared when the database is gone: its next run fails.
      awk -F'\t' -v r="$repo" '$4 == r' "$TMP/specs-wt" | while IFS=$'\t' read -r db wt _; do
        [ -f "$wt/tmp/.wt-specs-db-prepared" ] && ! cut -f1 "$TMP/dbs" | grep -qxF "$db" &&
          printf 'specs-sentinel\t%s\t%s\t%s\t-\t%s\tcandidate\tsays %s is prepared, but it is gone: the next wt-specs.sh run skips preparing it\n' \
            "tmp/.wt-specs-db-prepared" "$repo" "$wt" "$(days_since "$(mtime "$wt/tmp/.wt-specs-db-prepared")")" "$db"
      done
    done <"$TMP/bgdev"
  elif [ -s "$TMP/bgdev" ]; then
    echo "# skipped: docker isn't running (specs containers and databases can't be listed)"
  fi
  if [ -f /tmp/wt-specs.sh ]; then
    n=0; [ "$docker_up" = 1 ] && n=$(docker ps -aq --filter "name=^$SPECS_CONTAINER" 2>/dev/null | wc -l | tr -d ' ')
    if [ "$n" -gt 0 ] || [ "$docker_up" = 0 ]; then state=keep; why="the helper of $n specs container(s)"
    else state=candidate; why="no specs container left; /background-dev writes it again"; fi
    printf 'specs-helper\t/tmp/wt-specs.sh\t-\t-\t-\t%s\t%s\t%s\n' "$(days_since "$(mtime /tmp/wt-specs.sh)")" "$state" "$why"
  fi
  # /qa-switch: report only. Never drop a stash or move the main checkout from here.
  local st orig qa head sha gs ct files
  while read -r repo; do
    orig=""
    for st in "$repo/tmp/.qa-switch-state" /tmp/.qa-switch-state; do
      [ -f "$st" ] || continue
      orig=$(sed -n 's/^orig_branch=//p' "$st"); qa=$(sed -n 's/^qa_branch=//p' "$st")
      head=$(git -C "$repo" symbolic-ref --short -q HEAD || echo "detached at $(git -C "$repo" rev-parse --short HEAD)")
      printf 'qa-switch-state\t%s\t%s\t%s\t-\t%s\treport-only\tQA of %s never switched back (main checkout: %s; was %s): finish with /qa-switch back\n' \
        "$st" "$repo" "$repo" "$(days_since "$(mtime "$st")")" "${qa:-?}" "$head" "${orig:-?}"
    done
    git -C "$repo" stash list --format='%H%x09%ct%x09%gs' 2>/dev/null | grep -F 'qa-switch:' |
    while IFS=$'\t' read -r sha ct gs; do
      files=$(git -C "$repo" stash show --include-untracked --name-only "$sha" 2>/dev/null | wc -l | tr -d ' ')
      if [ -n "$orig" ] && [ "${gs##*qa-switch:}" = "$orig" ]; then
        why="held by the active QA switch: /qa-switch back restores it"
      else
        why="orphaned: no QA switch is active. Look: git stash show -p --include-untracked $sha; restore on ${gs##*qa-switch:}: git stash apply $sha"
      fi
      printf 'qa-switch-stash\t%s\t%s\t-\t-\t%s\treport-only\t%s files; %s\n' "qa-switch:${gs##*qa-switch:}" "$repo" "$(days_since "$ct")" "$files" "$why"
    done
  done <"$TMP/qasw"
  return 0
}

# ── Purge ────────────────────────────────────────────────────────────────────────────────────
purge() {
  local what=${1:-}; shift || true
  case $what in
    worktree)
      local wt="" force=0 delbranch=0 a
      for a in "$@"; do case $a in --force) force=1 ;; --delete-branch) delbranch=1 ;; *) wt=$a ;; esac; done
      [ -n "$wt" ] || die "usage: purge worktree <path> [--force] [--delete-branch]"
      wt=$(cd "$wt" 2>/dev/null && pwd -P) || die "no such folder"
      local common repo branch why dirty unpushed lost=0
      common=$(git -C "$wt" rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || die "$wt is not a git worktree"
      repo=$(dirname "$common")
      [ "$(git -C "$wt" rev-parse --show-toplevel)" = "$(cd "$repo" && pwd -P)" ] && die "$wt is the main clone, not a linked worktree: not purged"
      sanctify; why=$(in_use "$wt")
      [ -z "$why" ] || die "in use ($why): not purged"
      branch=$(git -C "$wt" symbolic-ref --short -q HEAD)
      dirty=$(git -C "$wt" status --porcelain | wc -l | tr -d ' ')
      unpushed=$(git -C "$wt" rev-list --count HEAD --not --remotes)
      [ -z "$branch" ] && lost=$(git -C "$wt" rev-list --count HEAD --not --remotes --branches)
      if [ "$force" = 0 ] && { [ "$dirty" != 0 ] || [ "$unpushed" != 0 ] || [ "$lost" != 0 ]; }; then
        die "$wt has $dirty uncommitted, $unpushed unpushed, $lost on no branch: not purged (--force after the person said yes)"
      fi
      git -C "$repo" worktree remove $([ "$force" = 1 ] && echo --force) "$wt" || die "git worktree remove failed"
      echo "purged worktree $wt${branch:+ (branch $branch kept)}"
      if [ "$delbranch" = 1 ] && [ -n "$branch" ]; then
        git -C "$repo" branch -d "$branch" && echo "deleted branch $branch" || echo "branch $branch kept: not merged (git branch -D only on the person's word)"
      fi ;;
    folder)
      local f=${1:-}; [ -n "$f" ] || die "usage: purge folder <path>"
      f=$(cd "$f" 2>/dev/null && pwd -P) || die "no such folder"
      case $f in */.claude/worktrees/?*) ;; *) die "only folders inside <repo>/.claude/worktrees are purged this way" ;; esac
      local r; r=${f%/.claude/worktrees/*}
      git -C "$r" worktree list --porcelain | grep -qxF "worktree $f" && die "git knows $f as a worktree: use purge worktree"
      sanctify; local why; why=$(in_use "$f"); [ -z "$why" ] || die "in use ($why): not purged"
      rm -rf -- "$f" && echo "purged folder $f" ;;
    prune)
      local r=${1:-}; [ -n "$r" ] || die "usage: purge prune <repo>"
      git -C "$r" worktree prune -v && echo "pruned stale worktree entries of $r" ;;
    pid)
      local sig=TERM pids=() p
      for p in "$@"; do case $p in --kill) sig=KILL ;; *) pids+=("$p") ;; esac; done
      [ ${#pids[@]} -gt 0 ] || die "usage: purge pid <pid>... [--kill]"
      sanctify
      for p in "${pids[@]}"; do
        [[ $p =~ ^[0-9]+$ ]] || { echo "skipped $p: not a pid"; continue; }
        protected_pid "$p" && { echo "skipped $p: belongs to a live hc terminal or herdr-core"; continue; }
        kill -0 "$p" 2>/dev/null || { echo "skipped $p: already gone"; continue; }
        kill -"$sig" "$p" && echo "sent SIG$sig to $p ($(ps -o comm= -p "$p" 2>/dev/null))"
      done
      [ "$sig" = TERM ] && { sleep 3; for p in "${pids[@]}"; do kill -0 "$p" 2>/dev/null && echo "still alive: $p (purge pid $p --kill on the person's word)"; done; } ;;
    specs-container)
      local c=${1:-} src why
      [[ $c == "$SPECS_CONTAINER"?* ]] || die "usage: purge specs-container $SPECS_CONTAINER<slug>"
      src=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/src"}}{{.Source}}{{end}}{{end}}' "$c" 2>/dev/null) || die "no container $c"
      sanctify
      [ -n "$src" ] && [ -d "$src" ] && why=$(in_use "$src") && [ -n "$why" ] && die "its worktree $src is in use ($why): not purged"
      docker rm -f "$c" >/dev/null && echo "purged container $c${src:+ (worktree $src)}" ;;
    specs-db)
      local r=${1:-} db=${2:-} my wt why d
      [ -n "$r" ] && [[ $db == "$SPECS_DB"?* ]] || die "usage: purge specs-db <repo> $SPECS_DB<slug>"
      [[ $db =~ ^[a-zA-Z0-9_]+$ ]] || die "not a database name: $db"
      [ -f "$r/.claude/commands/background-dev.md" ] || die "$r has no .claude/commands/background-dev.md"
      my=$(specs_mysql "$r"); [ -n "$my" ] || die "the compose mysql of $r isn't running"
      sanctify
      wt=$(specs_worktrees "$r" | awk -F'\t' -v d="$db" '$1 == d {print $2 "\t" $3; exit}')
      [[ ${wt#*$'\t'} == IN\ USE* ]] && die "its worktree ${wt%%$'\t'*} is ${wt#*$'\t'}: not purged"
      for d in "$db" "${db}_mv"; do
        specs_sql "$r" "$my" "select 1 from information_schema.schemata where schema_name = '$d'" | grep -q 1 || continue
        specs_sql "$r" "$my" "drop database \`$d\`" && echo "dropped database $d" || echo "failed to drop $d"
      done
      wt=${wt%%$'\t'*}
      [ -n "$wt" ] && [ -f "$wt/tmp/.wt-specs-db-prepared" ] && rm -f "$wt/tmp/.wt-specs-db-prepared" &&
        echo "removed $wt/tmp/.wt-specs-db-prepared (the next wt-specs.sh run prepares it again)" ;;
    *) die "usage: purge worktree|folder|prune|pid|specs-container|specs-db ..." ;;
  esac
  return 0
}

cmd=${1:-survey}; shift || true
case $cmd in
  survey)
    echo "## worktrees"; cmd_worktrees "$@"
    echo; echo "## containers"; cmd_containers
    echo; echo "## databases"; cmd_databases
    echo; echo "## ssh"; cmd_ssh
    echo; echo "## processes"; cmd_processes
    echo; echo "## leftovers"; cmd_leftovers "$@" ;;
  sanctified) cmd_sanctified ;;
  worktrees) cmd_worktrees "$@" ;;
  containers) cmd_containers ;;
  databases) cmd_databases ;;
  ssh) cmd_ssh ;;
  processes) cmd_processes ;;
  leftovers) cmd_leftovers "$@" ;;
  purge) purge "$@" ;;
  -h|--help|help) sed -n '2,/^set -uo/p' "$0" | sed '$d; s/^# \{0,1\}//' ;;
  *) die "unknown command $cmd (survey, sanctified, worktrees, containers, databases, ssh, processes, leftovers, purge)" ;;
esac
