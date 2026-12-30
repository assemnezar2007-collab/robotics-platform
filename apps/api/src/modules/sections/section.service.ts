import mongoose, { Types, type Connection } from 'mongoose';
import type {
  AuthMessageResponseDto,
  CreateSectionRequestDto,
  LessonSummaryDto,
  ReorderSectionsRequestDto,
  SectionWithLessonsDto,
  UpdateSectionRequestDto,
} from '@robotics-platform/shared';
import type { AuthContext } from '../../authorization/index.js';
import {
  ConflictError,
  NotFoundError,
  UnprocessableEntityError,
} from '../../errors/index.js';
import { withTransaction } from '../../utils/transaction.js';
import type { LessonsService } from '../lessons/lesson.service.js';
import { getSectionModel, type SectionRecord } from './section.model.js';

export interface SectionCourseOwnershipHelper {
  assertCanManageCourse(auth: AuthContext, courseId: string): Promise<void>;
}

export interface SectionsServiceDeps {
  lessonsService: LessonsService;
  connection?: Connection;
}

export class SectionsService {
  private readonly lessonsService: LessonsService;
  private readonly connection: Connection;
  private courseHelper: SectionCourseOwnershipHelper | null = null;
  private initPromise: Promise<void> | null = null;

  constructor(deps: SectionsServiceDeps) {
    this.lessonsService = deps.lessonsService;
    this.connection = deps.connection ?? mongoose.connection;
  }

  setCourseHelper(helper: SectionCourseOwnershipHelper): void {
    this.courseHelper = helper;
  }

  private get SectionModel() {
    return getSectionModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = this.SectionModel.init()
        .then(() => undefined)
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    await this.initPromise;
  }

  async getSectionCourseId(sectionId: string): Promise<string | null> {
    await this.ensureModelsReady();
    const rec = await this.SectionModel.findById(new Types.ObjectId(sectionId))
      .select('courseId')
      .lean<{ courseId: Types.ObjectId } | null>()
      .exec();
    return rec ? rec.courseId.toString() : null;
  }

  async isSectionPublished(sectionId: string): Promise<boolean> {
    await this.ensureModelsReady();
    const rec = await this.SectionModel.findById(new Types.ObjectId(sectionId))
      .select('isPublished')
      .lean<{ isPublished: boolean } | null>()
      .exec();
    return rec?.isPublished === true;
  }

  async listPublishedSectionIds(
    courseId: Types.ObjectId
  ): Promise<Types.ObjectId[]> {
    await this.ensureModelsReady();
    const records = await this.SectionModel.find({
      courseId,
      isPublished: true,
    })
      .select('_id')
      .lean<Array<{ _id: Types.ObjectId }>>()
      .exec();
    return records.map((r) => r._id);
  }

  async listSectionsWithLessons(
    courseId: Types.ObjectId,
    options: { includeUnpublished?: boolean } = {}
  ): Promise<SectionWithLessonsDto[]> {
    await this.ensureModelsReady();

    const filter: Record<string, unknown> = { courseId };
    if (!options.includeUnpublished) {
      filter.isPublished = true;
    }

    const [sections, lessons] = await Promise.all([
      this.SectionModel.find(filter)
        .sort({ sortOrder: 1, createdAt: 1 })
        .lean<SectionRecord[]>()
        .exec(),
      this.lessonsService.listSummariesByCourse(courseId),
    ]);

    const lessonsBySection = new Map<string, LessonSummaryDto[]>();
    for (const lesson of lessons) {
      const list = lessonsBySection.get(lesson.sectionId);
      if (list) {
        list.push(lesson);
      } else {
        lessonsBySection.set(lesson.sectionId, [lesson]);
      }
    }

    return sections.map((sec) => ({
      id: sec._id.toString(),
      courseId: sec.courseId.toString(),
      title: sec.title,
      titleAr: sec.titleAr ?? null,
      description: sec.description ?? null,
      sortOrder: sec.sortOrder,
      isPublished: sec.isPublished,
      lessons: lessonsBySection.get(sec._id.toString()) ?? [],
    }));
  }

  async createSection(
    auth: AuthContext,
    courseId: string,
    dto: CreateSectionRequestDto
  ): Promise<SectionWithLessonsDto> {
    await this.ensureModelsReady();
    if (!this.courseHelper) {
      throw new Error('SectionCourseOwnershipHelper not configured');
    }

    await this.courseHelper.assertCanManageCourse(auth, courseId);

    const courseObjectId = new Types.ObjectId(courseId);
    const lastSection = await this.SectionModel.findOne({
      courseId: courseObjectId,
    })
      .sort({ sortOrder: -1 })
      .select('sortOrder')
      .lean<{ sortOrder: number } | null>()
      .exec();
    const nextOrder = (lastSection?.sortOrder ?? -1) + 1;

    const created = await this.SectionModel.create({
      courseId: courseObjectId,
      title: dto.title,
      titleAr: dto.titleAr ?? null,
      description: dto.description ?? null,
      sortOrder: nextOrder,
      isPublished: dto.isPublished,
    });

    return {
      id: created._id.toString(),
      courseId: created.courseId.toString(),
      title: created.title,
      titleAr: created.titleAr ?? null,
      description: created.description ?? null,
      sortOrder: created.sortOrder,
      isPublished: created.isPublished,
      lessons: [],
    };
  }

  async updateSection(
    auth: AuthContext,
    sectionId: string,
    dto: UpdateSectionRequestDto
  ): Promise<SectionWithLessonsDto> {
    await this.ensureModelsReady();
    if (!this.courseHelper) {
      throw new Error('SectionCourseOwnershipHelper not configured');
    }

    const existing = await this.SectionModel.findById(
      new Types.ObjectId(sectionId)
    ).exec();
    if (!existing) {
      throw new NotFoundError('Section not found');
    }

    await this.courseHelper.assertCanManageCourse(
      auth,
      existing.courseId.toString()
    );

    if (dto.title !== undefined) existing.title = dto.title;
    if (dto.titleAr !== undefined) existing.titleAr = dto.titleAr;
    if (dto.description !== undefined) existing.description = dto.description;
    if (dto.isPublished !== undefined) existing.isPublished = dto.isPublished;

    await existing.save();
    const lessons = (
      await this.lessonsService.listSummariesByCourse(existing.courseId)
    ).filter((l) => l.sectionId === existing._id.toString());

    return {
      id: existing._id.toString(),
      courseId: existing.courseId.toString(),
      title: existing.title,
      titleAr: existing.titleAr ?? null,
      description: existing.description ?? null,
      sortOrder: existing.sortOrder,
      isPublished: existing.isPublished,
      lessons,
    };
  }

  async reorderSections(
    auth: AuthContext,
    courseId: string,
    dto: ReorderSectionsRequestDto
  ): Promise<SectionWithLessonsDto[]> {
    await this.ensureModelsReady();
    if (!this.courseHelper) {
      throw new Error('SectionCourseOwnershipHelper not configured');
    }

    await this.courseHelper.assertCanManageCourse(auth, courseId);

    const courseObjectId = new Types.ObjectId(courseId);
    const existing = await this.SectionModel.find({ courseId: courseObjectId })
      .select('_id')
      .lean<Array<{ _id: Types.ObjectId }>>()
      .exec();

    const existingIds = new Set(existing.map((e) => e._id.toString()));
    if (
      dto.sectionIds.length !== existingIds.size ||
      new Set(dto.sectionIds).size !== existingIds.size ||
      dto.sectionIds.some((id) => !existingIds.has(id))
    ) {
      throw new UnprocessableEntityError(
        'sectionIds must contain every section in the course exactly once'
      );
    }

    await withTransaction<void>(
      async (session) => {
        for (let idx = 0; idx < dto.sectionIds.length; idx++) {
          await this.SectionModel.updateOne(
            {
              _id: new Types.ObjectId(dto.sectionIds[idx]!),
              courseId: courseObjectId,
            },
            { $set: { sortOrder: idx } },
            { session }
          ).exec();
        }
      },
      { connection: this.connection }
    );

    return this.listSectionsWithLessons(courseObjectId, {
      includeUnpublished: true,
    });
  }

  async deleteSection(
    auth: AuthContext,
    sectionId: string
  ): Promise<AuthMessageResponseDto> {
    await this.ensureModelsReady();
    if (!this.courseHelper) {
      throw new Error('SectionCourseOwnershipHelper not configured');
    }

    const existing = await this.SectionModel.findById(
      new Types.ObjectId(sectionId)
    )
      .lean<SectionRecord | null>()
      .exec();
    if (!existing) {
      throw new NotFoundError('Section not found');
    }

    await this.courseHelper.assertCanManageCourse(
      auth,
      existing.courseId.toString()
    );

    const lessonCount = await this.lessonsService.countLessonsInSection(
      existing._id
    );
    if (lessonCount > 0) {
      throw new ConflictError(
        'Cannot delete section while it still contains lessons'
      );
    }

    await this.SectionModel.deleteOne({ _id: existing._id }).exec();
    return { message: 'Section deleted successfully' };
  }
}
