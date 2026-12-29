import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  aggregateEvents,
  appendEvent,
  isAdminAuthorized,
  sanitizeEvent,
} from "../src/events.js";

test("sanitizes valid events and truncates long fields", () => {
  const event = sanitizeEvent({
    type: "play",
    clientId: "123e4567-e89b-12d3-a456-426614174000",
    trackId: "1-xGerv5FOk",
    title: "x".repeat(500),
    query: "ignored for plays",
  });
  assert.equal(event.type, "play");
  assert.equal(event.clientId, "123e4567-e89b-12d3-a456-426614174000");
  assert.equal(event.trackId, "1-xGerv5FOk");
  assert.equal(event.title.length, 200);
});

test("rejects unknown event types and normalizes bad client ids", () => {
  assert.equal(sanitizeEvent({ type: "page_leave" }), null);
  assert.equal(sanitizeEvent(null), null);
  assert.equal(sanitizeEvent({ type: "search", clientId: "x" }).clientId, "unknown");
  assert.equal(sanitizeEvent({ type: "search", query: "  afro beat  " }).query, "afro beat");
});

test("admin authorization requires the exact bearer token", () => {
  const request = (authorization) => ({ headers: { authorization } });
  assert.equal(isAdminAuthorized(request("Bearer s3cret-token"), "s3cret-token"), true);
  assert.equal(isAdminAuthorized(request("Bearer wrong-token"), "s3cret-token"), false);
  assert.equal(isAdminAuthorized(request(undefined), "s3cret-token"), false);
  assert.equal(isAdminAuthorized(request("Bearer s3cret-token"), ""), false);
  assert.equal(isAdminAuthorized(request("Bearer s3cret-token"), undefined), false);
});

test("aggregates usage from the JSONL event log", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "mijo-events-"));
  const file = path.join(dir, "events.jsonl");
  const lines = [
    { type: "app_open", clientId: "client-aaaa1111", at: "2026-12-28T10:00:00.000Z" },
    { type: "search", clientId: "client-aaaa1111", query: "alan walker", at: "2026-12-28T10:01:00.000Z" },
    { type: "play", clientId: "client-aaaa1111", trackId: "abc", title: "Alan Walker - Alone", at: "2026-12-28T10:02:00.000Z" },
    { type: "play", clientId: "client-bbbb2222", trackId: "abc", title: "Alan Walker - Alone", at: "2026-12-29T09:00:00.000Z" },
    { type: "download", clientId: "client-bbbb2222", trackId: "xyz", title: "Levels", at: "2026-12-29T09:05:00.000Z" },
  ];
  await writeFile(file, `${lines.map((l) => JSON.stringify(l)).join("\n")}\nnot-json\n`, "utf8");

  const stats = await aggregateEvents(file);
  assert.equal(stats.totalEvents, 5);
  assert.equal(stats.skippedLines, 1);
  assert.equal(stats.uniqueClients, 2);
  assert.equal(stats.byType.play, 2);
  assert.equal(stats.byType.app_open, 1);
  assert.equal(stats.lastEventAt, "2026-12-29T09:05:00.000Z");
  assert.deepEqual(stats.topTracks, [
    { trackId: "abc", title: "Alan Walker - Alone", count: 2 },
  ]);
  assert.deepEqual(stats.topSearches, [{ query: "alan walker", count: 1 }]);
  assert.deepEqual(
    stats.byDay.map((d) => [d.day, d.total, d.play]),
    [
      ["2026-12-28", 3, 1],
      ["2026-12-29", 2, 1],
    ],
  );
});

test("append creates parent directories and round-trips through aggregation", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "mijo-events-"));
  const file = path.join(dir, "nested", "events.jsonl");
  await appendEvent(file, { type: "app_open", clientId: "client-cccc3333", at: "2026-12-29T00:00:00.000Z" });
  const stats = await aggregateEvents(file);
  assert.equal(stats.totalEvents, 1);
  assert.equal(stats.uniqueClients, 1);
});

test("aggregation of a missing file returns empty stats", async () => {
  const stats = await aggregateEvents("/tmp/mijo-definitely-missing-events.jsonl");
  assert.equal(stats.totalEvents, 0);
  assert.equal(stats.uniqueClients, 0);
  assert.deepEqual(stats.byDay, []);
});
