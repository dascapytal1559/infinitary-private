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
#include <stdio.h>
#include <string.h>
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

int main(int argc, char **argv) {
  const char *name = strrchr(REAL_PROGRAM, '/') + 1;
  char **args = argv + (argc > 0);
  const char *refusal =
      strcmp(name, "launchctl") == 0 ? launchctlRefusal(args) : sfltoolRefusal(args);
  if (refusal) {
    fprintf(stderr, "Infinitary did not run this: %s\n", refusal);
    return 1;
  }
  execv(REAL_PROGRAM, argv);
  perror(name);
  return 127;
}
