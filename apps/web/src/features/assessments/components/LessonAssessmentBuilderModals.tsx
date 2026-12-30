import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  ASSIGNMENT_ALLOWED_TYPES,
  QUIZ_QUESTION_TYPES,
  type AssignmentAllowedType,
  type QuizQuestionInputDto,
  type QuizQuestionType,
} from '@robotics-platform/shared';
import { isApiClientError } from '../../../api';
import {
  Alert,
  Button,
  FormField,
  Input,
  Modal,
  Select,
  Skeleton,
  useToast,
} from '../../../components/ui';
import { getLocalizedApiErrorMessage } from '../../../lib/error-messages';
import {
  useLessonAssignmentQuery,
  useLessonQuizManageQuery,
  useUpsertLessonAssignmentMutation,
  useUpsertLessonQuizMutation,
} from '../hooks/use-assessments';

const TEXTAREA_CLASSES =
  'block w-full rounded-lg border border-border-strong bg-surface-elevated px-3.5 py-2 text-sm text-ink text-start placeholder:text-ink-muted transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:border-brand-600';

interface BuilderQuestionDraft {
  type: QuizQuestionType;
  prompt: string;
  codeSnippet: string | null;
  imageUrl: string | null;
  points: number;
  explanation: string;
  options: Array<{ id: string; text: string; isCorrect: boolean }>;
  numericValue: string;
  numericTolerance: string;
  numericUnit: string;
}

function makeDefaultQuestion(): BuilderQuestionDraft {
  return {
    type: 'single_choice',
    prompt: '',
    codeSnippet: null,
    imageUrl: null,
    points: 10,
    explanation: '',
    options: [
      { id: 'a', text: '', isCorrect: true },
      { id: 'b', text: '', isCorrect: false },
    ],
    numericValue: '0',
    numericTolerance: '0',
    numericUnit: '',
  };
}

function normalizeQuestionForType(
  draft: BuilderQuestionDraft,
  nextType: QuizQuestionType,
): BuilderQuestionDraft {
  if (nextType === 'numeric') {
    return { ...draft, type: nextType };
  }

  let nextOptions =
    draft.options.length >= 2
      ? draft.options.map((o) => ({ ...o }))
      : nextType === 'true_false'
        ? [
            { id: 'true', text: 'True', isCorrect: true },
            { id: 'false', text: 'False', isCorrect: false },
          ]
        : [
            { id: 'a', text: '', isCorrect: true },
            { id: 'b', text: '', isCorrect: false },
          ];

  if (nextType === 'single_choice' || nextType === 'true_false') {
    const firstCorrectIdx = nextOptions.findIndex((o) => o.isCorrect);
    const keepIdx = firstCorrectIdx >= 0 ? firstCorrectIdx : 0;
    nextOptions = nextOptions.map((o, idx) => ({
      ...o,
      isCorrect: idx === keepIdx,
    }));
  } else if (!nextOptions.some((o) => o.isCorrect)) {
    nextOptions[0] = { ...nextOptions[0]!, isCorrect: true };
  }

  return {
    ...draft,
    type: nextType,
    options: nextOptions,
  };
}

export function QuizBuilderModal({
  open,
  lessonId,
  lessonTitle,
  onClose,
}: {
  open: boolean;
  lessonId: string | undefined;
  lessonTitle: string;
  onClose: () => void;
}) {
  const { t } = useTranslation(['assessments', 'errors', 'common']);
  const { notify } = useToast();

  const existingQuery = useLessonQuizManageQuery(lessonId, open);
  const upsertMutation = useUpsertLessonQuizMutation();

  const isNotFound =
    existingQuery.isError &&
    isApiClientError(existingQuery.error) &&
    existingQuery.error.status === 404;
  const isFatalLoadError = existingQuery.isError && !isNotFound;
  const isHydrating = existingQuery.isLoading || existingQuery.isFetching;

  const [title, setTitle] = useState(lessonTitle);
  const [instructions, setInstructions] = useState('');
  const [timeLimitSec, setTimeLimitSec] = useState('600');
  const [passingScorePct, setPassingScorePct] = useState('70');
  const [maxAttempts, setMaxAttempts] = useState('3');
  const [shuffleQuestions, setShuffleQuestions] = useState(false);
  const [showCorrectAnswersAfter, setShowCorrectAnswersAfter] = useState(true);
  const [questions, setQuestions] = useState<BuilderQuestionDraft[]>([
    makeDefaultQuestion(),
  ]);

  useEffect(() => {
    if (!open || !lessonId || isHydrating || isFatalLoadError) return;
    const existing = existingQuery.data;
    if (existing && existing.lessonId === lessonId) {
      setTitle(existing.title);
      setInstructions(existing.instructions ?? '');
      setTimeLimitSec(
        existing.timeLimitSec ? String(existing.timeLimitSec) : '',
      );
      setPassingScorePct(String(existing.passingScorePct));
      setMaxAttempts(String(existing.maxAttempts));
      setShuffleQuestions(existing.shuffleQuestions);
      setShowCorrectAnswersAfter(existing.showCorrectAnswersAfter);
      setQuestions(
        existing.questions.map((q) => ({
          type: q.type,
          prompt: q.prompt,
          codeSnippet: q.codeSnippet ?? null,
          imageUrl: q.imageUrl ?? null,
          points: q.points,
          explanation: q.explanation ?? '',
          options: q.options.map((o) => ({ ...o })),
          numericValue:
            q.numericAnswer !== null ? String(q.numericAnswer.value) : '0',
          numericTolerance:
            q.numericAnswer !== null ? String(q.numericAnswer.tolerance) : '0',
          numericUnit: q.numericAnswer?.unit ?? '',
        })),
      );
    } else if (isNotFound) {
      setTitle(lessonTitle);
      setInstructions('');
      setTimeLimitSec('600');
      setPassingScorePct('70');
      setMaxAttempts('3');
      setShuffleQuestions(false);
      setShowCorrectAnswersAfter(true);
      setQuestions([makeDefaultQuestion()]);
    }
  }, [
    open,
    lessonId,
    lessonTitle,
    isHydrating,
    isFatalLoadError,
    isNotFound,
    existingQuery.data,
  ]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lessonId || isHydrating || isFatalLoadError) return;

    const payloadQuestions: QuizQuestionInputDto[] = questions.map((q) => ({
      type: q.type,
      prompt: q.prompt.trim(),
      ...(q.codeSnippet !== null ? { codeSnippet: q.codeSnippet } : {}),
      ...(q.imageUrl !== null ? { imageUrl: q.imageUrl } : {}),
      points: Math.max(1, q.points),
      ...(q.explanation.trim() ? { explanation: q.explanation.trim() } : {}),
      options:
        q.type === 'numeric'
          ? []
          : q.options.map((o) => ({
              id: o.id,
              text: o.text.trim(),
              isCorrect: o.isCorrect,
            })),
      ...(q.type === 'numeric'
        ? {
            numericAnswer: {
              value: Number(q.numericValue),
              tolerance: Math.max(0, Number(q.numericTolerance) || 0),
              ...(q.numericUnit.trim()
                ? { unit: q.numericUnit.trim() }
                : {}),
            },
          }
        : {}),
    }));

    const parsedTime = timeLimitSec.trim()
      ? Number.parseInt(timeLimitSec, 10)
      : null;

    try {
      await upsertMutation.mutateAsync({
        lessonId,
        dto: {
          title: title.trim(),
          ...(instructions.trim() ? { instructions: instructions.trim() } : {}),
          timeLimitSec:
            parsedTime !== null && Number.isFinite(parsedTime)
              ? parsedTime
              : null,
          passingScorePct: Number.parseInt(passingScorePct, 10) || 70,
          maxAttempts: Number.parseInt(maxAttempts, 10) || 3,
          shuffleQuestions,
          showCorrectAnswersAfter,
          questions: payloadQuestions,
        },
      });
      notify({
        variant: 'success',
        title: t('assessments:quiz.quizSaved'),
      });
      onClose();
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('assessments:quiz.builderTitle')}
      closeButtonLabel={t('common:a11y.closeDialog')}
      size="lg"
    >
      {isHydrating ? (
        <Skeleton variant="rect" className="h-64 rounded-xl" />
      ) : isFatalLoadError ? (
        <div className="space-y-4">
          <Alert variant="danger">
            {getLocalizedApiErrorMessage(existingQuery.error, t)}
          </Alert>
          <div className="flex justify-end">
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common:actions.cancel')}
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
          <FormField label={t('assessments:quiz.quizTitleLabel')} required>
            <Input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </FormField>

          <FormField label={t('assessments:quiz.instructionsLabel')}>
            <textarea
              className={TEXTAREA_CLASSES}
              rows={2}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
            />
          </FormField>

          <div className="grid gap-3 sm:grid-cols-3">
            <FormField label={t('assessments:quiz.timeLimitSecLabel')}>
              <Input
                type="number"
                min={30}
                max={14400}
                value={timeLimitSec}
                onChange={(e) => setTimeLimitSec(e.target.value)}
              />
            </FormField>
            <FormField
              label={t('assessments:quiz.passingScorePctLabel')}
              required
            >
              <Input
                type="number"
                min={1}
                max={100}
                required
                value={passingScorePct}
                onChange={(e) => setPassingScorePct(e.target.value)}
              />
            </FormField>
            <FormField label={t('assessments:quiz.maxAttemptsLabel')} required>
              <Input
                type="number"
                min={1}
                max={50}
                required
                value={maxAttempts}
                onChange={(e) => setMaxAttempts(e.target.value)}
              />
            </FormField>
          </div>

          <div className="flex flex-wrap gap-4 text-xs">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={shuffleQuestions}
                onChange={(e) => setShuffleQuestions(e.target.checked)}
              />
              <span>{t('assessments:quiz.shuffleQuestionsLabel')}</span>
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={showCorrectAnswersAfter}
                onChange={(e) => setShowCorrectAnswersAfter(e.target.checked)}
              />
              <span>{t('assessments:quiz.showAnswersLabel')}</span>
            </label>
          </div>

          <div className="space-y-3 border-t border-border pt-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-ink">
                {t('assessments:quiz.questionsHeading')}
              </h4>
              <Button
                type="button"
                size="sm"
                variant="outline"
                startIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={() =>
                  setQuestions((prev) => [...prev, makeDefaultQuestion()])
                }
              >
                {t('assessments:quiz.addQuestion')}
              </Button>
            </div>

            {questions.map((q, qIdx) => (
              <div
                key={qIdx}
                className="space-y-3 rounded-xl border border-border bg-surface-subtle/40 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-ink">
                    #{qIdx + 1}
                  </span>
                  {questions.length > 1 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={t('assessments:quiz.removeQuestion')}
                      onClick={() =>
                        setQuestions((prev) => prev.filter((_, i) => i !== qIdx))
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5 text-danger-600" />
                    </Button>
                  )}
                </div>

                <div className="grid gap-2 sm:grid-cols-2">
                  <FormField label={t('assessments:quiz.questionTypeLabel')}>
                    <Select
                      value={q.type}
                      onChange={(e) => {
                        const nextType = e.target.value as QuizQuestionType;
                        setQuestions((prev) =>
                          prev.map((item, i) =>
                            i === qIdx
                              ? normalizeQuestionForType(item, nextType)
                              : item,
                          ),
                        );
                      }}
                      options={QUIZ_QUESTION_TYPES.map((qt) => ({
                        value: qt,
                        label: t(`assessments:quiz.questionTypes.${qt}`),
                      }))}
                    />
                  </FormField>
                  <FormField label={t('assessments:quiz.questionPointsLabel')}>
                    <Input
                      type="number"
                      min={1}
                      max={100}
                      value={String(q.points)}
                      onChange={(e) =>
                        setQuestions((prev) =>
                          prev.map((item, i) =>
                            i === qIdx
                              ? { ...item, points: Number(e.target.value) || 1 }
                              : item,
                          ),
                        )
                      }
                    />
                  </FormField>
                </div>

                <FormField
                  label={t('assessments:quiz.questionPromptLabel')}
                  required
                >
                  <Input
                    required
                    value={q.prompt}
                    onChange={(e) =>
                      setQuestions((prev) =>
                        prev.map((item, i) =>
                          i === qIdx ? { ...item, prompt: e.target.value } : item,
                        ),
                      )
                    }
                  />
                </FormField>

                {q.type === 'numeric' ? (
                  <div className="grid gap-2 sm:grid-cols-3">
                    <FormField
                      label={t('assessments:quiz.numericValueLabel')}
                      required
                    >
                      <Input
                        type="number"
                        step="any"
                        required
                        value={q.numericValue}
                        onChange={(e) =>
                          setQuestions((prev) =>
                            prev.map((item, i) =>
                              i === qIdx
                                ? { ...item, numericValue: e.target.value }
                                : item,
                            ),
                          )
                        }
                      />
                    </FormField>
                    <FormField
                      label={t('assessments:quiz.numericToleranceLabel')}
                    >
                      <Input
                        type="number"
                        step="any"
                        min={0}
                        value={q.numericTolerance}
                        onChange={(e) =>
                          setQuestions((prev) =>
                            prev.map((item, i) =>
                              i === qIdx
                                ? { ...item, numericTolerance: e.target.value }
                                : item,
                            ),
                          )
                        }
                      />
                    </FormField>
                    <FormField label={t('assessments:quiz.numericUnitLabel')}>
                      <Input
                        value={q.numericUnit}
                        onChange={(e) =>
                          setQuestions((prev) =>
                            prev.map((item, i) =>
                              i === qIdx
                                ? { ...item, numericUnit: e.target.value }
                                : item,
                            ),
                          )
                        }
                      />
                    </FormField>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-ink-muted">
                      {t('assessments:quiz.optionsLabel')}
                    </p>
                    {q.options.map((opt, optIdx) => (
                      <div key={opt.id} className="flex items-center gap-2">
                        <input
                          type={
                            q.type === 'multiple_choice' ? 'checkbox' : 'radio'
                          }
                          name={`builder-q-${qIdx}-correct`}
                          aria-label={t('assessments:quiz.optionCorrectAria', {
                            num: optIdx + 1,
                          })}
                          checked={opt.isCorrect}
                          onChange={() =>
                            setQuestions((prev) =>
                              prev.map((item, i) => {
                                if (i !== qIdx) return item;
                                return {
                                  ...item,
                                  options: item.options.map((o, oi) =>
                                    item.type === 'multiple_choice'
                                      ? oi === optIdx
                                        ? { ...o, isCorrect: !o.isCorrect }
                                        : o
                                      : { ...o, isCorrect: oi === optIdx },
                                  ),
                                };
                              }),
                            )
                          }
                        />
                        <div className="flex-1">
                          <Input
                            required
                            aria-label={t('assessments:quiz.optionTextAria', {
                              num: optIdx + 1,
                            })}
                            value={opt.text}
                            onChange={(e) =>
                              setQuestions((prev) =>
                                prev.map((item, i) =>
                                  i === qIdx
                                    ? {
                                        ...item,
                                        options: item.options.map((o, oi) =>
                                          oi === optIdx
                                            ? { ...o, text: e.target.value }
                                            : o,
                                        ),
                                      }
                                    : item,
                                ),
                              )
                            }
                          />
                        </div>
                      </div>
                    ))}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setQuestions((prev) =>
                          prev.map((item, i) =>
                            i === qIdx
                              ? {
                                  ...item,
                                  options: [
                                    ...item.options,
                                    {
                                      id: `opt-${item.options.length + 1}`,
                                      text: '',
                                      isCorrect: false,
                                    },
                                  ],
                                }
                              : item,
                          ),
                        )
                      }
                    >
                      + {t('assessments:quiz.addOption')}
                    </Button>
                  </div>
                )}

                <FormField label={t('assessments:quiz.explanationInputLabel')}>
                  <Input
                    value={q.explanation}
                    onChange={(e) =>
                      setQuestions((prev) =>
                        prev.map((item, i) =>
                          i === qIdx
                            ? { ...item, explanation: e.target.value }
                            : item,
                        ),
                      )
                    }
                  />
                </FormField>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common:actions.cancel')}
            </Button>
            <Button
              type="submit"
              loading={upsertMutation.isPending}
              disabled={isHydrating || isFatalLoadError}
            >
              {t('assessments:quiz.saveQuiz')}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export function AssignmentBuilderModal({
  open,
  lessonId,
  lessonTitle,
  onClose,
}: {
  open: boolean;
  lessonId: string | undefined;
  lessonTitle: string;
  onClose: () => void;
}) {
  const { t } = useTranslation(['assessments', 'errors', 'common']);
  const { notify } = useToast();

  const existingQuery = useLessonAssignmentQuery(lessonId, open);
  const upsertMutation = useUpsertLessonAssignmentMutation();

  const isNotFound =
    existingQuery.isError &&
    isApiClientError(existingQuery.error) &&
    existingQuery.error.status === 404;
  const isFatalLoadError = existingQuery.isError && !isNotFound;
  const isHydrating = existingQuery.isLoading || existingQuery.isFetching;

  const [title, setTitle] = useState(lessonTitle);
  const [instructions, setInstructions] = useState('');
  const [allowedTypes, setAllowedTypes] = useState<AssignmentAllowedType[]>([
    'text_report',
    'repo_url',
  ]);
  const [maxScore, setMaxScore] = useState('100');
  const [passingScore, setPassingScore] = useState('60');
  const [rubric, setRubric] = useState<
    Array<{ criterion: string; maxPoints: number }>
  >([]);
  const [preservedAttachmentUrls, setPreservedAttachmentUrls] = useState<
    string[]
  >([]);

  useEffect(() => {
    if (!open || !lessonId || isHydrating || isFatalLoadError) return;
    const existing = existingQuery.data;
    if (existing && existing.lessonId === lessonId) {
      setTitle(existing.title);
      setInstructions(existing.instructions);
      setAllowedTypes([...existing.allowedTypes]);
      setMaxScore(String(existing.maxScore));
      setPassingScore(String(existing.passingScore));
      setRubric(
        existing.rubric.map((r) => ({
          criterion: r.criterion,
          maxPoints: r.maxPoints,
        })),
      );
      setPreservedAttachmentUrls([...existing.attachmentUrls]);
    } else if (isNotFound) {
      setTitle(lessonTitle);
      setInstructions('');
      setAllowedTypes(['text_report', 'repo_url']);
      setMaxScore('100');
      setPassingScore('60');
      setRubric([]);
      setPreservedAttachmentUrls([]);
    }
  }, [
    open,
    lessonId,
    lessonTitle,
    isHydrating,
    isFatalLoadError,
    isNotFound,
    existingQuery.data,
  ]);

  const toggleAllowedType = (type: AssignmentAllowedType) => {
    setAllowedTypes((prev) =>
      prev.includes(type)
        ? prev.filter((item) => item !== type)
        : [...prev, type],
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lessonId || isHydrating || isFatalLoadError) return;
    try {
      await upsertMutation.mutateAsync({
        lessonId,
        dto: {
          title: title.trim(),
          instructions: instructions.trim(),
          allowedTypes:
            allowedTypes.length > 0 ? allowedTypes : ['text_report'],
          maxScore: Number.parseInt(maxScore, 10) || 100,
          passingScore: Number.parseInt(passingScore, 10) || 60,
          rubric: rubric
            .filter((r) => r.criterion.trim().length >= 2)
            .map((r) => ({
              criterion: r.criterion.trim(),
              maxPoints: Math.max(1, r.maxPoints),
            })),
          attachmentUrls: preservedAttachmentUrls,
        },
      });
      notify({
        variant: 'success',
        title: t('assessments:assignment.assignmentSaved'),
      });
      onClose();
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('assessments:assignment.builderTitle')}
      closeButtonLabel={t('common:a11y.closeDialog')}
      size="lg"
    >
      {isHydrating ? (
        <Skeleton variant="rect" className="h-64 rounded-xl" />
      ) : isFatalLoadError ? (
        <div className="space-y-4">
          <Alert variant="danger">
            {getLocalizedApiErrorMessage(existingQuery.error, t)}
          </Alert>
          <div className="flex justify-end">
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common:actions.cancel')}
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
          <FormField
            label={t('assessments:assignment.assignmentTitleLabel')}
            required
          >
            <Input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </FormField>

          <FormField
            label={t('assessments:assignment.instructionsHeading')}
            required
          >
            <textarea
              className={TEXTAREA_CLASSES}
              required
              minLength={5}
              rows={4}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
            />
          </FormField>

          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-ink">
              {t('assessments:assignment.allowedTypesLabel')}
            </p>
            <div className="flex flex-wrap gap-3 text-xs">
              {ASSIGNMENT_ALLOWED_TYPES.map((type) => (
                <label key={type} className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={allowedTypes.includes(type)}
                    onChange={() => toggleAllowedType(type)}
                  />
                  <span>
                    {t(`assessments:assignment.allowedTypes.${type}`)}
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <FormField
              label={t('assessments:assignment.maxScoreLabel')}
              required
            >
              <Input
                type="number"
                min={1}
                max={1000}
                required
                value={maxScore}
                onChange={(e) => setMaxScore(e.target.value)}
              />
            </FormField>
            <FormField
              label={t('assessments:assignment.passingScoreLabel')}
              required
            >
              <Input
                type="number"
                min={1}
                max={1000}
                required
                value={passingScore}
                onChange={(e) => setPassingScore(e.target.value)}
              />
            </FormField>
          </div>

          <div className="space-y-2 border-t border-border pt-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-ink">
                {t('assessments:assignment.rubricHeading')}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                startIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={() =>
                  setRubric((prev) => [
                    ...prev,
                    { criterion: '', maxPoints: 25 },
                  ])
                }
              >
                {t('assessments:assignment.rubricAddCriterion')}
              </Button>
            </div>
            {rubric.map((r, idx) => (
              <div key={idx} className="flex items-end gap-2">
                <div className="flex-1">
                  <FormField
                    label={t('assessments:assignment.rubricCriterionName')}
                  >
                    <Input
                      value={r.criterion}
                      onChange={(e) =>
                        setRubric((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, criterion: e.target.value }
                              : item,
                          ),
                        )
                      }
                    />
                  </FormField>
                </div>
                <div className="w-24">
                  <FormField
                    label={t('assessments:assignment.rubricCriterionPoints')}
                  >
                    <Input
                      type="number"
                      min={1}
                      max={100}
                      value={String(r.maxPoints)}
                      onChange={(e) =>
                        setRubric((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? {
                                  ...item,
                                  maxPoints: Number(e.target.value) || 1,
                                }
                              : item,
                          ),
                        )
                      }
                    />
                  </FormField>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={t('assessments:quiz.removeQuestion')}
                  onClick={() =>
                    setRubric((prev) => prev.filter((_, i) => i !== idx))
                  }
                >
                  <Trash2 className="h-3.5 w-3.5 text-danger-600" />
                </Button>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common:actions.cancel')}
            </Button>
            <Button
              type="submit"
              loading={upsertMutation.isPending}
              disabled={isHydrating || isFatalLoadError}
            >
              {t('assessments:assignment.saveAssignment')}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
