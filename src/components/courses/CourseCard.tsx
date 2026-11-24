import React from "react";
import { Clock, Users, AlertTriangle } from "lucide-react";
import { Card } from "@/components/ui/Card";
import type { Course } from "@/types/course";

interface CourseCardProps {
  course: Course;
  enrollmentsCount?: number;
}

export function CourseCard({ course, enrollmentsCount = 0 }: CourseCardProps) {
  return (
    <Card className="flex flex-col justify-between p-6 border-[#122B4A]/10 transition-all hover:shadow-md bg-white">
      <div>
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-[#9B7C39]">
              Formação Ministerial
            </span>
            <h3 className="text-xl font-black text-[#0B1D36] mt-1">{course.title}</h3>
          </div>
          <span
            className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${
              course.is_active
                ? "bg-emerald-100 text-emerald-800"
                : "bg-gray-100 text-gray-700"
            }`}
          >
            {course.is_active ? "Ativo" : "Inativo"}
          </span>
        </div>

        {course.description && (
          <p className="mt-3 text-sm text-[#122B4A]/70 leading-6 line-clamp-2">
            {course.description}
          </p>
        )}

        <div className="mt-5 grid grid-cols-2 gap-3 text-xs font-semibold text-[#122B4A]/70">
          <div className="flex items-center gap-2 rounded-lg bg-[#F6F2E9] p-2.5">
            <Clock className="h-4 w-4 text-[#9B7C39]" />
            <span>{course.workload_hours}h de carga</span>
          </div>

          <div className="flex items-center gap-2 rounded-lg bg-[#F6F2E9] p-2.5">
            <Users className="h-4 w-4 text-[#9B7C39]" />
            <span>{enrollmentsCount} alunos</span>
          </div>
        </div>

        {course.instructor_name && (
          <p className="mt-4 text-xs text-[#122B4A]/60">
            Instrutor: <span className="font-bold text-[#0B1D36]">{course.instructor_name}</span>
          </p>
        )}
      </div>

      <div className="mt-6 pt-4 border-t border-[#122B4A]/10 flex items-center justify-between text-xs">
        <span className="inline-flex items-center gap-1 text-amber-700 font-bold">
          <AlertTriangle className="h-3.5 w-3.5" />
          Módulo em preparação
        </span>
        <span className="text-[#122B4A]/50 font-semibold">
          Aguardando migração DBA
        </span>
      </div>
    </Card>
  );
}
