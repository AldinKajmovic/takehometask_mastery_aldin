export const MAX_PDF_PAGES = 200;
export const MAX_IMAGE_PIXELS = 40_000_000;
export const MAX_CSV_ROWS = 50_000;
export const MAX_CSV_CELL_LEN = 10_000;
export const MAX_UPLOAD_SIZE = 10 * 1024 * 1024; // 10 MB
export const MAX_REQUEST_BODY_BYTES = 15 * 1024 * 1024; // 15 MB
export const READ_CHUNK_SIZE = 64 * 1024;
export const MAGIC_HEADER_BYTES = 16; // Read first 16 bytes to determine is it a valid image so it doesn't OCR invalid data

export const BCRYPT_COST = 10;
export const BULK_DELETE_MAX = 500;
export const EMAIL_MAX_LEN = 254;
export const PASSWORD_MIN_LEN = 8;
export const PASSWORD_MAX_LEN = 72;

export const SUPPORTED_EXTENSIONS = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.csv', '.txt']);

// Magic-byte signatures per binary format. -> https://gist.github.com/leommoore/f9e57ba2aa4bf197ebc5
export const MAGIC_BYTES = {
  '.pdf': [Buffer.from('%PDF-')],
  '.png': [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
  '.jpg': [Buffer.from([0xff, 0xd8, 0xff])],
  '.jpeg': [Buffer.from([0xff, 0xd8, 0xff])],
};
