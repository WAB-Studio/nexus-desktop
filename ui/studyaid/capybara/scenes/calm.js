// It floats, blinks, and nothing else happens.
import { Capy } from "../rig";

export default {
  duration: 16,
  markup: (u, night) => Capy.markup(u, {}, night),
  rig: ($, night) => (t) => Capy.draw($, Capy.idle(t, { ripple: 4 }), night),
};
