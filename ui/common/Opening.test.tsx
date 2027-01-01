// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { Opening, Waiting } from "./Opening";
import { Skeleton } from "./Skeleton";

test("a screen shows one skeleton, the same one from its first wait to its last, and a later wait shows in its place", async () => {
  const show = (children: React.ReactNode) => <Opening skeleton="opening">{children}</Opening>;
  const { rerender } = render(show(<Waiting />));
  const one = screen.getByText("opening");
  rerender(show(<Skeleton key="data" />));
  rerender(show([<h1 key="title">Loops</h1>, <Skeleton key="text" />]));
  await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
  expect(screen.getAllByRole("status")).toEqual([one]);
  rerender(show(<h1 key="title">Loops</h1>));
  expect(screen.queryByRole("status")).toBeNull();

  rerender(show([<h1 key="title">Loops</h1>, <Skeleton key="tab" />]));
  await screen.findByRole("status");
  expect(screen.queryByText("opening")).toBeNull();
  // The whole screen waits again: another exercise, or the one after the break.
  rerender(show(<Waiting />));
  screen.getByText("opening");
});
