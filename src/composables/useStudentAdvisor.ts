import { computed, type Ref } from 'vue'
import type { Course, Student } from '@/types'
import { buildStudentAdvice } from '@shared/studentAdvice'

export type { RetakeItem, BlockedItem, LoadItem } from '@shared/studentAdvice'

/**
 * Vue wrapper around the shared pure advising engine: derives retakes,
 * blocked/eligible subjects, and suggested loads from the student's latest
 * grades and the prerequisite graph of their curriculum version.
 */
export function useStudentAdvisor(
  student: Ref<Student>,
  courses: Ref<Course[]>,
  currentAcademicYear: Ref<string>,
  currentTerm: Ref<string>,
) {
  const advice = computed(() => buildStudentAdvice(
    student.value,
    courses.value,
    currentAcademicYear.value,
    currentTerm.value,
  ))

  const unitLimit = computed(() => advice.value.unitLimit)
  const latest = computed(() => advice.value.latest)
  const failedGrades = computed(() => advice.value.failedGrades)
  const failedCodes = computed(() => advice.value.failedCodes)
  const passedCodes = computed(() => advice.value.passedCodes)
  const takenCodes = computed(() => advice.value.takenCodes)
  const nextTerm = computed(() => advice.value.nextTerm)
  const summerTerm = computed(() => advice.value.summerTerm)
  const summerUnitLimit = computed(() => advice.value.summerUnitLimit)
  const retakes = computed(() => advice.value.retakes)
  const blockedCourses = computed(() => advice.value.blockedCourses)
  const nextBlockedCourses = computed(() => advice.value.nextBlockedCourses)
  const unlockedCourses = computed(() => advice.value.unlockedCourses)
  const nextUnlockedCourses = computed(() => advice.value.nextUnlockedCourses)
  const recommendedLoad = computed(() => advice.value.recommendedLoad)
  const summerLoad = computed(() => advice.value.summerLoad)

  return {
    unitLimit,
    latest,
    failedGrades,
    failedCodes,
    passedCodes,
    takenCodes,
    nextTerm,
    summerTerm,
    summerUnitLimit,
    retakes,
    blockedCourses,
    nextBlockedCourses,
    unlockedCourses,
    nextUnlockedCourses,
    recommendedLoad,
    summerLoad,
  }
}
