/**
 * What a replay thread keeps ready between runs: the last used ones, up to a count and up to a total size. An Indian
 * session is a 0.6 MB file, a day of Bitcoin on Delta 5–20 MB, and in memory each is about nine times that.
 */
export class Kept<V> {
  private readonly items = new Map<string, { value: V; size: number }>();
  private readonly limit: number;
  private readonly budget: number;

  constructor(limit: number, budget: number) {
    this.limit = limit;
    this.budget = budget;
  }

  /** The kept value, else `make()`'s. Room for `size` is made first, so the old and the new are never both in memory. */
  async get(key: string, size: number, make: () => Promise<V>, fresh = false): Promise<V> {
    const had = this.items.get(key);
    this.items.delete(key);
    if (had && !fresh) {
      this.items.set(key, had);
      return had.value;
    }
    let total = size;
    for (const item of this.items.values()) total += item.size;
    for (const [old, item] of this.items) {
      if (total <= this.budget && this.items.size < this.limit) break;
      this.items.delete(old);
      total -= item.size;
    }
    const value = await make();
    this.items.set(key, { value, size });
    return value;
  }

  get size(): number {
    return this.items.size;
  }
}
