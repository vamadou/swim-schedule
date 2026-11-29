import { useState } from 'preact/hooks';
import type { MessageKey, Translate } from '../i18n';
import type { Meet } from '../parser/types';
import { SHARE_REPO, ShareError, parseShareLink, seal, shareLink, upload, type ShareErrorCode, type ShareRef } from '../share';
import type { Prefs } from '../store';

const ERRORS: Record<ShareErrorCode, MessageKey> = {
  token: 'shareErrToken',
  access: 'shareErrAccess',
  network: 'shareErrNetwork',
  'not-found': 'shareErrNotFound',
  key: 'shareErrKey',
  invalid: 'shareErrInvalid',
};

export function shareErrorMessage(error: unknown, tr: Translate): string {
  return error instanceof ShareError ? tr(ERRORS[error.code], { repo: SHARE_REPO }) : tr('shareErrNetwork', { repo: SHARE_REPO });
}

interface SharePanelProps {
  meet: Meet;
  prefs: Prefs;
  setPrefs: (patch: Partial<Prefs>) => void;
  tr: Translate;
}

/** For the person who shares: enter the GitHub token once, then create a link for the meet on screen. */
export function SharePanel({ meet, prefs, setPrefs, tr }: SharePanelProps) {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const existing = prefs.shares?.[meet.id];
  const link = existing ? shareLink(existing) : '';

  const create = async () => {
    if (!prefs.shareToken) return;
    setBusy(true);
    setError('');
    setCopied(false);
    try {
      const { ref, bytes } = await seal(meet);
      await upload(bytes, ref.id, prefs.shareToken);
      setPrefs({ shares: { ...prefs.shares, [meet.id]: { ...ref, at: Date.now() } } });
    } catch (e) {
      setError(shareErrorMessage(e, tr));
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // No clipboard access: the link is selectable in the field.
    }
  };
  const send = () => void navigator.share({ title: meet.title, url: link }).catch(() => {});

  return (
    <div class="field share">
      <span class="field-label">{tr('shareTitle')}</span>
      <p class="muted small">{tr('shareIntro')}</p>
      {!prefs.shareToken ? (
        <>
          <form
            class="inline"
            onSubmit={(e) => {
              e.preventDefault();
              if (draft.trim()) setPrefs({ shareToken: draft.trim() });
              setDraft('');
            }}
          >
            <input
              id="share-token"
              type="password"
              value={draft}
              placeholder={tr('shareTokenLabel')}
              aria-label={tr('shareTokenLabel')}
              autocomplete="off"
              autocapitalize="off"
              spellcheck={false}
              onInput={(e) => setDraft((e.target as HTMLInputElement).value)}
            />
            <button type="submit">{tr('shareTokenSave')}</button>
          </form>
          <details class="help">
            <summary>{tr('shareTokenHelpTitle')}</summary>
            <ol>
              <li>{tr('shareTokenHelp1', { repo: SHARE_REPO })}</li>
              <li>{tr('shareTokenHelp2', { repo: SHARE_REPO.split('/')[1] })}</li>
              <li>{tr('shareTokenHelp3')}</li>
            </ol>
          </details>
        </>
      ) : (
        <>
          {link && (
            <>
              <input class="share-link" type="text" readOnly value={link} aria-label={tr('shareLinkLabel')} onFocus={(e) => (e.target as HTMLInputElement).select()} />
              <div class="share-actions">
                <button type="button" class="primary" onClick={() => void copy()}>
                  {copied ? tr('shareCopied') : tr('shareCopy')}
                </button>
                {'share' in navigator && (
                  <button type="button" class="secondary" onClick={send}>
                    {tr('shareSend')}
                  </button>
                )}
              </div>
            </>
          )}
          <div class="share-actions">
            <button type="button" class={link ? 'secondary' : 'primary'} disabled={busy} onClick={() => void create()}>
              {busy ? tr('shareCreating') : link ? tr('shareRenew') : tr('shareCreate')}
            </button>
            <button type="button" class="link" onClick={() => setPrefs({ shareToken: undefined })}>
              {tr('shareForgetToken')}
            </button>
          </div>
        </>
      )}
      {error && <p class="notice error">{error}</p>}
    </div>
  );
}

/** For the installed app, which a tapped link cannot reach on iPhone: paste the link received. */
export function OpenShare({ tr, onOpen }: { tr: Translate; onOpen: (ref: ShareRef) => void }) {
  const [value, setValue] = useState('');
  const [invalid, setInvalid] = useState(false);
  return (
    <details class="help open-share">
      <summary>{tr('shareOpenTitle')}</summary>
      <p>{tr('shareOpenHelp')}</p>
      <form
        class="inline"
        onSubmit={(e) => {
          e.preventDefault();
          const ref = parseShareLink(value);
          setInvalid(!ref);
          if (ref) {
            setValue('');
            onOpen(ref);
          }
        }}
      >
        <input type="text" inputMode="url" value={value} placeholder="https://…#s=…" aria-label={tr('shareOpenTitle')} autocomplete="off" autocapitalize="off" spellcheck={false} onInput={(e) => setValue((e.target as HTMLInputElement).value)} />
        <button type="submit">{tr('shareOpen')}</button>
      </form>
      {invalid && <p class="notice error">{tr('shareErrInvalid')}</p>}
    </details>
  );
}
