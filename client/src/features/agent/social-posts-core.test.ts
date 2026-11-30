import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  compactCount,
  postedLabel,
  safeSocialUrl,
  shownPosts,
  type SocialPost,
} from "./social-posts-core.ts";

const post = (over: Partial<SocialPost> = {}): SocialPost => ({
  source: "x",
  id: "1",
  author: "A Reporter",
  handle: "@reporter",
  authorUrl: "https://x.com/reporter",
  text: "Snow in Buffalo all afternoon.",
  score: 1234,
  replies: 12,
  postedAt: "2026-12-06T15:00:00.000Z",
  url: "https://x.com/reporter/status/1",
  ...over,
});

void describe("social posts card helpers", () => {
  void it("keeps a link only on the post's own service", () => {
    const own = "https://x.com/reporter/status/1";
    assert.equal(safeSocialUrl(post(), own), own);
    assert.equal(safeSocialUrl(post(), "https://x.com.evil.example/a"), null);
    assert.equal(safeSocialUrl(post(), "javascript:alert(1)"), null);
    assert.equal(safeSocialUrl(post({ source: "reddit" }), "https://x.com/a"), null);
    const thread = "https://www.reddit.com/r/nfl/comments/abc/t/";
    assert.equal(safeSocialUrl(post({ source: "reddit" }), thread), thread);
  });

  void it("shows posts from both sources, dropping empty text and unsafe links", () => {
    const ok = { status: "ok" as const, note: null };
    const shown = shownPosts({
      status: "ok",
      x: { ...ok, posts: [post(), post({ id: "2", url: "https://elsewhere.example/2" })] },
      reddit: {
        ...ok,
        posts: [
          post({ source: "reddit", id: "r1", url: "https://www.reddit.com/r/nfl/comments/r1/t/" }),
          post({ source: "reddit", id: "r2", text: " ", url: "https://www.reddit.com/r/nfl/x" }),
        ],
      },
    });
    assert.deepEqual(
      shown.map((p) => p.id),
      ["1", "r1"],
    );
    assert.deepEqual(shownPosts({ status: "not_connected" }), []);
    assert.deepEqual(shownPosts({ status: "ok" }), []);
  });

  void it("formats counts and times", () => {
    assert.equal(compactCount(999), "999");
    assert.equal(compactCount(1234), "1.2K");
    assert.equal(compactCount(45_600), "46K");
    assert.equal(compactCount(2_300_000), "2.3M");
    assert.equal(postedLabel("nonsense"), "");
    assert.notEqual(postedLabel("2026-12-06T15:00:00.000Z"), "");
  });
});
