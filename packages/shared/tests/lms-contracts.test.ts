import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createCourseRequestSchema,
  createLessonRequestSchema,
  listCoursesQuerySchema,
  updateCourseRequestSchema,
  updateLessonProgressSchema,
  updateLessonRequestSchema,
} from '../src/index.js';

describe('Shared Phase 3 LMS Zod contracts', () => {
  it('enforces free vs paid pricing invariants on course creation', () => {
    const validFree = createCourseRequestSchema.safeParse({
      title: 'Intro to ESP32 Embedded C',
      slug: 'intro-esp32-embedded-c',
      subtitle: 'Hands-on microcontroller programming',
      description: 'Learn GPIO, UART, SPI, I2C, and FreeRTOS on ESP32-S3.',
      categoryId: '507f1f77bcf86cd799439011',
      domain: 'embedded',
      pricingType: 'free',
      price: 0,
    });
    assert.equal(validFree.success, true);

    // Free course with non-zero price must fail
    const invalidFree = createCourseRequestSchema.safeParse({
      title: 'Intro to ESP32',
      slug: 'intro-esp32',
      subtitle: 'Subtitle',
      description: 'Long enough description text here.',
      categoryId: '507f1f77bcf86cd799439011',
      domain: 'embedded',
      pricingType: 'free',
      price: 5000,
    });
    assert.equal(invalidFree.success, false);

    // Paid course with salePrice >= price must fail
    const invalidSale = createCourseRequestSchema.safeParse({
      title: 'ROS 2 Navigation',
      slug: 'ros2-navigation',
      subtitle: 'Autonomous mobile robots',
      description: 'Complete SLAM and Nav2 engineering curriculum.',
      categoryId: '507f1f77bcf86cd799439011',
      domain: 'robotics',
      pricingType: 'paid',
      price: 150000,
      salePrice: 150000,
    });
    assert.equal(invalidSale.success, false);
    // Paid course with salePrice === 0 must fail
    const zeroSale = createCourseRequestSchema.safeParse({
      title: 'ROS 2 Navigation',
      slug: 'ros2-navigation-zero',
      subtitle: 'Autonomous mobile robots',
      description: 'Complete SLAM and Nav2 engineering curriculum.',
      categoryId: '507f1f77bcf86cd799439011',
      domain: 'robotics',
      pricingType: 'paid',
      price: 150000,
      salePrice: 0,
    });
    assert.equal(zeroSale.success, false);
  });

  it('prevents Zod v4 default clobbering on partial course, completionRules & lesson updates and validates price bounds', () => {
    const coursePatch = updateCourseRequestSchema.parse({
      title: 'Updated Title',
      completionRules: { minVideoWatchPct: 90 },
    });
    assert.deepEqual(coursePatch, {
      title: 'Updated Title',
      completionRules: { minVideoWatchPct: 90 },
    });
    assert.equal(updateCourseRequestSchema.safeParse({}).success, false);

    assert.equal(
      listCoursesQuerySchema.safeParse({ minPrice: 5000, maxPrice: 1000 })
        .success,
      false
    );
    assert.equal(
      listCoursesQuerySchema.safeParse({ minPrice: 1000, maxPrice: 5000 })
        .success,
      true
    );

    const lessonPatch = updateLessonRequestSchema.parse({ isFreePreview: true });
    assert.deepEqual(lessonPatch, { isFreePreview: true });
    assert.equal(updateLessonRequestSchema.safeParse({}).success, false);
  });

  it('validates lesson creation and video progress bounds', () => {
    const lesson = createLessonRequestSchema.parse({
      title: 'SPI Bus Architecture',
      slug: 'spi-bus-architecture',
      type: 'video',
      isFreePreview: true,
      resources: [
        {
          title: 'ESP32 Pinout Diagram',
          kind: 'schematic',
          url: 'https://example.com/pinout.pdf',
        },
      ],
    });
    assert.equal(lesson.isRequiredForCertificate, true);
    assert.equal(lesson.resources.length, 1);

    assert.equal(
      updateLessonProgressSchema.safeParse({
        lastPositionSec: 120,
        watchedPct: 86,
      }).success,
      true
    );
    assert.equal(
      updateLessonProgressSchema.safeParse({
        lastPositionSec: -5,
        watchedPct: 120,
      }).success,
      false
    );
  });
});
