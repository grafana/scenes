import { toUtc } from '@grafana/data';
import { SceneObjectUrlValue } from '../core/types';

const INTERVAL_STRING_REGEX = /^\d+[yYmMsSwWhHdD]$/;
const ISO_DATETIME_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/i;
const EPOCH_REGEX = /^-?\d+$/;

export function parseUrlParam(value: SceneObjectUrlValue): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  if (value.indexOf('now') !== -1) {
    return value;
  }

  if (INTERVAL_STRING_REGEX.test(value)) {
    return value;
  }

  if (value.length === 8) {
    const utcValue = toUtc(value, 'YYYYMMDD');
    if (utcValue.isValid()) {
      return utcValue.toISOString();
    }
  } else if (value.length === 15) {
    const utcValue = toUtc(value, 'YYYYMMDDTHHmmss');
    if (utcValue.isValid()) {
      return utcValue.toISOString();
    }
  } else if (
    ISO_DATETIME_REGEX.test(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/i.test(value) ? value.replace(/ (\d{2}:?\d{2})$/, '+$1') : value
    )
  ) {
    const normalized = value.replace(/ (\d{2}:?\d{2})$/, '+$1');
    const utcValue = toUtc(normalized);
    if (utcValue.isValid()) {
      return utcValue.toISOString();
    }
  } else if (value.length === 19) {
    const utcValue = toUtc(value, 'YYYY-MM-DD HH:mm:ss');
    if (utcValue.isValid()) {
      return utcValue.toISOString();
    }
  } else if (value.length === 24) {
    const utcValue = toUtc(value);
    if (utcValue.isValid()) {
      return utcValue.toISOString();
    }
  }

  if (EPOCH_REGEX.test(value)) {
    const epoch = Number(value);
    if (Number.isFinite(epoch)) {
      return toUtc(epoch).toISOString();
    }
  }

  return null;
}
