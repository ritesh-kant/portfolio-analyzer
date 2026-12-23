import { LOCATION_TAGS } from '../../components/tv/location-tags.ts';
import { type Located, tradeLocation } from '../tv/ar-location.ts';

/** The pill naming where a trade was taken ("Gamma", "Prev day"), as the website shows it; null when the trade does not say. */
export interface PhoneTag {
  text: string;
  color: string;
}

export function locationTag(t: Located): PhoneTag | null {
  const at = tradeLocation(t);
  if (!at) return null;
  const { text, color } = LOCATION_TAGS[at.source];
  return { text, color };
}
