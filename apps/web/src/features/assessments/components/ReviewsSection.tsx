import { useState } from 'react';
import { MessageSquare, Send, Star } from 'lucide-react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../../auth';
import { ROUTES } from '../../../app/router/routes.constants';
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
  useCourseReviewsQuery,
  useCreateCourseReviewMutation,
  useCreateProductReviewMutation,
  useProductReviewsQuery,
} from '../hooks/use-assessments';

interface ReviewsSectionProps {
  targetType: 'course' | 'product';
  targetId: string;
  targetSlug?: string;
  averageRating?: number;
  reviewCount?: number;
}

const TEXTAREA_CLASSES =
  'block w-full rounded-lg border border-border-strong bg-surface-elevated px-3.5 py-2 text-sm text-ink text-start placeholder:text-ink-muted transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:border-brand-600';

export function ReviewsSection({
  targetType,
  targetId,
  targetSlug,
  averageRating = 0,
  reviewCount = 0,
}: ReviewsSectionProps) {
  const { t } = useTranslation(['assessments', 'errors', 'navigation']);
  const { isAuthenticated } = useAuth();
  const { notify } = useToast();

  const courseReviewsQuery = useCourseReviewsQuery(
    targetType === 'course' ? targetId : undefined,
  );
  const productReviewsQuery = useProductReviewsQuery(
    targetType === 'product' ? targetId : undefined,
  );
  const reviewsQuery =
    targetType === 'course' ? courseReviewsQuery : productReviewsQuery;

  const createCourseReview = useCreateCourseReviewMutation(
    targetId,
    targetSlug,
  );
  const createProductReview = useCreateProductReviewMutation(
    targetId,
    targetSlug,
  );
  const createMutation =
    targetType === 'course' ? createCourseReview : createProductReview;

  const [rating, setRating] = useState(5);
  const [title, setTitle] = useState('');
  const [comment, setComment] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (title.trim().length < 2 || comment.trim().length < 5) {
      setFormError(t('assessments:reviews.validationError'));
      return;
    }
    try {
      await createMutation.mutateAsync({
        rating,
        title: title.trim(),
        comment: comment.trim(),
      });
      setTitle('');
      setComment('');
      setRating(5);
      notify({
        variant: 'success',
        title: t('assessments:reviews.submittedSuccess'),
      });
    } catch (error) {
      const msg = getLocalizedApiErrorMessage(error, t);
      setFormError(msg);
      notify({ variant: 'danger', title: msg });
    }
  };

  const items = reviewsQuery.data?.items ?? [];

  return (
    <Card className="text-start">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2">
            <MessageSquare
              aria-hidden="true"
              className="h-5 w-5 text-brand-600"
            />
            <span>{t('assessments:reviews.title')}</span>
          </CardTitle>
          <Badge variant="brand" size="sm">
            {t('assessments:reviews.averageSummary', {
              avg: averageRating.toFixed(1),
              count: reviewCount || items.length,
            })}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        {reviewsQuery.isLoading ? (
          <Skeleton variant="rect" className="h-24 rounded-xl" />
        ) : reviewsQuery.isError ? (
          <Alert variant="danger">
            {getLocalizedApiErrorMessage(reviewsQuery.error, t)}
          </Alert>
        ) : items.length === 0 ? (
          <p className="text-sm text-ink-muted">
            {t('assessments:reviews.noReviewsYet')}
          </p>
        ) : (
          <ul className="space-y-3">
            {items.map((rev) => (
              <li
                key={rev.id}
                className="space-y-1.5 rounded-xl border border-border bg-surface-subtle/30 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-ink">
                      {rev.authorName}
                    </span>
                    {rev.isVerifiedPurchase && (
                      <Badge variant="success" size="sm">
                        {t('assessments:reviews.verifiedBadge')}
                      </Badge>
                    )}
                  </div>
                  <div
                    className="flex items-center gap-0.5 text-amber-500"
                    aria-label={`${rev.rating} / 5`}
                  >
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Star
                        key={star}
                        aria-hidden="true"
                        className={`h-4 w-4 ${
                          star <= rev.rating
                            ? 'fill-current'
                            : 'text-border-strong'
                        }`}
                      />
                    ))}
                  </div>
                </div>
                <p className="text-sm font-semibold text-ink">{rev.title}</p>
                <p className="text-sm text-ink-secondary">{rev.comment}</p>
              </li>
            ))}
          </ul>
        )}

        <div className="border-t border-border pt-4">
          <h3 className="text-sm font-bold text-ink">
            {t('assessments:reviews.writeTitle')}
          </h3>

          {!isAuthenticated ? (
            <p className="mt-2 text-sm text-ink-muted">
              {t('assessments:reviews.signInPrompt')}{' '}
              <Link
                to={ROUTES.LOGIN}
                className="font-semibold text-brand-700 hover:underline"
              >
                {t('navigation:auth.login')}
              </Link>
            </p>
          ) : (
            <form
              onSubmit={(e) => void handleSubmit(e)}
              className="mt-3 space-y-3"
            >
              {formError && <Alert variant="danger">{formError}</Alert>}

              <div className="space-y-1">
                <span className="block text-xs font-semibold text-ink">
                  {t('assessments:reviews.ratingLabel')}
                </span>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      aria-label={`${star} / 5`}
                      aria-pressed={rating === star}
                      onClick={() => setRating(star)}
                      className="rounded p-1 text-amber-500 hover:bg-surface-subtle cursor-pointer"
                    >
                      <Star
                        aria-hidden="true"
                        className={`h-5 w-5 ${
                          star <= rating ? 'fill-current' : 'text-border-strong'
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>

              <FormField label={t('assessments:reviews.titleLabel')} required>
                <Input
                  placeholder={t('assessments:reviews.titlePlaceholder')}
                  required
                  minLength={2}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </FormField>

              <FormField label={t('assessments:reviews.commentLabel')} required>
                <textarea
                  className={TEXTAREA_CLASSES}
                  placeholder={t('assessments:reviews.commentPlaceholder')}
                  required
                  minLength={5}
                  rows={3}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                />
              </FormField>

              <Button
                type="submit"
                size="sm"
                startIcon={<Send className="h-4 w-4" />}
                loading={createMutation.isPending}
              >
                {t('assessments:reviews.submitButton')}
              </Button>
            </form>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
