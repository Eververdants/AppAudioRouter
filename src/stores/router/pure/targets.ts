import i18next from 'i18next';
import type { AudioDevice } from '@/lib/types';

/** A device's name for a user-visible string, or its id when it is not in the
 * list. Never the raw id: an endpoint GUID answers nothing, and the store's
 * strings have the same hole the components were called out for — they name a
 * device that has left, with the words `rack.deviceGone` already carries. */
export function deviceName(deviceId: string | undefined, devices: AudioDevice[]): string {
  if (deviceId === undefined) return '';
  return devices.find((device) => device.id === deviceId)?.name ?? i18next.t('rack.deviceGone');
}
