import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  HelpCircle,
  Play,
  Send,
  XCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  API_ERROR_CODES,
  type QuizAttemptDto,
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
import {
  useLessonQuizQuery,
  useMyQuizAttemptsQuery,
  useStartQuizAttemptMutation,
  useSubmitQuizAttemptMutation,
} from '../hooks/use-assessments';

interface QuizRunnerPanelProps {
  lessonId: string;
  courseId: string;
  hasActiveEnrollment: boolean;
}

function formatCountdown(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function QuizRunnerPanel({
  lessonId,
  courseId,
  hasActiveEnrollment,
}: QuizRunnerPanelProps) {
  const { t } = useTranslation(['assessments', 'errors', 'common']);
  const { notify } = useToast();

  const quizQuery = useLessonQuizQuery(lessonId, true);
  const quiz = quizQuery.data;

  const attemptsQuery = useMyQuizAttemptsQuery(
    quiz?.id,
    Boolean(quiz?.id) && hasActiveEnrollment,
  );
  const startAttempt = useStartQuizAttemptMutation(quiz?.id);
  const submitAttempt = useSubmitQuizAttemptMutation(quiz?.id, courseId);

  const [activeAttempt, setActiveAttempt] = useState<QuizAttemptDto | null>(
    null,
  );
  const [selectedOptions, setSelectedOptions] = useState<
    Record<string, string[]>
  >({});
  const [numericAnswers, setNumericAnswers] = useState<Record<string, string>>(
    {},
  );
  const [latestResult, setLatestResult] = useState<QuizAttemptDto | null>(null);
  const [remainingSec, setRemainingSec] = useState<number | null>(null);

  useEffect(() => {
    setActiveAttempt(null);
    setSelectedOptions({});
    setNumericAnswers({});
    setLatestResult(null);
    setRemainingSec(null);
  }, [lessonId]);

  const existingInProgress = useMemo(
    () =>
      (attemptsQuery.data ?? []).find((a) => a.status === 'in_progress') ??
      null,
    [attemptsQuery.data],
  );

  useEffect(() => {
    if (!activeAttempt?.expiresAt) {
      setRemainingSec(null);
      return;
    }
    const expiresMs = new Date(activeAttempt.expiresAt).getTime();
    const updateTick = () => {
      setRemainingSec(Math.max(0, Math.ceil((expiresMs - Date.now()) / 1000)));
    };
    updateTick();
    const timer = window.setInterval(updateTick, 1000);
    return () => window.clearInterval(timer);
  }, [activeAttempt?.expiresAt]);

  if (quizQuery.isLoading) {
    return <Skeleton variant="rect" className="h-64 rounded-2xl" />;
  }

  if (quizQuery.isError) {
    const err = quizQuery.error;
    if (isApiClientError(err) && err.status === 404) {
      return (
        <Alert variant="info">{t('assessments:quiz.noQuizConfigured')}</Alert>
      );
    }
    return (
      <Alert variant="danger">
        {getLocalizedApiErrorMessage(quizQuery.error, t)}
      </Alert>
    );
  }

  if (!quiz) return null;

  const attempts = attemptsQuery.data ?? [];
  const canStartNew =
    hasActiveEnrollment &&
    (Boolean(existingInProgress) || attempts.length < quiz.maxAttempts);

  const handleStart = async () => {
    try {
      const started = await startAttempt.mutateAsync();
      setActiveAttempt(started);
      setLatestResult(null);
      setSelectedOptions({});
      setNumericAnswers({});
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    }
  };

  const toggleOption = (
    questionId: string,
    optionId: string,
    isMultiple: boolean,
  ) => {
    setSelectedOptions((prev) => {
      const current = prev[questionId] ?? [];
      if (!isMultiple) {
        return { ...prev, [questionId]: [optionId] };
      }
      const next = current.includes(optionId)
        ? current.filter((id) => id !== optionId)
        : [...current, optionId];
      return { ...prev, [questionId]: next };
    });
  };

  const handleSubmit = async () => {
    if (!activeAttempt) return;
    const answers = quiz.questions.map((q) => {
      if (q.type === 'numeric') {
        const raw = numericAnswers[q.id]?.trim() ?? '';
        const parsed = raw !== '' ? Number(raw) : null;
        return {
          questionId: q.id,
          numericValue:
            parsed !== null && Number.isFinite(parsed) ? parsed : null,
        };
      }
      return {
        questionId: q.id,
        selectedOptionIds: selectedOptions[q.id] ?? [],
      };
    });

    try {
      const graded = await submitAttempt.mutateAsync({
        attemptId: activeAttempt.id,
        dto: { answers },
      });
      setActiveAttempt(null);
      setLatestResult(graded);
      notify({
        variant: graded.passed ? 'success' : 'info',
        title: t('assessments:quiz.submittedSuccess'),
      });
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
      // Only clear the active attempt on terminal server errors; preserve answers on transient network/5xx errors
      if (
        isApiClientError(error) &&
        (error.code === API_ERROR_CODES.QUIZ_ATTEMPT_EXPIRED ||
          error.code === API_ERROR_CODES.INVALID_STATE_TRANSITION ||
          error.status === 403 ||
          error.status === 404)
      ) {
        setActiveAttempt(null);
      }
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle className="flex items-center gap-2 text-lg">
              <HelpCircle
                aria-hidden="true"
                className="h-5 w-5 text-brand-600"
              />
              <span>{quiz.title}</span>
            </CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="brand" size="sm">
                {t('assessments:quiz.passingScore', {
                  pct: quiz.passingScorePct,
                })}
              </Badge>
              {quiz.timeLimitSec && (
                <Badge variant="neutral" size="sm">
                  {t('assessments:quiz.timeLimit', {
                    minutes: Math.ceil(quiz.timeLimitSec / 60),
                  })}
                </Badge>
              )}
              {hasActiveEnrollment && (
                <Badge variant="info" size="sm">
                  {t('assessments:quiz.attemptsUsed', {
                    used: attempts.length,
                    max: quiz.maxAttempts,
                  })}
                </Badge>
              )}
            </div>
          </div>
          {quiz.instructions && (
            <p className="mt-2 text-sm text-ink-secondary">
              {quiz.instructions}
            </p>
          )}
        </CardHeader>

        <CardContent className="space-y-5">
          {!activeAttempt ? (
            <div className="flex flex-wrap items-center gap-3">
              {hasActiveEnrollment && (
                <Button
                  startIcon={<Play className="h-4 w-4" />}
                  loading={startAttempt.isPending}
                  disabled={!canStartNew}
                  onClick={() => void handleStart()}
                >
                  {existingInProgress
                    ? t('assessments:quiz.resumeAttempt')
                    : t('assessments:quiz.startAttempt')}
                </Button>
              )}
            </div>
          ) : (
            <div className="space-y-5">
              {remainingSec !== null && (
                <Alert
                  variant={remainingSec <= 30 ? 'warning' : 'info'}
                  title={t('assessments:quiz.timeRemaining', {
                    time: formatCountdown(remainingSec),
                  })}
                >
                  {remainingSec === 0 && (
                    <span className="inline-flex items-center gap-1">
                      <Clock aria-hidden="true" className="h-3.5 w-3.5" />
                      {t('assessments:quiz.attemptExpiredWarning')}
                    </span>
                  )}
                </Alert>
              )}

              <ol className="space-y-4">
                {quiz.questions.map((q, idx) => (
                  <li
                    key={q.id}
                    className="space-y-3 rounded-xl border border-border bg-surface-subtle/40 p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-bold text-ink">
                        {idx + 1}. {q.prompt}
                      </p>
                      <Badge variant="neutral" size="sm">
                        {t('assessments:quiz.pointsLabel', {
                          points: q.points,
                        })}
                      </Badge>
                    </div>

                    {q.codeSnippet && (
                      <pre
                        dir="ltr"
                        className="overflow-x-auto rounded-lg bg-slate-900 p-3 font-mono text-xs text-slate-100"
                      >
                        {q.codeSnippet}
                      </pre>
                    )}

                    {q.type === 'numeric' ? (
                      <div className="max-w-xs">
                        <FormField
                          label={
                            q.numericUnit
                              ? t('assessments:quiz.numericUnit', {
                                  unit: q.numericUnit,
                                })
                              : t('assessments:quiz.numericPlaceholder')
                          }
                        >
                          <Input
                            type="number"
                            step="any"
                            placeholder={t(
                              'assessments:quiz.numericPlaceholder',
                            )}
                            value={numericAnswers[q.id] ?? ''}
                            onChange={(e) =>
                              setNumericAnswers((prev) => ({
                                ...prev,
                                [q.id]: e.target.value,
                              }))
                            }
                          />
                        </FormField>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {q.options.map((opt) => {
                          const isMulti = q.type === 'multiple_choice';
                          const checked = (
                            selectedOptions[q.id] ?? []
                          ).includes(opt.id);
                          return (
                            <label
                              key={opt.id}
                              className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm transition-colors ${
                                checked
                                  ? 'border-brand-600 bg-brand-50 font-semibold text-brand-900'
                                  : 'border-border bg-surface-elevated text-ink hover:bg-surface-subtle'
                              }`}
                            >
                              <input
                                type={isMulti ? 'checkbox' : 'radio'}
                                name={`quiz-q-${q.id}`}
                                checked={checked}
                                onChange={() =>
                                  toggleOption(q.id, opt.id, isMulti)
                                }
                              />
                              <span>{opt.text}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </li>
                ))}
              </ol>

              <div className="flex justify-end">
                <Button
                  startIcon={<Send className="h-4 w-4" />}
                  loading={submitAttempt.isPending}
                  onClick={() => void handleSubmit()}
                >
                  {submitAttempt.isPending
                    ? t('assessments:quiz.submitting')
                    : t('assessments:quiz.submitAnswers')}
                </Button>
              </div>
            </div>
          )}

          {latestResult && (
            <div className="space-y-3 rounded-xl border border-border bg-surface-elevated p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-bold text-ink">
                  {t('assessments:quiz.scoreSummary', {
                    earned: latestResult.scoreEarned,
                    max: latestResult.maxScore,
                    pct: latestResult.scorePct,
                  })}
                </p>
                <Badge variant={latestResult.passed ? 'success' : 'danger'}>
                  {latestResult.passed
                    ? t('assessments:quiz.passedBadge')
                    : t('assessments:quiz.failedBadge')}
                </Badge>
              </div>

              {latestResult.answers.length === 0 ? (
                <p className="text-xs text-ink-muted">
                  {t('assessments:quiz.breakdownHidden')}
                </p>
              ) : (
                <ul className="space-y-2">
                  {latestResult.answers.map((ans, idx) => (
                    <li
                      key={`${ans.questionId}-${idx}`}
                      className="rounded-lg border border-border px-3 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-semibold">
                          {ans.isCorrect ? (
                            <CheckCircle2
                              aria-hidden="true"
                              className="h-4 w-4 text-success-700"
                            />
                          ) : (
                            <XCircle
                              aria-hidden="true"
                              className="h-4 w-4 text-danger-600"
                            />
                          )}
                          <span>
                            #{idx + 1} —{' '}
                            {ans.isCorrect
                              ? t('assessments:quiz.correctLabel')
                              : t('assessments:quiz.incorrectLabel')}
                          </span>
                        </span>
                        <span className="font-mono text-ink-muted">
                          {t('assessments:quiz.pointsLabel', {
                            points: ans.pointsEarned,
                          })}
                        </span>
                      </div>
                      {ans.explanation && (
                        <p className="mt-1 text-ink-secondary">
                          <strong>
                            {t('assessments:quiz.explanationLabel')}:
                          </strong>{' '}
                          {ans.explanation}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {attempts.length > 0 && (
            <div className="space-y-2 border-t border-border pt-4">
              <h3 className="text-xs font-bold uppercase tracking-wide text-ink-muted">
                {t('assessments:quiz.historyTitle')}
              </h3>
              <ul className="space-y-2">
                {attempts.map((att) => (
                  <li
                    key={att.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-xs"
                  >
                    <span className="font-semibold text-ink">
                      {t('assessments:quiz.attemptNumber', {
                        num: att.attemptNumber,
                      })}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-ink-secondary">
                        {t('assessments:quiz.scoreSummary', {
                          earned: att.scoreEarned,
                          max: att.maxScore,
                          pct: att.scorePct,
                        })}
                      </span>
                      <Badge
                        size="sm"
                        variant={
                          att.status === 'in_progress'
                            ? 'info'
                            : att.status === 'timed_out'
                              ? 'warning'
                              : att.passed
                                ? 'success'
                                : 'danger'
                        }
                      >
                        {att.status === 'in_progress'
                          ? t('assessments:quiz.inProgressBadge')
                          : att.status === 'timed_out'
                            ? t('assessments:quiz.timedOutBadge')
                            : att.passed
                              ? t('assessments:quiz.passedBadge')
                              : t('assessments:quiz.failedBadge')}
                      </Badge>
                    </div>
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
