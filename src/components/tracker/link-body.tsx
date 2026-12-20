import { Fragment } from "react";

const URL_RE = /https?:\/\/[^\s<>"']+/g;
const IMAGE_RE = /\.(png|jpe?g|gif|webp|avif|svg)(?=[?#]|$)/i;
const VIDEO_RE = /\.(mp4|webm|mov|m4v)(?=[?#]|$)/i;

/**
 * Comment text with links. Image and video links play or show in place; any other link opens in a new tab.
 * Only http and https links are made clickable.
 */
export function LinkBody({ text }: { text: string }) {
  const urls = text.match(URL_RE) ?? [];
  const parts = text.split(URL_RE);
  return (
    <div className="space-y-2 text-[13px] leading-relaxed text-foreground">
      <p className="whitespace-pre-wrap break-words">
        {parts.map((part, i) => (
          <Fragment key={i}>
            {part}
            {urls[i] && (
              <a
                href={urls[i]}
                target="_blank"
                rel="noopener noreferrer"
                className="break-all text-primary underline-offset-2 hover:underline"
              >
                {urls[i]}
              </a>
            )}
          </Fragment>
        ))}
      </p>
      {urls.map((url) => {
        const path = url.split(/[?#]/)[0];
        if (IMAGE_RE.test(path)) {
          return (
            <a
              key={url}
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="block"
            >
              {/* Remote image previews: the user pasted these links on purpose. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={url}
                alt="Linked image"
                loading="lazy"
                className="max-h-72 rounded-md border border-border object-contain"
              />
            </a>
          );
        }
        if (VIDEO_RE.test(path)) {
          return (
            <video
              key={url}
              src={url}
              controls
              preload="metadata"
              className="max-h-72 w-full rounded-md border border-border bg-black"
            >
              <track kind="captions" />
            </video>
          );
        }
        return null;
      })}
    </div>
  );
}
