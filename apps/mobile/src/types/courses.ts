export interface CourseModule {
  id: string;
  courseId: string;
  title: string;
  orderIndex: number;
  description?: string | null;
  completed?: boolean;
}

export interface Course {
  id: string;
  churchId: string;
  title: string;
  description?: string | null;
  instructorName?: string | null;
  workloadHours?: number;
  targetRole?: string | null;
  totalLessons: number;
  completedLessons?: number;
  progressPercent?: number;
  completedModuleIds?: string[];
  modules?: CourseModule[];
  status: 'available' | 'enrolled' | 'in_progress' | 'completed';
  thumbnailUrl?: string | null;
}

export interface CourseEnrollment {
  id: string;
  courseId: string;
  personId: string;
  enrolledAt: string;
  progressPercentage: number;
  completedModuleIds?: string[];
  completedAt?: string | null;
}
