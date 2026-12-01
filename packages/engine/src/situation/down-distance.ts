/**
 * Down-and-distance buckets of the situation classification. Used by play-action now (T1-11)
 * and by the coach AI later (T1-17).
 * @see docs/03_football_engine.md §11.1
 */

export const DOWN_DISTANCES = [
  '1_10',
  '1_LONG',
  '2_SHORT',
  '2_MED',
  '2_LONG',
  '3_SHORT',
  '3_MED',
  '3_LONG',
  '3_XLONG',
  '4_X',
] as const;

export type DownDistance = (typeof DOWN_DISTANCES)[number];

/**
 * The bucket for a down and the yards to go (whole yards). 1st and 10 or less (goal to go, after
 * a penalty) is `1_10`. @see docs/03 §11.1
 */
export function downDistance(down: number, distance: number): DownDistance {
  switch (down) {
    case 1:
      return distance <= 10 ? '1_10' : '1_LONG';
    case 2:
      return distance <= 3 ? '2_SHORT' : distance <= 6 ? '2_MED' : '2_LONG';
    case 3:
      return distance <= 2
        ? '3_SHORT'
        : distance <= 6
          ? '3_MED'
          : distance <= 12
            ? '3_LONG'
            : '3_XLONG';
    default:
      return '4_X';
  }
}
