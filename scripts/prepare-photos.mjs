import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import exifr from 'exifr';
import convert from 'heic-convert';
import sharp from 'sharp';

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PHOTOS_DIR = path.resolve(__dirname, '../src/assets/photos');
const CONVERTED_DIR = path.join(PHOTOS_DIR, '.converted');
const METADATA_PATH = path.join(CONVERTED_DIR, 'metadata.json');

const HEIC_EXT_RE = /\.(heic|heif)$/i;
const DIRECT_EXT_RE = /\.(jpg|jpeg|png|webp|avif)$/i;
const HEIC_CONCURRENCY = 4;
const EXIF_CONCURRENCY = 8;

const DATE_FMT = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

async function pathExists(target) {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

async function sha1File(filePath) {
  const buf = await fs.readFile(filePath);
  return crypto.createHash('sha1').update(buf).digest('hex');
}

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let nextIdx = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

async function readExistingMetadata() {
  try {
    const raw = await fs.readFile(METADATA_PATH, 'utf8');
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

async function extractDateInfo(filePath) {
  try {
    const exif = await exifr.parse(filePath, ['DateTimeOriginal', 'CreateDate', 'ModifyDate']);
    const dt = exif?.DateTimeOriginal || exif?.CreateDate || exif?.ModifyDate || null;
    if (dt instanceof Date && !Number.isNaN(dt.valueOf())) {
      const ms = dt.valueOf();
      return { dateTakenMs: ms, dateLabel: DATE_FMT.format(dt) };
    }
  } catch {
    // Undated or non-EXIF image (e.g. PNG)
  }
  return { dateTakenMs: 0, dateLabel: '' };
}

async function convertHeicWithSips(srcPath, outPath) {
  await execFileAsync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '92', srcPath, '--out', outPath]);
  // Verify EXIF orientation: sips normally bakes HEIF irot into pixels with orientation=1.
  // Only re-orient via sharp if a non-normal orientation tag remains, avoiding any double-rotation.
  const meta = await sharp(outPath).metadata();
  if (meta.orientation && meta.orientation !== 1) {
    const rotatedBuf = await sharp(outPath).rotate().jpeg({ quality: 92, mozjpeg: true }).toBuffer();
    await fs.writeFile(outPath, rotatedBuf);
  }
}

async function convertHeicWithJs(srcPath, outPath) {
  const inputBuffer = await fs.readFile(srcPath);
  const jpegOutput = await convert({
    buffer: inputBuffer,
    format: 'JPEG',
    quality: 0.92,
  });
  await sharp(Buffer.from(jpegOutput))
    .rotate()
    .jpeg({ quality: 92, mozjpeg: true })
    .toFile(outPath);
}

async function convertHeic(srcPath, outPath) {
  if (process.platform === 'darwin') {
    try {
      await convertHeicWithSips(srcPath, outPath);
      return;
    } catch {
      // Fall back to cross-platform heic-convert
    }
  }
  await convertHeicWithJs(srcPath, outPath);
}

async function preparePhotos() {
  if (!(await pathExists(PHOTOS_DIR))) {
    return;
  }

  await fs.mkdir(CONVERTED_DIR, { recursive: true });
  const prevMeta = await readExistingMetadata();

  const entries = await fs.readdir(PHOTOS_DIR, { withFileTypes: true });
  const allFiles = entries
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  const heicFiles = allFiles.filter((name) => HEIC_EXT_RE.test(name));
  const directFiles = allFiles.filter((name) => DIRECT_EXT_RE.test(name));

  // Build collision-free converted filenames for HEIC/HEIF files
  const usedOutNames = new Set();
  const heicTasks = heicFiles.map((fileName) => {
    const stem = path.parse(fileName).name;
    let outName = `${stem}.jpg`;
    if (usedOutNames.has(outName.toLowerCase())) {
      outName = `${fileName.replace(/\./g, '_')}.jpg`;
    }
    usedOutNames.add(outName.toLowerCase());
    return {
      fileName,
      srcPath: path.join(PHOTOS_DIR, fileName),
      outName,
      outPath: path.join(CONVERTED_DIR, outName),
      metaKey: `.converted/${outName}`,
    };
  });

  const expectedConvertedFiles = new Set(['metadata.json', ...heicTasks.map((t) => t.outName)]);

  // 1) Convert HEIC/HEIF files in parallel (with mtime + size/hash caching for CI & local speed)
  let convertedCount = 0;
  const heicCacheInfo = new Map();

  await runPool(heicTasks, HEIC_CONCURRENCY, async (task) => {
    const srcStat = await fs.stat(task.srcPath);
    const prev = prevMeta[task.metaKey];
    let needsConvert = true;
    let srcHash = prev?.srcHash || '';

    if (await pathExists(task.outPath)) {
      const outStat = await fs.stat(task.outPath);
      if (outStat.size > 0) {
        if (prev && prev.srcSize === srcStat.size && prev.srcMtimeMs === srcStat.mtimeMs) {
          needsConvert = false;
        } else if (prev && prev.srcSize === srcStat.size && prev.srcHash) {
          // CI restore path where git checkout resets mtime: verify by content hash
          const currentHash = await sha1File(task.srcPath);
          if (currentHash === prev.srcHash) {
            srcHash = currentHash;
            needsConvert = false;
          } else {
            srcHash = currentHash;
          }
        } else if (outStat.mtimeMs >= srcStat.mtimeMs) {
          needsConvert = false;
        }
      }
    }

    if (needsConvert) {
      await convertHeic(task.srcPath, task.outPath);
      srcHash = await sha1File(task.srcPath);
      convertedCount += 1;
    } else if (!srcHash) {
      srcHash = await sha1File(task.srcPath);
    }

    heicCacheInfo.set(task.metaKey, {
      srcSize: srcStat.size,
      srcMtimeMs: srcStat.mtimeMs,
      srcHash,
    });
  });

  // 2) Clean up stale converted JPEGs (never delete metadata.json!)
  const existingConverted = await fs.readdir(CONVERTED_DIR, { withFileTypes: true });
  for (const entry of existingConverted) {
    if (!expectedConvertedFiles.has(entry.name)) {
      await fs.rm(path.join(CONVERTED_DIR, entry.name), { recursive: true, force: true });
    }
  }

  // 3) Extract real EXIF capture dates + upright dimensions for ALL photos (direct + HEIC) in parallel
  const metaTasks = [
    ...directFiles.map((fileName) => ({
      metaKey: fileName,
      originalName: fileName,
      srcPath: path.join(PHOTOS_DIR, fileName),
      imgPath: path.join(PHOTOS_DIR, fileName),
    })),
    ...heicTasks.map((t) => ({
      metaKey: t.metaKey,
      originalName: t.fileName,
      srcPath: t.srcPath,
      imgPath: t.outPath,
    })),
  ];

  const metaEntries = await runPool(metaTasks, EXIF_CONCURRENCY, async (item) => {
    const srcStat = await fs.stat(item.srcPath);
    const prev = prevMeta[item.metaKey];
    const cacheExtra = heicCacheInfo.get(item.metaKey);

    let dateTakenMs = 0;
    let dateLabel = '';
    let width = 0;
    let height = 0;
    if (
      prev &&
      prev.originalName === item.originalName &&
      prev.srcSize === srcStat.size &&
      prev.srcMtimeMs === srcStat.mtimeMs &&
      typeof prev.dateTakenMs === 'number' &&
      typeof prev.width === 'number' &&
      prev.width > 0 &&
      typeof prev.height === 'number' &&
      prev.height > 0
    ) {
      dateTakenMs = prev.dateTakenMs;
      dateLabel = prev.dateLabel || '';
      width = prev.width;
      height = prev.height;
    } else {
      const [info, imgMeta] = await Promise.all([
        extractDateInfo(item.srcPath),
        sharp(item.imgPath).metadata().catch(() => ({})),
      ]);
      dateTakenMs = info.dateTakenMs;
      dateLabel = info.dateLabel;
      const swapped = imgMeta.orientation && [5, 6, 7, 8].includes(imgMeta.orientation);
      width = swapped ? imgMeta.height || 0 : imgMeta.width || 0;
      height = swapped ? imgMeta.width || 0 : imgMeta.height || 0;
    }

    return [
      item.metaKey,
      {
        originalName: item.originalName,
        dateTakenMs,
        dateLabel,
        width,
        height,
        srcSize: srcStat.size,
        srcMtimeMs: srcStat.mtimeMs,
        ...(cacheExtra?.srcHash ? { srcHash: cacheExtra.srcHash } : {}),
      },
    ];
  });

  metaEntries.sort(([a], [b]) => a.localeCompare(b));
  const nextMeta = Object.fromEntries(metaEntries);
  const serialized = `${JSON.stringify(nextMeta, null, 2)}\n`;

  let shouldWriteMeta = true;
  if (await pathExists(METADATA_PATH)) {
    const existingRaw = await fs.readFile(METADATA_PATH, 'utf8').catch(() => '');
    if (existingRaw === serialized) {
      shouldWriteMeta = false;
    }
  }
  if (shouldWriteMeta) {
    await fs.writeFile(METADATA_PATH, serialized, 'utf8');
  }

  if (convertedCount > 0) {
    console.log(
      `[prepare-photos] Converted ${convertedCount} HEIC/HEIF photo(s); indexed ${metaEntries.length} total photo(s).`
    );
  }
}

preparePhotos().catch((err) => {
  console.error('[prepare-photos] Failed to prepare photos:', err);
  process.exit(1);
});
