import { CheckCircle2, GraduationCap } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '../../../../components/feedback';
import {
  Alert,
  Badge,
  Button,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useToast,
} from '../../../../components/ui';
import { getCurrentLanguage } from '../../../../i18n';
import { getLocalizedApiErrorMessage } from '../../../../lib/error-messages';
import {
  useAdminCourseStatusMutation,
  useCoursesQuery,
} from '../../../courses/hooks/use-courses';

export function AdminCoursesPage() {
  const { t, i18n } = useTranslation(['lms', 'catalog', 'common', 'errors']);
  const language = getCurrentLanguage(i18n);
  const { notify } = useToast();

  const coursesQuery = useCoursesQuery({ limit: 50 }, { auth: true });
  const updateStatus = useAdminCourseStatusMutation();

  const courses = coursesQuery.data?.items ?? [];

  const handleStatusChange = async (
    courseId: string,
    status: 'published' | 'draft' | 'archived',
  ) => {
    try {
      await updateStatus.mutateAsync({ courseId, dto: { status } });
      notify({
        variant: 'success',
        title: t('lms:adminCourses.statusUpdated'),
      });
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    }
  };

  return (
    <div className="space-y-6 text-start">
      <div>
        <h1 className="text-2xl font-extrabold text-ink">
          {t('lms:adminCourses.title')}
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          {t('lms:adminCourses.subtitle')}
        </p>
      </div>

      {coursesQuery.isLoading && (
        <Skeleton variant="rect" className="h-48 rounded-xl" />
      )}
      {coursesQuery.isError && (
        <Alert variant="danger">
          {getLocalizedApiErrorMessage(coursesQuery.error, t)}
        </Alert>
      )}

      {!coursesQuery.isLoading &&
        !coursesQuery.isError &&
        courses.length === 0 && (
          <EmptyState
            icon={<GraduationCap className="h-6 w-6" />}
            title={t('lms:adminCourses.emptyTitle')}
            description={t('lms:adminCourses.emptyDescription')}
          />
        )}

      {!coursesQuery.isLoading &&
        !coursesQuery.isError &&
        courses.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('lms:adminCourses.courseColumn')}</TableHead>
                <TableHead>{t('lms:studio.fields.domain')}</TableHead>
                <TableHead>{t('catalog:admin.products.fields.status')}</TableHead>
                <TableHead>{t('catalog:admin.inventory.columns.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {courses.map((course) => (
                <TableRow key={course.id}>
                  <TableCell>
                    <p className="font-semibold text-ink">
                      {language === 'ar' && course.titleAr
                        ? course.titleAr
                        : course.title}
                    </p>
                    <p className="font-mono text-xs text-ink-muted">
                      {course.slug}
                    </p>
                  </TableCell>
                  <TableCell>
                    <Badge variant="brand" size="sm">
                      {t(`lms:catalog.domains.${course.domain}`)}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        course.status === 'published'
                          ? 'success'
                          : course.status === 'pending_review'
                            ? 'info'
                            : 'warning'
                      }
                      dot
                    >
                      {t(`lms:studio.statuses.${course.status}`)}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {course.status !== 'published' && (
                        <Button
                          size="sm"
                          variant="primary"
                          startIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                          disabled={updateStatus.isPending}
                          onClick={() =>
                            void handleStatusChange(course.id, 'published')
                          }
                        >
                          {t('lms:adminCourses.publishAction')}
                        </Button>
                      )}
                      {course.status !== 'draft' && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={updateStatus.isPending}
                          onClick={() =>
                            void handleStatusChange(course.id, 'draft')
                          }
                        >
                          {t('lms:adminCourses.rejectToDraftAction')}
                        </Button>
                      )}
                      {course.status !== 'archived' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={updateStatus.isPending}
                          onClick={() =>
                            void handleStatusChange(course.id, 'archived')
                          }
                        >
                          {t('lms:adminCourses.archiveAction')}
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
    </div>
  );
}
