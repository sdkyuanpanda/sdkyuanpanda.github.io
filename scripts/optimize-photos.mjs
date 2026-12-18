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
const TMP_DIR = path.join(PHOTOS_DIR, '.optimize-tmp');

const MAX_EDGE = 2400;
const JPEG_QUALITY = 90;
const JPEG_MAX_BYTES = Math.round(1.5 * 1024 * 1024);
const CONCURRENCY = 4;

const HEIC_EXT_RE = /\.(heic|heif)$/i;
const JPG_EXT_RE = /\.(jpe?g)$/i;
const PNG_EXT_RE = /\.png$/i;
const SUPPORTED_EXT_RE = /\.(heic|heif|jpe?g|png|webp|avif)$/i;
const EXIF_DATE_RE = /^\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}$/;

function isExifDateStr(val) {
  return typeof val === 'string' && EXIF_DATE_RE.test(val.trim());
}

function formatLocalExifDate(ms) {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}:${pad(d.getMonth() + 1)}:${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatMB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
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

async function readMetadataSnapshot() {
  try {
    const raw = await fs.readFile(METADATA_PATH, 'utf8');
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

async function readSourceExif(srcPath, fallbackDateMs) {
  let raw = null;
  let parsed = null;
  try {
    raw = await exifr.parse(srcPath, {
      pick: ['DateTimeOriginal', 'CreateDate', 'ModifyDate', 'GPSLatitude', 'GPSLongitude'],
      reviveValues: false,
    });
    parsed = await exifr.parse(srcPath, ['DateTimeOriginal', 'CreateDate', 'ModifyDate']);
  } catch {
    // Non-EXIF image
  }

  const parsedDate = parsed?.DateTimeOriginal || parsed?.CreateDate || parsed?.ModifyDate || null;
  let dateMs =
    parsedDate instanceof Date && !Number.isNaN(parsedDate.valueOf()) ? parsedDate.valueOf() : 0;

  let bestDateStr = null;
  if (isExifDateStr(raw?.DateTimeOriginal)) {
    bestDateStr = raw.DateTimeOriginal.trim();
  } else if (isExifDateStr(raw?.CreateDate)) {
    bestDateStr = raw.CreateDate.trim();
  } else if (isExifDateStr(raw?.ModifyDate)) {
    bestDateStr = raw.ModifyDate.trim();
  } else if (dateMs > 0) {
    bestDateStr = formatLocalExifDate(dateMs);
  } else if (fallbackDateMs > 0) {
    dateMs = fallbackDateMs;
    bestDateStr = formatLocalExifDate(fallbackDateMs);
  }

  const hasGps = Boolean(raw?.GPSLatitude !== undefined || raw?.GPSLongitude !== undefined);

  let exifPayload = null;
  if (bestDateStr) {
    exifPayload = {
      IFD0: {
        Orientation: '1',
        DateTime: isExifDateStr(raw?.ModifyDate) ? raw.ModifyDate.trim() : bestDateStr,
      },
      IFD2: {
        DateTimeOriginal: isExifDateStr(raw?.DateTimeOriginal)
          ? raw.DateTimeOriginal.trim()
          : bestDateStr,
        DateTimeDigitized: isExifDateStr(raw?.CreateDate) ? raw.CreateDate.trim() : bestDateStr,
      },
    };
  }

  return { dateMs, bestDateStr, exifPayload, hasGps };
}

function uprightDims(width, height, orientation) {
  if (orientation && [5, 6, 7, 8].includes(orientation)) {
    return { width: height, height: width };
  }
  return { width, height };
}

async function decodeHeicToIntermediate(srcPath, tmpBase) {
  const sipsTmp = `${tmpBase}.sips.jpg`;
  if (process.platform === 'darwin') {
    try {
      await execFileAsync('sips', [
        '-s',
        'format',
        'jpeg',
        '-s',
        'formatOptions',
        '95',
        srcPath,
        '--out',
        sipsTmp,
      ]);
      const meta = await sharp(sipsTmp).metadata();
      const dims = uprightDims(meta.width || 0, meta.height || 0, meta.orientation);
      const needsRotate = Boolean(meta.orientation && meta.orientation !== 1);
      return {
        input: sipsTmp,
        cleanupPath: sipsTmp,
        needsRotate,
        expectedWidth: dims.width,
        expectedHeight: dims.height,
      };
    } catch {
      await fs.rm(sipsTmp, { force: true }).catch(() => {});
    }
  }

  const inputBuffer = await fs.readFile(srcPath);
  const jpegOutput = Buffer.from(
    await convert({
      buffer: inputBuffer,
      format: 'JPEG',
      quality: 0.95,
    })
  );
  const meta = await sharp(jpegOutput).metadata();
  const dims = uprightDims(meta.width || 0, meta.height || 0, meta.orientation);
  return {
    input: jpegOutput,
    cleanupPath: null,
    needsRotate: Boolean(meta.orientation && meta.orientation !== 1),
    expectedWidth: dims.width,
    expectedHeight: dims.height,
  };
}

async function validateOutput(outPath, expectedWidth, expectedHeight, expectedDateMs, label) {
  const st = await fs.stat(outPath);
  if (st.size <= 0) {
    throw new Error(`[${label}] Output file is empty`);
  }

  const outMeta = await sharp(outPath).metadata();
  if (!outMeta.width || !outMeta.height) {
    throw new Error(`[${label}] Missing output dimensions`);
  }
  if (Math.max(outMeta.width, outMeta.height) > MAX_EDGE) {
    throw new Error(`[${label}] Exceeds ${MAX_EDGE}px: ${outMeta.width}x${outMeta.height}`);
  }
  if (outMeta.orientation && outMeta.orientation !== 1) {
    throw new Error(`[${label}] Non-upright orientation: ${outMeta.orientation}`);
  }
  if (expectedWidth > 0 && expectedHeight > 0) {
    const expectedAspect = expectedWidth / expectedHeight;
    const actualAspect = outMeta.width / outMeta.height;
    if (Math.abs(actualAspect - expectedAspect) > 0.025) {
      throw new Error(
        `[${label}] Aspect ratio mismatch: expected ${expectedWidth}x${expectedHeight} (${expectedAspect.toFixed(3)}), got ${outMeta.width}x${outMeta.height} (${actualAspect.toFixed(3)})`
      );
    }
  }

  const outExif = await exifr
    .parse(outPath, ['DateTimeOriginal', 'CreateDate', 'ModifyDate', 'GPSLatitude', 'GPSLongitude'])
    .catch(() => null);

  if (expectedDateMs > 0) {
    const outDate = outExif?.DateTimeOriginal || outExif?.CreateDate || outExif?.ModifyDate || null;
    if (!(outDate instanceof Date) || Number.isNaN(outDate.valueOf())) {
      throw new Error(`[${label}] Lost EXIF capture date!`);
    }
    if (Math.abs(outDate.valueOf() - expectedDateMs) > 1000) {
      throw new Error(
        `[${label}] EXIF date drift: expected ${new Date(expectedDateMs).toISOString()}, got ${outDate.toISOString()}`
      );
    }
  }

  if (outExif?.GPSLatitude !== undefined || outExif?.GPSLongitude !== undefined) {
    throw new Error(`[${label}] GPS metadata was not stripped`);
  }

  return {
    width: outMeta.width,
    height: outMeta.height,
    orientation: outMeta.orientation || 1,
    size: st.size,
  };
}

async function optimizePhotos() {
  const entries = await fs.readdir(PHOTOS_DIR, { withFileTypes: true });
  const files = entries
    .filter((e) => e.isFile() && !e.name.startsWith('.') && SUPPORTED_EXT_RE.test(e.name))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));

  if (files.length === 0) {
    console.log('[optimize-photos] No photos found in src/assets/photos/.');
    return;
  }

  // 1) Snapshot existing metadata.json BEFORE modifying any source file
  const metaSnapshot = await readMetadataSnapshot();

  // Compute collision-free target filenames for HEIC/HEIF -> .jpg
  const reservedLower = new Set(
    files.filter((f) => !HEIC_EXT_RE.test(f)).map((f) => f.toLowerCase())
  );
  const tasks = files.map((fileName, idx) => {
    const srcPath = path.join(PHOTOS_DIR, fileName);
    const stem = path.parse(fileName).name;
    let targetName = fileName;

    if (HEIC_EXT_RE.test(fileName)) {
      let candidate = `${stem}.jpg`;
      let suffix = 1;
      while (reservedLower.has(candidate.toLowerCase())) {
        candidate = suffix === 1 ? `${stem}-heic.jpg` : `${stem}-heic-${suffix}.jpg`;
        suffix += 1;
      }
      reservedLower.add(candidate.toLowerCase());
      targetName = candidate;
    }

    const snapshotEntry = HEIC_EXT_RE.test(fileName)
      ? metaSnapshot[`.converted/${stem}.jpg`] || metaSnapshot[fileName]
      : metaSnapshot[fileName];

    return {
      idx,
      fileName,
      targetName,
      srcPath,
      targetPath: path.join(PHOTOS_DIR, targetName),
      fallbackDateMs: snapshotEntry?.dateTakenMs || 0,
    };
  });

  // Measure initial disk usage of source photos
  let beforeBytes = 0;
  for (const t of tasks) {
    beforeBytes += (await fs.stat(t.srcPath)).size;
  }

  await fs.rm(TMP_DIR, { recursive: true, force: true });
  await fs.mkdir(TMP_DIR, { recursive: true });

  const stats = {
    heicConverted: 0,
    jpgOptimized: 0,
    pngOptimized: 0,
    skipped: 0,
    datedBefore: 0,
    datedAfter: 0,
    gpsStripped: 0,
    portraits: 0,
    nonUpright: 0,
    afterBytes: 0,
  };

  try {
    const outcomes = await runPool(tasks, CONCURRENCY, async (task) => {
      const srcStat = await fs.stat(task.srcPath);
      const exif = await readSourceExif(task.srcPath, task.fallbackDateMs);
      const tmpBase = path.join(TMP_DIR, `${task.idx}`);

      if (HEIC_EXT_RE.test(task.fileName)) {
        const decoded = await decodeHeicToIntermediate(task.srcPath, tmpBase);
        const tmpOut = `${tmpBase}.out.jpg`;
        try {
          let pipe = sharp(decoded.input);
          if (decoded.needsRotate) pipe = pipe.rotate();
          pipe = pipe
            .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
            .keepIccProfile()
            .withExif(exif.exifPayload || { IFD0: { Orientation: '1' } })
            .jpeg({ quality: JPEG_QUALITY, mozjpeg: true });
          await pipe.toFile(tmpOut);

          const outInfo = await validateOutput(
            tmpOut,
            decoded.expectedWidth,
            decoded.expectedHeight,
            exif.dateMs,
            `${task.fileName} -> ${task.targetName}`
          );

          await fs.rename(tmpOut, task.targetPath);
          await fs.unlink(task.srcPath);

          return {
            action: 'heic',
            datedBefore: exif.dateMs > 0,
            datedAfter: exif.dateMs > 0,
            gpsStripped: exif.hasGps,
            width: outInfo.width,
            height: outInfo.height,
            orientation: outInfo.orientation,
            afterSize: outInfo.size,
          };
        } finally {
          if (decoded.cleanupPath) {
            await fs.rm(decoded.cleanupPath, { force: true }).catch(() => {});
          }
          await fs.rm(tmpOut, { force: true }).catch(() => {});
        }
      }

      if (JPG_EXT_RE.test(task.fileName)) {
        const meta = await sharp(task.srcPath).metadata();
        const dims = uprightDims(meta.width || 0, meta.height || 0, meta.orientation);
        const needsResize = Math.max(dims.width, dims.height) > MAX_EDGE;
        const needsOrient = Boolean(meta.orientation && meta.orientation !== 1);
        const needsSizeShrink = srcStat.size > JPEG_MAX_BYTES;

        if (!needsResize && !needsOrient && !exif.hasGps && !needsSizeShrink) {
          return {
            action: 'skip',
            datedBefore: exif.dateMs > 0,
            datedAfter: exif.dateMs > 0,
            gpsStripped: false,
            width: dims.width,
            height: dims.height,
            orientation: meta.orientation || 1,
            afterSize: srcStat.size,
          };
        }

        const tmpOut = `${tmpBase}.out.jpg`;
        try {
          let pipe = sharp(task.srcPath);
          if (needsOrient) pipe = pipe.rotate();
          pipe = pipe
            .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
            .keepIccProfile()
            .withExif(exif.exifPayload || { IFD0: { Orientation: '1' } })
            .jpeg({ quality: JPEG_QUALITY, mozjpeg: true });
          await pipe.toFile(tmpOut);

          const outInfo = await validateOutput(
            tmpOut,
            dims.width,
            dims.height,
            exif.dateMs,
            task.fileName
          );

          // If only triggered by >1.5MB threshold on an already-sized clean JPEG, only replace if >=10% smaller (idempotent)
          if (!needsResize && !needsOrient && !exif.hasGps && outInfo.size >= srcStat.size * 0.9) {
            await fs.rm(tmpOut, { force: true });
            return {
              action: 'skip',
              datedBefore: exif.dateMs > 0,
              datedAfter: exif.dateMs > 0,
              gpsStripped: false,
              width: dims.width,
              height: dims.height,
              orientation: meta.orientation || 1,
              afterSize: srcStat.size,
            };
          }

          await fs.rename(tmpOut, task.srcPath);
          return {
            action: 'jpg',
            datedBefore: exif.dateMs > 0,
            datedAfter: exif.dateMs > 0,
            gpsStripped: exif.hasGps,
            width: outInfo.width,
            height: outInfo.height,
            orientation: outInfo.orientation,
            afterSize: outInfo.size,
          };
        } finally {
          await fs.rm(tmpOut, { force: true }).catch(() => {});
        }
      }

      if (PNG_EXT_RE.test(task.fileName)) {
        const meta = await sharp(task.srcPath).metadata();
        const dims = uprightDims(meta.width || 0, meta.height || 0, meta.orientation);
        const needsResize = Math.max(dims.width, dims.height) > MAX_EDGE;
        const needsOrient = Boolean(meta.orientation && meta.orientation !== 1);

        if (!needsResize && !needsOrient && !exif.hasGps) {
          return {
            action: 'skip',
            datedBefore: exif.dateMs > 0,
            datedAfter: exif.dateMs > 0,
            gpsStripped: false,
            width: dims.width,
            height: dims.height,
            orientation: meta.orientation || 1,
            afterSize: srcStat.size,
          };
        }

        const tmpOut = `${tmpBase}.out.png`;
        try {
          let pipe = sharp(task.srcPath);
          if (needsOrient) pipe = pipe.rotate();
          pipe = pipe
            .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
            .keepIccProfile();
          if (exif.exifPayload) {
            pipe = pipe.withExif(exif.exifPayload);
          }
          await pipe.png({ compressionLevel: 9 }).toFile(tmpOut);

          const outInfo = await validateOutput(
            tmpOut,
            dims.width,
            dims.height,
            exif.dateMs,
            task.fileName
          );

          await fs.rename(tmpOut, task.srcPath);
          return {
            action: 'png',
            datedBefore: exif.dateMs > 0,
            datedAfter: exif.dateMs > 0,
            gpsStripped: exif.hasGps,
            width: outInfo.width,
            height: outInfo.height,
            orientation: outInfo.orientation,
            afterSize: outInfo.size,
          };
        } finally {
          await fs.rm(tmpOut, { force: true }).catch(() => {});
        }
      }

      // Other formats (webp, avif): leave untouched
      const meta = await sharp(task.srcPath).metadata();
      return {
        action: 'skip',
        datedBefore: exif.dateMs > 0,
        datedAfter: exif.dateMs > 0,
        gpsStripped: false,
        width: meta.width || 0,
        height: meta.height || 0,
        orientation: meta.orientation || 1,
        afterSize: srcStat.size,
      };
    });

    for (const o of outcomes) {
      if (o.action === 'heic') stats.heicConverted += 1;
      else if (o.action === 'jpg') stats.jpgOptimized += 1;
      else if (o.action === 'png') stats.pngOptimized += 1;
      else stats.skipped += 1;

      if (o.datedBefore) stats.datedBefore += 1;
      if (o.datedAfter) stats.datedAfter += 1;
      if (o.gpsStripped) stats.gpsStripped += 1;
      if (o.height > o.width) stats.portraits += 1;
      if (o.orientation !== 1) stats.nonUpright += 1;
      stats.afterBytes += o.afterSize;
    }
  } finally {
    await fs.rm(TMP_DIR, { recursive: true, force: true });
  }

  // Re-run prepare-photos.mjs to prune stale .converted/*.jpg files and refresh metadata.json
  await execFileAsync(process.execPath, [path.join(__dirname, 'prepare-photos.mjs')]);

  const afterEntries = await fs.readdir(PHOTOS_DIR, { withFileTypes: true });
  const afterCount = afterEntries.filter(
    (e) => e.isFile() && !e.name.startsWith('.') && SUPPORTED_EXT_RE.test(e.name)
  ).length;

  console.log('[optimize-photos] Summary:');
  console.log(`  Photos: ${files.length} -> ${afterCount}`);
  console.log(
    `  Converted/optimized: ${stats.heicConverted} HEIC->JPG, ${stats.jpgOptimized} JPG, ${stats.pngOptimized} PNG, ${stats.skipped} skipped`
  );
  console.log(`  Source size: ${formatMB(beforeBytes)} -> ${formatMB(stats.afterBytes)}`);
  console.log(
    `  EXIF dates preserved: ${stats.datedAfter}/${stats.datedBefore} | GPS stripped: ${stats.gpsStripped}`
  );
  console.log(
    `  Portraits: ${stats.portraits} | Non-upright orientation count: ${stats.nonUpright}`
  );

  if (afterCount !== files.length) {
    throw new Error(`[optimize-photos] Photo count mismatch: ${files.length} -> ${afterCount}`);
  }
}

optimizePhotos().catch((err) => {
  console.error('[optimize-photos] Failed:', err);
  process.exit(1);
});
