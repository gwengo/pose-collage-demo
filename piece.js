// The piece in one place. Two rules, one for the people and one for the machine, and the
// few numbers that follow from them. The installation, the web page, the card and the
// projector all read these, so the wording changes here and nowhere else.
export const TITLE = "Pose Modern";
export const RULE_PEOPLE = "Connect with the other person for ten seconds.";
export const RULE_MACHINE = "For each pose, find the work in MoMA's collection that stands the same way. Tear them into one poster.";
export const SNAPS = 5, EVERY = 10000 / SNAPS;            // five poses spread over ten seconds, as the rule says. On the back of the card they take five cells, and the sixth is where the two sign it
// The count as a word, for anything a page says about it
export const COUNT = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"][SNAPS] || String(SNAPS);
// The two touch and keep it for HOLD to begin. When a pose is taken the picture stops for PAUSE and the screen darkens for that long.
export const HOLD = 800, PAUSE = 380;
export const PLACE = "The Museum of Modern Art, New York";
// What is stamped on the front of a card. POSE MODERN 001  DEC 3 2026
export const stampOf = (serial, made = Date.now()) =>
  `${TITLE.toUpperCase()} ${String(serial).padStart(3, "0")}  ${new Date(made).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }).replace(",", "").toUpperCase()}`;
