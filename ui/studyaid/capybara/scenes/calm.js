// It floats, blinks, and answers when it is touched.
import { Capy } from "../rig";
import { answer, place, slots, touches } from "./touches";

export default {
  duration: 12, touches,
  markup: (u, night) => Capy.markup(u, slots(u, night), night),
  rig: ($, night) => (t, touch) => {
    const poseAt = touch => answer(Capy.idle(t, { ripple: 4, blinkEvery: 12 }), touch), p = poseAt(touch);
    place($, p, Capy.draw($, p, night), touch, poseAt);
  },
};
