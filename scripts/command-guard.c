/*
 * A stand-in for one Mac command, beside the app's git on a crewmate's
 * search path (docs/agents-reach.md, "Mac commands a crewmate's shell
 * refuses"). It refuses the few calls that would end the person's whole
 * login session, ask them for an administrator's password or end processes
 * by name, and becomes the real program for every other call, so arguments,
 * streams, signals and exit status are the real ones.
 *
 * It sees each call after the shell filled in its variables, which a reader
 * of the command's text cannot: `launchctl bootout gui/501/$LABEL` with
 * LABEL empty ended a whole session.
 *
 * REAL_PROGRAM is the command it stands in for, by full path, set where it
 * is compiled (scripts/build-git-launcher.ts) and never read at run time; a
 * test compiles it onto a fake, so no test can reach the real one. Compiled
 * for the reason scripts/git-launcher.c gives.
 */
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

#ifndef REAL_PROGRAM
#error "REAL_PROGRAM names the command this stands in for"
#endif

/*
 * Whether a launchd target names a service. launchd reads an empty name as
 * the whole domain, and ignores what follows it: `gui/501`, `gui/501/`,
 * `gui/501//label` and `gui//label` are all domains. A word with no slash
 * other than `system` is no target at all, and launchctl says so itself.
 */
static int namesService(const char *target) {
  if (!*target) return 0;
  const char *slash = strchr(target, '/');
  if (!slash) return strcmp(target, "system") != 0;
  if (strncmp(target, "system/", 7) != 0) {
    if (slash[1] == '/') return 0;
    slash = strchr(slash + 1, '/');
    if (!slash) return 0;
  }
  return slash[1] != '\0' && slash[1] != '/';
}

/* `bootout [--wait] <domain> [file ...] | <service>` that names no service or file. */
static int bootsOutDomain(char **args) {
  const char *target = NULL;
  for (; *args; args++) {
    if (**args == '-') continue;
    if (!target) {
      target = *args;
      if (namesService(target)) return 0;
    } else if (**args) {
      return 0;
    }
  }
  return 1;
}

static const char *launchctlRefusal(char **args) {
  if (!*args) return NULL;
  if (strcmp(*args, "reboot") == 0) {
    return "launchctl reboot would restart this Mac, log the person out or close their apps. "
           "Ask them to do it.";
  }
  if (strcmp(*args, "bootout") == 0 && bootsOutDomain(args + 1)) {
    return "this launchctl bootout names no service or file, so it would end the person's whole "
           "login session or the system. Name one, such as gui/<uid>/<label>, and check that the "
           "variable holding the label is not empty.";
  }
  return NULL;
}

/*
 * The sfltool commands that ask macOS for an administrator right, read from
 * the program itself, since its manual lists only `archive`:
 * com.apple.sfltool.{export,clear,resetlist}, system.privilege.admin
 * (dumpbtm) and com.apple.auth.admin (resetbtm).
 */
static const char *sfltoolRefusal(char **args) {
  static const char *const asks[] = {"dumpbtm", "resetbtm", "resetlist", "clear", "archive"};
  for (size_t i = 0; *args && i < sizeof asks / sizeof *asks; i++) {
    if (strcmp(*args, asks[i]) == 0) {
      return "this sfltool command asks the person for an administrator's password each time. To "
             "see what starts in the background, read ~/Library/LaunchAgents, "
             "/Library/LaunchAgents and /Library/LaunchDaemons, and run launchctl print "
             "gui/<uid> or launchctl print system.";
    }
  }
  return NULL;
}

#define SHARED \
  "it ends every process its pattern matches, and other tasks and the person run theirs on this " \
  "computer too. "
#define BY_NUMBER \
  "End only what your task started, by number: kill <pid> with the number you kept when you " \
  "started it ($!), or pkill -P <pid> for that program's children. If you kept none, list with " \
  "pgrep -fl, check one with ps -p <pid> -o ppid=,lstart=,command=, and kill that number. A heavy " \
  "run ends with infinitary-load-axi cancel <id>."

/*
 * Whether a list of process or group numbers names only programs someone
 * started: a program whose parent has ended belongs to process 1, so `-P 1`
 * reaches every task's and the person's.
 */
static int namesStarted(const char *list) {
  for (;;) {
    char *end;
    if (strtol(list, &end, 10) <= 1 || (*end && *end != ',')) return 0;
    if (!*end) return 1;
    list = end + 1;
  }
}

static int isSignalName(const char *word) {
  static const char *const names[] = {
      "HUP",  "INT",  "QUIT", "ILL",  "TRAP", "ABRT", "EMT",  "FPE",    "KILL", "BUS",   "SEGV",
      "SYS",  "PIPE", "ALRM", "TERM", "URG",  "STOP", "TSTP", "CONT",   "CHLD", "TTIN",  "TTOU",
      "IO",   "XCPU", "XFSZ", "PROF", "INFO", "USR1", "USR2", "VTALRM", "WINCH"};
  if (strncasecmp(word, "SIG", 3) == 0) word += 3;
  for (size_t i = 0; i < sizeof names / sizeof *names; i++) {
    if (strcasecmp(word, names[i]) == 0) return 1;
  }
  return 0;
}

/* Whether a word such as `-0` is the signal that only asks if a process is there. */
static int isSignalZero(const char *word) {
  return word[0] == '-' && word[1] && strspn(word + 1, "0") == strlen(word + 1);
}

/*
 * A pkill whose matches are not held to a parent, a process group or a
 * number kept in a file. pkill reads a signal only in its first word, then
 * its options up to the first pattern, by the letters it gives getopt(3);
 * the leading `+` makes GNU's getopt stop there too, where a test runs.
 */
static const char *pkillRefusal(int argc, char **argv) {
  if (argc < 2 || isSignalZero(argv[1])) return NULL;
  if (argv[1][0] == '-' && (strspn(argv[1] + 1, "0123456789") == strlen(argv[1] + 1) ||
                            isSignalName(argv[1] + 1))) {
    argc--;
    argv++;
  }
  int held = 0, inverted = 0, option;
  opterr = 0;
  while ((option = getopt(argc, argv, "+DF:G:ILP:U:ac:d:fg:ilnoqt:u:vx")) != -1) {
    if (option == 'F') held = 1;
    if ((option == 'P' || option == 'g') && namesStarted(optarg)) held = 1;
    if (option == 'v') inverted = 1;
  }
  return held && !inverted ? NULL : "pkill names no process of yours: " SHARED BY_NUMBER;
}

/* A killall that sends a signal: not `-s` or `-d`, which only say what it would do, or `-l`. */
static const char *killallRefusal(char **args) {
  if (!*args) return NULL;
  for (; *args && **args == '-'; args++) {
    const char *word = *args + 1;
    if (isSignalZero(*args) || strcmp(word, "l") == 0 || strcmp(word, "help") == 0) return NULL;
    if (*word && strspn(word, "Ideqmsvz") == strlen(word) && strpbrk(word, "ds")) return NULL;
    if (*word && strchr("cjtu", *word) && !word[1] && args[1]) args++;
  }
  return "killall names no process of yours: " SHARED BY_NUMBER;
}

/*
 * Adds one line for a refusal to `logs/refused-commands.log` in the app's
 * data folder, so whether each rule earns its place is counted, even where
 * the caller hid the message with `2>/dev/null`. The data folder is the one
 * above the task's key file (src/core/axi/channel.ts); a shell with no task
 * has none and is not counted. A line that cannot be written is dropped: the
 * refusal stands either way.
 */
static void count(const char *name, char **args) {
  const char *key = getenv("INFINITARY_AXI_KEY");
  char path[PATH_MAX];
  if (!key || strlen(key) >= sizeof path) return;
  strcpy(path, key);
  for (int up = 0; up < 2; up++) {
    char *slash = strrchr(path, '/');
    if (!slash) return;
    *slash = '\0';
  }
  size_t length = strlen(path);
  if (length + sizeof "/logs/refused-commands.log" > sizeof path) return;
  strcpy(path + length, "/logs");
  mkdir(path, 0700);
  strcat(path, "/refused-commands.log");
  FILE *log = fopen(path, "a");
  if (!log) return;
  char at[sizeof "2026-01-01T00:00:00Z"];
  time_t now = time(NULL);
  strftime(at, sizeof at, "%Y-%m-%dT%H:%M:%SZ", gmtime(&now));
  fprintf(log, "%s %s", at, name);
  for (; *args; args++) fprintf(log, " [%s]", *args);
  char folder[PATH_MAX];
  fprintf(log, " in %s\n", getcwd(folder, sizeof folder) ? folder : "?");
  fclose(log);
}

int main(int argc, char **argv) {
  const char *name = strrchr(REAL_PROGRAM, '/') + 1;
  char **args = argv + (argc > 0);
  const char *refusal = strcmp(name, "launchctl") == 0 ? launchctlRefusal(args)
                        : strcmp(name, "pkill") == 0   ? pkillRefusal(argc, argv)
                        : strcmp(name, "killall") == 0 ? killallRefusal(args)
                                                       : sfltoolRefusal(args);
  if (refusal) {
    count(name, args);
    fprintf(stderr, "Infinitary did not run this: %s\n", refusal);
    return 1;
  }
  execv(REAL_PROGRAM, argv);
  perror(name);
  return 127;
}
