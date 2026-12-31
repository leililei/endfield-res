#!/usr/bin/env node
// Builds the three-level character resource manifest for GitHub Pages,
// following the Anime Archive Manifest v1 spec (metadata / shard / item):
//   _anime_archive.manifest.json                    metadata
//   _anime_archive/character/_index.json            shard summaries
//   _anime_archive/character/<id>.json              item details
//
// Usage:
//   node _anime_archive.build.mjs          # write/update metadata, shard and item files
//   node _anime_archive.build.mjs --check  # exit 1 if generated files are stale; write nothing
//
// Data sources (all inside this repository):
//   table/CharacterTable.json            role id -> name reference
//   table/ForesightCharGrowthTable.json  fallback name reference for characters not in CharacterTable
//   table/I18nTextTable_*.json           localised names, one file per locale
//   assets/beyond/dynamicassets/gameplay/ui/sprites/characterportrait/*.png
//   assets/beyond/dynamicassets/gameplay/ui/sprites/charicon/*.png
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.dirname(fileURLToPath(import.meta.url));
const checkOnly = process.argv.includes('--check');

// Metadata (see docs/MANIFEST_SPEC.md in anime-archive).
const GAME_NAME_I18N = { 'zh-CN': '明日方舟：终末地', 'en-US': 'Arknights: Endfield' };
const BASE_URI = './';
const CATEGORY = 'character';
const CATEGORY_NAME_I18N = { 'zh-CN': '角色' };

const MANIFEST_REL = '_anime_archive.manifest.json';
const SHARD_DIR = '_anime_archive';
const SHARD_REL = `${SHARD_DIR}/${CATEGORY}/_index.json`;
const itemRel = (id) => `${SHARD_DIR}/${CATEGORY}/${id}.json`;

const SPRITES_DIR = 'assets/beyond/dynamicassets/gameplay/ui/sprites';
const PORTRAIT_DIR = `${SPRITES_DIR}/characterportrait`;
const CHARICON_DIR = `${SPRITES_DIR}/charicon`;
const CHARICON_SIZE = { width: 152, height: 212 };
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// I18nTextTable_<SUFFIX>.json -> BCP 47 locale tag. New suffixes are picked up
// automatically; an unknown suffix is used as its own key.
const LOCALE_BY_SUFFIX = {
  BR: 'pt-BR', CN: 'zh-CN', DE: 'de-DE', EN: 'en-US', FR: 'fr-FR', ID: 'id-ID',
  IT: 'it-IT', JP: 'ja-JP', KR: 'ko-KR', MX: 'es-MX', RU: 'ru-RU', TC: 'zh-TW',
  TH: 'th-TH', VN: 'vi-VN',
};

// 64-bit localization IDs cannot be represented exactly as JS numbers.
// Keep the original token from the JSON source instead of the rounded Number.
const BIG = '\u0000BIG:';
function parseBig(raw) {
  return JSON.parse(raw, (key, value, context) => {
    if (typeof value === 'number' && !Number.isSafeInteger(value) && context && context.source)
      return BIG + context.source;
    return value;
  });
}

function idString(value) {
  if (typeof value === 'string' && value.startsWith(BIG)) return value.slice(BIG.length);
  if (typeof value === 'number') return BigInt(value).toString();
  if (value === undefined || value === null) return '';
  return String(value);
}

function readRepoJson(relativePath, big = false) {
  const raw = fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
  return big ? parseBig(raw) : JSON.parse(raw);
}

function readLocalizationTables() {
  const tableDir = path.join(repoRoot, 'table');
  const files = fs.readdirSync(tableDir)
    .filter((name) => /^I18nTextTable_[A-Za-z0-9-]+\.json$/.test(name))
    .sort((a, b) => a.localeCompare(b, 'en'));
  if (files.length === 0) throw new Error('No I18nTextTable_*.json files in table/');

  const seen = new Set();
  return files.map((file) => {
    const suffix = file.match(/^I18nTextTable_([A-Za-z0-9-]+)\.json$/)[1];
    const locale = LOCALE_BY_SUFFIX[suffix] || suffix;
    if (seen.has(locale)) throw new Error('Duplicate locale from I18n tables: ' + locale);
    seen.add(locale);
    return { file, locale, values: readRepoJson('table/' + file) };
  });
}

function readPngSize(relativePath) {
  const buffer = fs.readFileSync(path.join(repoRoot, relativePath));
  if (buffer.length < 24 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE))
    throw new Error('Not a PNG: ' + relativePath);
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (!width || !height) throw new Error('Invalid PNG size: ' + relativePath);
  return { width, height };
}

function stableJson(value) {
  return JSON.stringify(value, null, 2) + '\n';
}

function listItemJsonFiles() {
  const dir = path.join(repoRoot, SHARD_DIR, CATEGORY);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json') && entry.name !== '_index.json')
    .map((entry) => `${SHARD_DIR}/${CATEGORY}/${entry.name}`);
}

function readCharacterNames(id, characters, foresight, localizationTables) {
  // CharacterTable is the primary source. chr_0039_mimino is absent from it and
  // only has a name reference in ForesightCharGrowthTable in this game snapshot.
  const source = characters[id] || foresight[id];
  const nameId = source && source.name ? idString(source.name.id) : '';
  const nameI18n = {};
  for (const { locale, values } of localizationTables) {
    const value = nameId ? values[nameId] : '';
    if (typeof value === 'string' && value.trim() !== '') nameI18n[locale] = value;
  }
  const missing = localizationTables.filter(({ locale }) => !(locale in nameI18n));
  if (missing.length) {
    throw new Error(`${id}: missing name in ${missing.map((entry) => entry.file).join(', ')}`);
  }
  return nameI18n;
}

function buildImageAsset(id, portraitFile) {
  const portraitUri = `${PORTRAIT_DIR}/${portraitFile}`;
  const thumbnailUri = `${CHARICON_DIR}/icon_${id}.png`;
  readPngSize(portraitUri);
  const thumbnailSize = readPngSize(thumbnailUri);
  if (thumbnailSize.width !== CHARICON_SIZE.width || thumbnailSize.height !== CHARICON_SIZE.height) {
    throw new Error(
      `Unexpected charicon size for ${id}: ${thumbnailSize.width}x${thumbnailSize.height}`,
    );
  }
  return { type: 'image', uri: portraitUri, thumbnail_uri: thumbnailUri };
}

// Item detail: id, links, name_i18n, asset (first entry image), attributes.
function buildItemDetail(id, nameI18n, imageAsset) {
  return {
    id,
    links: [],
    name_i18n: nameI18n,
    asset: [imageAsset],
    attributes: {},
  };
}

// Summary: id, category, name_i18n, thumbnail_uri, attributes.
function summarizeItem(detail) {
  return {
    id: detail.id,
    category: CATEGORY,
    name_i18n: detail.name_i18n,
    thumbnail_uri: detail.asset[0].thumbnail_uri,
    attributes: detail.attributes,
  };
}

function buildCharacterArchive() {
  const characters = readRepoJson('table/CharacterTable.json', true);
  const foresight = readRepoJson('table/ForesightCharGrowthTable.json', true);
  const localizationTables = readLocalizationTables();
  const locales = localizationTables.map((table) => table.locale);
  const portraitDir = path.join(repoRoot, PORTRAIT_DIR);
  const portraitFiles = fs.readdirSync(portraitDir)
    .filter((name) => name.toLowerCase().endsWith('.png'))
    .sort((a, b) => a.localeCompare(b, 'en'));
  if (portraitFiles.length === 0) throw new Error('No character portraits found: ' + PORTRAIT_DIR);

  const details = [];
  const seenIds = new Set();
  for (const file of portraitFiles) {
    const id = path.basename(file, path.extname(file));
    if (seenIds.has(id)) throw new Error('Duplicate id: ' + id);
    seenIds.add(id);
    const nameI18n = readCharacterNames(id, characters, foresight, localizationTables);
    details.push(buildItemDetail(id, nameI18n, buildImageAsset(id, file)));
  }

  const shard = {
    category: CATEGORY,
    category_name_i18n: CATEGORY_NAME_I18N,
    items: details.map(summarizeItem),
  };
  const manifest = {
    game_name_i18n: GAME_NAME_I18N,
    locales,
    base_uri: BASE_URI,
    shards: [{ category: CATEGORY, category_name_i18n: CATEGORY_NAME_I18N }],
  };
  return { manifest, shard, details, locales };
}

function buildTargets() {
  const { manifest, shard, details, locales } = buildCharacterArchive();
  const targets = [
    { rel: MANIFEST_REL, text: stableJson(manifest) },
    { rel: SHARD_REL, text: stableJson(shard) },
    ...details.map((detail) => ({ rel: itemRel(detail.id), text: stableJson(detail) })),
  ];
  const expectedItemFiles = new Set(details.map((detail) => itemRel(detail.id)));
  const staleItemFiles = listItemJsonFiles().filter((rel) => !expectedItemFiles.has(rel));
  return { targets, staleItemFiles, itemCount: details.length, localeCount: locales.length };
}

function isUpToDate(rel, text) {
  const abs = path.join(repoRoot, rel);
  if (!fs.existsSync(abs)) return false;
  // Git may check files out with CRLF on Windows; generated JSON always uses LF.
  return fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') === text;
}

function describeStale(staleTargets, staleItemFiles) {
  return staleTargets.map(({ rel }) => rel)
    .concat(staleItemFiles.map((rel) => `${rel}（旧条目）`));
}

function run() {
  const { targets, staleItemFiles, itemCount, localeCount } = buildTargets();

  if (checkOnly) {
    const staleTargets = targets.filter(({ rel, text }) => !isUpToDate(rel, text));
    const staleReasons = describeStale(staleTargets, staleItemFiles);
    if (staleReasons.length) {
      console.error(
        'Stale generated files: ' +
        staleReasons.slice(0, 20).join(', ') +
        (staleReasons.length > 20 ? `, … ${staleReasons.length} total` : ''),
      );
      process.exit(1);
    }
    console.log(
      `OK: ${MANIFEST_REL}, ${SHARD_REL} and ${itemCount} item files are up to date ` +
      `(${itemCount} character resources, ${localeCount} locales).`,
    );
    return;
  }

  let wrote = 0;
  for (const { rel, text } of targets) {
    if (isUpToDate(rel, text)) continue;
    const abs = path.join(repoRoot, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text, 'utf8');
    wrote += 1;
  }
  for (const rel of staleItemFiles) fs.unlinkSync(path.join(repoRoot, rel));
  console.log(
    `wrote ${wrote} files (${itemCount} items, 1 shard, 1 metadata); ` +
    `${itemCount} character resources, ${localeCount} locales; ` +
    `removed ${staleItemFiles.length} stale item files`,
  );
}

run();
