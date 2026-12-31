import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  CornerUpLeft,
  Film,
  Image as ImageIcon,
  Lock,
  MessageSquare,
  Mic,
  Paperclip,
  RefreshCw,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  API_ERROR_CODES,
  COMMUNITY_KIND_MAX_BYTES,
  COMMUNITY_MAX_ATTACHMENTS_PER_MESSAGE,
  COMMUNITY_MIME_TO_KIND,
  PERMISSIONS,
  type CommunityAttachmentInputDto,
  type CommunityMessageDto,
} from '@robotics-platform/shared';
import { isApiClientError, resolveApiUrl } from '../../../api';
import { useAuth } from '../../../auth';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Modal,
  Skeleton,
  useToast,
} from '../../../components/ui';
import { cn } from '../../../lib/cn';
import { getCurrentLanguage } from '../../../i18n';
import { getLocalizedApiErrorMessage } from '../../../lib/error-messages';
import { isSafeAssetUrl } from '../../../lib/safe-url';
import {
  normalizeCommunityMime,
} from '../api/community.api';
import {
  useCommunityApi,
  useCourseCommunityMembersQuery,
  useCourseCommunityMessagesQuery,
  useDeleteCommunityMessageMutation,
  useSendCommunityMessageMutation,
  useUploadCommunityMediaMutation,
} from '../hooks/use-community';
import {
  VoiceRecorderButton,
  type RecordedVoiceNote,
} from './VoiceRecorderButton';

export interface CourseCommunityPanelProps {
  courseId: string;
  courseSlug: string;
  courseInstructorId: string;
  hasActiveEnrollment: boolean;
  enrollmentLoading?: boolean;
}

interface PendingAttachmentItem {
  localId: string;
  dto: CommunityAttachmentInputDto;
  previewUrl: string | null;
}

function formatAudioSeconds(sec: number | null | undefined): string | null {
  if (sec === null || sec === undefined || Number.isNaN(sec)) return null;
  const mins = Math.floor(sec / 60);
  const secs = Math.floor(sec % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function toMediaSrc(rawUrl: string): string | null {
  if (!isSafeAssetUrl(rawUrl)) return null;
  return rawUrl.startsWith('/') ? resolveApiUrl(rawUrl) : rawUrl;
}

export function CourseCommunityPanel({
  courseId,
  courseSlug,
  courseInstructorId,
  hasActiveEnrollment,
  enrollmentLoading = false,
}: CourseCommunityPanelProps) {
  const { t, i18n } = useTranslation(['lms', 'common', 'errors']);
  const language = getCurrentLanguage(i18n);
  const { user, hasAnyPermission } = useAuth();
  const { notify } = useToast();
  const communityApi = useCommunityApi();

  const canAccessAsStaff = Boolean(
    user &&
      (user.id === courseInstructorId ||
        hasAnyPermission([
          PERMISSIONS.COURSES_UPDATE_ANY,
          PERMISSIONS.ENROLLMENTS_READ_ANY,
        ])),
  );

  const canModerate = Boolean(
    user &&
      (user.id === courseInstructorId ||
        hasAnyPermission([
          PERMISSIONS.COURSES_UPDATE_ANY,
          PERMISSIONS.ENROLLMENTS_MANAGE_ANY,
        ])),
  );

  const canAccessCommunity = hasActiveEnrollment || canAccessAsStaff;

  const messagesQuery = useCourseCommunityMessagesQuery(courseId, {
    enabled: canAccessCommunity,
  });
  const membersQuery = useCourseCommunityMembersQuery(
    courseId,
    canAccessCommunity,
  );
  const uploadMedia = useUploadCommunityMediaMutation();
  const sendMessage = useSendCommunityMessageMutation(courseId);
  const deleteMessage = useDeleteCommunityMessageMutation(courseId);

  const [olderMessages, setOlderMessages] = useState<CommunityMessageDto[]>([]);
  const [olderCursor, setOlderCursor] = useState<string | null>(null);
  const [hasOlderMore, setHasOlderMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const [text, setText] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<
    PendingAttachmentItem[]
  >([]);
  const [replyTarget, setReplyTarget] = useState<CommunityMessageDto | null>(
    null,
  );
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [membersOpen, setMembersOpen] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{
    src: string;
    alt: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const lastNewestMessageIdRef = useRef<string | null>(null);
  const activePreviewUrlsRef = useRef<Set<string>>(new Set());
  const stableMediaUrlsRef = useRef<
    Map<string, { url: string; expiresAtMs: number }>
  >(new Map());

  const revokeAllPreviewUrls = () => {
    for (const url of activePreviewUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    activePreviewUrlsRef.current.clear();
  };

  useEffect(() => {
    return () => {
      revokeAllPreviewUrls();
    };
  }, []);

  useEffect(() => {
    setOlderMessages([]);
    setOlderCursor(null);
    setHasOlderMore(false);
    setReplyTarget(null);
    lastNewestMessageIdRef.current = null;
    stableMediaUrlsRef.current.clear();
    revokeAllPreviewUrls();
    setPendingAttachments([]);
  }, [courseId]);

  useEffect(() => {
    if (messagesQuery.data && olderMessages.length === 0) {
      setHasOlderMore(messagesQuery.data.hasMore);
      setOlderCursor(messagesQuery.data.nextBefore);
    }
  }, [messagesQuery.data, olderMessages.length]);

  const combinedMessages = useMemo(() => {
    const map = new Map<string, CommunityMessageDto>();
    for (const m of olderMessages) map.set(m.id, m);
    for (const m of messagesQuery.data?.items ?? []) map.set(m.id, m);
    return Array.from(map.values()).sort(
      (a, b) =>
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    );
  }, [olderMessages, messagesQuery.data?.items]);

  const resolveStableMediaSrc = (
    cacheKey: string,
    rawUrl: string,
    urlExpiresAt: string,
  ): string | null => {
    const now = Date.now();
    const cached = stableMediaUrlsRef.current.get(cacheKey);
    if (cached && cached.expiresAtMs - now > 60_000) {
      return cached.url;
    }
    const fresh = toMediaSrc(rawUrl);
    if (!fresh) return null;
    const expMs = Date.parse(urlExpiresAt);
    stableMediaUrlsRef.current.set(cacheKey, {
      url: fresh,
      expiresAtMs: Number.isFinite(expMs) ? expMs : now + 240_000,
    });
    return fresh;
  };

  const newestMessageId =
    combinedMessages.length > 0
      ? combinedMessages[combinedMessages.length - 1]!.id
      : null;

  useEffect(() => {
    if (newestMessageId && newestMessageId !== lastNewestMessageIdRef.current) {
      feedEndRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    }
    lastNewestMessageIdRef.current = newestMessageId;
  }, [newestMessageId]);

  const isNotEnrolledError =
    messagesQuery.isError &&
    isApiClientError(messagesQuery.error) &&
    messagesQuery.error.code === API_ERROR_CODES.NOT_ENROLLED;

  if (enrollmentLoading && !canAccessCommunity) {
    return (
      <Card className="border-border">
        <CardContent className="space-y-3 py-10">
          <Skeleton className="h-12 w-1/3 rounded-xl" />
          <Skeleton className="h-24 w-2/3 rounded-2xl" />
          <Skeleton className="h-20 w-1/2 rounded-2xl" />
        </CardContent>
      </Card>
    );
  }

  if (!canAccessCommunity || isNotEnrolledError) {
    return (
      <Card className="border-brand-200 bg-brand-50/40 text-start">
        <CardContent className="flex flex-col items-center gap-4 py-12 text-center">
          <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-100 text-brand-700">
            <Lock aria-hidden="true" className="h-7 w-7" />
          </span>
          <div className="max-w-md space-y-2">
            <h2 className="text-xl font-extrabold text-ink">
              {t('lms:community.lockedTitle')}
            </h2>
            <p className="text-sm leading-relaxed text-ink-secondary">
              {t('lms:community.lockedDescription')}
            </p>
          </div>
          <Link
            to={`/courses/${encodeURIComponent(courseSlug)}`}
            className="inline-flex h-10 items-center justify-center rounded-xl bg-brand-600 px-5 text-sm font-bold text-white transition-colors hover:bg-brand-700"
          >
            {t('lms:player.backToCourse')}
          </Link>
        </CardContent>
      </Card>
    );
  }

  const handleLoadOlder = async () => {
    if (!olderCursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await communityApi.listMessages(courseId, {
        limit: 40,
        before: olderCursor,
      });
      setOlderMessages((prev) => [...page.items, ...prev]);
      setOlderCursor(page.nextBefore);
      setHasOlderMore(page.hasMore);
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleUploadSingleFile = async (
    file: File,
    explicitMime?: ReturnType<typeof normalizeCommunityMime>,
    durationSec?: number | null,
    currentCountOverride?: number,
  ): Promise<boolean> => {
    const countNow = currentCountOverride ?? pendingAttachments.length;
    if (countNow >= COMMUNITY_MAX_ATTACHMENTS_PER_MESSAGE) {
      notify({
        variant: 'warning',
        title: t('lms:community.maxAttachmentsReached'),
      });
      return false;
    }

    const mimeType =
      explicitMime ?? normalizeCommunityMime(file.type, file.name);
    if (!mimeType) {
      notify({
        variant: 'danger',
        title: t('lms:community.unsupportedFileType'),
      });
      return false;
    }

    const kind = COMMUNITY_MIME_TO_KIND[mimeType];
    const maxBytes = COMMUNITY_KIND_MAX_BYTES[kind];
    if (file.size <= 0 || file.size > maxBytes) {
      notify({
        variant: 'danger',
        title: t('lms:community.fileTooLarge'),
      });
      return false;
    }

    try {
      const uploaded = await uploadMedia.mutateAsync({
        courseId,
        file,
        mimeType,
        durationSec,
      });
      const previewUrl =
        kind === 'image' || kind === 'audio' ? URL.createObjectURL(file) : null;
      if (previewUrl) {
        activePreviewUrlsRef.current.add(previewUrl);
      }
      setPendingAttachments((prev) => [
        ...prev,
        {
          localId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          dto: uploaded,
          previewUrl,
        },
      ]);
      return true;
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
      return false;
    }
  };

  const handleFilePick = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    let count = pendingAttachments.length;
    for (const file of files) {
      const uploaded = await handleUploadSingleFile(
        file,
        undefined,
        undefined,
        count,
      );
      if (uploaded) {
        count += 1;
      } else if (count >= COMMUNITY_MAX_ATTACHMENTS_PER_MESSAGE) {
        break;
      }
    }
  };

  const handleVoiceRecorded = async (note: RecordedVoiceNote) => {
    await handleUploadSingleFile(note.file, note.mimeType, note.durationSec);
  };

  const removePendingAttachment = (localId: string) => {
    const target = pendingAttachments.find((item) => item.localId === localId);
    if (target?.previewUrl) {
      URL.revokeObjectURL(target.previewUrl);
      activePreviewUrlsRef.current.delete(target.previewUrl);
    }
    setPendingAttachments((prev) =>
      prev.filter((item) => item.localId !== localId),
    );
  };

  const submitMessage = async () => {
    const trimmed = text.trim();
    if (!trimmed && pendingAttachments.length === 0) return;
    if (sendMessage.isPending || uploadMedia.isPending) return;

    try {
      await sendMessage.mutateAsync({
        text: trimmed,
        attachments: pendingAttachments.map((item) => item.dto),
        replyToMessageId: replyTarget?.id ?? null,
      });
      setText('');
      setReplyTarget(null);
      revokeAllPreviewUrls();
      setPendingAttachments([]);
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    }
  };

  const handleFormSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void submitMessage();
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submitMessage();
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTargetId) return;
    const id = deleteTargetId;
    setDeleteTargetId(null);
    try {
      await deleteMessage.mutateAsync(id);
      setOlderMessages((prev) =>
        prev.map((m) =>
          m.id === id
            ? { ...m, isDeleted: true, text: '', attachments: [] }
            : m,
        ),
      );
      notify({
        variant: 'info',
        title: t('lms:community.deletedSuccess'),
      });
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    }
  };

  const membersCount = membersQuery.data?.totalMembers ?? 0;

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_280px] text-start">
      {/* Main Chat Surface */}
      <Card className="flex h-[74vh] min-h-[520px] flex-col overflow-hidden border-border">
        {/* Room Header */}
        <CardHeader className="flex flex-row items-center justify-between gap-3 border-b border-border bg-surface-elevated py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white shadow-xs">
              <MessageSquare aria-hidden="true" className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <CardTitle className="truncate text-base font-extrabold">
                {t('lms:community.title')}
              </CardTitle>
              <p className="truncate text-xs text-ink-muted">
                {t('lms:community.subtitle')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="lg:hidden"
              startIcon={<Users className="h-4 w-4 text-brand-600" />}
              onClick={() => setMembersOpen((prev) => !prev)}
            >
              {t('lms:community.membersCount', { count: membersCount })}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={t('lms:community.refreshMessages')}
              onClick={() => void messagesQuery.refetch()}
            >
              <RefreshCw
                aria-hidden="true"
                className={cn(
                  'h-4 w-4',
                  messagesQuery.isFetching && 'animate-spin text-brand-600',
                )}
              />
            </Button>
          </div>
        </CardHeader>

        {/* Mobile Members Strip */}
        {membersOpen ? (
          <div className="border-b border-border bg-surface-subtle/60 p-3 lg:hidden">
            <p className="mb-2 text-xs font-bold text-ink-muted">
              {t('lms:community.membersHeading')} ({membersCount})
            </p>
            <div className="flex flex-wrap gap-1.5">
              {(membersQuery.data?.members ?? []).map((member) => (
                <Badge
                  key={member.id}
                  variant={member.isCourseInstructor ? 'brand' : 'neutral'}
                  size="sm"
                >
                  {member.firstName} {member.lastName}
                  {member.isCourseInstructor
                    ? ` • ${t('lms:community.instructorBadge')}`
                    : ''}
                </Badge>
              ))}
            </div>
          </div>
        ) : null}

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto bg-surface/70 p-4 space-y-4">
          {hasOlderMore ? (
            <div className="flex justify-center">
              <Button
                type="button"
                size="sm"
                variant="outline"
                loading={loadingOlder}
                onClick={() => void handleLoadOlder()}
              >
                {t('lms:community.loadOlder')}
              </Button>
            </div>
          ) : null}

          {messagesQuery.isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-16 w-2/3 rounded-2xl" />
              <Skeleton className="ms-auto h-16 w-1/2 rounded-2xl" />
              <Skeleton className="h-20 w-3/4 rounded-2xl" />
            </div>
          ) : messagesQuery.isError ? (
            <Alert variant="danger">
              {getLocalizedApiErrorMessage(messagesQuery.error, t)}
            </Alert>
          ) : combinedMessages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 py-12 text-center">
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
                <MessageSquare aria-hidden="true" className="h-6 w-6" />
              </span>
              <p className="text-base font-bold text-ink">
                {t('lms:community.emptyTitle')}
              </p>
              <p className="max-w-sm text-xs leading-relaxed text-ink-secondary">
                {t('lms:community.emptyDescription')}
              </p>
            </div>
          ) : (
            combinedMessages.map((msg) => {
              const isMine = Boolean(user && msg.sender.id === user.id);
              const canDelete =
                !msg.isDeleted && (isMine || canModerate);
              const isAdminSender = msg.sender.roles.includes('admin');
              const senderFullName = `${msg.sender.firstName} ${msg.sender.lastName}`.trim();

              return (
                <article
                  key={msg.id}
                  className={cn(
                    'flex gap-2.5',
                    isMine ? 'justify-start' : 'justify-end',
                  )}
                >
                  {/* Avatar Initials */}
                  <div
                    aria-hidden="true"
                    className={cn(
                      'mt-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-extrabold',
                      msg.sender.isCourseInstructor
                        ? 'bg-brand-600 text-white'
                        : isAdminSender
                          ? 'bg-surface-dark text-brand-400'
                          : isMine
                            ? 'bg-brand-100 text-brand-800'
                            : 'bg-surface-subtle text-ink-secondary',
                    )}
                  >
                    {msg.sender.firstName.charAt(0)}
                  </div>

                  {/* Message Bubble */}
                  <div
                    className={cn(
                      'group max-w-[82%] rounded-2xl border px-3.5 py-2.5 shadow-2xs space-y-2',
                      msg.isDeleted
                        ? 'border-dashed border-border bg-surface-subtle/60 text-ink-muted italic'
                        : isMine
                          ? 'border-brand-200 bg-brand-50/75 text-ink'
                          : 'border-border bg-surface-elevated text-ink',
                    )}
                  >
                    {/* Header: Sender + Role Badges + Time */}
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-bold text-ink">
                        {senderFullName}
                      </span>
                      {msg.sender.isCourseInstructor ? (
                        <Badge variant="brand" size="sm">
                          {t('lms:community.instructorBadge')}
                        </Badge>
                      ) : isAdminSender ? (
                        <Badge variant="neutral" size="sm">
                          {t('lms:community.adminBadge')}
                        </Badge>
                      ) : null}
                      {isMine ? (
                        <span className="text-[11px] font-medium text-brand-700">
                          ({t('lms:community.youBadge')})
                        </span>
                      ) : null}
                      <span className="ms-auto text-[11px] text-ink-muted">
                        {new Date(msg.createdAt).toLocaleTimeString(
                          language === 'ar' ? 'ar-EG' : 'en-US',
                          { hour: '2-digit', minute: '2-digit' },
                        )}
                      </span>
                    </div>

                    {/* Reply Preview */}
                    {msg.replyTo ? (
                      <div className="rounded-lg border-s-2 border-brand-500 bg-surface-subtle/80 px-2.5 py-1.5 text-xs">
                        <p className="font-bold text-brand-700">
                          {msg.replyTo.senderName}
                        </p>
                        <p className="truncate text-ink-secondary">
                          {msg.replyTo.isDeleted
                            ? t('lms:community.deletedPlaceholder')
                            : msg.replyTo.textSnippet ||
                              (msg.replyTo.attachmentKind
                                ? t(
                                    `lms:community.attachmentKind.${msg.replyTo.attachmentKind}`,
                                  )
                                : '')}
                        </p>
                      </div>
                    ) : null}

                    {/* Body */}
                    {msg.isDeleted ? (
                      <p className="text-xs text-ink-muted">
                        {t('lms:community.deletedPlaceholder')}
                      </p>
                    ) : (
                      <>
                        {msg.text ? (
                          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-ink">
                            {msg.text}
                          </p>
                        ) : null}

                        {/* Rich Media Attachments */}
                        {msg.attachments.length > 0 ? (
                          <div className="space-y-2 pt-1">
                            {msg.attachments.map((att, idx) => {
                              const mediaSrc = resolveStableMediaSrc(
                                `${msg.id}:${idx}:${att.fileName}`,
                                att.url,
                                att.urlExpiresAt,
                              );
                              if (!mediaSrc) return null;

                              if (att.kind === 'image') {
                                return (
                                  <button
                                    key={`${msg.id}-att-${idx}`}
                                    type="button"
                                    onClick={() =>
                                      setLightboxImage({
                                        src: mediaSrc,
                                        alt: att.fileName,
                                      })
                                    }
                                    className="block overflow-hidden rounded-xl border border-border cursor-pointer"
                                  >
                                    <img
                                      src={mediaSrc}
                                      alt={att.fileName}
                                      loading="lazy"
                                      className="max-h-72 w-auto max-w-full object-cover transition-transform hover:scale-[1.02]"
                                    />
                                  </button>
                                );
                              }

                              if (att.kind === 'video') {
                                return (
                                  <div
                                    key={`${msg.id}-att-${idx}`}
                                    className="overflow-hidden rounded-xl border border-border bg-black"
                                  >
                                    <video
                                      controls
                                      preload="metadata"
                                      src={mediaSrc}
                                      className="max-h-72 w-full"
                                    />
                                  </div>
                                );
                              }

                              const durLabel = formatAudioSeconds(att.durationSec);
                              return (
                                <div
                                  key={`${msg.id}-att-${idx}`}
                                  className="flex items-center gap-2.5 rounded-xl border border-brand-200 bg-surface-elevated p-2.5"
                                >
                                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white">
                                    <Mic aria-hidden="true" className="h-4 w-4" />
                                  </span>
                                  <div className="min-w-0 flex-1 space-y-1">
                                    <div className="flex items-center justify-between text-[11px] font-semibold text-ink-muted">
                                      <span>{t('lms:community.voiceNoteLabel')}</span>
                                      {durLabel ? (
                                        <span dir="ltr" className="font-mono">
                                          {durLabel}
                                        </span>
                                      ) : null}
                                    </div>
                                    <audio
                                      controls
                                      preload="metadata"
                                      src={mediaSrc}
                                      className="h-8 w-full min-w-[200px]"
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : null}

                        {/* Action Footer */}
                        <div className="flex items-center gap-3 pt-1 text-[11px] text-ink-muted">
                          <button
                            type="button"
                            onClick={() => setReplyTarget(msg)}
                            className="inline-flex items-center gap-1 font-semibold hover:text-brand-700 cursor-pointer"
                          >
                            <CornerUpLeft aria-hidden="true" className="h-3 w-3" />
                            <span>{t('lms:community.replyAction')}</span>
                          </button>
                          {canDelete ? (
                            <button
                              type="button"
                              onClick={() => setDeleteTargetId(msg.id)}
                              className="inline-flex items-center gap-1 font-semibold hover:text-danger-700 cursor-pointer"
                            >
                              <Trash2 aria-hidden="true" className="h-3 w-3" />
                              <span>{t('lms:community.deleteAction')}</span>
                            </button>
                          ) : null}
                        </div>
                      </>
                    )}
                  </div>
                </article>
              );
            })
          )}
          <div ref={feedEndRef} />
        </div>

        {/* Composer Area */}
        <form
          onSubmit={handleFormSubmit}
          className="border-t border-border bg-surface-elevated p-3 space-y-2.5"
        >
          {/* Active Reply Banner */}
          {replyTarget ? (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-brand-200 bg-brand-50/70 px-3 py-1.5 text-xs">
              <div className="min-w-0">
                <p className="font-bold text-brand-800">
                  {t('lms:community.replyingTo', {
                    name: `${replyTarget.sender.firstName} ${replyTarget.sender.lastName}`,
                  })}
                </p>
                <p className="truncate text-ink-secondary">
                  {replyTarget.text ||
                    (replyTarget.attachments[0]
                      ? t(
                          `lms:community.attachmentKind.${replyTarget.attachments[0].kind}`,
                        )
                      : '')}
                </p>
              </div>
              <button
                type="button"
                aria-label={t('lms:community.cancelReply')}
                onClick={() => setReplyTarget(null)}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-ink-muted hover:bg-brand-100 hover:text-ink cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : null}

          {/* Pending Uploaded Attachments Preview */}
          {pendingAttachments.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {pendingAttachments.map((item) => (
                <div
                  key={item.localId}
                  className="relative flex items-center gap-2 rounded-xl border border-border bg-surface-subtle px-2.5 py-1.5 text-xs"
                >
                  {item.dto.kind === 'image' && item.previewUrl ? (
                    <img
                      src={item.previewUrl}
                      alt={item.dto.fileName}
                      className="h-10 w-10 rounded-lg object-cover"
                    />
                  ) : item.dto.kind === 'video' ? (
                    <Film aria-hidden="true" className="h-4 w-4 text-brand-600" />
                  ) : item.dto.kind === 'audio' ? (
                    <Mic aria-hidden="true" className="h-4 w-4 text-brand-600" />
                  ) : (
                    <ImageIcon aria-hidden="true" className="h-4 w-4 text-brand-600" />
                  )}
                  <div className="max-w-36 truncate">
                    <p className="truncate font-semibold text-ink">
                      {item.dto.kind === 'audio'
                        ? t('lms:community.voiceNoteLabel')
                        : item.dto.fileName}
                    </p>
                    {item.dto.durationSec ? (
                      <p dir="ltr" className="font-mono text-[10px] text-ink-muted">
                        {formatAudioSeconds(item.dto.durationSec)}
                      </p>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    aria-label={t('common:actions.delete')}
                    onClick={() => removePendingAttachment(item.localId)}
                    className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-surface-elevated text-ink-muted hover:text-danger-600 cursor-pointer"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          {uploadMedia.isPending ? (
            <p className="text-xs font-semibold text-brand-700">
              {t('lms:community.uploadingMedia')}
            </p>
          ) : null}

          {/* Input & Toolbar Row */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <textarea
              rows={2}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={handleComposerKeyDown}
              placeholder={t('lms:community.composerPlaceholder')}
              aria-label={t('lms:community.composerPlaceholder')}
              className="flex-1 resize-none rounded-xl border border-border-strong bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            />

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,audio/webm,audio/ogg,audio/mpeg,audio/mp4,audio/wav"
                onChange={(e) => void handleFilePick(e)}
                className="hidden"
                aria-label={t('lms:community.attachMedia')}
              />

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={
                  uploadMedia.isPending ||
                  pendingAttachments.length >=
                    COMMUNITY_MAX_ATTACHMENTS_PER_MESSAGE
                }
                aria-label={t('lms:community.attachMedia')}
                title={t('lms:community.attachMedia')}
                onClick={() => fileInputRef.current?.click()}
                startIcon={<Paperclip className="h-4 w-4 text-brand-600" />}
              >
                <span className="hidden sm:inline">
                  {t('lms:community.attachmentKind.image')} /{' '}
                  {t('lms:community.attachmentKind.video')}
                </span>
              </Button>

              <VoiceRecorderButton
                disabled={
                  uploadMedia.isPending ||
                  pendingAttachments.length >=
                    COMMUNITY_MAX_ATTACHMENTS_PER_MESSAGE
                }
                onRecorded={(note) => void handleVoiceRecorded(note)}
                onError={(msg) => notify({ variant: 'danger', title: msg })}
              />

              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={sendMessage.isPending}
                disabled={
                  uploadMedia.isPending ||
                  (text.trim().length === 0 && pendingAttachments.length === 0)
                }
                startIcon={<Send className="h-4 w-4 rtl:rotate-180" />}
              >
                {t('lms:community.sendButton')}
              </Button>
            </div>
          </div>

          <p className="text-[11px] text-ink-muted">
            {t('lms:community.sendHint')}
          </p>
        </form>
      </Card>

      {/* Desktop Enrolled Members Roster */}
      <aside className="hidden lg:block">
        <Card className="sticky top-20 max-h-[74vh] overflow-hidden flex flex-col">
          <CardHeader className="border-b border-border py-3.5">
            <CardTitle className="flex items-center justify-between text-sm font-extrabold">
              <span className="inline-flex items-center gap-2">
                <Users aria-hidden="true" className="h-4 w-4 text-brand-600" />
                <span>{t('lms:community.membersHeading')}</span>
              </span>
              <Badge variant="brand" size="sm">
                {membersCount}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex-1 overflow-y-auto py-3 space-y-2">
            {membersQuery.isLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-9 rounded-lg" />
                <Skeleton className="h-9 rounded-lg" />
                <Skeleton className="h-9 rounded-lg" />
              </div>
            ) : (
              (membersQuery.data?.members ?? []).map((member) => (
                <div
                  key={member.id}
                  className="flex items-center gap-2.5 rounded-xl border border-border/70 bg-surface-subtle/40 px-2.5 py-2"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-extrabold',
                      member.isCourseInstructor
                        ? 'bg-brand-600 text-white'
                        : 'bg-surface-elevated text-ink-secondary border border-border',
                    )}
                  >
                    {member.firstName.charAt(0)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-ink">
                      {member.firstName} {member.lastName}
                    </p>
                    {member.isCourseInstructor ? (
                      <span className="text-[10px] font-bold text-brand-700">
                        {t('lms:community.instructorBadge')}
                      </span>
                    ) : member.roles.includes('admin') ? (
                      <span className="text-[10px] font-semibold text-ink-muted">
                        {t('lms:community.adminBadge')}
                      </span>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </aside>

      {/* Image Lightbox Modal */}
      <Modal
        open={Boolean(lightboxImage)}
        onClose={() => setLightboxImage(null)}
        title={lightboxImage?.alt ?? t('lms:community.previewImageTitle')}
        size="lg"
        closeButtonLabel={t('common:a11y.closeDialog')}
      >
        {lightboxImage ? (
          <div className="flex justify-center">
            <img
              src={lightboxImage.src}
              alt={lightboxImage.alt}
              className="max-h-[70vh] rounded-xl object-contain"
            />
          </div>
        ) : null}
      </Modal>

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTargetId)}
        onClose={() => setDeleteTargetId(null)}
        onConfirm={() => void handleConfirmDelete()}
        title={t('lms:community.deleteConfirmTitle')}
        description={t('lms:community.deleteConfirmDescription')}
        confirmLabel={t('common:actions.delete')}
        cancelLabel={t('common:actions.cancel')}
        closeButtonLabel={t('common:a11y.closeDialog')}
        variant="danger"
      />
    </div>
  );
}
