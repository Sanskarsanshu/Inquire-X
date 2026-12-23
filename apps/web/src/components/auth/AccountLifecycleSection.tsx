'use client';

import { useState, type FormEvent } from 'react';
import { AlertTriangle, PauseCircle, Trash2 } from 'lucide-react';
import { BlockButton } from '@/components/ui/app-dashboard-shell-utils/app-block-kit';
import { CorbelSheet } from '@/components/ui/corbel-shell';
import { ApiClientError, usersApi } from '@/lib/api';
import type { AppLang } from '@/lib/i18n';

export interface AccountLifecycleSectionProps {
  portal: 'user' | 'advocate';
  lang?: AppLang;
  onAccountEnded: (action: 'deactivated' | 'deleted') => void;
  onToast: (msg: string) => void;
}

export function AccountLifecycleSection({
  portal,
  lang = 'en',
  onAccountEnded,
  onToast,
}: AccountLifecycleSectionProps) {
  const isHi = lang === 'hi';
  const [modalMode, setModalMode] = useState<'deactivate' | 'delete' | null>(null);
  const [password, setPassword] = useState('');
  const [reason, setReason] = useState('');
  const [confirmWord, setConfirmWord] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const openModal = (mode: 'deactivate' | 'delete') => {
    setPassword('');
    setReason('');
    setConfirmWord('');
    setErrorText(null);
    setModalMode(mode);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!modalMode || submitting) return;
    setErrorText(null);

    if (modalMode === 'delete' && confirmWord.trim().toUpperCase() !== 'DELETE') {
      setErrorText(
        isHi
          ? 'स्थायी हटाने की पुष्टि करने के लिए DELETE लिखें।'
          : 'Please type DELETE to confirm permanent account deletion.',
      );
      return;
    }

    setSubmitting(true);
    try {
      if (modalMode === 'deactivate') {
        await usersApi.deactivateAccount({
          password: password || undefined,
          reason: reason.trim() || undefined,
        });
        setModalMode(null);
        onToast(
          isHi
            ? 'आपका खाता निष्क्रिय कर दिया गया है।'
            : 'Your account has been deactivated.',
        );
        onAccountEnded('deactivated');
      } else {
        await usersApi.deleteAccount({
          confirmation: confirmWord.trim(),
          password: password || undefined,
          reason: reason.trim() || undefined,
        });
        setModalMode(null);
        onToast(
          isHi
            ? 'आपका खाता और निजी दस्तावेज़ स्थायी रूप से हटा दिए गए हैं।'
            : 'Your account and private documents have been permanently deleted.',
        );
        onAccountEnded('deleted');
      }
    } catch (err) {
      setErrorText(
        err instanceof ApiClientError
          ? err.message
          : isHi
            ? 'कार्रवाई पूरी नहीं हो सकी। कृपया पुनः प्रयास करें।'
            : 'Unable to complete request. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <section className="space-y-4 rounded-[16px] border border-[color:var(--blk-error)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)]">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl bg-[var(--blk-error-soft)] text-[color:var(--blk-error)]">
            <AlertTriangle size={16} aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-[15px] font-semibold text-[color:var(--bjork-text)]">
              {isHi ? 'खाता निष्क्रिय या स्थायी रूप से हटाएँ' : 'Deactivate or Delete Account'}
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-[color:var(--bjork-text-muted)]">
              {portal === 'advocate'
                ? isHi
                  ? 'अस्थायी रूप से अपनी अधिवक्ता प्रोफ़ाइल छिपाएँ और लॉग आउट करें, या DPDP नियमों के अनुसार अपना खाता और निजी मैटर फ़ाइलें स्थायी रूप से हटाएँ।'
                  : 'Temporarily hide your Advocate profile from the directory and sign out everywhere, or permanently erase your account and private Matter AI documents.'
                : isHi
                  ? 'अपना खाता अस्थायी रूप से रोकें या DPDP नियमों के अनुसार अपना खाता और सभी निजी फ़ाइलें स्थायी रूप से हटाएँ।'
                  : 'Temporarily pause your account and revoke all sessions, or permanently erase your account and all private RAG documents under DPDP.'}
            </p>
          </div>
        </div>

        <div className="grid gap-3 border-t border-[color:var(--bjork-border)] pt-4 sm:grid-cols-2">
          <div className="flex flex-col justify-between gap-3 rounded-[12px] border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-4">
            <div className="space-y-1">
              <p className="flex items-center gap-1.5 text-[13.5px] font-semibold">
                <PauseCircle size={15} className="text-[color:var(--blk-warning)]" />
                <span>{isHi ? 'खाता निष्क्रिय करें' : 'Deactivate Account'}</span>
              </p>
              <p className="text-xs leading-relaxed text-[color:var(--bjork-text-muted)]">
                {portal === 'advocate'
                  ? isHi
                    ? 'आपकी सार्वजनिक प्रोफ़ाइल तुरंत डायरेक्टरी से छिप जाएगी और सभी सक्रिय सत्र बंद हो जाएंगे।'
                    : 'Immediately hides your profile from the public Advocates directory, sets availability to unavailable, and revokes all active sessions.'
                  : isHi
                    ? 'आपका खाता निष्क्रिय हो जाएगा और सभी ब्राउज़र सत्र तुरंत लॉग आउट हो जाएंगे।'
                    : 'Pauses sign-in access and immediately signs out all active sessions across your devices.'}
              </p>
            </div>
            <div>
              <BlockButton
                variant="secondary"
                size="sm"
                onClick={() => openModal('deactivate')}
              >
                <PauseCircle size={14} />
                <span>{isHi ? 'निष्क्रिय करें' : 'Deactivate Account'}</span>
              </BlockButton>
            </div>
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-[12px] border border-[color:var(--blk-error)] bg-[var(--blk-error-soft)] p-4">
            <div className="space-y-1">
              <p className="flex items-center gap-1.5 text-[13.5px] font-semibold text-[color:var(--blk-error)]">
                <Trash2 size={15} />
                <span>{isHi ? 'खाता स्थायी रूप से हटाएँ' : 'Delete Account Permanently'}</span>
              </p>
              <p className="text-xs leading-relaxed text-[color:var(--bjork-text-muted)]">
                {portal === 'advocate'
                  ? isHi
                    ? 'सभी निजी मैटर दस्तावेज़, वॉल्ट चंक, Google लिंक और व्यक्तिगत विवरण स्थायी रूप से मिटा दिए जाएंगे। यह वापस नहीं हो सकता।'
                    : 'Permanently purges all private Matter AI files, disconnects Google OAuth, scrubs your profile, and closes your account. This cannot be undone.'
                  : isHi
                    ? 'आपके सभी निजी RAG दस्तावेज़, Google लिंक और व्यक्तिगत जानकारी स्थायी रूप से हटा दी जाएगी। यह वापस नहीं हो सकता।'
                    : 'Permanently erases your private RAG documents, disconnects Google OAuth, scrubs personal details, and closes your account. This cannot be undone.'}
              </p>
            </div>
            <div>
              <button
                type="button"
                onClick={() => openModal('delete')}
                className="inline-flex h-8 items-center gap-1.5 rounded-[9px] bg-[var(--blk-error)] px-3 text-xs font-semibold text-white transition-opacity hover:opacity-90"
              >
                <Trash2 size={13.5} />
                <span>{isHi ? 'स्थायी रूप से हटाएँ' : 'Delete Account'}</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      <CorbelSheet
        open={Boolean(modalMode)}
        onClose={() => {
          if (!submitting) setModalMode(null);
        }}
        title={
          modalMode === 'delete'
            ? isHi
              ? 'खाता स्थायी रूप से हटाएँ'
              : 'Permanently Delete Account'
            : isHi
              ? 'खाता निष्क्रिय करें'
              : 'Deactivate Account'
        }
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div
            className="rounded-[12px] border px-3.5 py-3 text-xs leading-relaxed"
            style={{
              background:
                modalMode === 'delete' ? 'var(--blk-error-soft)' : 'var(--blk-warning-soft)',
              borderColor:
                modalMode === 'delete' ? 'var(--blk-error)' : 'var(--blk-warning)',
              color: modalMode === 'delete' ? 'var(--blk-error)' : 'var(--blk-warning)',
            }}
          >
            {modalMode === 'delete'
              ? isHi
                ? 'चेतावनी: यह कार्रवाई स्थायी है। आपके निजी वॉल्ट की सभी फ़ाइलें और खाता विवरण तुरंत हटा दिए जाएंगे।'
                : 'Warning: This action is permanent and irreversible. All private RAG files, OAuth links, and personal details will be permanently erased.'
              : isHi
                ? 'आपका खाता निष्क्रिय कर दिया जाएगा और सभी डिवाइस से लॉग आउट हो जाएगा।'
                : 'Your account will be deactivated immediately and signed out on all devices.'}
          </div>

          <label className="grid gap-1.5">
            <span className="text-xs font-medium text-[color:var(--bjork-text-muted)]">
              {isHi
                ? 'वर्तमान पासवर्ड (यदि पासवर्ड सेट है)'
                : 'Current Password (required for email/password accounts)'}
            </span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={isHi ? 'अपना वर्तमान पासवर्ड दर्ज करें' : 'Enter your current password'}
              className="h-9 rounded-[10px] border border-[color:var(--bjork-border)] bg-[var(--bjork-field)] px-3 text-[13px] text-[color:var(--bjork-text)] outline-none focus:border-[color:var(--bjork-accent)]"
            />
          </label>

          <label className="grid gap-1.5">
            <span className="text-xs font-medium text-[color:var(--bjork-text-muted)]">
              {isHi ? 'कारण (वैकल्पिक)' : 'Reason (optional)'}
            </span>
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                isHi
                  ? 'यदि आप चाहें तो कारण साझा करें…'
                  : 'Optional note for why you are leaving…'
              }
              className="rounded-[10px] border border-[color:var(--bjork-border)] bg-[var(--bjork-field)] p-2.5 text-[13px] text-[color:var(--bjork-text)] outline-none focus:border-[color:var(--bjork-accent)]"
            />
          </label>

          {modalMode === 'delete' && (
            <label className="grid gap-1.5">
              <span className="text-xs font-medium text-[color:var(--bjork-text-muted)]">
                {isHi
                  ? 'पुष्टि के लिए नीचे DELETE टाइप करें'
                  : 'Type DELETE below to confirm permanent erasure'}
              </span>
              <input
                value={confirmWord}
                onChange={(e) => setConfirmWord(e.target.value)}
                placeholder="DELETE"
                className="h-9 rounded-[10px] border border-[color:var(--blk-error)] bg-[var(--bjork-field)] px-3 font-mono text-[13px] text-[color:var(--bjork-text)] outline-none"
                required
              />
            </label>
          )}

          {errorText && (
            <p role="alert" className="text-xs font-medium text-[color:var(--blk-error)]">
              {errorText}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <BlockButton
              type="button"
              variant="secondary"
              disabled={submitting}
              onClick={() => setModalMode(null)}
            >
              {isHi ? 'रद्द करें' : 'Cancel'}
            </BlockButton>

            {modalMode === 'delete' ? (
              <button
                type="submit"
                disabled={submitting || confirmWord.trim().toUpperCase() !== 'DELETE'}
                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-[var(--blk-error)] px-4 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                <Trash2 size={14} />
                <span>
                  {submitting
                    ? isHi
                      ? 'हटाया जा रहा है…'
                      : 'Deleting…'
                    : isHi
                      ? 'स्थायी रूप से हटाएँ'
                      : 'Permanently Delete'}
                </span>
              </button>
            ) : (
              <BlockButton type="submit" disabled={submitting}>
                <PauseCircle size={14} />
                <span>
                  {submitting
                    ? isHi
                      ? 'निष्क्रिय हो रहा है…'
                      : 'Deactivating…'
                    : isHi
                      ? 'खाता निष्क्रिय करें'
                      : 'Confirm Deactivation'}
                </span>
              </BlockButton>
            )}
          </div>
        </form>
      </CorbelSheet>
    </>
  );
}
