import { STORAGE_MAX_OBJECT_BYTES } from '../storage/storage.constants';

export const MEDIA_UPLOAD_MAX_BYTES = STORAGE_MAX_OBJECT_BYTES;

export const MEDIA_MAX_INPUT_EDGE = 10_000;
export const MEDIA_MAX_INPUT_PIXELS = 20_000_000;
// Conservative until memory/CPU is measured on the deployment instance.
export const MEDIA_MAX_CONCURRENT_UPLOADS = 1;

export const MEDIA_MAX_OUTPUT_EDGE = 2_048;
export const MEDIA_WEBP_QUALITY = 80;
export const MEDIA_MAX_OUTPUT_BYTES = STORAGE_MAX_OBJECT_BYTES;
