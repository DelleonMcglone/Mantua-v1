import {
  compactCount,
  postedLabel,
  safeSocialUrl,
  shownPosts,
  SOURCE_NAME,
  type SocialPost,
  type SocialPostsResult,
} from "./social-posts-core.ts";

/**
 * Social posts in the analysis: the highest-rated posts about a game on X
 * and Reddit, each in its author's exact words with the author, the time
 * and the source linked to the original, as both services' display terms
 * ask. Opinion, shown as such: nothing here feeds the probability.
 */
function Post({ post }: { post: SocialPost }) {
  const url = safeSocialUrl(post, post.url);
  const authorUrl = safeSocialUrl(post, post.authorUrl);
  if (!url) return null;
  const rated = post.source === "x" ? "likes" : "points";
  return (
    <li className="rounded-[10px] border border-border-soft bg-bg-elev px-3 py-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 truncate text-[12px]">
          {authorUrl ? (
            <a
              href={authorUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold no-underline hover:underline"
            >
              {post.author}
            </a>
          ) : (
            <span className="font-semibold">{post.author}</span>
          )}{" "}
          <span className="text-text-mute">{post.handle}</span>
        </span>
        <span className="shrink-0 text-[11px] font-semibold uppercase tracking-wider text-text-mute">
          {post.source === "x" ? "𝕏" : "Reddit"}
        </span>
      </div>
      <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-snug">{post.text}</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-text-mute">
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="underline decoration-border-soft underline-offset-2 hover:decoration-text-dim"
        >
          {postedLabel(post.postedAt) || "Original post"}
        </a>
        <span>
          {compactCount(post.score)} {rated}
        </span>
        <span>{compactCount(post.replies)} replies</span>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="ml-auto underline decoration-border-soft underline-offset-2 hover:decoration-text-dim"
        >
          View on {SOURCE_NAME[post.source]}
        </a>
      </div>
    </li>
  );
}

export function SocialPostsCard({ result }: { result: SocialPostsResult }) {
  const posts = shownPosts(result);
  if (posts.length === 0) return null;
  return (
    <div className="flex flex-col gap-2" data-testid="social-posts-card">
      <div>
        <div className="text-[13px] font-semibold">What people are saying · {result.matchup}</div>
        <div className="text-[11px] text-text-mute">
          The highest-rated posts published up to two hours before kickoff. Opinion, not evidence:
          none of this changes the probability.
        </div>
      </div>
      <ul className="flex flex-col gap-2">
        {posts.map((p) => (
          <Post key={`${p.source}:${p.id}`} post={p} />
        ))}
      </ul>
    </div>
  );
}
