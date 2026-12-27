import assert from "node:assert/strict";
import test from "node:test";
import { resolvePeriod } from "../lib/dates";
import type { RawHistoryRow } from "../lib/livedune/types";
import { bucketDays } from "../lib/metrics";
import { buildReport, type Source } from "../lib/report";

async function report(from: string, to: string, rows: RawHistoryRow[]) {
  const source: Source = {
    listAccounts: async () => [{
      id: 1, type: "telegram", project: "A", name: "Канал", social_id: "1", url: "", short_name: "", is_linked: true,
    }],
    getHistory: async (_, start, end) => rows.filter(r => r.created >= start && r.created <= end),
    getPosts: async () => [],
  };
  const result = await buildReport(source, "telegram", resolvePeriod(from, to));
  assert.ok(result);
  return result;
}

test("Прирост за 30 дней включает +30 первого дня", async () => {
  const r = await report("2024-11-28", "2024-12-27", [
    { created: "2024-11-27", followers: 1000 },
    { created: "2024-11-28", followers: 1030 },
    { created: "2024-12-27", followers: 1200 },
  ]);
  assert.equal(r.days[0].followersDelta, 30);
  assert.equal(r.totals.followers, 1200);
  assert.equal(r.totals.followersDelta, 200);
});

test("один день и предыдущий день считаются по численности, независимо от подписок и отписок", async () => {
  const r = await report("2024-12-26", "2024-12-26", [
    { created: "2024-12-24", followers: 700 },
    { created: "2024-12-25", followers: 750 },
    { created: "2024-12-26", followers: 730, gained: 10, lost: 25 },
  ]);
  assert.equal(r.totals.followersDelta, -20);
  assert.equal(r.totals.followersDelta, r.days[0].followersDelta);
  assert.equal(r.prevTotals.followersDelta, 50);
  assert.equal(r.totals.gained, 10);
  assert.equal(r.totals.lost, 25);
});

test("при пропуске внутри периода итог известен, но изменение за отдельный день неизвестно", async () => {
  const r = await report("2025-01-06", "2025-01-08", [
    { created: "2025-01-05", followers: 0 },
    { created: "2025-01-06", followers: 10 },
    { created: "2025-01-08", followers: 14 },
  ]);
  assert.equal(r.totals.followersDelta, 14);
  assert.deepEqual(r.days.map(d => d.followersDelta), [10, null, null]);
  assert.equal(bucketDays(r.days, "week")[0].followersDelta, 14);
  assert.equal(bucketDays(r.days, "month")[0].followersDelta, 14);
});

test("при пропуске на границе периода нельзя подставлять соседнее значение", async () => {
  const rows = [
    { created: "2025-01-04", followers: 10 },
    { created: "2025-01-06", followers: 15 },
    { created: "2025-01-07", followers: 15 },
  ];
  const missingStart = await report("2025-01-06", "2025-01-07", rows);
  assert.equal(missingStart.totals.followersDelta, null);
  assert.equal(missingStart.days[0].followersDelta, null);
  assert.equal(bucketDays(missingStart.days, "week")[0].followersDelta, null);
  assert.equal((await report("2025-01-07", "2025-01-08", rows)).totals.followersDelta, null);
  assert.equal((await report("2025-01-07", "2025-01-07", rows)).totals.followersDelta, 0);
});
