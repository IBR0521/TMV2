"use client";

import { useRef } from "react";

/**
 * The hero's second button: the 45-second explainer (docs/video), played in a
 * window over the page.
 *
 * Competitors keep their product video one click away rather than playing it
 * in the hero (Truckbase "Take a tour", Alvys "Watch"); the page stays the
 * page. The file loads only when the button is pressed (preload none), plays
 * with sound because the visitor asked for it, and carries captions of what
 * the voice says. Escape, the Close button or a click outside closes it and
 * stops the sound.
 *
 * The files are made by scripts/video/render.mjs into public/video.
 */
export function WatchVideo() {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);

  const open = () => {
    dialog.current?.showModal();
    void video.current?.play().catch(() => {
      // A browser that refuses to start the sound leaves the controls to the visitor.
    });
  };
  const close = () => dialog.current?.close();

  return (
    <>
      <button type="button" className="btn btn-secondary" onClick={open}>
        <span className="play" aria-hidden="true" />
        Watch it in 45 seconds
      </button>
      <dialog
        ref={dialog}
        className="watch"
        aria-label="TruckMates in 45 seconds"
        onClose={() => video.current?.pause()}
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <div className="watch-body">
          <div className="watch-head">
            <span>TruckMates in 45 seconds</span>
            <button type="button" className="watch-close" onClick={close}>
              Close
            </button>
          </div>
          <video
            ref={video}
            className="watch-video"
            controls
            playsInline
            preload="none"
            poster="/video/truckmates-45s.jpg"
            width={1920}
            height={1080}
          >
            <source src="/video/truckmates-45s.mp4" type="video/mp4" />
            <track kind="captions" src="/video/truckmates-45s.vtt" srcLang="en" label="English" />
          </video>
        </div>
      </dialog>
    </>
  );
}
