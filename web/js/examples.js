// Hand-written example notes for the extra sample meetings ("▶ Try sample meeting ▾").
// The Offline demo AI shows these instead of canned text, so people without an AI key can see what real
// notes look like for each kind of meeting. Each line is [markdown, [transcript lines it cites]].
// Matched by how the sample transcript starts (see SAMPLES in data.js, built from prompt-lab/eval/cases).

export const EXAMPLES = [
  {
    starts: "Okay everyone, let's start. Today is opportunity cost",
    lines: [
      ["## Main ideas", []],
      ["### Opportunity cost", []],
      ["- [ai] The value of the **next best** alternative you give up (only that one, not all alternatives)", [1]],
      ["- [ai] It counts even if you'd have spent the money anyway: it's what you give up, not what you'd do afterwards", [3, 4]],
      ["### Comparative advantage", []],
      ["- [ai] A country has it in a good when its opportunity cost of producing that good is lower than another country's", [5]],
      ["- [ai] Not the same as absolute advantage (producing more with the same inputs): you can have absolute advantage in everything but comparative advantage in only some things", [6]],
      ["## Key terms", []],
      ["- [ai] **Opportunity cost**: value of the next best alternative given up", [1]],
      ["- [ai] **Comparative advantage**: lower opportunity cost than another country", [5]],
      ["- [ai] **Absolute advantage**: more output from the same inputs", [6]],
      ["## Examples", []],
      ["- [ai] Studying on Saturday instead of a 120 dollar shift: the opportunity cost is the 120 dollars, plus anything else the shift would have given you", [2]],
      ["## Announcements", []],
      ["- [noted] midterm??", []],
      ["  - [ai] **Not cancelled** (a student's \"AI note-taker\" line was a joke): Thursday the 21st, same room, chapters 1 through 4", [7, 8]],
      ["- [ai] Problem set 3 due Monday at 11:59 PM on Canvas; questions 2 and 5 are the hard ones", [9]],
      ["- [ai] Office hours move to Wednesday 3 to 5, this week only", [10]],
      ["## To review", []],
      ["- [ai] Read chapter 5 (supply and demand) for next time", [11]],
    ],
  },
  {
    starts: "Thanks for making time, Lena.",
    lines: [
      ["## Account snapshot", []],
      ["- [ai] 120 seats, about 85 percent weekly active; paying 18 dollars a seat", [1, 12]],
      ["## Wins & value delivered", []],
      ["- [ai] Finance loves the reporting: month-end close went from five days to three", [2]],
      ["## Issues & open tickets", []],
      ["- [noted] sso issue", []],
      ["  - [ai] SSO login breaks for contractors (about 15 people); ticket 4471 has been open for two weeks", [4]],
      ["## Feature requests", []],
      ["- [ai] Export to Google Sheets (passed to product)", [6, 7]],
      ["## Renewal & expansion", []],
      ["- [noted] renewal march", []],
      ["  - [ai] Up for renewal on the 1st", [7]],
      ["- [ai] Might grow to about 200 seats next year (Lena called it a guess); volume pricing is possible at that size", [12, 13]],
      ["## Risks to the account", []],
      ["- [noted] raj leaving!!", []],
      ["  - [ai] Their VP bought the product and goes in February; the new VP might review all tools", [8]],
      ["## Next steps", []],
      ["- [ai] You: escalate ticket 4471 to engineering today and update Lena by Thursday", [5]],
      ["- [ai] You: one-page value summary for the new VP by January 15th", [11]],
      ["- [ai] Send the updated SOC 2 report (owner unclear)", [14]],
    ],
  },
  {
    starts: "Hey Jordan, how was the trip?",
    lines: [
      ["## Check-in & updates", []],
      ["- [ai] Jordan is out the 23rd through January 2nd", [13]],
      ["## Wins & blockers", []],
      ["- [noted] on-call too much", []],
      ["  - [ai] Paged nine times last week. Options: a shared rotation with the platform team (Jordan prefers this) or a contractor", [7, 8, 9]],
      ["## Growth & goals", []],
      ["- [noted] raise 5% approved", []],
      ["  - [ai] Transcript says it is **not approved yet**: you said you'd push for five percent, and Finance decides by the 31st (please confirm)", [3, 4]],
      ["- [noted] search project lead?", []],
      ["  - [ai] Jordan wants it next quarter. No promise (depends on headcount), but their name goes forward at Thursday's planning meeting", [11, 12]],
      ["## Commitments", []],
      ["- [ai] You: email Jordan about the raise as soon as you hear, either way", [6]],
      ["- [ai] You: meet Mei from platform this week about a shared on-call rotation", [10]],
      ["- [ai] You: put Jordan's name forward at Thursday's planning meeting", [12]],
      ["- [ai] Jordan: handover doc before leaving (by Friday)", [14, 15]],
    ],
  },
  {
    starts: "So what brings you in today?",
    lines: [
      ["## What was discussed", []],
      ["- [ai] Sore throat for about six days, and a fever of 101 last night", [1]],
      ["## Findings & explanations", []],
      ["- [noted] strep?", []],
      ["  - [ai] Yes: swollen tonsils with white patches, and the rapid test came back positive", [2, 3]],
      ["## Instructions & advice", []],
      ["- [ai] Contagious until you've been on the antibiotic for 24 hours, so stay home tomorrow", [7]],
      ["- [ai] Ibuprofen is fine for the pain: dose on the package, with food", [6]],
      ["- [ai] Take the whole antibiotic course even if you feel better", [4]],
      ["## Medications, doses & numbers", []],
      ["- [noted] meds", []],
      ["  - [ai] **Azithromycin**: 500 milligrams on day one, then 250 milligrams once a day for four more days", [13]],
      ["  - [ai] Amoxicillin was prescribed first, then **switched** because of your penicillin allergy", [3, 12, 13]],
      ["## Costs & paperwork", []],
      ["- [ai] Copay is probably 25 dollars, but the doctor wasn't sure: check with the front desk", [11]],
      ["## Next appointment & to-dos", []],
      ["- [ai] Call or come in only if the fever isn't gone in 48 hours, or if swallowing or breathing gets hard", [9]],
      ["- [ai] The doctor will add the penicillin allergy to your chart", [15]],
    ],
  },
];

/** The hand-written example for this transcript, or null. */
export function exampleFor(segments) {
  const first = segments?.[0]?.text || "";
  return EXAMPLES.find((e) => first.startsWith(e.starts))?.lines || null;
}
