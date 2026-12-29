// Lesson rows and the lesson page must pick the same cover colour: both use this step.
export function lessonCoverStep(lesson, index = 0) {
  return Number.isInteger(lesson?.order) ? Math.max(0, lesson.order - 1) : index
}
