/* Linux only. A library the app loads into its own process, so that a program it
 * starts holds only its standard streams and the descriptors its start names
 * (src/core/programDescriptors.ts, docs/architecture.md section 17).
 *
 * Node starts a program in a copy of the process that fork() makes, and fork()
 * runs the handler this library registers in that copy, before Node hands on
 * what the start names and the program takes over. The handler marks every
 * descriptor above 2 there to close as the program takes over, and Node then
 * unmarks what it hands on. The copy has only the descriptors the process had at
 * the moment it was made, and no other thread, so one that another thread opens
 * at that moment is marked in the copy or is not in it at all.
 *
 * Only the copies an armed thread makes are marked: the app arms a thread for
 * each of its own starts, and the copies Chromium makes from its other threads
 * stay as Chromium makes them. Until the program takes over, a copy of a
 * process with other threads may only make system calls, so the handler makes
 * nothing else, and `armed` is read where the thread keeps it, with nothing to
 * allocate. */
#define _GNU_SOURCE
#include <fcntl.h>
#include <pthread.h>
#include <sys/syscall.h>
#include <unistd.h>

#ifndef SYS_close_range
#define SYS_close_range 436
#endif
#ifndef CLOSE_RANGE_CLOEXEC
#define CLOSE_RANGE_CLOEXEC (1U << 2)
#endif

static __thread int armed __attribute__((tls_model("initial-exec")));
static int refused = -1;

/* One name of a getdents64 listing. */
struct listed {
  unsigned long long inode;
  long long next;
  unsigned short size;
  unsigned char type;
  char name[];
};

/* Linux before 5.11 has no close_range flag for this: one by one, as /proc lists them. */
static void mark_each(void) {
  int folder = open("/proc/self/fd", O_RDONLY | O_DIRECTORY | O_CLOEXEC);
  if (folder < 0) return;
  char listing[4096] __attribute__((aligned(8)));
  long got;
  while ((got = syscall(SYS_getdents64, folder, listing, sizeof listing)) > 0) {
    for (long at = 0; at < got;) {
      const struct listed *one = (const struct listed *)(listing + at);
      at += one->size;
      const char *digit = one->name;
      if (*digit < '0' || *digit > '9') continue;
      int fd = 0;
      for (; *digit >= '0' && *digit <= '9'; digit++) fd = fd * 10 + (*digit - '0');
      if (fd < 3 || fd == folder) continue;
      int flags = fcntl(fd, F_GETFD);
      if (flags >= 0 && !(flags & FD_CLOEXEC)) fcntl(fd, F_SETFD, flags | FD_CLOEXEC);
    }
  }
  close(folder);
}

static void in_the_copy(void) {
  if (!armed) return;
  if (syscall(SYS_close_range, 3U, ~0U, CLOSE_RANGE_CLOEXEC) != 0) mark_each();
}

__attribute__((constructor)) static void registered(void) {
  refused = pthread_atfork(NULL, NULL, in_the_copy);
}

/* 0 once the handler is registered, otherwise the error that refused it. */
int infinitary_descriptors_refused(void) { return refused; }

/* Has the calling thread's copies marked (1), or left as they are (0). */
void infinitary_descriptors_arm(int on) { armed = on; }
