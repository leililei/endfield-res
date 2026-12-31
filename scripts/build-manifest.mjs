#!/usr/bin/env node
// Builds the character resource shard and the game manifest for GitHub Pages.
// Usage:
//   node scripts/build-manifest.mjs          # write/update manifest.json and the character shard
//   node scripts/build-manifest.mjs --check  # exit 1 if generated files are stale; write nothing
//
// Data sources (all inside this repository):
//   table/CharacterTable.json            role id -> name reference
//   table/ForesightCharGrowthTable.json  fallback name reference for characters not in CharacterTable
//   table/I18nTextTable_*.json           localised names, one file per locale
//   assets/beyond/dynamicassets/gameplay/ui/sprites/characterportrait/*.png
//   assets/beyond/dynamicassets/gameplay/ui/sprites/<avatar variant>/*.png
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const checkOnly = process.argv.includes('--check');

const SCHEMA_VERSION = 1;
const GAME_ID = 'arknights-endfield';
const GAME_NAME_I18N = { 'zh-CN': '明日方舟：终末地', 'en-US': 'Arknights: Endfield' };
const CATEGORY = 'character';
const CATEGORY_NAME_I18N = { 'zh-CN': '角色' };
const SPRITES_DIR = 'assets/beyond/dynamicassets/gameplay/ui/sprites';
const PORTRAIT_DIR = `${SPRITES_DIR}/characterportrait`;
const SHARD_REL = 'data/resources/character.json';
const MANIFEST_REL = 'manifest.json';
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// The character thumbnail is the 152x212 charicon variant.
const CHARICON_DIR = `${SPRITES_DIR}/charicon`;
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

function buildCharacterShard() {
  const characters = readRepoJson('table/CharacterTable.json', true);
  const foresight = readRepoJson('table/ForesightCharGrowthTable.json', true);
  const localizationTables = readLocalizationTables();
  const portraitDir = path.join(repoRoot, PORTRAIT_DIR);
  const files = fs.readdirSync(portraitDir)
    .filter((name) => name.toLowerCase().endsWith('.png'))
    .sort((a, b) => a.localeCompare(b, 'en'));

  const items = files.map((file) => {
    const id = path.basename(file, path.extname(file));
    const abs = path.join(portraitDir, file);
    const stat = fs.statSync(abs);
    if (!stat.isFile()) throw new Error('Not a regular file: ' + file);
    readPngSize(`${PORTRAIT_DIR}/${file}`);

    // CharacterTable is the primary source. chr_0039_mimino is absent from it and
    // only has a name reference in ForesightCharGrowthTable in this game snapshot.
    const source = characters[id] || foresight[id];
    const nameId = source && source.name ? idString(source.name.id) : '';
    const nameI18n = {};
    for (const { locale, values } of localizationTables) {
      const value = nameId ? values[nameId] : '';
      if (typeof value === 'string' && value.trim() !== '') nameI18n[locale] = value;
    }
    const missingLocales = localizationTables.filter(({ locale }) => !(locale in nameI18n));
    if (missingLocales.length) {
      throw new Error(`${id}: missing name in ${missingLocales.map((x) => x.file).join(', ')}`);
    }

    const rel = `${PORTRAIT_DIR}/${file}`;
    const thumbnailUri = `${CHARICON_DIR}/icon_${id}.png`;
    const thumbnailSize = readPngSize(thumbnailUri);
    if (thumbnailSize.width !== 152 || thumbnailSize.height !== 212)
      throw new Error(`Unexpected charicon size for ${id}: ${thumbnailSize.width}x${thumbnailSize.height}`);
    return {
      id,
      category: CATEGORY,
      links: [],
      name_i18n: nameI18n,
      asset: { type: 'image', uri: rel, thumbnail_uri: thumbnailUri },
    };
  });

  const ids = new Set();
  for (const item of items) {
    if (ids.has(item.id)) throw new Error('Duplicate id: ' + item.id);
    ids.add(item.id);
  }
  if (items.length === 0) throw new Error('No character portraits found: ' + PORTRAIT_DIR);

  return {
    schema_version: SCHEMA_VERSION,
    game_id: GAME_ID,
    category: CATEGORY,
    category_name_i18n: CATEGORY_NAME_I18N,
    count: items.length,
    items,
  };
}

function stableJson(value) {
  return JSON.stringify(value, null, 2) + '\n';
}

const shardAbs = path.join(repoRoot, SHARD_REL);
const oldShardText = fs.existsSync(shardAbs) ? fs.readFileSync(shardAbs, 'utf8') : '';
let oldShard = null;
try { oldShard = oldShardText ? JSON.parse(oldShardText) : null; } catch { oldShard = null; }
const shard = buildCharacterShard();
const shardText = stableJson(shard);
const manifestRel = MANIFEST_REL;
const manifestAbs = path.join(repoRoot, manifestRel);
const oldManifestText = fs.existsSync(manifestAbs) ? fs.readFileSync(manifestAbs, 'utf8') : '';
let oldManifest = null;
try { oldManifest = oldManifestText ? JSON.parse(oldManifestText) : null; } catch { oldManifest = null; }

const shardEntry = {
  category: CATEGORY,
  category_name_i18n: CATEGORY_NAME_I18N,
  url: SHARD_REL,
  count: shard.count,
};
const manifestWithoutTime = {
  schema_version: SCHEMA_VERSION,
  game_id: GAME_ID,
  game_name_i18n: GAME_NAME_I18N,
  shards: [shardEntry],
};
const oldWithoutTime = oldManifest
  ? (({ updated_at, ...rest }) => rest)(oldManifest)
  : null;
const unchangedSinceLastRun = oldManifest && oldManifest.updated_at &&
  JSON.stringify(oldWithoutTime) === JSON.stringify(manifestWithoutTime) &&
  oldManifestText.trimEnd() === stableJson(oldManifest).trimEnd() &&
  oldShardText === shardText;
const updatedAt = unchangedSinceLastRun
  ? oldManifest.updated_at
  : (process.env.SOURCE_DATE_EPOCH
      ? new Date(Number(process.env.SOURCE_DATE_EPOCH) * 1000).toISOString()
      : new Date().toISOString());
const manifest = {
  schema_version: SCHEMA_VERSION,
  game_id: GAME_ID,
  game_name_i18n: GAME_NAME_I18N,
  updated_at: updatedAt,
  shards: [shardEntry],
};
const manifestText = stableJson(manifest);

const targets = [
  { rel: SHARD_REL, text: shardText },
  { rel: MANIFEST_REL, text: manifestText },
];

if (checkOnly) {
  const stale = targets.filter(({ rel, text }) => {
    const abs = path.join(repoRoot, rel);
    return !fs.existsSync(abs) || fs.readFileSync(abs, 'utf8') !== text;
  });
  if (stale.length) {
    console.error('Stale generated files: ' + stale.map((x) => x.rel).join(', '));
    process.exit(1);
  }
  console.log(`OK: ${MANIFEST_REL} and ${SHARD_REL} are up to date (${shard.count} character resources, ${Object.keys(shard.items[0].name_i18n).length} locales).`);
  process.exit(0);
}

for (const { rel, text } of targets) {
  const abs = path.join(repoRoot, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  if (!fs.existsSync(abs) || fs.readFileSync(abs, 'utf8') !== text) {
    fs.writeFileSync(abs, text, 'utf8');
    console.log('wrote ' + rel);
  } else {
    console.log('unchanged ' + rel);
  }
}
console.log(`${shard.count} character resources, ${Object.keys(shard.items[0].name_i18n).length} locales; manifest updated_at=${manifest.updated_at}`);
