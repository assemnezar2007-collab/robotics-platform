import { useEffect, useState } from 'react';
import {
  CheckSquare,
  ClipboardCheck,
  Download,
  ExternalLink,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  ASSIGNMENT_SUBMISSION_STATUSES,
  type AssignmentSubmissionDto,
  type AssignmentSubmissionStatus,
} from '@robotics-platform/shared';
import { EmptyState } from '../../../components/feedback';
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
  Modal,
  Select,
  Skeleton,
  useToast,
} from '../../../components/ui';
import { getLocalizedApiErrorMessage } from '../../../lib/error-messages';
import { isSafeAssetUrl } from '../../../lib/safe-url';
import {
  useAssessmentsApi,
  useAssignmentByIdQuery,
  useGradeSubmissionMutation,
  useInstructorSubmissionsQuery,
} from '../hooks/use-assessments';

const TEXTAREA_CLASSES =
  'block w-full rounded-lg border border-border-strong bg-surface-elevated px-3.5 py-2 text-sm text-ink text-start placeholder:text-ink-muted transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:border-brand-600';

interface RubricScoreDraft {
  criterion: string;
  maxPoints: number;
  points: string;
  comment: string;
}

export function InstructorGradingPage() {
  const { t } = useTranslation(['assessments', 'errors', 'common']);
  const { notify } = useToast();
  const assessmentsApi = useAssessmentsApi();

  const [statusFilter, setStatusFilter] = useState<string>('');
  const [gradingTarget, setGradingTarget] =
    useState<AssignmentSubmissionDto | null>(null);
  const [decision, setDecision] = useState<'graded' | 'resubmission_requested'>(
    'graded',
  );
  const [totalScore, setTotalScore] = useState('0');
  const [feedback, setFeedback] = useState('');
  const [rubricDrafts, setRubricDrafts] = useState<RubricScoreDraft[]>([]);
  const [validationError, setValidationError] = useState<string | null>(null);

  const submissionsQuery = useInstructorSubmissionsQuery(
    statusFilter
      ? { status: statusFilter as AssignmentSubmissionStatus }
      : {},
  );
  const targetAssignmentQuery = useAssignmentByIdQuery(
    gradingTarget?.assignmentId,
    Boolean(gradingTarget),
  );
  const gradeMutation = useGradeSubmissionMutation();

  const targetAssignment = targetAssignmentQuery.data;

  // Hydrate rubric criteria and score defaults once assignment loads for the selected submission
  useEffect(() => {
    if (!gradingTarget || !targetAssignment) return;
    if (targetAssignment.id !== gradingTarget.assignmentId) return;

    const existingRubricMap = new Map(
      gradingTarget.rubricScores.map((r) => [r.criterion, r]),
    );
    const drafts: RubricScoreDraft[] = targetAssignment.rubric.map((r) => {
      const existing = existingRubricMap.get(r.criterion);
      return {
        criterion: r.criterion,
        maxPoints: r.maxPoints,
        points: existing ? String(existing.points) : String(r.maxPoints),
        comment: existing?.comment ?? '',
      };
    });
    setRubricDrafts(drafts);

    if (gradingTarget.totalScore !== null) {
      setTotalScore(String(gradingTarget.totalScore));
    } else if (drafts.length > 0) {
      const sum = drafts.reduce(
        (acc, d) => acc + (Number.parseInt(d.points, 10) || 0),
        0,
      );
      setTotalScore(String(Math.min(sum, targetAssignment.maxScore)));
    } else {
      setTotalScore(String(targetAssignment.passingScore));
    }
  }, [gradingTarget, targetAssignment]);

  const openGradeModal = (sub: AssignmentSubmissionDto) => {
    setGradingTarget(sub);
    setValidationError(null);
    setDecision(
      sub.status === 'resubmission_requested'
        ? 'resubmission_requested'
        : 'graded',
    );
    setTotalScore(sub.totalScore !== null ? String(sub.totalScore) : '');
    setFeedback(sub.instructorFeedback ?? '');
    setRubricDrafts([]);
  };

  const updateRubricPoint = (index: number, rawPoints: string) => {
    setRubricDrafts((prev) => {
      const next = prev.map((item, i) =>
        i === index ? { ...item, points: rawPoints } : item,
      );
      const sum = next.reduce(
        (acc, d) => acc + Math.max(0, Number.parseInt(d.points, 10) || 0),
        0,
      );
      const cap = targetAssignment?.maxScore ?? 1000;
      setTotalScore(String(Math.min(sum, cap)));
      return next;
    });
  };

  const handleSaveGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gradingTarget || !targetAssignment) return;
    setValidationError(null);

    const maxScore = targetAssignment.maxScore;
    const parsedScore = Number.parseInt(totalScore, 10);
    if (
      !Number.isFinite(parsedScore) ||
      parsedScore < 0 ||
      parsedScore > maxScore
    ) {
      setValidationError(
        t('assessments:grading.validationScoreInvalid', { max: maxScore }),
      );
      return;
    }

    const trimmedFeedback = feedback.trim();
    if (trimmedFeedback.length < 3) {
      setValidationError(t('assessments:grading.validationFeedbackShort'));
      return;
    }

    const parsedRubricScores = [];
    for (const draft of rubricDrafts) {
      const pts = Number.parseInt(draft.points, 10);
      if (!Number.isFinite(pts) || pts < 0 || pts > draft.maxPoints) {
        setValidationError(
          t('assessments:grading.validationScoreInvalid', {
            max: draft.maxPoints,
          }),
        );
        return;
      }
      parsedRubricScores.push({
        criterion: draft.criterion,
        points: pts,
        ...(draft.comment.trim() ? { comment: draft.comment.trim() } : {}),
      });
    }

    try {
      await gradeMutation.mutateAsync({
        submissionId: gradingTarget.id,
        dto: {
          decision,
          rubricScores: parsedRubricScores,
          totalScore: parsedScore,
          instructorFeedback: trimmedFeedback,
        },
      });
      notify({
        variant: 'success',
        title: t('assessments:grading.gradeSaved'),
      });
      setGradingTarget(null);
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

  const items = submissionsQuery.data?.items ?? [];

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-ink">
            {t('assessments:grading.title')}
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            {t('assessments:grading.subtitle')}
          </p>
        </div>

        <div className="w-56">
          <FormField label={t('assessments:grading.filterStatusLabel')}>
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              options={[
                { value: '', label: t('assessments:grading.allStatuses') },
                ...ASSIGNMENT_SUBMISSION_STATUSES.map((st) => ({
                  value: st,
                  label: t(`assessments:assignment.statuses.${st}`),
                })),
              ]}
            />
          </FormField>
        </div>
      </div>

      {submissionsQuery.isLoading ? (
        <Skeleton variant="rect" className="h-48 rounded-2xl" />
      ) : submissionsQuery.isError ? (
        <Alert variant="danger">
          {getLocalizedApiErrorMessage(submissionsQuery.error, t)}
        </Alert>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheck className="h-6 w-6" />}
          title={t('assessments:grading.emptyTitle')}
          description={t('assessments:grading.emptyDescription')}
        />
      ) : (
        <div className="space-y-4">
          {items.map((sub) => (
            <Card key={sub.id}>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="text-base">
                    {t('assessments:assignment.attemptLabel', {
                      num: sub.attemptNumber,
                    })}{' '}
                    —{' '}
                    <span className="font-mono text-xs text-ink-muted">
                      {t('assessments:grading.studentLabel', {
                        id: sub.userId,
                      })}
                    </span>
                  </CardTitle>
                  <div className="flex items-center gap-2">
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
                    <Button
                      size="sm"
                      startIcon={<CheckSquare className="h-3.5 w-3.5" />}
                      onClick={() => openGradeModal(sub)}
                    >
                      {t('assessments:grading.gradeButton')}
                    </Button>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="space-y-3 text-xs">
                {sub.textContent && (
                  <p className="whitespace-pre-line rounded-lg border border-border bg-surface-subtle/40 p-3 text-ink-secondary">
                    {sub.textContent}
                  </p>
                )}

                <div className="flex flex-wrap gap-3">
                  {sub.repoUrl && isSafeAssetUrl(sub.repoUrl) && (
                    <a
                      href={sub.repoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline"
                    >
                      <ExternalLink
                        aria-hidden="true"
                        className="h-3.5 w-3.5"
                      />
                      <span>{t('assessments:grading.repoLink')}</span>
                    </a>
                  )}
                  {sub.demoVideoUrl && isSafeAssetUrl(sub.demoVideoUrl) && (
                    <a
                      href={sub.demoVideoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline"
                    >
                      <ExternalLink
                        aria-hidden="true"
                        className="h-3.5 w-3.5"
                      />
                      <span>{t('assessments:grading.demoLink')}</span>
                    </a>
                  )}
                </div>

                {sub.attachments.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {sub.attachments.map((att, idx) => (
                      <Button
                        key={`${att.fileName}-${idx}`}
                        type="button"
                        size="sm"
                        variant="outline"
                        startIcon={<Download className="h-3.5 w-3.5" />}
                        onClick={() => void handleDownloadAttachment(sub.id, idx)}
                      >
                        {att.fileName}
                      </Button>
                    ))}
                  </div>
                )}

                {sub.instructorFeedback && (
                  <p className="text-ink-muted">
                    <strong>{t('assessments:assignment.feedbackLabel')}:</strong>{' '}
                    {sub.instructorFeedback}
                  </p>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(gradingTarget)}
        onClose={() => setGradingTarget(null)}
        title={t('assessments:grading.modalTitle')}
        closeButtonLabel={t('common:a11y.closeDialog')}
        size="lg"
      >
        {targetAssignmentQuery.isLoading ? (
          <Skeleton variant="rect" className="h-48 rounded-xl" />
        ) : targetAssignmentQuery.isError || !targetAssignment ? (
          <Alert variant="danger">
            {getLocalizedApiErrorMessage(targetAssignmentQuery.error, t)}
          </Alert>
        ) : (
          <form onSubmit={(e) => void handleSaveGrade(e)} className="space-y-4">
            <div className="rounded-xl border border-border bg-surface-subtle/40 p-3 text-xs">
              <p className="font-bold text-ink">{targetAssignment.title}</p>
              <p className="mt-0.5 text-ink-muted">
                {t('assessments:grading.totalScoreRangeHint', {
                  max: targetAssignment.maxScore,
                  passing: targetAssignment.passingScore,
                })}
              </p>
            </div>

            {validationError && (
              <Alert variant="danger">{validationError}</Alert>
            )}

            <FormField label={t('assessments:grading.decisionLabel')}>
              <Select
                value={decision}
                onChange={(e) =>
                  setDecision(
                    e.target.value as 'graded' | 'resubmission_requested',
                  )
                }
                options={[
                  {
                    value: 'graded',
                    label: t('assessments:grading.decisionGraded'),
                  },
                  {
                    value: 'resubmission_requested',
                    label: t('assessments:grading.decisionResubmit'),
                  },
                ]}
              />
            </FormField>

            {rubricDrafts.length > 0 && (
              <div className="space-y-2.5 rounded-xl border border-border p-3">
                <p className="text-xs font-bold text-ink">
                  {t('assessments:assignment.rubricHeading')}
                </p>
                {rubricDrafts.map((draft, idx) => (
                  <div
                    key={draft.criterion}
                    className="grid gap-2 sm:grid-cols-[1fr_110px]"
                  >
                    <FormField
                      label={`${draft.criterion} (0 – ${draft.maxPoints})`}
                    >
                      <Input
                        placeholder={t(
                          'assessments:grading.rubricCommentPlaceholder',
                        )}
                        value={draft.comment}
                        onChange={(e) =>
                          setRubricDrafts((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, comment: e.target.value }
                                : item,
                            ),
                          )
                        }
                      />
                    </FormField>
                    <FormField
                      label={t('assessments:assignment.rubricCriterionPoints')}
                    >
                      <Input
                        type="number"
                        min={0}
                        max={draft.maxPoints}
                        required
                        aria-label={`${draft.criterion} points`}
                        value={draft.points}
                        onChange={(e) => updateRubricPoint(idx, e.target.value)}
                      />
                    </FormField>
                  </div>
                ))}
              </div>
            )}

            <FormField
              label={t('assessments:grading.totalScoreLabel')}
              required
            >
              <Input
                type="number"
                min={0}
                max={targetAssignment.maxScore}
                required
                value={totalScore}
                onChange={(e) => setTotalScore(e.target.value)}
              />
            </FormField>

            <FormField label={t('assessments:grading.feedbackLabel')} required>
              <textarea
                className={TEXTAREA_CLASSES}
                placeholder={t('assessments:grading.feedbackPlaceholder')}
                required
                minLength={3}
                rows={4}
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
              />
            </FormField>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setGradingTarget(null)}
              >
                {t('common:actions.cancel')}
              </Button>
              <Button type="submit" loading={gradeMutation.isPending}>
                {t('assessments:grading.saveGrade')}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
