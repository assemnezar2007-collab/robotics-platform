import { useEffect, useRef, useState } from 'react';
import { Mic, Square, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { CommunityAllowedMime } from '@robotics-platform/shared';
import { Button } from '../../../components/ui';
import { normalizeCommunityAudioMime } from '../api/community.api';

export interface RecordedVoiceNote {
  file: File;
  mimeType: CommunityAllowedMime;
  durationSec: number;
}

export interface VoiceRecorderButtonProps {
  disabled?: boolean;
  onRecorded: (note: RecordedVoiceNote) => void;
  onError: (message: string) => void;
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function pickSupportedRecorderMime(): {
  recorderMime: string;
  normalized: CommunityAllowedMime;
  ext: string;
} | null {
  if (typeof MediaRecorder === 'undefined') return null;

  const candidates: Array<{
    recorderMime: string;
    normalized: CommunityAllowedMime;
    ext: string;
  }> = [
    { recorderMime: 'audio/webm;codecs=opus', normalized: 'audio/webm', ext: 'webm' },
    { recorderMime: 'audio/webm', normalized: 'audio/webm', ext: 'webm' },
    { recorderMime: 'audio/ogg;codecs=opus', normalized: 'audio/ogg', ext: 'ogg' },
    { recorderMime: 'audio/mp4', normalized: 'audio/mp4', ext: 'm4a' },
  ];

  for (const candidate of candidates) {
    if (
      typeof MediaRecorder.isTypeSupported === 'function' &&
      MediaRecorder.isTypeSupported(candidate.recorderMime)
    ) {
      return candidate;
    }
  }
  return { recorderMime: '', normalized: 'audio/webm', ext: 'webm' };
}

export function VoiceRecorderButton({
  disabled = false,
  onRecorded,
  onError,
}: VoiceRecorderButtonProps) {
  const { t } = useTranslation(['lms']);
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const cancelledRef = useRef<boolean>(false);
  const isMountedRef = useRef<boolean>(true);

  const cleanupMedia = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current) {
      recorderRef.current.ondataavailable = null;
      recorderRef.current.onstop = null;
      if (recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // Ignore recorder stop errors during teardown
        }
      }
      recorderRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
  };

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      cancelledRef.current = true;
      cleanupMedia();
    };
  }, []);

  const handleStart = async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      onError(t('lms:community.voiceUnsupported'));
      return;
    }

    const picked = pickSupportedRecorderMime();
    if (!picked) {
      onError(t('lms:community.voiceUnsupported'));
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!isMountedRef.current) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        return;
      }
      streamRef.current = stream;
      chunksRef.current = [];
      cancelledRef.current = false;

      const recorder = picked.recorderMime
        ? new MediaRecorder(stream, { mimeType: picked.recorderMime })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const wasCancelled = cancelledRef.current;
        const durationSec = Math.max(
          1,
          Math.round((Date.now() - startTimeRef.current) / 1000),
        );
        const blobMime =
          normalizeCommunityAudioMime(recorder.mimeType || picked.normalized) ??
          picked.normalized;
        const blob = new Blob(chunksRef.current, { type: blobMime });

        cleanupMedia();
        if (!isMountedRef.current) return;
        setRecording(false);
        setElapsedSec(0);

        if (!wasCancelled && blob.size > 0) {
          const file = new File(
            [blob],
            `voice-note-${Date.now()}.${picked.ext}`,
            { type: blobMime },
          );
          onRecorded({
            file,
            mimeType: blobMime,
            durationSec,
          });
        }
      };

      startTimeRef.current = Date.now();
      recorder.start(250);
      setRecording(true);
      setElapsedSec(0);

      timerRef.current = window.setInterval(() => {
        if (isMountedRef.current) {
          setElapsedSec(Math.floor((Date.now() - startTimeRef.current) / 1000));
        }
      }, 500);
    } catch {
      cleanupMedia();
      if (!isMountedRef.current) return;
      setRecording(false);
      onError(t('lms:community.voicePermissionDenied'));
    }
  };

  const handleStop = () => {
    cancelledRef.current = false;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    } else {
      cleanupMedia();
      setRecording(false);
    }
  };

  const handleCancel = () => {
    cancelledRef.current = true;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    } else {
      cleanupMedia();
      setRecording(false);
      setElapsedSec(0);
    }
  };

  if (recording) {
    return (
      <div className="inline-flex items-center gap-2 rounded-xl border border-danger-200 bg-danger-50 px-3 py-1.5">
        <span
          aria-hidden="true"
          className="h-2.5 w-2.5 animate-pulse rounded-full bg-danger-600"
        />
        <span className="font-mono text-xs font-bold text-danger-800">
          {t('lms:community.recordingLive', {
            time: formatDuration(elapsedSec),
          })}
        </span>
        <Button
          type="button"
          size="sm"
          variant="primary"
          onClick={handleStop}
          startIcon={<Square className="h-3 w-3 fill-current" />}
        >
          {t('lms:community.stopRecording')}
        </Button>
        <button
          type="button"
          aria-label={t('lms:community.cancelRecording')}
          onClick={handleCancel}
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-danger-700 hover:bg-danger-200/50 cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={disabled}
      onClick={() => void handleStart()}
      aria-label={t('lms:community.recordVoice')}
      title={t('lms:community.recordVoice')}
      startIcon={<Mic className="h-4 w-4 text-brand-600" />}
    >
      <span className="hidden sm:inline">{t('lms:community.voiceNoteLabel')}</span>
    </Button>
  );
}
