import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Exercise } from "studyaid-client/api";
import { api, keys } from "../data/client";
import { exerciseNames } from "../lib/syllabus";
import { TRACK_LOCKED, trackColor } from "../lib/trackColor";

export const useCurriculum = () => useQuery({ queryKey: keys.curriculum, queryFn: api.curriculum });
export const useCurriculumProgress = () => useQuery({ queryKey: keys.curriculumProgress, queryFn: api.curriculumProgress });
export const useFocus = () => useQuery({ queryKey: keys.focus, queryFn: api.focus });

/** Archives (or brings back, paused) the program that holds a course; then everything that shows work refreshes. */
export function useArchiveProgram(onDone?: () => void) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: ({ course, archived }: { course: string; archived: boolean }) => api.archiveProgram(course, archived),
    onSuccess: () => {
      onDone?.();
      return Promise.all(
        [keys.curriculum, keys.weekly, keys.exercises, keys.cardsDue].map((queryKey) => queries.invalidateQueries({ queryKey })),
      );
    },
  });
}

/** An exercise's track, main topic and the level of its course, as the syllabus names them. */
export const useExerciseNames = (exercise: Exercise) => exerciseNames(exercise, useCurriculum().data);

/** The track's color as CSS: grey while the syllabus loads. */
export function useTrackColor(track: string): string {
  const { data } = useCurriculum();
  return data ? trackColor(data, track) : TRACK_LOCKED;
}
