// The piece in one place. Two rules, one for the people and one for the machine, and the
// few numbers that follow from them. The installation, the web page, the card and the
// projector all read these, so the wording changes here and nowhere else.
export const TITLE = "Pose Modern";
export const RULE_PEOPLE = "Connect with the other person for ten seconds.";
export const RULE_MACHINE = "For each pose, find the work in MoMA's collection that stands the same way. Tear them into one poster.";
export const SNAPS = 6, EVERY = 10000 / SNAPS;            // six snapshots spread over ten seconds, as the rule says. Six fills the back of the card, three over three
export const PLACE = "The Museum of Modern Art, New York";
// What is stamped on the front of a card. POSE MODERN 001  DEC 3 2026
export const stampOf = (serial, made = Date.now()) =>
  `${TITLE.toUpperCase()} ${String(serial).padStart(3, "0")}  ${new Date(made).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }).replace(",", "").toUpperCase()}`;
