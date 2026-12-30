import { useEffect, useState } from 'react';
import {
  ClipboardList,
  Download,
  ExternalLink,
  Paperclip,
  Send,
  Trash2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  ASSIGNMENT_ALLOWED_MIMES,
  MAX_ASSIGNMENT_FILE_BYTES,
  type AssignmentUploadUrlRequestDto,
} from '@robotics-platform/shared';
import { isApiClientError } from '../../../api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  FormField,
  Input,
  Skeleton,
  useToast,
} from '../../../components/ui';
import { getLocalizedApiErrorMessage } from '../../../lib/error-messages';
import { isSafeAssetUrl } from '../../../lib/safe-url';
import {
  useAssessmentsApi,
  useLessonAssignmentQuery,
  useMyAssignmentSubmissionsQuery,
  useSubmitAssignmentMutation,
} from '../hooks/use-assessments';

interface AssignmentSubmissionPanelProps {
  lessonId: string;
  hasActiveEnrollment: boolean;
}

interface UploadedAttachmentState {
  fileName: string;
  storageKey: string;
  mimeType: AssignmentUploadUrlRequestDto['mimeType'];
  sizeBytes: number;
}

const TEXTAREA_CLASSES =
  'block w-full rounded-lg border border-border-strong bg-surface-elevated px-3.5 py-2 text-sm text-ink text-start placeholder:text-ink-muted transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:border-brand-600';

export function AssignmentSubmissionPanel({
  lessonId,
  hasActiveEnrollment,
}: AssignmentSubmissionPanelProps) {
  const { t } = useTranslation(['assessments', 'errors', 'common']);
  const { notify } = useToast();
  const assessmentsApi = useAssessmentsApi();

  const assignmentQuery = useLessonAssignmentQuery(lessonId, true);
  const assignment = assignmentQuery.data;

  const submissionsQuery = useMyAssignmentSubmissionsQuery(
    assignment?.id,
    Boolean(assignment?.id) && hasActiveEnrollment,
  );
  const submitMutation = useSubmitAssignmentMutation(assignment?.id);

  const [textContent, setTextContent] = useState('');
  const [repoUrl, setRepoUrl] = useState('');
  const [demoVideoUrl, setDemoVideoUrl] = useState('');
  const [attachments, setAttachments] = useState<UploadedAttachmentState[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);

  useEffect(() => {
    setTextContent('');
    setRepoUrl('');
    setDemoVideoUrl('');
    setAttachments([]);
  }, [lessonId]);

  if (assignmentQuery.isLoading) {
    return <Skeleton variant="rect" className="h-64 rounded-2xl" />;
  }

  if (assignmentQuery.isError) {
    const err = assignmentQuery.error;
    if (isApiClientError(err) && err.status === 404) {
      return (
        <Alert variant="info">
          {t('assessments:assignment.noAssignmentConfigured')}
        </Alert>
      );
    }
    return (
      <Alert variant="danger">
        {getLocalizedApiErrorMessage(assignmentQuery.error, t)}
      </Alert>
    );
  }

  if (!assignment) return null;

  const allowed = new Set(assignment.allowedTypes);
  const submissions = submissionsQuery.data ?? [];

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (
      !(ASSIGNMENT_ALLOWED_MIMES as readonly string[]).includes(file.type) ||
      file.size <= 0 ||
      file.size > MAX_ASSIGNMENT_FILE_BYTES
    ) {
      notify({
        variant: 'danger',
        title: t('assessments:assignment.invalidFileError'),
      });
      return;
    }

    setUploadingFile(true);
    try {
      const uploaded = await assessmentsApi.uploadAssignmentAttachment(
        assignment.id,
        file,
      );
      setAttachments((prev) => [...prev, uploaded]);
      notify({
        variant: 'success',
        title: t('assessments:assignment.fileUploaded'),
      });
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    } finally {
      setUploadingFile(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await submitMutation.mutateAsync({
        ...(textContent.trim() ? { textContent: textContent.trim() } : {}),
        ...(repoUrl.trim() ? { repoUrl: repoUrl.trim() } : {}),
        ...(demoVideoUrl.trim() ? { demoVideoUrl: demoVideoUrl.trim() } : {}),
        attachments,
      });
      setTextContent('');
      setRepoUrl('');
      setDemoVideoUrl('');
      setAttachments([]);
      notify({
        variant: 'success',
        title: t('assessments:assignment.submittedSuccess'),
      });
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    }
  };

  const handleDownloadAttachment = async (
    submissionId: string,
    index: number,
  ) => {
    try {
      const { downloadUrl } =
        await assessmentsApi.getSubmissionAttachmentDownloadUrl(
          submissionId,
          index,
        );
      if (isSafeAssetUrl(downloadUrl)) {
        window.open(downloadUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-lg">
              <ClipboardList
                aria-hidden="true"
                className="h-5 w-5 text-brand-600"
              />
              <span>{assignment.title}</span>
            </CardTitle>
            <Badge variant="brand" size="sm">
              {t('assessments:assignment.passingRule', {
                passing: assignment.passingScore,
                max: assignment.maxScore,
              })}
            </Badge>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-ink-muted">
              {t('assessments:assignment.allowedTypesLabel')}:
            </span>
            {assignment.allowedTypes.map((type) => (
              <Badge key={type} variant="neutral" size="sm">
                {t(`assessments:assignment.allowedTypes.${type}`)}
              </Badge>
            ))}
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          <div className="space-y-1.5">
            <h3 className="text-xs font-bold uppercase tracking-wide text-ink-muted">
              {t('assessments:assignment.instructionsHeading')}
            </h3>
            <div className="whitespace-pre-line text-sm leading-relaxed text-ink-secondary">
              {assignment.instructions}
            </div>
          </div>

          {assignment.rubric.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-ink-muted">
                {t('assessments:assignment.rubricHeading')}
              </h3>
              <ul className="space-y-1.5">
                {assignment.rubric.map((r, idx) => (
                  <li
                    key={`${r.criterion}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface-subtle/40 px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-ink">{r.criterion}</p>
                      {r.description && (
                        <p className="text-ink-muted">{r.description}</p>
                      )}
                    </div>
                    <Badge variant="neutral" size="sm">
                      {t('assessments:assignment.rubricMaxPoints', {
                        points: r.maxPoints,
                      })}
                    </Badge>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {hasActiveEnrollment && (
            <form
              onSubmit={(e) => void handleSubmit(e)}
              className="space-y-4 border-t border-border pt-4"
            >
              <h3 className="text-sm font-bold text-ink">
                {t('assessments:assignment.submitHeading')}
              </h3>

              {allowed.has('text_report') && (
                <FormField label={t('assessments:assignment.textReportLabel')}>
                  <textarea
                    className={TEXTAREA_CLASSES}
                    placeholder={t(
                      'assessments:assignment.textReportPlaceholder',
                    )}
                    rows={4}
                    value={textContent}
                    onChange={(e) => setTextContent(e.target.value)}
                  />
                </FormField>
              )}

              {allowed.has('repo_url') && (
                <FormField label={t('assessments:assignment.repoUrlLabel')}>
                  <Input
                    type="url"
                    placeholder={t('assessments:assignment.repoUrlPlaceholder')}
                    value={repoUrl}
                    onChange={(e) => setRepoUrl(e.target.value)}
                  />
                </FormField>
              )}

              {allowed.has('demo_video_url') && (
                <FormField
                  label={t('assessments:assignment.demoVideoUrlLabel')}
                >
                  <Input
                    type="url"
                    placeholder={t(
                      'assessments:assignment.demoVideoUrlPlaceholder',
                    )}
                    value={demoVideoUrl}
                    onChange={(e) => setDemoVideoUrl(e.target.value)}
                  />
                </FormField>
              )}

              {allowed.has('file_upload') && (
                <div className="space-y-2">
                  <label className="block text-sm font-semibold text-ink">
                    {t('assessments:assignment.uploadFileLabel')}
                  </label>
                  <input
                    type="file"
                    aria-label={t('assessments:assignment.uploadFileLabel')}
                    accept=".pdf,.zip,.txt,.png,.jpg,.jpeg"
                    disabled={uploadingFile || attachments.length >= 5}
                    onChange={(e) => void handleFileChange(e)}
                    className="block w-full text-xs text-ink-secondary file:me-3 file:rounded-lg file:border file:border-border-strong file:bg-surface-elevated file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-ink hover:file:bg-surface-subtle"
                  />
                  {uploadingFile && (
                    <p className="text-xs text-brand-700">
                      {t('assessments:assignment.uploadingFile')}
                    </p>
                  )}
                  {attachments.length > 0 && (
                    <ul className="space-y-1.5">
                      {attachments.map((att, idx) => (
                        <li
                          key={att.storageKey}
                          className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-1.5 text-xs"
                        >
                          <span className="inline-flex items-center gap-1.5 truncate">
                            <Paperclip
                              aria-hidden="true"
                              className="h-3.5 w-3.5 text-brand-600"
                            />
                            <span className="truncate">{att.fileName}</span>
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            aria-label={t(
                              'assessments:assignment.removeAttachment',
                            )}
                            onClick={() =>
                              setAttachments((prev) =>
                                prev.filter((_, i) => i !== idx),
                              )
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5 text-danger-600" />
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <Button
                type="submit"
                startIcon={<Send className="h-4 w-4" />}
                loading={submitMutation.isPending}
                disabled={uploadingFile}
              >
                {t('assessments:assignment.submitButton')}
              </Button>
            </form>
          )}

          {submissions.length > 0 && (
            <div className="space-y-3 border-t border-border pt-4">
              <h3 className="text-xs font-bold uppercase tracking-wide text-ink-muted">
                {t('assessments:assignment.submissionsHistoryTitle')}
              </h3>
              <ul className="space-y-3">
                {submissions.map((sub) => (
                  <li
                    key={sub.id}
                    className="space-y-2 rounded-xl border border-border bg-surface-subtle/30 p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-ink">
                        {t('assessments:assignment.attemptLabel', {
                          num: sub.attemptNumber,
                        })}
                      </span>
                      <div className="flex items-center gap-2">
                        {sub.totalScore !== null && (
                          <span className="font-mono font-semibold text-ink">
                            {t('assessments:assignment.scoreLabel', {
                              score: sub.totalScore,
                              max: assignment.maxScore,
                            })}
                          </span>
                        )}
                        <Badge
                          size="sm"
                          variant={
                            sub.status === 'graded'
                              ? sub.passed
                                ? 'success'
                                : 'danger'
                              : sub.status === 'resubmission_requested'
                                ? 'warning'
                                : 'info'
                          }
                        >
                          {t(`assessments:assignment.statuses.${sub.status}`)}
                        </Badge>
                      </div>
                    </div>

                    {sub.textContent && (
                      <p className="whitespace-pre-line rounded-lg border border-border bg-surface-elevated p-2.5 text-ink-secondary">
                        {sub.textContent}
                      </p>
                    )}

                    <div className="flex flex-wrap gap-3">
                      {sub.repoUrl && isSafeAssetUrl(sub.repoUrl) && (
                        <a
                          href={sub.repoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-brand-700 hover:underline"
                        >
                          <ExternalLink
                            aria-hidden="true"
                            className="h-3.5 w-3.5"
                          />
                          <span>{sub.repoUrl}</span>
                        </a>
                      )}
                      {sub.demoVideoUrl && isSafeAssetUrl(sub.demoVideoUrl) && (
                        <a
                          href={sub.demoVideoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-brand-700 hover:underline"
                        >
                          <ExternalLink
                            aria-hidden="true"
                            className="h-3.5 w-3.5"
                          />
                          <span>{sub.demoVideoUrl}</span>
                        </a>
                      )}
                    </div>

                    {sub.rubricScores.length > 0 && (
                      <ul className="space-y-1 rounded-lg border border-border bg-surface-elevated p-2.5">
                        {sub.rubricScores.map((rs, idx) => (
                          <li
                            key={`${rs.criterion}-${idx}`}
                            className="flex items-center justify-between gap-2 text-ink-secondary"
                          >
                            <span>
                              <strong className="text-ink">
                                {rs.criterion}:
                              </strong>{' '}
                              {rs.comment ?? ''}
                            </span>
                            <span className="font-mono font-semibold text-ink">
                              {t('assessments:assignment.rubricMaxPoints', {
                                points: rs.points,
                              })}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {sub.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {sub.attachments.map((att, idx) => (
                          <Button
                            key={`${att.fileName}-${idx}`}
                            type="button"
                            size="sm"
                            variant="outline"
                            startIcon={<Download className="h-3.5 w-3.5" />}
                            onClick={() =>
                              void handleDownloadAttachment(sub.id, idx)
                            }
                          >
                            {att.fileName}
                          </Button>
                        ))}
                      </div>
                    )}

                    {sub.instructorFeedback && (
                      <div className="rounded-lg border border-border bg-surface-elevated p-2.5 text-ink-secondary">
                        <p className="font-semibold text-ink">
                          {t('assessments:assignment.feedbackLabel')}
                        </p>
                        <p className="mt-1 whitespace-pre-line">
                          {sub.instructorFeedback}
                        </p>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
