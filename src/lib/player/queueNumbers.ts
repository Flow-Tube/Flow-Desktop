export interface QueueNumbers {
  /** Each row's number, null for a row that isn't part of the playlist. */
  numbers: (number | null)[];
  /** The playing row's number, or the one before it when that row has none. */
  position: number;
  total: number;
}

/** Numbers the counted rows from 1, so a playlist's rows match its "9 / 60" with hand-added videos in between. */
export function queueNumbers<T>(queue: readonly T[], currentIndex: number, isCounted: (item: T) => boolean): QueueNumbers {
  let total = 0;
  let position = 0;
  const numbers = queue.map((item, index) => {
    const number = isCounted(item) ? ++total : null;
    if (index <= currentIndex) position = total;
    return number;
  });
  return { numbers, position, total };
}
