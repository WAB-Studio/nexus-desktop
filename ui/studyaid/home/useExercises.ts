import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, keys } from "../data/client";

/** Every open exercise and a page of the closed ones, the newest first; the page before stays while another loads. */
export const useExercises = (page = 0) =>
  useQuery({ queryKey: keys.exerciseList(page), queryFn: () => api.exercises(page), placeholderData: keepPreviousData });
