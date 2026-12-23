// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { Drawn } from "./Drawn";

it("draws a logo only as an image: nothing of its SVG is in the page, which can call Nexus's commands", () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" onload="parent.hit = 1"><script>parent.hit = 1</script><foreignObject><iframe src="https://example.com"/></foreignObject></svg>`;
  const { container } = render(<Drawn id={1} kind="logos" input={{ logos: [{ course: "ux/2", logo: svg, logoDark: "not an image" }] }} />);
  expect(container.querySelector("svg, script, iframe, [onload]")).toBeNull();
  expect([...container.querySelectorAll("img")].map((image) => image.width)).toEqual([96, 40, 20, 96, 40, 20]);
  for (const { src } of container.querySelectorAll("img")) expect(src).toMatch(/^data:image\/svg\+xml;/);
});
