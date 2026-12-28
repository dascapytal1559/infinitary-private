/**
 * The approved uses whose program or service is running now, whoever asked:
 * a crew's request and a bring alike. An update nobody is watching never
 * restarts the app over one (../update/restartToLatest.ts), since a use cut
 * there ends `unknown`: nobody can say whether its effect happened.
 */
export class RunningUses {
  private running = 0;

  count(): number {
    return this.running;
  }

  async during<T>(use: () => Promise<T>): Promise<T> {
    this.running += 1;
    try {
      return await use();
    } finally {
      this.running -= 1;
    }
  }
}
