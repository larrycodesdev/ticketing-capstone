/**
 * First-in-first-out queue built as a singly linked list.
 *
 * Why not an array? array.shift() moves every remaining element down one slot,
 * so taking from the front is O(n). Here we keep a pointer to the head (take from
 * here) and the tail (add here), so enqueue, dequeue, peek and size are all O(1).
 */
export class Queue {
  #head = null; // node: { value, next }
  #tail = null;
  #size = 0;

  /** Add to the back. O(1). */
  enqueue(value) {
    const node = { value, next: null };
    if (this.#tail === null) {
      this.#head = node;
    } else {
      this.#tail.next = node;
    }
    this.#tail = node;
    this.#size += 1;
    return this.#size;
  }

  /** Remove and return the front, or undefined if empty. O(1). */
  dequeue() {
    if (this.#head === null) return undefined;
    const { value } = this.#head;
    this.#head = this.#head.next;
    if (this.#head === null) this.#tail = null;
    this.#size -= 1;
    return value;
  }

  /** Look at the front without removing it. O(1). */
  peek() {
    return this.#head === null ? undefined : this.#head.value;
  }

  /** O(1): we count as we go instead of walking the list. */
  get size() {
    return this.#size;
  }

  isEmpty() {
    return this.#size === 0;
  }

  /** Front to back. O(n), for display only. */
  *[Symbol.iterator]() {
    for (let node = this.#head; node !== null; node = node.next) yield node.value;
  }

  toArray() {
    return [...this];
  }
}
