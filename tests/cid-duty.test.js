'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { DutyStore } = require('../src/cid-duty/storage/store');
const { formatDuration, formatExactDuration } = require('../src/cid-duty/utils/time');
const { normalizeUnit, createSessionId } = require('../src/cid-duty/services/dutyService');
const { panelEmbed, panelComponents, rosterEmbed, dmReportEmbed } = require('../src/cid-duty/utils/embeds');
const { COLORS, IDS } = require('../src/cid-duty/constants');
const setupDuty = require('../src/cid-duty/commands/setupDuty');
const roster = require('../src/cid-duty/commands/roster');

function temporaryStore() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cid-duty-'));
  return { directory, file: path.join(directory, 'store.json') };
}

function session(overrides = {}) {
  const startedAtMs = Date.parse('2026-01-01T23:50:00Z');
  return {
    id: 'CID-20260101-TEST',
    guildId: '1111111111111111111',
    userId: '2222222222222222222',
    unit: 'CID-114',
    type: 'direct',
    startedAt: new Date(startedAtMs).toISOString(),
    startedAtMs,
    ...overrides,
  };
}

test('duration formatting handles hours, minutes, and sub-minute sessions', () => {
  assert.equal(formatDuration((2 * 3600 + 34 * 60) * 1000), '2 ساعة و 34 دقيقة');
  assert.equal(formatDuration(45 * 1000), 'أقل من دقيقة');
  assert.equal(formatDuration(30 * 60 * 1000), '30 دقيقة');
  assert.equal(formatExactDuration(45 * 1000), '0 ساعة، 0 دقيقة، 45 ثانية');
});

test('duty store prevents duplicate sessions, persists active sessions, and handles midnight', () => {
  const { directory, file } = temporaryStore();
  const store = new DutyStore(file);
  const guildId = '1111111111111111111';
  const userId = '2222222222222222222';
  const active = session();

  assert.equal(store.startSession(guildId, active).created, true);
  assert.equal(store.startSession(guildId, session()).created, false);
  assert.equal(store.getActive(guildId, userId).id, active.id);

  const reloaded = new DutyStore(file);
  assert.equal(reloaded.getActive(guildId, userId).unit, 'CID-114');

  const endedAtMs = Date.parse('2026-01-02T00:20:00Z');
  const record = reloaded.endSession(guildId, userId, endedAtMs);
  assert.equal(record.durationSeconds, 30 * 60);
  assert.equal(record.durationMs, 30 * 60 * 1000);
  assert.equal(reloaded.getActive(guildId, userId), null);
  assert.equal(new DutyStore(file).listActive(guildId).length, 0);

  fs.rmSync(directory, { recursive: true, force: true });
});

test('reset clears settings and sessions for one guild only', () => {
  const { directory, file } = temporaryStore();
  const store = new DutyStore(file);
  store.updateSettings('1', { panelChannelId: '10' });
  store.startSession('1', session({ guildId: '1', userId: '2' }));
  store.startSession('3', session({ guildId: '3', userId: '4' }));

  store.resetGuild('1');
  assert.equal(store.getSettings('1').panelChannelId, null);
  assert.equal(store.listActive('1').length, 0);
  assert.equal(store.listActive('3').length, 1);

  fs.rmSync(directory, { recursive: true, force: true });
});

test('unit normalization is bounded and session ids are readable', () => {
  assert.equal(normalizeUnit('  CID-114  '), 'CID-114');
  assert.equal(normalizeUnit('CID`114'), "CID'114");
  assert.equal(normalizeUnit('   '), '');
  assert.match(createSessionId(Date.parse('2026-01-01T00:00:00Z')), /^CID-20260101-[A-F0-9]{6}$/);
});

test('CID embeds use the official navy and gold identity', () => {
  assert.equal(panelEmbed().data.color, COLORS.GOLD);
  assert.match(panelEmbed().data.title, /「 ✦ 」/);
  assert.equal(rosterEmbed([]).data.color, COLORS.NAVY);
  assert.match(rosterEmbed([]).data.title, /「 ◈ 」/);

  const record = session({ endedAtMs: Date.parse('2026-01-02T00:20:00Z'), durationMs: 30 * 60 * 1000 });
  const report = dmReportEmbed(record, { id: '2222222222222222222' }, { name: 'CID Server' });
  assert.equal(report.data.color, COLORS.GOLD);
  assert.match(report.data.title, /تقرير إغلاق المناوبة/);
  assert.ok(report.data.fields.some((field) => field.name === 'المدة'));
});

test('CID commands and panel expose the required setup and roster actions', () => {
  assert.equal(setupDuty.data.name, 'setup-duty');
  assert.deepEqual(setupDuty.data.options.map((option) => option.name), ['channels', 'publish', 'view', 'reset']);
  assert.equal(roster.data.name, 'roster');

  const buttons = panelComponents()[0].toJSON().components;
  assert.deepEqual(
    buttons.map((button) => button.custom_id),
    [IDS.panelLoginDirect, IDS.panelLoginIndirect, IDS.panelLogout],
  );
});
