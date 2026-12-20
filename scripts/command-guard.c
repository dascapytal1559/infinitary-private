/*
 * A stand-in for one Mac command, beside the app's git on a crewmate's
 * search path (docs/agents-reach.md, "Mac commands a crewmate's shell
 * refuses"). It refuses the few calls that would end the person's whole
 * login session or ask them for an administrator's password, and becomes
 * the real program for every other call, so arguments, streams, signals and
 * exit status are the real ones.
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
  const char *refusal =
      strcmp(name, "launchctl") == 0 ? launchctlRefusal(args) : sfltoolRefusal(args);
  if (refusal) {
    count(name, args);
    fprintf(stderr, "Infinitary did not run this: %s\n", refusal);
    return 1;
  }
  execv(REAL_PROGRAM, argv);
  perror(name);
  return 127;
}
