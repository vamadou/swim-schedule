import { useRef, useState } from 'preact/hooks';
import { APP_ROOT } from '../brand';
import type { Lang, MessageKey, Translate } from '../i18n';
import chapters from './guide.json';

/** Title and description of each chapter of the help video (see scripts/help-video). */
const CAPTIONS: Record<string, [MessageKey, MessageKey]> = {
  import: ['guideImportTitle', 'guideImport'],
  search: ['guideSearchTitle', 'guideSearch'],
  follow: ['guideFollowTitle', 'guideFollow'],
  followed: ['guideFollowedTitle', 'guideFollowed'],
  hide: ['guideHideTitle', 'guideHide'],
  heat: ['guideHeatTitle', 'guideHeat'],
  adjust: ['guideAdjustTitle', 'guideAdjust'],
  programme: ['guideProgrammeTitle', 'guideProgramme'],
};

function timestamp(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

/**
 * The help video with its chapters. The captions are text of the app, not of the video:
 * they follow the interface language and remain readable when the video cannot load.
 */
export function Guide({ lang, tr }: { lang: Lang; tr: Translate }) {
  const video = useRef<HTMLVideoElement>(null);
  const [current, setCurrent] = useState(0);
  // Without an H.264 decoder (some Linux browsers) the video would stay blank: show the text only.
  const [failed, setFailed] = useState(() => document.createElement('video').canPlayType('video/mp4; codecs="avc1.640028"') === '');

  const follow = () => {
    const time = video.current?.currentTime ?? 0;
    let index = 0;
    chapters.forEach((c, i) => {
      if (time >= c.start - 0.05) index = i;
    });
    setCurrent(index);
  };
  const jump = (index: number) => {
    setCurrent(index);
    const player = video.current;
    if (!player) return;
    player.currentTime = chapters[index].start;
    void player.play().catch(() => {});
    // The chapter list is below the video: bring the video back into view.
    player.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  return (
    <div class="guide">
      {failed ? (
        <p class="notice error">{tr('guideOffline')}</p>
      ) : (
        <video
          ref={video}
          src={`${APP_ROOT}help/guide-${lang}.mp4`}
          poster={`${APP_ROOT}help/guide-${lang}.jpg`}
          controls
          playsInline
          muted
          preload="metadata"
          aria-label={tr('guideTitle')}
          onTimeUpdate={follow}
          onError={() => setFailed(true)}
        />
      )}
      {!failed && (
        <p class="guide-caption" aria-live="polite">
          <strong>{tr(CAPTIONS[chapters[current].key][0])}</strong> {tr(CAPTIONS[chapters[current].key][1])}
        </p>
      )}
      <ol class="guide-steps">
        {chapters.map((chapter, i) => {
          const [title, text] = CAPTIONS[chapter.key];
          return (
            <li>
              <button type="button" class={i === current && !failed ? 'on' : ''} disabled={failed} aria-current={i === current && !failed ? 'step' : undefined} onClick={() => jump(i)}>
                <span class="guide-time">{timestamp(chapter.start)}</span>
                <span class="guide-text">
                  <strong>{tr(title)}</strong>
                  <span>{tr(text)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
